---
title: 分布式 Agent 的实时事件流：Redis 门铃、打字机 Delta 转发与 SSE 断点续传
description: 拆解生产级 Agent 后端最容易被面试官追问的实时链路：为什么不用 Kafka 而用 PG + Redis，Redis 丢消息靠 PG 兜底为什么绝不重复，跨进程流式打字机怎么用 offset 防乱序，以及 SSE 的 Last-Event-ID 断点续传实现。
pubDate: 2026-12-30T00:20:00+08:00
category: 工程
tags: [AI Agent, Redis, PostgreSQL, SSE, 分布式架构]
coverTheme: stream
---

把 Agent 的控制面（Control）和执行面（Worker）拆成独立进程后，很快就会冒出一连串极真实的后端问题：

- 既然不用直连 RPC，为什么选 **PostgreSQL + Redis**，而不是直接上 Kafka / RabbitMQ？
- 都说 Redis 挂了还能靠 PG 轮询兜底，那怎么保证“读了 Redis 就不读 PG”、同一个任务不会被两个 Worker 重复领走？
- 浏览器连着 Control，真正调大模型一字一字吐回复的是 Worker，这中间的**打字机流**（`delta`）怎么跨进程转发还不串台？
- 手机切了一下网络、浏览器断线 5 秒重连，怎么做到**一条进度事件不丢、半截打字机文字无缝续上**？

这篇文章直接对照 [tiny-agent](https://github.com/iamroylim/tiny-agent) 的实现，把这条实时调度与事件流链路彻底讲透。

## 一、为什么不用 MQ，而是“PG 队列 + Redis 门铃”？

在很多人的直觉里，一提到异步任务就条件反射想上 Kafka 或 RabbitMQ。但在中小规模的有状态 Agent 系统里，**PostgreSQL 队列 + Redis Pub/Sub**（业界常称“响铃 + 拉取”模式，类似 LangGraph Platform、Go 的 River、Node 的 Graphile Worker）往往更轻、更稳：

1. **PG 已经把“可靠不丢消息”干完了**：任务的创建、幂等、状态机和单会话互斥本来就必须在 PG 事务里完成。如果额外引入 Kafka / RabbitMQ，立刻多出一套有状态中间件，还会凭空制造“PG 写成功了但 MQ 没发出去”的双写一致性问题（不得不补 Transactional Outbox）。
2. **MQ 不适合做毫秒级打字机广播**：大模型推理时每秒会吐出几十个字符碎片，需要亚毫秒级纯内存 Pub/Sub 扇出给订阅该任务的 Control 实例——这正是 Redis 的主场，而不该塞进持久化消息队列。
3. **演进边界也很清晰**：在几十到百级 Worker 节点规模下，PG `FOR UPDATE SKIP LOCKED` 配合 Redis 唤醒完全游刃有余；只有扩张到数百上千 Worker 节点、数据库轮询连接扛不住时，才把“任务派发”迁到 MQ + Outbox，而**流式字块转发依然留给 Redis**。

## 二、“Redis 丢消息靠 PG 兜底”怎么做到绝不重复？

这里藏着一个最常见的误解：很多人以为系统是在“从 Redis 读任务”和“从 PG 读任务”之间二选一。

事实恰恰相反：**Worker 永远、100% 只从 PostgreSQL 领任务，Redis 里根本没有任务实体。**

在 `tiny-agent` 里，Redis 的 `tiny:wake` 频道只是一个**门铃**，而 Worker 内部每 1~1.5 秒带随机抖动（Jitter）的定时器是一个**闹钟**——两者调用的都是同一个 `wake()` 函数，最终都会去 PG 执行那条带 `FOR UPDATE SKIP LOCKED` 的 `claim()`：

- **正常情况（Redis 在线）**：
  - `0.001s`：Control 把任务写入 PG（`status = 'queued'`），顺手往 Redis 喊一声 `tiny:wake`。
  - `0.002s`：空闲 Worker 听到门铃，立刻执行 `claim()` 把任务从 `queued` 原子改成 `running` 领走。
  - `1.200s`：兜底闹钟响起，再去 PG 看一眼——行状态早就不是 `queued` 了，`claim()` 返回空，零副作用直接退回。
- **故障情况（Redis 丢包或彻底宕机）**：
  - `0.001s`：Control 照常把任务写入 PG（`status = 'queued'`），Redis 广播失败。
  - `1.200s`：兜底闹钟触发 `claim()`，看到一条躺着的 `queued` 任务，立刻改成 `running` 接走执行。

> 一句话总结：**Redis 只管“早点叫醒你”（压低延迟），PG 靠原子状态流转 `queued → running` 管“只领一次”（保唯一）。就算门铃响 100 声，或者闹钟跟门铃同一毫秒一起触发，货架上的包裹被领走一次后，剩下 99 次全是空跑。**

同理，取消（`/cancel`）和暂停（`/pause`）也是“先改 PG，再发 Redis 急电”：Control 先把 PG 状态改掉并清空 `lease_until = NULL`，再广播 `tiny:cancel` 通知 Worker 立刻掐断下游流；哪怕这条广播丢了，正在跑的 Worker 最多 5 秒后在下一次心跳续租 `renew()` 时查 PG 发现失租，同样会抛出 `LostLease` 自我终止。

## 三、租约清空归谁管？为什么绝不能在数据库事务里等大模型？

理解了“先落库再干活”，就能顺理成章看懂租约（Lease）和事务边界的设计：

### 1. 租约清空（`lease_until = NULL`）的 3 条路径

| 场景 | 谁来清空 | 机制 |
| :--- | :--- | :--- |
| **正常退房**（任务完成、等审批切 `waiting`、优雅停机 `requeue`） | Worker 自己 | 在短事务 `owned()` 中把 `lease_until` 置 `NULL` 主动交回钥匙 |
| **人工强制干预**（网页点击暂停 / 取消） | Control | 直接改 PG 状态并将 `lease_until = NULL`，再向 Redis 发 `cancel` |
| **极端事故**（Worker 突然断电 / OOM 暴毙） | 15 秒 TTL 自动过期 | 没人来得及清空，15 秒后其他 Worker 在 `claim()` 中匹配 `status='running' AND lease_until <= clock_timestamp()` 直接接管 |

### 2. 重 I/O 必须全放在数据库事务之外

Worker 每推进一个决策步，会用一条仅耗时 **2 毫秒** 的短事务 `BEGIN ... COMMIT` 原子完成「核对 `epoch` 未过期 + 切换快照指针 + `steps + 1` + 写入预算记录」，**立刻 `COMMIT` 释放行锁和连接**，之后才去 `await` 模型推理、沙箱命令或 OSS 上传。

绝不能在打开数据库事务的期间等待大模型思考——否则模型耗时 10 秒，数据库行锁就死卡 10 秒，连用户点“取消”都会被堵死，高并发下连接池瞬间耗尽。

## 四、跨进程打字机 `delta`：为什么不写 PG，怎么保证不串台？

浏览器只和 Control 保持 SSE 长连接，而真正连大模型收字的是远端的 Worker。大模型每秒吐出几十个增量文字片段（`delta`），绝对不能每蹦一个字就写一次 PG。

`tiny-agent` 让 Worker 通过 Redis **Pub/Sub**（`tiny:delta` 频道，注意不是持久化 Stream）把带完整坐标的 JSON 帧推给 Control：

```json
{
  "id": "run-123",
  "epoch": 1,
  "step": 4,
  "attempt": 1,
  "offset": 4,
  "chunk": "修一下"
}
```

Control 收到这包数据后，靠三道校验保证绝不串台、绝不拼错句：

1. **按 `id` 路由**：Control 内存里维护一张按 `runId` 索引的临时前缀表 `previews`，只转发给订阅了该任务的 SSE 连接。
2. **比对 `(epoch, step, attempt)`**：比当前进度旧的僵尸 Worker 分片直接丢弃；进入新一步或新重试时清空旧前缀重新拼接。
3. **严格校验 `offset === prefix.length`**：比如内存里已暂存 `"我来帮你"`（长度 `4`），新到的 `offset` 也是 `4`，严丝合缝拼成 `"我来帮你修一下"` 并立刻推给浏览器；如果中间 Redis 抖动丢了一段导致 `offset` 对不上，Control **直接拒拼残缺句**，等这一步结束由 PG 持久事件收敛出完整文本。

*(注：为了监控页查看最近 5 分钟的运行活跃度，代码还顺手用 Redis 的 `XADD tiny:live:{runId} MAXLEN ~ 64 * kind tool` 写了一份带 300 秒 TTL 的短期事件流水账，到期自动销毁、不落盘，与打字机 Pub/Sub 通道各司其职。)*

## 五、一条 SSE 混推两类事件与 `Last-Event-ID` 断点续传

浏览器打开 `GET /runs/{runId}/events` 后，Control 在同一条 SSE 长连接里交错推送两种完全不同语义的数据帧：

```text
# 1. PG 持久里程碑事件（带严格递增 id，支持断点补发）
id: 4
data: {"seq":4,"kind":"tool","detail":"read_file · ok · 12 ms"}

# 2. Redis 易失打字机分片（故意不带 id，只做实时预览）
event: delta
data: {"epoch":1,"step":4,"attempt":1,"chunk":"修一下","replace":false}
```

当用户网络抖动断线 5 秒后，浏览器原生 `EventSource` 会自动发起重连，并在 HTTP 请求头里带上最后收到的持久事件编号 **`Last-Event-ID: 4`**。Control 拿到 `cursor = 4` 后只做两件事：

1. **补齐全部持久事件**：执行 `SELECT * FROM tiny_events WHERE run_id = $1 AND seq > 4 ORDER BY seq`，把断网期间漏掉的 `5、6、7` 号事件一条不漏、一条不重地补推给浏览器；
2. **补齐正在说的半截话（`catchUp()`）**：从内存 `previews.get('run-123')` 取出当前已经吐出的前半段文字，发一帧带 `replace: true` 的 `delta` 帮前端把临时气泡对齐，随后恢复 `replace: false` 逐字追加。

把这套机制串起来看，整条实时链路的职责非常干净：**PG 负责绝不丢单、绝不重复与断点补发，Redis 负责亚毫秒唤醒与丝滑打字机，Control 负责无状态协议合并与 `offset` 校验。**

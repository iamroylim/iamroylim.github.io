---
title: 02｜跨模块连接协议：Redis 门铃、打字机 Delta 转发与 SSE 断点续传
description: 「从零搭建工业级 Agent Runtime」第 02 篇：用真实 Redis 键值与 tiny-agent 源码讲透 Control ↔ PG ↔ Redis ↔ Worker ↔ 浏览器五方连接——破除“Redis 推消息就直接消费”的误区，拆解跨进程打字机校验与 SSE 断点续传。
pubDate: 2026-12-30T01:08:00+08:00
category: 工程
tags: [tiny-agent, Redis, PostgreSQL, SSE, 分布式架构]
coverTheme: stream
series: industrial-agent
seriesOrder: 2
seriesStage: 卷一 · 跨模块连接
---

上一篇立住了全局架构：Control 和 Worker 之间没有任何直连 RPC，完全通过中间的 PG、Redis 和 OSS 协作。紧接着几乎每个开发者都会问出一连串极真实的后端问题：

- **Redis 里到底存了什么 key 和 value？**
- 我一开始以为“Redis 发消息过来，Worker 就直接消费这条消息跑一次”——结果发现完全不是这样，那它到底怎么和 PostgreSQL 配合？
- 都说 Redis 挂了还能靠 PG 轮询兜底，怎么保证同一个任务不会被两个 Worker 重复领走？
- 浏览器连着 Control，真正调大模型吐字的是 Worker，跨进程打字机流（`delta`）怎么转发才不串台、断网重连怎么补齐？

这篇文章直接对照 `tiny-agent` 的真实代码（`src/infra/bus.ts` 与 `src/infra/db.ts`），把模块间这条实时动脉彻底画清楚。

![Control、PostgreSQL、Redis 与 Worker 实时连接及 SSE 断点续传全流程](/images/series/02-redis-bellringer-sse.svg)

## 一、先破除一个最常见的误解：Redis 不是消息队列，只是“加急门铃”

很多人（包括我自己刚设计时）容易先入为主地把 Redis Pub/Sub 当成 RabbitMQ 或 Kafka：以为 Control 把任务正文发进 Redis，Worker 收到消息就直接把消息里的任务拿去消费。

**在 `tiny-agent` 里，事实恰恰相反：Redis 里根本不存任务正文，Worker 也永远不会“消费 Redis 里的任务”。**

真实的数据流转永远只有一条路——**Redis 只负责“按门铃提醒加急”，Worker 听到铃声后，永远转身去 PostgreSQL 里读并抢占真正的任务行**：

1. **Control 先把完整任务写进 PG**（`tiny_runs.status = 'queued'`），提交事务落盘；
2. **Control 再顺手往 Redis 发一条 36 字节的门铃**（仅包含 `runId`）；
3. **Worker 收到门铃后，并不信任也不解析任务内容**，而是立刻调用统一的 `claim()` 函数去 PostgreSQL 执行 `FOR UPDATE SKIP LOCKED` 抢单；
4. **兜底闹钟走同一条路**：就算 Redis 丢包或彻底宕机，Worker 内部每 1–1.5 秒带随机抖动（Jitter）的兜底定时器也会调用**同一个 `claim()` 函数**去查 PG。

看看时间线就能彻底明白为什么它**既能毫秒级响应，又绝不可能重复消费**：

- **正常情况（Redis 在线）**：
  - `0.001s`：Control 写 PG `status = 'queued'`，发 `PUBLISH tiny:wake "<runId>"`。
  - `0.002s`：空闲 Worker 听到门铃，调 `claim()` 将 PG 行状态原子改为 `running` 领走。
  - `1.200s`：兜底闹钟响起，调 `claim()` 再查 PG——行状态早就不是 `queued` 了，返回空行，零副作用退回。
- **故障情况（Redis 断连或丢包）**：
  - `0.001s`：Control 写 PG `status = 'queued'`，Redis 发布失败被静默忽略。
  - `1.200s`：兜底闹钟调 `claim()`，看到躺着的 `queued` 行，照样原子改成 `running` 接走。

> 一句话记住这条连接法则：**Redis 只管“早点叫醒你”（压低延迟），PG 靠原子状态流转 `queued → running` 管“只领一次”（保唯一）。就算门铃响 100 声，或者闹钟跟门铃同一毫秒撞车，货架上的包裹被领走一次后，剩下 99 次全是空跑。**

## 二、真实数据解剖：Redis 里到底有哪些 Key 和 Value？

为了不留任何黑盒，我们直接把 `tiny-agent` 在整个运行周期里用到的**全部 4 类 Redis Key / Channel 和真实 Value**摊在桌面上：

| Redis 通道 / Key | 类型 | 真实 Value 示例 | 用途与生命周期 |
| :--- | :--- | :--- | :--- |
| **`tiny:wake`** | Pub/Sub | `"8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2"` | **唤醒门铃**：仅 36 字节裸 UUID，不含任务数据，发完即逝 |
| **`tiny:cancel`** | Pub/Sub | `"8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2"` | **取消/暂停急电**：先改 PG 清租约，再通知持锁 Worker 掐断下游流 |
| **`tiny:delta`** | Pub/Sub | `{"sender":"f19a...","id":"8b3c...","epoch":1,"step":4,"attempt":1,"offset":4,"chunk":"修一下"}` | **跨进程打字机分片**：亚毫秒级透传给 Control，不落盘 |
| **`tiny:live:<runId>`** | Stream | `1735521004210-0  kind="tool"` | **短期活跃监控流**：只存事件类型标签，`MAXLEN ~ 64`，`TTL 300s` 自动过期 |

对照 `src/infra/bus.ts` 里的真实 `emit()` 代码，你会发现一次事件广播只有短短十几行，且用单次 `pipeline` 把短期监控流、过期时间和唤醒门铃原子打包发给 Redis：

```ts title="src/infra/bus.ts · emit() 门铃广播与短期活跃流"
emit(id: string, kind: string) {
  if (kind === 'pause' || kind === 'cancel') previews.delete(id)
  events.emit('wake', id) // 同进程本地直通（单机 lab 模式无需 Redis）

  if (kind === 'cancel' || kind === 'pause') {
    events.emit('cancel:' + id)
    if (client?.status === 'ready') void client.publish('tiny:cancel', id).catch(() => {})
  }
  if (client?.status !== 'ready') return // Redis 断连直接静默跳过，绝不阻断业务

  const key = 'tiny:live:' + id
  void client.pipeline()
    .xadd(key, 'MAXLEN', '~', 64, '*', 'kind', kind) // 仅记事件名，防泄露敏感载荷
    .expire(key, 300)                                // 5 分钟自动清理，零运维成本
    .publish('tiny:wake', id)                        // 敲响门铃：仅传 runId
    .exec().catch(() => {})
}
```

而在另一端，无论是 Redis 门铃叫醒，还是 1 秒兜底闹钟唤醒，Worker 最终执行的都是 `src/infra/db.ts` 里的同一段 PG 认领 SQL：

```ts title="src/infra/db.ts · claim() 原子抢单与防重复核心 SQL"
const job = (await tx.query<Job>(`
  UPDATE tiny_runs
     SET status = 'running',
         epoch = epoch + 1,
         lease_until = clock_timestamp() + $1 * interval '1 millisecond'
   WHERE id = (
     SELECT id FROM tiny_runs
      WHERE status = 'queued'
         OR (status = 'running' AND lease_until <= clock_timestamp())
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
   )
  RETURNING *
`, [leaseMs])).rows[0]
```

这段 SQL 极其克制地同时解决了三件事：**多 Worker 并发不撞车**（`SKIP LOCKED` 跳过别人正在锁的行）、**崩溃任务自动接管**（`lease_until <= clock_timestamp()`）、**递增租约代次防脑裂**（`epoch = epoch + 1`）。

## 三、为什么不用 Kafka / RabbitMQ，而是 PG 队列 + Redis 门铃？

很多后端工程师第一反应是“异步任务不该上 MQ 吗？”在中小规模的有状态 Agent 场景下，**PG 队列 + Redis 门铃**（LangGraph Platform、Go 的 River、Node 的 Graphile Worker 均采用同类模式）有三项明显优势：

1. **零双写一致性负担**：任务的创建、幂等键、单会话互斥和状态流转本来就必须在 PG 事务里完成。额外引入 Kafka / RabbitMQ 会立刻多出“PG 写成了但 MQ 没发出去”的双写裂口，逼着你再补一套 Transactional Outbox。
2. **MQ 干不了打字机广播**：大模型每秒吐出几十个字符碎片，需要亚毫秒级纯内存 Pub/Sub 扇出给订阅该任务的 Control 实例——这是 Redis 的主场，绝不该灌进持久化队列。
3. **演进边界清晰**：在几十到百级 Worker 节点规模下，PG 部分索引（`WHERE status = 'queued'`）+ `SKIP LOCKED` + Redis 门铃非常轻松；只有扩到数百上千 Worker 节点时，才把“任务派发”迁到 MQ + Outbox，而**流式字块转发依然留给 Redis**。

## 四、租约清空与事务边界：绝不在数据库事务里等大模型

理解了“先落库再干活”，再看两个最容易写错的连接边界：

### 1. 租约（`lease_until`）什么时候清空为 `NULL`？

PG 表里有一条数据库级硬约束 `CHECK ((status = 'running') = (lease_until IS NOT NULL))`——只要任务不是运行中，租约必须为 `NULL`，且清空只有 3 条明确路径：

| 场景 | 谁清空租约 | 机制 |
| :--- | :--- | :--- |
| **正常退房**（完成、等审批切 `waiting`、优雅停机 `requeue`） | Worker 自己 | 在短事务 `owned()` 里把 `lease_until` 置 `NULL` 主动交钥匙 |
| **人工强制干预**（网页点暂停 / 取消） | Control | 直接改 PG 状态并置 `lease_until = NULL`，再广播 `tiny:cancel` |
| **极端暴毙**（Worker 断电 / OOM） | 15 秒 TTL 自动过期 | 没人来得及清空，15 秒后其他 Worker 在 `claim()` 扫描到过期租约直接接管 |

*(同理，就算取消广播 `tiny:cancel` 恰好在网络抖动时丢了，旧 Worker 最多 5 秒后在下一次心跳续租 `renew()` 时查 PG 发现失租，同样会抛出 `LostLease` 自我终止。)*

### 2. 重 I/O 绝不进数据库事务

Worker 每推进一个步骤，只开一条约 **2 毫秒** 的短事务 `owned()` 原子完成「核对 `epoch` 未失租 + 切快照指针 + 记预算」，**立刻 `COMMIT` 释放行锁和连接**，之后才去 `await` 大模型推理、沙箱命令或 OSS 上传。如果把 10 秒的 LLM 等待放进事务里，行锁会被死卡 10 秒，连用户点“取消”都会被堵死。

## 五、跨进程打字机 `delta` 与 SSE `Last-Event-ID` 断点续传

浏览器只和 Control 维持 SSE 长连接，而真正连大模型收字的是远端 Worker。大模型每秒吐几十个字块，绝不能每蹦一个字就写一次 PG，于是 Worker 通过 Redis `tiny:delta` 实时推给 Control。

但 Pub/Sub 天然可能丢包、乱序，或者同时收到旧僵尸 Worker 的迟到字块。Control 在 `src/infra/bus.ts` 的 `receive()` 里设了三道校验防线：

```ts title="src/infra/bus.ts · receive() 防串台、防乱序与防残缺拼接"
function receive(id: string, epoch: number, chunk: string, step: number, attempt: number, offset?: number) {
  const previous = previews.get(id)
  // 1. 按 (epoch, step, attempt) 三元组比对新旧：僵尸 Worker 的旧字块直接丢弃
  const order = previous ? epoch - previous.epoch || step - previous.step || attempt - previous.attempt : 1
  if (order < 0) return

  const prefix = order === 0 ? previous!.chunk : ''
  // 2. 严格核对字节偏移：若中间 Redis 丢了一段，绝不拼出残缺错句，改发 gap 信号
  if (offset !== undefined && offset !== prefix.length) {
    if (offset > prefix.length) events.emit('delta:' + id, epoch, chunk, step, attempt, true)
    return
  }
  // 3. 更新 Control 内存前缀缓存（供断线重连瞬时 catchUp）并推给浏览器 SSE
  previews.set(id, { epoch, step, attempt, chunk: prefix + chunk, updated: Date.now() })
  events.emit('delta:' + id, epoch, chunk, step, attempt)
}
```

而在浏览器这条 `GET /runs/{runId}/events` SSE 连接上，Control 刻意把两类不同语义的数据帧混推在同一条长连接里：

```text title="SSE 真实报文帧 · 持久里程碑（带 id）与易失打字机（不带 id）"
# 1. PG 持久里程碑事件：严格递增 id，支持浏览器原生断点补发
id: 4
data: {"seq":4,"kind":"tool","detail":"read_file · ok · 12 ms"}

# 2. Redis 易失打字机分片：故意不带 id，仅做实时预览，绝不污染游标
event: delta
data: {"epoch":1,"step":4,"attempt":1,"chunk":"我来帮你","replace":false}

event: delta
data: {"epoch":1,"step":4,"attempt":1,"chunk":"修一下","replace":false}
```

当用户手机切网断线 5 秒再连回时，浏览器原生 `EventSource` 会自动带上 HTTP 请求头 **`Last-Event-ID: 4`**。Control 拿到 `cursor = 4` 只做两件事：

1. **查 PG 补齐全部持久事件**：执行 `SELECT * FROM tiny_events WHERE run_id = $1 AND seq > 4 ORDER BY seq`，把断网期间漏掉的 `5、6、7` 号事件一条不漏、一条不重地补推下来；
2. **查内存补齐正在吐的半截话**：从 `previews.get(runId)` 取出当前已经暂存的前半段 `"我来帮你修一下"`，下发一帧 **`replace: true`** 的 `delta` 帮前端把临时气泡对齐，随后恢复 `replace: false` 逐字追加。

---

到这里，卷一的**宏观地图**与**跨模块连接协议**已经全部打通。接下来进入卷二，我们先钻进 Worker 的心脏——看看第 03 篇里的 `runLoop` 状态机是如何靠 4 个身份 ID、3 个提交点和 3 层死循环护栏稳健推进每一步决策的。

---
title: Tiny Agent 架构拆解：从 while 循环到可恢复的分布式运行时
description: 拆解开源项目 tiny-agent 的整体设计：控制面与执行面为什么零直连 RPC，PostgreSQL、S3/OSS 与 Redis 如何分工，以及租约、epoch 栅栏与人工审批断点接管的工程实现。
pubDate: 2026-12-29
category: Agent
tags: [tiny-agent, AI Agent, 分布式架构, PostgreSQL, Redis]
coverTheme: agent
featured: true
---

写入门级 Agent Demo 很容易：一个 HTTP 接口里套一个 `while (true) { callLLM(); callTool(); }`，几十行代码就能跑通一次对话。但真正进入工程场景后，这个单进程循环很快会撞上四堵墙：

1. **长耗时与进程重启**：任务可能执行几分钟，碰到高风险操作还要等人工审批几小时，HTTP 连接早断了，容器一旦重启进度全丢。
2. **多副本并发抢单**：挂多个 Worker 进程时，怎么保证同一条任务不会被两个 Worker 同时拉走、重复执行工具调用？
3. **半途崩溃与僵尸脑裂**：Worker A 正在调模型时发生网络抖动或 GC 卡顿，超时后 Worker B 接管并推进了状态；此时 A 突然恢复并往回写旧结果，怎么拦截覆盖？
4. **大体积状态持久化**：多轮对话历史、几十个工作区文件、单步超过几十 KB 的上下文报文，不能全塞进数据库单行里反复读写。

为了把这套生产级运行时真正摸透，我基于 Node.js 24 与 TypeScript 从零写了一个“麻雀虽小、五脏俱全”的开源实现——[iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent)（MIT 协议，167 个文件、163 项自动化测试、20 项可复现故障注入实验）。这篇文章从宏观拓扑、组件选型到 Worker 调度细节，把整套架构完整拆解一遍。

## 一、宏观拓扑：控制面、状态三件套与执行面

`tiny-agent` 的设计核心可以浓缩成一句话：

> **计算节点全部无状态（Control / Worker 随时可杀可重启）；PostgreSQL 做唯一真相源与状态协调，S3 / OSS 存不可变大快照，Redis 做可无损降级的信号加速层，Sandbox 做一次性隔离资源。**

![Tiny Agent 控制面、状态枢纽与执行面解耦架构](/images/tiny-agent-architecture.svg)

如果按职责把系统里的 12 个核心逻辑模块拆成三层，边界会非常清晰：

| 层级 | 核心模块 | 职责边界 |
| :--- | :--- | :--- |
| **模型与上下文** | Memory / Skills、上下文编译器、模型网关、LLM | 决定模型“看得到什么”；LLM 只负责提出决策，不负责执行控制 |
| **运行与控制** | Control、Worker / Runtime、循环保护、工具与权限 | 维护任务生命周期、步数硬预算、重复/停滞熔断与审批策略 |
| **执行与存储** | Redis、PostgreSQL、S3 / OSS、Sandbox | 承担信号加速、强一致状态机、不可变检查点与隔离执行环境 |

这里有一个很关键的架构分界：**LLM 必须与 Runtime 解耦**。模型只输出下一轮意图和工具参数，而预算扣除、权限校验、故障恢复与状态推进全部由 Runtime 控制。

## 二、为什么 Control 和 Worker 之间零直连 RPC？

在多进程集群模式下，`Control` 负责接浏览器的 HTTP 请求和 SSE 长连接，`Worker` 负责真正调用模型和沙箱——但**两者之间没有任何直接 HTTP 或 RPC 调用，Worker 甚至不监听任何网络端口**。Control 既不知道集群里现在有几台 Worker，也不关心它们的 IP。

它们平时靠中间的“状态与信号三件套”隔空配合，覆盖 3 个高频场景：

| 场景 | Control 做什么 | 中间件传递什么 | Worker 如何响应 |
| :--- | :--- | :--- | :--- |
| **提交 / 批准任务** | 写 PG（`status='queued'`）并向 Redis 发 `tiny:wake` | PG 存强一致状态，Redis 吹哨提速 | 听到信号（或最多 1 秒兜底轮询 PG）后用 `SKIP LOCKED` 认领任务 |
| **用户点取消 / 暂停** | 改 PG 状态并向 Redis 广播 `tiny:cancel` | PG 剥夺执行权，Redis 发急电 | 持有任务的 Worker 收到广播后核验 PG，发现失租立刻 `AbortController` 掐断 LLM 与沙箱 |
| **页面流式打字机** | 订阅 Redis `tiny:delta` / `tiny:wake`，并定时兜底读 PG `tiny_events` | Redis 传易失逐字片段，PG 存持久步级事件 | Worker 一边收模型流一边往 Redis 推 `delta`；每步结束写 PG 事件，Control 经 SSE 推给前端 |

之所以刻意采用 **Pull（拉取）+ 共享状态协调**，而不是 Control 直接 RPC 调 Worker，有四个非常实在的工程收益：

- **省掉服务发现与状态寻址**：用户点“取消”或“审批通过”时，Control 不需要查这个任务此刻到底跑在哪台机器上，改库加广播即可。
- **天然防打爆（背压）**：突然涌入几百个长任务，不会瞬间把 Worker 内存打穿；任务安静排在 PG 里，Worker 按自身并发槽位（`TINY_WORKER_CONCURRENCY`）量力拉取。
- **扩缩容与滚动发版极简**：把 Worker 副本从 2 扩到 20，连上 PG 就能立刻消化队列；发版时给旧 Worker 发 `SIGTERM`，它主动释放租约退出（`requeue`），Control 一行配置都不用改。
- **爆炸半径隔离**：哪怕全部 Worker 瞬间挂掉，Control 依然正常提交任务、处理审批、查询 Trace；Worker 重启后队列自动恢复消化。

*(注：本地单机 `npm run lab` 模式会把 Control、Worker 和内嵌 PGlite 跑在同一进程里方便调试，但在代码边界上依然通过统一的 `bus` 抽象通信，没有越界直调。)*

## 三、状态三件套分工：PG、OSS/S3、Redis 各自为什么不可替代？

刚开始看这套架构时，最常被问到的问题是：“为什么非要同时用 PostgreSQL、对象存储和 Redis？全放数据库不行吗？”把各自的数据特征和读写频率摆出来，答案就一目了然：

### 1. PostgreSQL：唯一真相源（SSOT）

所有需要强一致事务与并发互斥的状态，全部收口在 PostgreSQL：

- `Idempotency-Key` 幂等收件，避免前端重试创建重复任务；
- 单会话并发互斥锁与 Git 式会话头指针（支持非破坏性 `undo`）；
- 带部分索引（Partial Index）的 `FOR UPDATE SKIP LOCKED` 队列认领；
- 单调递增的 `epoch` 栅栏令牌、租约有效期（`lease_until`）、步数硬预算、持久事件流（`tiny_events`）与 Trace。

### 2. S3 / 阿里云 OSS：不可变压缩快照

Agent 跑上几轮后，完整上下文加工作区代码副本很容易达到几百 KB 甚至数 MB。把整块大状态塞进 PostgreSQL，不仅会导致表膨胀和 WAL 压力剧增，还会拖慢队列扫描。

`tiny-agent` 的做法是**把重数据卸载到对象存储，PostgreSQL 里只留几十字节的指针**：

- 每完成一步，把当前运行态与工作区文件打包成 `.json.gz`，写入一个唯一随机对象键；
- 强制开启防覆盖保护（S3 的 `IfNoneMatch: *` / 阿里云 OSS 的 `x-oss-forbid-overwrite: true`），保证历史快照绝对不可篡改；
- 单步模型输入超过 `32 KiB` 时自动卸载归档；未被引用的孤儿对象由后台 GC 安全回收。

### 3. Redis：可无损降级的低延迟加速层

Redis 在这套架构里**不存真相，只做三件高频、易失的事**：

1. **响铃唤醒（Bell-ringer）**：新任务入队时通过 Pub/Sub 毫秒级唤醒空闲 Worker，避免高频空轮询打满数据库；
2. **取消急电**：用户取消任务时毫秒级通知对应 Worker 掐断下游模型流；
3. **跨进程流式 `delta` 转发**：大模型每秒吐出几十个字符碎片，绝不能每蹦一个字写一次 PG；Worker 把这些易失字块扔进 Redis 频道，Control 订阅后直接走 SSE 推给浏览器。

更重要的是**无损降级设计**：在 `npm run cloud -- redis-off` 模拟 Redis 彻底宕机时，Worker 与 SSE 会自动退回带随机抖动（Jitter）的 PostgreSQL 轮询，除了实时打字机略有退化，所有任务依然能准确收敛完成。

## 四、Worker 调度、防脑裂与零占用人工审批

理解分布式 Agent 运行时最关键的一张图，是下面这条覆盖**正常推进、人工审批交接、僵尸 Worker 拦截**的完整生命周期：

![Worker 调度、审批断点交接与僵尸 Worker 栅栏拦截](/images/tiny-agent-worker-lifecycle.svg)

整条链路围绕 4 条硬约束展开：

1. **重 I/O 全程置于数据库事务外**：模型请求、沙箱命令执行、对象存储上传耗时动辄几秒到几十秒，绝不在数据库事务里做网络等待。
2. **先扣预算 + 租约心跳 + `epoch` 栅栏防脑裂**：
   - Worker 认领任务时原子递增 `epoch` 并拿到 15 秒租约（每 5 秒续期一次心跳）；
   - 上传完新快照、准备切换数据库里的快照指针时，短事务内的 `owned()` 条件强校验 `(id, epoch, status='running', lease_until > clock_timestamp())`；
   - 一旦旧 Worker 因卡顿丢了租约，新 Worker 接管后 `epoch` 已经递增，旧 Worker 醒来提交的结果会被直接拒写，彻底杜绝脑裂覆盖。
3. **零占用的 HITL（Human-in-the-Loop）人工审批**：
   - 当模型提出需要审批的高风险动作时，Worker 先把 `run.pending` 写入不可变快照，再将任务状态改为 `waiting`，**立刻释放租约退出去服务其他任务**，不会空占进程干等；
   - 几分钟甚至几小时后用户点击批准，任意一台空闲 Worker 抢到任务后核对快照与提案一致，直接从断点继续执行工具，不重复消耗上一次的 LLM 决策。
4. **诚实面对规模边界（Scale Envelope）**：
   - “Redis 响铃 + PG `SKIP LOCKED` 兜底轮询”非常适合几十到百级并发 Worker 的中小型集群（类似 LangGraph Platform、River、Graphile Worker 的思路）；
   - 如果规模进一步扩大到数千上万 Worker 节点，就不能继续让所有节点直连轮询同一张 PG 表，需要将调度层替换为专用消息队列（如 NATS / Kafka / RabbitMQ）或引入独立分片调度器，而 PG 专注收敛状态存储。

## 五、上下文预算、沙箱隔离与故障注入验证

除了分布式调度，`tiny-agent` 在单次执行的“护栏”上也做了完整闭环：

- **确定性上下文引擎（`src/core/context.ts`）**：基于 `o200k_base` / `cl100k_base` / `utf8` 精确计算 Token 预算，超限时按 4 级渐进降载——先裁项目参考，再裁 RAG 检索，再微压缩旧工具输出，最后保留尾部并复用快照级摘要缓存。
- **多层沙箱与防注入边界（`src/sandbox/`）**：按需拉起清空敏感环境变量的 `envd` 子进程并强绑定 `(runId, epoch, sandboxId)`，支持 QuickJS WASM、macOS Seatbelt 与 Linux Firecracker MicroVM；同时把项目源码、`AGENTS.md`、`MEMORY.md` 和 `SKILL.md` 严格降权为不可信数据，防止提示词注入绕过审批。
- **把架构不变式写成可跑的故障实验**：写分布式系统最怕“文档里写着防脑裂，实际没测过”。仓库里直接内置了 20 项故障注入脚本和 Three.js 三维单步调试器，一条命令就能把最难复现的并发边界跑一遍：

```bash
# 本地一键拉起控制台、运行透视与三维单步调试器（零外部依赖）
npm run lab

# 验证僵尸 Worker 被 epoch 栅栏拦截
npm run experiment -- zombie-worker

# 验证跨 Worker 人工审批与断点接管
npm run experiment -- handoff

# 验证对象存储上传异常时的指针原子安全性
npm run experiment -- object-failure
```

把这套小而完整的运行时亲手搭完、压测完之后，再回头看市面上各种 Agent 框架，很多看似神秘的黑盒概念都会立刻落回最朴素的分布式系统基本功：**状态归哪层管、失败了怎么恢复、并发冲突靠什么裁决、安全边界画在哪里。**

完整源码、中文架构文档与 Docker Compose 集群脚本都在 [github.com/iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent)，欢迎直接拉下来跑 `npm run lab` 或拆解实验脚本。

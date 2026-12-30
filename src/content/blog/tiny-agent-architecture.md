---
title: 01｜宏观全景：为什么工业级 Agent 不是一个 while 循环？
description: 「从零搭建工业级 Agent Runtime」开篇：以 tiny-agent 为蓝本建立宏观架构地图——三大区域与 12 个逻辑模块的边界、为什么 Control 与 Worker 零直连 RPC，以及用一条真实修 Bug 任务预览 PG、Redis、OSS 各自存了什么。
pubDate: 2026-12-30T01:09:00+08:00
category: Agent
tags: [tiny-agent, AI Agent, 宏观架构, 分布式系统]
coverTheme: agent
featured: true
series: industrial-agent
seriesOrder: 1
seriesStage: 卷一 · 宏观全景
---

写入门级 Agent Demo 只需要几十行代码：在一个 HTTP 接口里套一个 `while (true) { callLLM(); callTool(); }`，调完工具把结果塞回消息列表再问模型。

但只要把 Agent 放进真实生产环境，这个单进程循环马上会撞上四堵墙：

1. **长耗时与随时重启**：一个复杂任务可能跑几分钟，遇到改代码、发请求等高风险操作还要等人类审批几小时；HTTP 连接早断了，容器一旦重启或发版，内存里的调用栈瞬间清零。
2. **多副本并发抢单**：部署多个 Worker 进程后，如何确保同一条任务不会被两台机器同时拉走、重复扣费和改坏同一份工作区？
3. **僵尸进程与脑裂覆盖**：Worker A 调模型时网络抖动或卡死，超时后 Worker B 接管并推进了状态；如果 A 突然恢复并把旧结果写回存储，怎么防止覆盖新进度？
4. **大体积状态与多轮演化**：多轮对话、几十个项目文件、每次完整的上下文报文动辄几 MB，绝不能全塞进数据库单行里反复覆写。

为了把这套生产范式亲手跑通、看透，我基于 Node.js 24 与 TypeScript 写了一个“麻雀虽小、五脏俱全”的开源运行时——[iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent)（MIT 协议，168 项自动化测试 + 3 项 eval、20 项故障注入实验）。

这套 **《从零搭建工业级 Agent Runtime》** 专栏一共 **9 篇**，严格遵循 **卷一：宏观全景与跨模块连接 → 卷二：五大核心模块微观拆解 → 卷三：生产演进与工程验证** 的路线展开。这篇是第 01 篇，先帮你在脑海里立起整座系统的宏观地图。

## 一、整套架构的一句话心法

看懂 `tiny-agent` 的宏观设计，只需要记住下面这句话：

> **计算节点全部无状态（Control / Worker 随时可杀可重启）；PostgreSQL 做唯一真相源与协调锁，S3 / OSS 存不可变大快照，Redis 做可无损降级的信号加速层，Sandbox 做一次性隔离执行资源。**

![Tiny Agent 控制面、状态枢纽与执行面解耦架构](/images/tiny-agent-architecture.svg)

把图里所有实体收束成**三层、共 12 个逻辑模块**，每一层的边界都极其克制：

| 架构层级 | 核心逻辑模块 | 它管什么，不管什么 |
| :--- | :--- | :--- |
| **模型与上下文层** | Memory / Skills、上下文编译器、模型网关、LLM | 决定模型“看得到什么”；**LLM 只提出动作提案，绝不拥有执行权与审批权** |
| **运行与控制层** | Control、Worker / Runtime、循环保护、工具与权限 | 维护任务状态机、步数硬预算、死循环熔断与人工审批策略 |
| **执行与存储层** | Redis、PostgreSQL、S3 / OSS、Sandbox | 承担信号加速、强一致状态机、不可变检查点与隔离执行环境 |

理解工业级 Agent 的第一道分水岭，就是**把 LLM 从执行控制里彻底剥离出来**：模型只是一个可能犯错、可能卡住、可能被提示词注入的外部决策源；真正的可靠性全部由外围 Runtime 与存储架构兜底。

## 二、核心边界：为什么 Control 和 Worker 零直连 RPC？

在多进程集群模式下，`Control` 负责接浏览器 HTTP 请求和 SSE 长连接，`Worker` 负责拉任务、调模型、跑沙箱——但**两者之间没有任何直接 HTTP 或 RPC 网络调用，Worker 甚至不监听任何端口**。

它们完全通过中间的“状态与信号三件套”隔空协作：

| 高频协同场景 | Control 做什么 | 状态枢纽怎么传递 | Worker 如何响应 |
| :--- | :--- | :--- | :--- |
| **提交 / 批准任务** | 写 PG（`status='queued'`）+ 发 Redis `tiny:wake` | PG 存强一致任务，Redis 吹哨提速 | 听到哨声（或最多 1s 兜底轮询 PG）用 `SKIP LOCKED` 认领 |
| **取消 / 暂停任务** | 改 PG 状态并清空租约 + 广播 Redis `tiny:cancel` | PG 剥夺执行权，Redis 发急电 | 持有任务的 Worker 核验失租后立刻 `AbortController` 掐断下游 |
| **前端实时打字机** | 订阅 Redis `tiny:delta` + 合并 PG `tiny_events` | Redis 传易失字块，PG 存持久里程碑 | Worker 边收流边甩 `delta`，每步结束写 PG 事件 |

刻意采用 **Pull（拉取）+ 共享状态协调**，换来了四个决定运维下限的收益：

1. **省掉服务发现与任务寻址**：用户点“取消”或“批准”时，Control 完全不需要查这条任务此刻跑在 10 台 Worker 里的哪一台。
2. **天然背压防打爆**：突发几百个长任务只会安静排在 PG 里，Worker 按自身并发槽位（`TINY_WORKER_CONCURRENCY`）量力拉取。
3. **扩缩容与滚动发布零配置**：Worker 副本从 2 扩到 20，连上 PG 立刻干活；停机时发 `SIGTERM` 让旧 Worker 主动让渡租约退出，Control 一行配置都不用改。
4. **故障爆炸半径隔离**：哪怕全部 Worker 瞬间全挂，Control 照样能接新请求、处理审批、查 Trace 与历史代码；Worker 重启后自动接着消化队列。

## 三、一个真实 Case：PG、Redis、OSS 里到底各自存了什么？

看架构图容易觉得抽象，我们直接拿贯穿整套专栏的真实教学任务举个例子：用户新建一个会话，里面有一个带 Bug 的 `example/sum.js`（把 `a + b` 写成了 `a - b`），提交任务：*“修复 example/sum.js 里的求和 Bug 并验证”*。

当这条任务跑在第 4 步、准备修改文件等待人工审批的那一秒，三大存储底座里**真实躺着的数据**长这样：

```json title="真实数据速览 · 同一个 Run（8b3c1f20）在三座存储里的实际形态"
{
  "PostgreSQL · tiny_runs (唯一真相源 · ~500 B)": {
    "id": "8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2",
    "status": "waiting",
    "epoch": 1,
    "lease_until": null,
    "steps": 4,
    "snapshot": "state/8b3c1f20-.../1/7c3d9b4e.json.gz",
    "approval": { "id": "8b3c1f20-.../4", "path": "example/sum.js", "before": "return a - b", "after": "return a + b" }
  },
  "Redis · 仅作门铃与实时信号 (绝不存任务本体)": {
    "PUBLISH tiny:wake": "8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2",
    "PUBLISH tiny:delta": "{\"id\":\"8b3c1f20-...\",\"epoch\":1,\"step\":4,\"attempt\":1,\"offset\":4,\"chunk\":\"修一下\"}",
    "XADD tiny:live:8b3c1f20-...": "1735521004210-0  kind=tool  (MAXLEN ~64, TTL 300s)"
  },
  "S3 / OSS · 不可变大快照 (gzip 后 ~18 KB)": {
    "key": "state/8b3c1f20-.../1/7c3d9b4e.json.gz",
    "body": { "run": { "steps": 4, "turns": ["..."], "pending": { "id": "8b3c1f20-.../4", "call": { "name": "edit_file" } } }, "files": { "example/sum.js": "export const sum = (a, b) => a - b\n" } }
  }
}
```

把这三份真实数据放在一起，四座底座的分工立刻一目了然：

| 基础设施 | 数据特征 | 在系统中的不可替代职责 | 挂了 / 降级会怎样？ |
| :--- | :--- | :--- | :--- |
| **PostgreSQL** | 体积小、强一致、高频状态流转 | 唯一真相源（SSOT）：状态机、幂等键、单会话互斥、`SKIP LOCKED` 认领、`epoch` 栅栏、租约与持久事件 | 核心依赖，不可缺位 |
| **S3 / 阿里云 OSS** | 体积大、写一次读多次、不可变 | 存放每步 gzip 压缩快照（`.json.gz`）与 `> 32 KiB` 大上下文归档，PG 只留几十字节指针 | 强制防覆盖，上传失败绝不切 PG 指针 |
| **Redis** | 亚毫秒级、高频易失信号 | 毫秒级唤醒门铃（`wake`）、取消急电（`cancel`）、跨进程打字机字块转发（`delta`）与 5 分钟短期监控流 | **可无损降级**：宕机自动退回 PG 轮询，任务照常收敛 |
| **Sandbox** | 不可信代码执行、按需启停 | 隔离文件读写与命令执行（L0 无沙箱 / L1 `envd` + QuickJS / L2 Seatbelt / L3 Firecracker MicroVM） | 单步失败隔离在沙箱内，不击穿 Worker |

这套架构背后还有一道贯穿全链路的黄金心法：**“先落库再干活，干完再切指针”**（数据库 WAL 预写日志思想），以及**重 I/O 绝不放进数据库事务**——任何网络等待（调大模型、跑沙箱、传 OSS）都在短事务之外执行，靠 `epoch` 栅栏和租约来解决并发冲突。

## 四、本系列 9 篇完整阅读路线

宏观地图立住之后，接下来 8 篇会先打通模块间的连接动脉，再逐一钻进五大核心模块，最后走向多模态演进与故障验收：

- **卷一 · 宏观架构与跨模块连接**
  1. **第 01 篇（本篇 · 宏观全景）**：三大区域、12 个逻辑模块、零直连 RPC 与四大底座分工；
  2. **第 02 篇（跨模块连接协议）**：Control ↔ PG ↔ Redis ↔ Worker ↔ 浏览器怎么连——真实 Redis 键值解剖、破除“Redis 收到消息就消费”的误区、跨进程打字机 `delta` 与 SSE `Last-Event-ID` 断点续传；
- **卷二 · 五大核心模块微观拆解**
  3. **第 03 篇（运行内核）**：钻进 `runLoop` 状态机——4 种身份 ID、单步 3 个 WAL 提交点、零占用人工审批交接与 Doom Loop 三层保护；
  4. **第 04 篇（状态与存储）**：PG × OSS 如何像 Git 一样管理多轮会话——真实表行与 OSS `.json.gz` 拆解、Claim Check 分级存储与非破坏性 Undo；
  5. **第 05 篇（上下文工程 · 独立专篇）**：执行记录 ≠ 模型输入、KV Cache 稳定前缀布局、精确 Token 预算公式与 240 轮四级确定性降载实测；
  6. **第 06 篇（模型网关与路由降级）**：`epoch / step / attempt` 三重计数、`429/503` 严格切换门禁与 128K → 8K 跨窗口重算；
  7. **第 07 篇（记忆、技能与安全防线）**：五类记忆分层、人类审批与不可复活撤销、Skill 渐进披露以及防提示词注入的信任边界；
- **卷三 · 生产演进与工程验证**
  8. **第 08 篇（沙箱隔离与多模态演进）**：从 L0–L3 与 `envd` 到可休眠 MicroVM、远端沙箱池，以及 Presigned URL + `asset_id` 零拷贝指针；
  9. **第 09 篇（编排、可观测与故障注入）**：`update_plan` + 只读只授子 Agent 编排、七维透视面板，以及 20 项可复现故障注入实验验收。

如果你喜欢边看文章边对照真实源码，可以先拉下 [github.com/iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent) 跑一条 `npm run lab`（零外部依赖，自带 PGlite 与本地对象目录），再顺着下一篇拆解跨模块连接协议。

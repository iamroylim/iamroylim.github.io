---
title: 09｜子 Agent 编排、全栈可观测排障与故障注入 / 编码评测闭环
description: 「从零搭建工业级 Agent Runtime」收官篇：精读 tiny-agent@cfd04bc 的 update_plan、delegate_agents、child_runs 跨租约缓存与共享 RunBudget、SAVEPOINT 观测隔离、14 表 inspectRun、7 断点调试器，以及 20 项故障实验与不可变夹具编码评测（npm run eval:agent）。
pubDate: 2026-12-30T01:01:00+08:00
category: 工程
tags: [tiny-agent, 多 Agent 编排, 可观测性, 故障注入, Eval]
coverTheme: orchestration
series: industrial-agent
seriesOrder: 9
seriesStage: 卷三 · 编排与验证
---

走到收官篇，前面八篇已经把单 Agent Runtime 的调度、存储、上下文、网关、记忆安全与沙箱隔离全部拆解完成。真正面向复杂仓库和线上排障时，还有最后三道工程关：
1. **多 Agent 编排如何控成本、防失控？** 什么任务值得派发子 Agent，如何限制写权限、防止租约切换导致重复计费，并把父子调用管在同一套预算下？
2. **线上出问题如何在 30 秒内精准定位？** 当观测写入异常时如何不中断业务提交？怎样不翻海量裸日志，直接核对每一层的实时状态与断点变量？
3. **怎样拿硬证据验证整套架构承诺？** 如何在本地一键复现僵尸 Worker、主模型 503、Redis 宕机，并用不可变测试夹具评测多文件编码任务的真实通过率？

这一篇直接对照 [`tiny-agent@cfd04bc`](https://github.com/iamroylim/tiny-agent/tree/cfd04bc0cc1f4be0e529c23249027e76d45e0421) 的编排、观测与评测源码逐块展开：

| 模块 | 真实源码文件 | 核心职责 |
| :--- | :--- | :--- |
| **子 Agent 编排与共享预算** | [`src/core/subagents/schema.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/subagents/schema.ts)、[`src/core/subagents/subagents.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/subagents/subagents.ts)、[`src/core/budget.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/budget.ts) | `update_plan` 乐观锁、`delegate_agents` 只读工具交集、`child_runs` 持久化缓存与 `RunBudget` 统一配额 |
| **全栈可观测与断点调试** | [`src/observability/trace.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/trace.ts)、[`src/observability/flow.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/flow.ts)、[`src/observability/inspection.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/inspection.ts)、[`src/observability/debug.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/debug.ts) | `SAVEPOINT observation` 事务隔离、`flowView` 单快照聚合、14 表 `inspectRun` 脱敏巡检与 7 断点 `debug_frames` |
| **故障实验与编码评测** | [`scripts/experiment.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/scripts/experiment.ts)、[`src/observability/agent-eval.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/agent-eval.ts)、[`eval/coding-tasks.test.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/eval/coding-tasks.test.ts) | 20 项定向故障注入实验、Docker 集群降级自检，以及不可变 `gradeFiles` 编码评测套件 |

![子 Agent 编排边界、全栈可观测透视与故障实验编码评测闭环](/images/series/09-orchestration-observability-eval.svg)

## 一、受控子 Agent 编排：何时委派、权限如何收口、预算如何跨故障不漂移？

自由对话式的多角色 Agent 网状协作在工程上极易失控：多轮自由对话产生大量冗余交互消耗 Token，上下文交叉污染，且写权限分散导致文件冲突。判断是否需要多 Agent 的标准很克制：**仅当任务可以拆成若干彼此独立的只读查证或验证子问题时，才派发并发子 Agent**；普通的顺序编辑和几步小任务由单个父 Agent 完成最快也最省成本。

`tiny-agent` 采用 **Orchestrator-Workers（父编排器 + 只读子执行器）** 架构：父 Agent 仅负责维护计划、发起工作区修改提案与编排只读子 Agent，**绝不持有人工审批权**；审批决定由用户提交，经 API Server 核验检查点后通过 `applyApproval()` 持久化到 PostgreSQL，再由 Worker 在执行前逐字段核验通过才落地；子 Agent 只负责在隔离上下文内执行只读查证并返回精炼结论。

### 1. `update_plan`：乐观锁版本化计划，抵抗上下文压缩

父 Agent 调用 `update_plan` 维护结构化清单（[`src/core/subagents/schema.ts:5-8`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/subagents/schema.ts#L5-L8) 与 [`src/core/subagents/subagents.ts:65-86`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/subagents/subagents.ts#L65-L86)）：

```json title="update_plan 工具调用载荷（乐观锁 revision + 单一 in_progress 约束）"
{
  "revision": 0,
  "items": [
    { "id": "baseline", "title": "并行核查 src/math.ts 实现与测试边界", "status": "in_progress" },
    { "id": "fix", "title": "提交修改提案并等待人工审批", "status": "pending" },
    { "id": "verify", "title": "运行 typecheck 与 test 验证通过", "status": "pending" }
  ]
}
```

- 每轮从 `revision = 0` 起步，最多 12 项，ID 必须唯一，且**同一时刻至多 1 项处于 `in_progress`**；
- 已经开始的条目不可修改标题或删除，终态（`completed` / `skipped`）不可回退；
- 每次调用模型前，`worker.ts:262, 282` 通过 `readTaskPlan(loopState.toolHistory)` 从完整检查点读出最新清单注入上下文——即使早期工具回执已经被上下文引擎压缩，父 Agent 的最新计划依然完整保留。

### 2. `delegate_agents`：只读工具交集、硬配额与上下文隔离

父 Agent 调用 `delegate_agents` 一次最多派发 **4 个** 独立子任务，并发度为 **1–2**（默认 2），每个子任务运行独立的 `runAgentLoop()`（默认 4 步，允许 1–6 步；单任务超时 100ms–60s，默认 20s；整批封顶 60s，均受 `budget.remainingWallMs()` 钳制）：

```json title="delegate_agents 工具调用载荷与返回回执"
{
  "call": {
    "concurrency": 2,
    "tasks": [
      { "id": "read", "task": "读取 src/math.ts 和 src/format.ts 并列出缺陷位置", "tools": ["read_file"] },
      { "id": "check", "task": "运行 test 检查并提取当前失败用例", "tools": ["run_project_check"], "maxSteps": 4 }
    ]
  },
  "result": {
    "children": [
      { "id": "read",  "status": "completed", "steps": 2, "mode": "model", "answer": "src/math.ts:2 使用了 a - b；src/format.ts:3 拼接符误写为 -。" },
      { "id": "check", "status": "completed", "steps": 2, "mode": "model", "answer": "test/math.test.ts 失败：multiply(3, 4) 返回 -1（预期 12）。" }
    ]
  }
}
```

引擎层在 [`src/core/subagents/subagents.ts:105-248`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/subagents/subagents.ts#L105-L248) 强制执行 3 项隔离边界：
1. **只读工具交集**：子 Agent 允许使用的工具严格等于 `readOnly`（`list_files`、`read_file`、`load_skill`、`check_js`、`search_files`、`diff_files`、`run_project_check`）∩ 父任务 `enabledTools`（已由 `worker.ts:345` 排除 `askTools`，防止子 Agent 绕过父审批）∩ `task.tools`。子 Agent 永远拿不到任何写工具、`run_shell` 或递归调用 `delegate_agents` 的权限；启用 `load_skill` 时则按只读方式透传父任务已冻结的项目 Skill 元数据。
2. **上下文最小化**：每个子 Agent 只看到 `childPrompt`、自身那一条 `task` 和自己的工具回执，不接收父会话历史或其他兄弟子任务的内容；答复截断到 **≤ 1500 字符**按原任务顺序返回父 Agent。
3. **级联中断**：父任务收到取消信号或总预算超时时，所有在途子请求立即中止，整批返回 `status: 'interrupted'` 且不写入残缺 Span。

### 3. `child_runs` 持久化缓存与共享 `RunBudget`：租约切换不重复计费

早期最容易出现的问题是：父任务一次派发了 4 个子任务，跑到第 3 个时 Worker 宕机失去租约，接管的新 Worker 重放 `delegate_agents` 时把前 2 个已经跑完的子任务又调一遍模型——既造成双倍计费，又可能超出运行预算。

`tiny-agent@cfd04bc` 用 PostgreSQL 的 `child_runs` 表和 `RunBudget`（[`src/core/budget.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/budget.ts)）彻底解决了这个问题：
1. **按内容哈希复用已完成子任务**：`runChild()` 计算 `taskHash = sha256(task, model, workspaceHash, enabled, skillNames)`。执行前通过 `childStore.load(callId, childId, taskHash)` 查询 `child_runs`；若该子任务之前已结束（`completed`/`failed`/`repeat`/`stalled`/`budget`），直接返回缓存结果（标记 `cached: true`）并调用 `reparentSpans()` 把历史 Span 重挂到当前 `lease-<v>/t<step>` 下，零模型重调。
2. **发请求前在租约内预扣调用次数**：每次子 Agent 发起付费模型请求前，`reserveChildRequest()` 先等待上一笔用量写入完成，再向共享 `RunBudget.reserveCall()` 申请配额，并在 `withLease()` 内向 `child_runs` 预增 `calls + 1` 后才真正发出 HTTP 请求；返回后异步累加 `input_tokens` / `output_tokens`。
3. **接管恢复时先对账预算**：如果父任务在 `delegate_agents` 执行中途崩溃，新 Worker 在 `src/worker/worker.ts:168-184` 会查询 `SELECT SUM(calls), SUM(input_tokens), SUM(output_tokens), SUM(tokens) FROM child_runs WHERE run_id=$1 AND call_id=$2`，一次性 `budget.reconcile(...)` 回填进 `RunBudget`（默认硬上限 `maxTotalCalls: 24`、`maxTotalTokens: 200_000`、`maxWallMs: 300_000`，且 `elapsedMs` 自动剔除人工审批等待时间）。

## 二、全栈可观测、SAVEPOINT 事务隔离与 7 断点单步调试

没有结构化观测时，排查 Agent 异常无从分辨“上下文裁剪丢失、路由 429/503 降级、租约过期接管、还是模型幻觉”。`tiny-agent` 在观测层落地了四个紧耦合组件：

### 1. `SAVEPOINT observation`：可选观测失败绝不回滚权威状态

子 Agent 产出的整棵树状 Span（`lease-<v>/t<step>` → `lease-<v>/t<step>/child/<id>` → `/g<n>` 与 `/t<n>`）以及父任务自身的模型/工具/复核 Span，统一由父 Worker 在 `withLease()` 提交检查点的同一事务内经 [`src/observability/trace.ts:8-29`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/trace.ts#L8-L29) 的 `recordSpan()` 落库。

在 PostgreSQL 事务中，任何单条 SQL 报错都会让整个事务进入 aborted 状态。为了防止一条可选观测记录异常（如字段格式超界或冲突）导致已经执行完的检查点提交整体回滚，`recordSpan()` 把插入包在 `SAVEPOINT observation` 中：捕获异常时只执行 `ROLLBACK TO SAVEPOINT observation`，顺手向 `run_events` 写一条 `observation_missing` 告警，然后 `RELEASE SAVEPOINT observation`，确保外层的 `runs.checkpoint_path` 与状态流转照常提交。

### 2. 三条只读巡检与追踪接口：各接口的真实脱敏与截断边界

API Server 提供三条互补的只读查询接口，但**它们并不共用同一个脱敏器**——各自的数据来源与脱敏/截断策略如下：

| 查询接口与实现 | 数据来源 | 脱敏与截断策略 | 排查用途 |
| :--- | :--- | :--- | :--- |
| **`GET /runs/:id/inspect?kind=pg\|objects\|sandbox\|redis\|guidance`**<br/>（示例：`GET /runs/:id/inspect?kind=pg&table=model_calls`；缺少 `kind` 直接返回 `404`；[`src/observability/inspection.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/inspection.ts)） | 分页检查 **14 张每任务相关 PG 表**（`runs`、`sessions`、`run_events`、`model_calls`、`run_leases`、`child_runs`、`trace_spans`、`stored_objects`、`trace_scores`、`project_prompts`、`knowledge_docs`、`memory_evidence`、`debug_frames`、`debug_controls`）、已登记对象（`checkpoints/` 与 `model-inputs/`）、沙箱视角（`files`/`leases`/`tools`）、Redis 信号及冻结引导（`inspectGuidance`） | `pg` / `objects` / `sandbox` / `guidance` 走 **`sanitizer()`** 递归脱敏（隐藏私钥、连接串、Bearer/API Token、`idempotency_key` 与 `.env`/密钥路径）；`redis` 经 `eventBus.inspectSignals()` 仅按 `signalKinds` 白名单透出信号类型 | 精准核对任意一步实际发往模型的 `messages[]`、工具回执原文、子任务缓存记录与已冻结配置 |
| **`GET /runs/:id/flow`**<br/>（[`src/observability/flow.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/flow.ts)） | 一条 SQL 聚合快照联查 `runs`、`sessions`、`run_leases`、`model_calls`、`run_events`、`stored_objects`，并行读取对象存储检查点（12 秒短缓存）与 Redis `tiny:run:<id>:signals` | 不使用 `sanitizer()`，而是由独立的 **`preview()`**（`flow.ts:43`）对字符串字段做私钥、连接地址、URL 凭证与常见 Token 脱敏及定长截断 | 在 `/#flow` 一屏查看消息流、当前租约归属、沙箱绑定/关闭状态、每步 Token 与缓存命中、对象指针与 Redis 实时信号 |
| **`GET /traces/:id`**<br/>（[`src/observability/trace.ts:52-86`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/trace.ts#L52-L86)） | 联查 `trace_spans`、`trace_scores`、`run_leases` 与 `run_events` 等待段（自动区分审批等待与人工暂停） | 读取时不经过 `sanitizer()` 或 `preview()`，直接返回 `trace_spans` 中已落库的 `input` / `output`（写入时由 `recordSpan()` 将超过 **64 KiB** 的负载截断为 `{ truncated, bytes, preview }`） | 在 `/#traces` 还原跨租约、跨子 Agent 的端到端耗时瀑布图 |

### 3. 7 个 `LoopBreakpoint` 的在线单步调试器（`debug.ts`）

针对难以复现的循环或工具边界问题，[`src/observability/debug.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/debug.ts) 在内核 7 个安全断点（`before-model`、`recover-pending-tool`、`check-repeat-call`、`pending-tool-saved`、`tool-result-received`、`tool-result-saved`、`loop-ended`）及 5 个外围阶段（`request`、`response`、`context`、`sandbox`、`permission`）实时落盘 `debug_frames`。

触发断点或提交 `debug: 'break-on-start'` 时，Worker 在短事务内更新 `debug_controls`（写入 `paused_frame_seq` 与 **120 秒自动过期** `expires_at`），立刻释放数据库连接后进入 `waitAt()` 每 200ms 轮询等待 `step` / `continue` 指令——既不阻塞数据库池，也不影响正常心跳续租与取消；一旦发生租约切换，`appendRunEvent()` 会自动清理 `debug_controls`（`src/infra/db.ts:81`），绝不把旧租约的暂停态带入新租约。

### 现场排障路径：定位“第 4 步耗时 6 秒且输出偏离首轮要求”

按照上述视图，不需要翻原始日志文件，4 步即可定位根因：
1. **查 `GET /runs/:id/context/4`（或 `model_calls`）**：核对 `budget_report` 与实际发送的 `messages[]`——如果 `strategy === 'summary'` 且首行保留了 `Original goal:`，立即排除“首轮目标被裁剪丢失”，判断是模型理解偏差还是提示词问题；
2. **查 `model_calls.route_tries`**：若 `route_tries[0]` 返回 `HTTP 429`（218ms）、`route_tries[1]` 切备用模型耗时 `5.8s`，6 秒延迟根因直接确认；
3. **查 `run_leases` 与 `child_runs`**：确认 `lease_version` 是否发生过超时接管，核对 `sandbox_closed_at` 是否已回填、`child_runs` 是否命中缓存；
4. **需要逐步重现**：以 `debug: 'break-on-start'` 重新提交，在 `/#debug` 面板单步停在 `check-repeat-call` 与 `tool-result-received` 核对实时局部变量。

## 三、20 项故障注入实验 + 不可变夹具编码评测

架构文档里的“防僵尸写回”“Redis 宕机降级”“拦截虚假完成”必须落到可重复运行的自动化实证。`tiny-agent@cfd04bc` 提供三层验证体系：

### 1. 20 项可复现故障与不变式实验（`scripts/experiment.ts`）

[`scripts/experiment.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/scripts/experiment.ts) 将 20 项核心不变量封装成一键命令，直接在真实 PGlite、真实子进程和隔离沙箱上注入故障：

| 命令 / 实验名 | 对应测试与注入故障 | 验证通过的硬指标 |
| :--- | :--- | :--- |
| `npm run experiment -- zombie-worker` | `test/cloud/cloud.test.ts`：让 Worker A 租约过期并由 Worker B 升至 `lease_version = 2`，随后让 A 携旧租约强行提交 | `withLease()` 抛出 `LeaseLostError`，A 零污染，数据库仅保留 B 的结果 |
| `npm run experiment -- handoff` | `test/cloud/cloud.test.ts`：第 4 步等待审批时关闭 Worker A，审批后由 Worker B 接管 | B 直接重放 `pendingToolCall`，零重复模型调用、审批仅生效一次 |
| `npm run experiment -- object-failure` | `test/cloud/cloud.test.ts`：强制让对象存储上传失败或中途取消任务 | `runs.checkpoint_path` 保持上一有效指针，取消后当前 Worker 无法再提交终态 |
| `npm run experiment -- routing` | `test/cloud/cloud.test.ts`：本地桩对主候选返回 `HTTP 503`/`429`，或取消/停机中断在途模型请求 | 单逻辑步内切换备用候选（最多 2 次尝试）并完整记入 `model_calls.route_tries`；取消或停机及时中止在途请求（不涉及窗口收窄） |
| `npm run experiment -- context` | `test/core/context.test.ts`（含 `L129`）：覆盖 20–240 轮上下文预算降级、超长摘要回退，以及主候选 503 后切换 128K→8K 小窗口备用模型 | 窗口从 `128000`（`full`）收窄到 `8192`（`cl100k_base`）时按新窗口重算并降级为 `summary`，输出严格不超过预算上限 |
| `npm run experiment -- team` | `test/core/orchestration.test.ts`：子 Agent 尝试越权调用写工具、触发共享预算上限或租约中断重放 | 只读交集拦截写工具，`child_runs` 缓存复放与预算对账避免重复计费 |
| `npm run docker -- redis-off` + `npm run docker:check` | `scripts/compose.ts` + `scripts/cloud-check.ts`：在真实 Docker Compose 集群中停止 `redis` 容器 | API Server 与双 Worker 自动退回 PG 轮询，提交/审批/取消全流程无报错收敛 |

### 2. 端到端多文件编码评测（`src/observability/agent-eval.ts` + `eval/coding-tasks.test.ts`）

除 YAML 提示词矩阵评测（`eval/suite.yaml`、`npm run promptfoo`）外，`cfd04bc` 新增了面向真实代码修改任务的端到端评测引擎 [`src/observability/agent-eval.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/observability/agent-eval.ts)（CLI 入口 [`scripts/agent-eval.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/scripts/agent-eval.ts)）。

`runAgentEvalSuite()` 启动完整的本地 `API Server + Worker + PGlite + 隔离沙箱`，运行内置的 3 个多文件 TypeScript 任务（跨文件修复 `ts-multiply-fix`、边界解析修复 `ts-parser-edge-case`、修复自身停滞检测逻辑的 `tiny-agent-self-repair`），并设置了两项防止绕过真值评分的校验：
1. **不可变测试夹具覆写**：评分前把评测器持有的不可变 `task.gradeFiles` 覆盖回候选最终文件（`gradedFiles = { ...finalFiles, ...task.gradeFiles }`），确保模型修改或削弱测试文件绝不能得分；
2. **显式真值测试路径执行**：`eval/coding-tasks.test.ts` 专门构造了包含 51 个通过诱饵测试文件的 `decoy-cap-gate` 用例，验证评分器显式传递 `gradeTestPaths` 给 `runProjectCheck()`，避免被文件数量上限挤出。

最终输出完整 `SuiteReport` 指标：`passAt1`（单次通过率）、`passAtK`（K 次至少 1 次通过）、`passAllK`（K 次全通过）、`verifiedRate`、`falseClaimCaught`（拦住未验证发布且 `published === false` 的次数）、`selfCorrectionRate`（首轮复核失败后依靠反馈自主修通比例），以及 `avgSteps`、`avgCalls`、`totalTokens`、`p50Ms`、`p95Ms`。

```bash title="本地一键运行全套验证、演示、20 项故障实验、Docker 集群自检与编码评测"
# 1. 类型检查（tsc --noEmit）、web/scripts/*.js 语法检查、test/ 全部单元与集成测试套件（test/**/*.test.ts），
#    以及确定性评测套件 eval/{repair,coding-tasks}.test.ts（npm run eval）
npm run check

# 2. 零外部依赖运行本地端到端演示（src/entrypoints/cli.ts demo）
npm run demo

# 3. 查看并运行 scripts/experiment.ts 中的 20 项定向故障注入实验
npm run experiment
npm run experiment -- zombie-worker
npm run experiment -- handoff
npm run experiment -- object-failure
npm run experiment -- routing
npm run experiment -- context
npm run experiment -- team

# 4. 真实 Docker Compose 多进程集群（含 Redis 断连降级）验收
npm run docker -- redis-off
npm run docker:check

# 5. 经 scripts/agent-eval.ts 对真实本地/远程模型跑多文件编码评测（支持 --trials=N 测 pass@k）
TINY_MODEL=qwen3:4b-instruct npm run eval:agent -- --trials=2
```

---

## 全系列总复盘

回顾整个 **《从零搭建工业级 Agent Runtime》** 系列，[00 前言](/posts/tiny-agent-data-model-preface/) 加上 9 篇正文只贯彻了一条工程主线：**把不确定性收敛在模型提案层，把状态流转、并发仲裁、预算上限、权限门禁与隔离验证全部交给确定性的数据库、对象存储与运行时代码**：

1. **宏观与跨进程通信（第 01–02 篇）**：统一入口（`src/entrypoints/start.ts`: `dev | api | worker`）解耦无状态 API Server 与并发 Worker，零直连 RPC；PostgreSQL 承担唯一真相源，Redis 作为可降级低延迟信号与流式转发总线，SSE 凭 `Last-Event-ID` 补齐持久事件；
2. **五大核心模块（第 03–07 篇）**：
   - 运行内核 `runAgentLoop()` 借助检查点提交点、零占槽审批挂起与三道循环保护稳住每一步；
   - PostgreSQL 18 张表 × 不可变 S3/OSS `checkpoints/` 实现可回溯的会话版本链与无损 Undo；
   - 确定性上下文引擎通过固定前缀顺序、精确 Token 预算与多级降载减少不必要的前缀抖动；
   - 模型网关统一封装流式协议、`429/503` 路由降级、冷却熔断、三段式超时与思考块回放；
   - 记忆与安全层用 `knowledge_docs` / `memory_evidence` 实现可审核可撤回防复活记忆，用渐进披露与“提示词降权 + 代码门禁”隔绝间接提示词注入；
3. **沙箱演进与全栈验证（第 08–09 篇）**：`lease-sandbox`、`tool-process`、QuickJS WASM、`bwrap`/`seatbelt` + `node --permission`、Firecracker 与 `verifyProjectState` 构成逐级递增的执行与防篡改边界；受控子 Agent 依托 `child_runs` 与共享 `RunBudget` 防止重复计费；`SAVEPOINT` 观测隔离、14 表巡检、7 断点调试、20 项故障实验与 `eval:agent` 把每一项架构声明落到可验证的代码实证。

全部源码、ADR 决策文档与零外部依赖本地体验环境（`npm run dev`）均已开源在 [github.com/iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent)（本文基线 commit [`cfd04bc`](https://github.com/iamroylim/tiny-agent/tree/cfd04bc0cc1f4be0e529c23249027e76d45e0421)）。

---
title: 09｜多 Agent 编排、全链路可观测与 20 项故障注入验收
description: 「从零搭建工业级 Agent Runtime」收官篇：拆解 tiny-agent 的父子多 Agent 只读编排（update_plan + delegate_agents 与 SAVEPOINT 观测隔离）、七维运行透视面板、Promptfoo 评测矩阵，以及用 20 项可复现故障注入实验验收整套架构的每一条分布式不变式。
pubDate: 2026-12-30T01:01:00+08:00
category: 工程
tags: [tiny-agent, 多 Agent 编排, 可观测性, 故障注入, Eval]
coverTheme: orchestration
series: industrial-agent
seriesOrder: 9
seriesStage: 卷三 · 编排与验证
---

走到第 09 篇收官，前面八篇已经把单 Agent Runtime 的宏观拓扑、跨进程连接、运行内核、Git 式存储、上下文工程、模型网关、安全防线和沙箱演进全部焊死了。

最后还剩三块决定“它只是个能跑的工程，还是真正敢上生产的工业级平台”的拼图：

1. **多 Agent 编排（Orchestration）**：当复杂任务需要同时查多份代码、跑多个边界验证时，父 Agent 怎么派发子 Agent，才能既享受到并行提速，又绝不会出现“子 Agent 越权乱改文件、无限递归套娃、或者搞砸 Trace 事务”的失控事故？
2. **全链路可观测（Observability）**：生产出错时，怎么在几秒钟内同时看清 Message、Worker 租约、沙箱、PG、Redis、OSS 和上下文窗口七个切面？
3. **故障注入与评测验收（Fault Injection & Eval）**：分布式系统最怕“设计文档写着防脑裂、支持 Redis 断连无损降级，上线一炸全现原形”——怎么把每一条架构承诺变成可一键复现的自动化实验？

![多 Agent 只读并发编排、七维可观测透视与 20 项故障注入验收闭环](/images/series/09-orchestration-observability-eval.svg)

## 一、多 Agent 编排：克制的 Orchestrator-Workers 范式

业界落地多 Agent 最容易踩的坑，是上来就搞“10 个角色互相发消息自由讨论”——结果 Token 呈指数级燃烧，谁改坏了文件完全扯不清。

`tiny-agent` 在 [docs/orchestration.md](https://github.com/iamroylim/tiny-agent/blob/main/docs/orchestration.md) 里选择了最克制也最稳定的 **Orchestrator-Workers（Agents-as-Tools）** 范式：由唯一的父 Agent 统筹计划、派发并行只读调查并做最终修改决策，通过两个标准工具驱动：

### 1. `update_plan`：乐观锁保护的结构化任务清单

父 Agent 用 `update_plan` 维护当前进度，每轮从 `revision = 0` 开始，最多 12 项，同一时间最多 1 项处于 `in_progress`（防止“同时开工 8 件事最后一件没做完”）。计划持久化在检查点里，即便旧工具消息被上下文编译器压掉了，Runtime 仍能从 `currentTeamPlan(run.turns)` 恢复最新清单注入父模型：

```json title="真实工具载荷 · update_plan（乐观锁 revision + 单一 in_progress 约束）"
{
  "revision": 0,
  "items": [
    { "id": "baseline", "title": "并行核查 sum.js 实现与正负数边界用例", "status": "in_progress" },
    { "id": "fix", "title": "提交修复提案并等待人工审批", "status": "pending" },
    { "id": "verify", "title": "运行回归测试并输出结论", "status": "pending" }
  ]
}
```

### 2. `delegate_agents`：硬配额并发 + 只读权限交集

需要从多个独立角度收集证据时，父 Agent 调用 `delegate_agents` 把子任务交给隔离上下文的子 `runLoop` 并行执行：

```json title="真实工具载荷 · delegate_agents（并发上限、步数预算与工具子集声明）"
{
  "concurrency": 2,
  "tasks": [
    { "id": "read", "task": "读取 example/sum.js 并指出实现与求和预期的差异", "tools": ["read_file"] },
    { "id": "cases", "task": "用 check_js 验证 sum(2, 3) === 5 与 sum(-2, 3) === 1", "tools": ["check_js"], "maxSteps": 4 }
  ]
}
```

为了防止多 Agent 变成失控黑洞，`delegate_agents` 在引擎层焊死了 **5 条安全与成本护栏**：

1. **硬并发与超时天花板**：每批最多 `4` 个子任务，默认并发 `2`；每个子 Agent 独立跑 `1–6` 步（默认 `4` 步）、单任务限时 `20s`、整批共享 `60s` 截止时间，父取消立即级联掐断全部子请求；
2. **上下文严格隔离**：子 Agent 只收到自己的系统提示、显式任务说明与自己的工具历史，绝不默认继承父会话长对话与兄弟任务结果，省 Token 且防交叉污染；
3. **只读权限交集（绝不继承写权与审批权）**：子 Agent 可用工具严格取 `父任务启用清单 ∩ 子任务请求清单 ∩ {list_files, read_file, load_skill, check_js}` 的交集——**子 Agent 永远无权调用 `edit_file`、`run_shell` 或再递归调用 `delegate_agents`**，彻底杜绝套娃和绕过人工审批；
4. **独立临时工作副本**：文件读取局限在子任务专有临时快照目录内，与父工作区物理隔离；
5. **原子提交与统一 `SAVEPOINT` 观测隔离**：子编排执行器 `runTeamTool` 绝不自己偷偷写数据库，而是把结果和树状子跨度 `teamSpans` 交回父 Worker，在父任务提交点 ③ 的 `owned()` 事务里统一调用 `span()` 落库——而 `SAVEPOINT` 隔离并不是在某处临时手写，而是统一封装在 `src/observability/trace.ts` 的 `span()` 底层，让模型、工具、审查、检索与子团队**全部观测跨度自动享受故障隔离**：

```ts title="src/observability/trace.ts · span() 内置 SAVEPOINT 统一隔离全部观测写入"
export async function span(tx: PoolClient, trace: string, s: Observation) {
  // 任何一条畸形的可选观测绝不能回滚权威业务状态切换
  await tx.query('SAVEPOINT tiny_observation')
  try {
    await tx.query(
      'INSERT INTO tiny_spans(trace_id,id,parent,kind,name,status,started_at,ms,input,output,tokens) VALUES ($1,...,$11)',
      [trace, s.id, s.parent, s.kind, s.name, s.status, new Date(s.start), Math.round(s.ms), json(s.input), json(s.output), s.tokens]
    )
  } catch {
    await tx.query('ROLLBACK TO SAVEPOINT tiny_observation')
    await tx.query("INSERT INTO tiny_events(run_id,kind,detail) SELECT id,'observation_missing','可选观测写入失败' FROM tiny_runs WHERE id=$1", [trace])
  } finally {
    await tx.query('RELEASE SAVEPOINT tiny_observation')
  }
}
```

这种“主状态强一致 + 观测用 `SAVEPOINT` 降级隔离”的设计，保证了可观测系统本身永远不会反过来变成主链路的单点故障。

## 二、全链路可观测：把黑盒拆成 7 个透明切面

当线上用户反馈“刚才第 4 步为什么慢了 5 秒，还改偏了需求”，纯靠翻几千行文本日志几乎没法定位。

`tiny-agent` 内置了 **运行透视面板（`/#flow/<run-id>`）** 与 **单步时间旅行调试器（`/#debug/<run-id>`）**，对任意一条 Run 同时切开 7 个实时与持久化观测视角：

| 观测维度 | 对应底层真相源 | 排障时一眼核对什么 |
| :--- | :--- | :--- |
| **1. Message 视图** | `tiny_events` + `tiny:delta` | 用户提问、模型思考流、工具提案、审批动作与终态回复完整时间线 |
| **2. Worker 视图** | `tiny_attempts` + `tiny_runs` | 当前持锁 Worker、租约剩余时间、历史 `epoch` 交接与过期记录 |
| **3. 沙箱视图** | `tiny_attempts.sandbox_id` | 按需绑定时间、隔离层级（L0–L3）、工具耗时与关闭回执 |
| **4. PostgreSQL 视图** | `tiny_runs` / `tiny_dispatches` | 实时行状态、幂等键、乐观锁版本、单步路由尝试记录 `routes` |
| **5. Redis 视图** | `tiny:live:<runId>` Stream | 5 分钟活跃信号序列、当前 TTL、Pub/Sub 订阅健康状态 |
| **6. OSS 视图** | `tiny_objects` + 解压快照 | 当前与历史 `.json.gz` 指针、压缩体积、完整 `turns[]` 与 `files` |
| **7. 上下文窗口视图** | `context_report` + `context_payload/key` | 裁剪前后估算 Token、实际供应商用量、四级降载策略与发给模型的原始 JSON |

配合单步调试模式（`debug: 'step'`），甚至可以把任意一条运行暂停在单步边界（`tiny_debug_frames` + `tiny_debug_controls`），逐帧检查快照和上下文编译产物后再手动放行下一步。

## 三、质量评测与 20 项故障注入实验：拿出系统可靠的硬证据

工业级 Agent 的验收必须分成两条腿走路：**模型行为质量评测（Eval）** + **分布式基础设施故障注入（Fault Injection）**。

### 1. 行为质量评测：用 Promptfoo 锁住 Prompt 与路由回归

每次改动系统提示词、上下文裁剪规则或切换候选模型时，靠人工“聊两句感觉还行”极其危险。`tiny-agent` 在仓库里集成了离线与在线评测矩阵（`promptfoo`），针对修复准确率、拒绝修改遵守率、注入防御率、工具调用步数与成本做批量回归打分，把“感觉变好了”变成可追踪的对比数字。

### 2. 20 项可复现故障与不变式实验

更关键的是验证前面八篇立下的所有分布式架构承诺。`tiny-agent` 内置了 **20 项确定性故障注入实验**（`npm run experiment`）与集群级云验收脚本，本地一键就能把线上最难复现的并发灾难全部打穿：

```bash title="本地一键复现核心分布式不变式与故障注入实验"
# 查看全部 20 项实验目录
npm run experiment

# 核心运行时与分布式边界验收
npm run experiment -- zombie-worker   # 租约过期后，验证 epoch 栅栏拒绝僵尸 Worker 写回
npm run experiment -- handoff         # 验证审批暂停、Worker 退出与新 Worker 跨机断点接力
npm run experiment -- object-failure  # 验证 OSS 写入失败时，PG 指针原子完好不被污染
npm run experiment -- routing         # 验证主模型 503 自动切备用路由 + 128K→8K 跨窗口重算
npm run experiment -- context         # 验证 240 轮中英混合长对话四级确定性降载（103K→24.5K）
npm run experiment -- loop            # 验证同参重复、SHA-256 停滞防误报与 maxSteps 硬止损

# 集群级故障转移与 Redis 彻底断连无损降级验收
npm run cloud -- redis-off            # 关闭 Redis 后提交/审批/取消全流程仍靠 PG 兜底收敛
npm run cloud:check                   # 完整多进程集群自检（Control + 多 Worker + PG + Redis + SeaweedFS）
```

---

## 全系列终章回顾：工业级 Agent Runtime 的九块拼图

回望整套 **《从零搭建工业级 Agent Runtime》** 9 篇专栏，从一开始质疑“为什么 Agent 不是一个 `while` 循环”，到最后跑通 20 项故障注入实验，你会发现整座系统的设计哲学其实始终如一——**把所有不确定性关在 LLM 笼子里，把所有确定性交给成熟的分布式系统与存储不变式**：

1. **宏观与连接（01–02）**：计算节点全部无状态、零直连 RPC；PG 做唯一真相源与原子抢单锁，Redis 只敲门铃与传易失打字机，SSE 靠 `Last-Event-ID` 断线无缝续传；
2. **核心五大模块（03–07）**：
   - `runLoop` 守住 4 个 ID、3 个 WAL 提交点、零占用人工审批与 3 层死循环护栏；
   - PG × OSS 像 Git 一样管理多轮会话、不可变检查点与无损 Undo；
   - 上下文编译器守住 KV Cache 冷前缀、精确 Token 预算与四级确定性降载；
   - 模型网关守住三重计数、`429/503` 切换门禁与跨窗口重算；
   - 记忆与技能层守住人工审批、不可复活撤销与防提示词注入的信任红线；
3. **演进与验收（08–09）**：大文件走 Presigned URL 与 `asset_id` 零拷贝指针，重型工程走可休眠 MicroVM 与存算分离，多 Agent 走只读权限交集与 `SAVEPOINT` 观测隔离，最终把每一句架构承诺都交给七维透视面板与 20 项故障实验反复锤炼。

本系列所有源码、ADR 架构决策文档与零外部依赖的一键本地实验环境（`npm run lab`）全部开源在 [github.com/iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent)。如果你也在从零搭建自己的 Agent Runtime，或者对其中的取舍有不同实战经验，欢迎随时来仓库提 Issue 一起碰撞。

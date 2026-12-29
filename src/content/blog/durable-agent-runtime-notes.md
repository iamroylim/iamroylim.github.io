---
title: 03｜运行内核：runLoop 状态机、Doom Loop 护栏与零占用人工审批
description: 「从零搭建工业级 Agent Runtime」第 03 篇：钻进 tiny-agent 执行心脏（src/core/runtime.ts）——4 种身份 ID 为何绝不能混用、单步 3 个 WAL 提交点、审批暂停时 PG 的真实行数据，以及 Doom Loop 三层保护与 SHA-256 停滞防误报。
pubDate: 2026-12-30T01:07:00+08:00
category: Agent
tags: [tiny-agent, Runtime, HITL, 状态机, 防脑裂]
coverTheme: notes
featured: false
series: industrial-agent
seriesOrder: 3
seriesStage: 卷二 · 运行内核
---

前两篇我们站在系统外围，立住了全局拓扑和 Control ↔ PG ↔ Redis ↔ Worker 的连接协议。从这篇开始正式进入卷二——钻进五个核心模块的源码，逐个拆开内部状态机。

第一站就是 Worker 真正驱动 Agent 思考和干活的心脏：**`runLoop` 状态机**（`src/core/runtime.ts`）。

自己写 Agent 循环时，很快会撞上一个最考验内功的问题：**如果任务跑到第 4 步需要人工审批，Worker A 退出下班了，3 小时后用户点“批准”，全新启动的 Worker B 接棒时，为什么它仍然是第 4 步、不需要重新花钱调大模型、也不会把旧 Worker A 迟到的写入放进来？**

答案全藏在四个身份标识、三个 WAL 提交点和一套严丝合缝的循环护栏里。

## 一、先定住 4 种身份 ID：换人只改执行权，不改业务进度

分布式 Agent 最容易写乱的地方，是把“任务身份”“进程执行权”“预算步数”和“单次审批提案”揉成一团。在 `tiny-agent` 里，这四个字段被彻底切开：

| 字段 | 回答什么问题 | Worker A 首次认领 | 批准后 Worker B 接管 |
| :--- | :--- | :--- | :--- |
| **`run.id`** | 这是哪一个任务？ | `8b3c1f20-...` | 仍是 `8b3c1f20-...` |
| **`epoch`** | 当前归谁执行（房卡编号）？ | `1` | 递增为 `2` |
| **`steps`** | 已经预留了几次模型决策预算？ | 提出编辑时为 `4` | 恢复执行时**仍为 `4`** |
| **`pending.id`** | 正在审批哪一次具体工具调用？ | `8b3c1f20-.../4` | `8b3c1f20-.../4`（结果提交后清除） |

这四个 ID 只要混用任何一个就会立刻出生产事故：
- 把 `epoch` 拼进审批 ID → Worker B 接手后 `epoch` 变了，永远匹配不上用户刚才点的批准；
- 每次换 Worker 就重置 `steps` → 一个反复崩溃重启的任务会无限突破 `maxSteps` 预算上限；
- 只按 `run.id` 放行审批 → 批准过一次 `edit_file` 后，后续模型再提出改别的文件也会被误放行。

## 二、`runLoop` 源码浓缩：4 个接缝与单步 3 个 WAL 提交点

打开 `src/core/runtime.ts`，整个核心引擎刻意不碰任何 HTTP 或 SQL，只依赖 4 个干净的回调接缝：`Decide`（模型只提议，无执行权）、`Execute`（查权限/审批/跑沙箱）、`Journal.save`（持久化快照）和 `Journal.trace`（写观测事件）。

![运行时决策、工具、人工审批、恢复、复核与退出](/images/tiny-agent-runtime-loop.svg)

把 `runLoop()` 的骨架浓缩到 25 行，就能一眼看清工业级 Agent 循环和玩具 `while` 循环的本质区别——**单步内精确切出 3 个 WAL 提交点，并且每次启动先检查有没有未完成的 `run.pending`**：

```ts title="src/core/runtime.ts · runLoop() 核心三提交点与断点恢复"
export async function runLoop(run: Run, decide: Decide, execute: Execute, journal: Journal, replayIsolated = false) {
  if (run.end) return run.end
  if (run.pending) { // 接管断点：直接续跑上次已落盘的提案，绝不重花 LLM 费用
    const recovered = replayIsolated
      ? await execute(run.pending.call)
      : { status: 'interrupted', text: 'Outcome unknown. Read current state before proposing any new edit.' }
    await complete(run.pending, recovered) // 提交点 ③：追加 Turn、清 pending、存快照
  }
  for (;;) {
    if (progress(run.turns).count >= limits.stallLimit) return stop('stalled', 'No new evidence.')
    if (run.steps >= limits.maxSteps) return stop('budget', 'Reached step limit.')

    run.steps++
    await journal.save(run)                          // 提交点 ①：先扣步数记账再调模型
    const next = await decide(buildInput(run))
    if ('answer' in next) return stop('done', next.answer)
    if (isConsecutiveRepeat(run.turns, next)) return stop('repeat', 'Blocked identical call.')

    run.pending = { id: `${run.id}/${run.steps}`, call: next }
    await journal.save(run)                          // 提交点 ②：先落盘提案再调工具/等审批
    const result = await execute(next)               // 若缺人工审批，此处抛 Waiting 信号安全退场
    await complete(run.pending, result)              // 提交点 ③：工具结束落盘 Turn 并清 pending
  }
}
```

每一个提交点都对应一条可验证的崩溃恢复不变式：

| 提交点 | 落盘内容 | 若紧接着进程崩溃，新 Worker 如何接管？ |
| :--- | :--- | :--- |
| **① 请求模型前** | `steps++`，写快照 `#1` 并插入 `tiny_dispatches` | 预算已记账防白嫖重试；此时无 `pending`，接管者重新发起决策 |
| **② 收到工具提案后** | 写入 `pending = { id, call }` 存快照 `#2`，保留旧源码 | 接管者看到 `pending`，**跳过模型调用**，直接核对审批并执行原提案，不再扣步 |
| **③ 工具执行完成后** | 追加完整 `Turn`、清空 `pending`、发布新源码存快照 `#3` | 消费旧审批记录，无缝进入下一步 `Step + 1` |

## 三、零占用人工审批与僵尸 Worker 防脑裂（真实数据 Case）

把上面的提交点放到多 Worker 集群里，**零占用 HITL（Human-in-the-Loop）人工审批**与**防脑裂拦截**就自然涌现出来了：

![Worker 调度、审批断点交接与僵尸 Worker 栅栏拦截](/images/tiny-agent-worker-lifecycle.svg)

当第 4 步模型提出把 `example/sum.js` 从 `return a - b` 改成 `return a + b` 时，Worker A 完成提交点 ② 写完 OSS 快照 `#2`，接着把 `tiny_runs` 更新为下面这行真实状态后，**直接清空租约退出去服务别的任务（内存零挂起 Promise）**：

```json title="真实数据 Case · 第 4 步暂停等人工审批时 PG tiny_runs 的真实行数据"
{
  "id": "8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2",
  "status": "waiting",
  "epoch": 1,
  "lease_until": null,
  "steps": 4,
  "snapshot": "state/8b3c1f20-.../1/7c3d9b4e.json.gz",
  "approval": {
    "id": "8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2/4",
    "tool": "edit_file",
    "path": "example/sum.js",
    "before": "export const sum = (a, b) => a - b",
    "after": "export const sum = (a, b) => a + b"
  },
  "decision": null
}
```

3 小时后用户在网页点下“批准”时，全链路会发生三件严谨的事：

1. **Control 原子验快照再入队**：先读取 OSS 快照 `#2` 核对 `pending` 一致，再用带 `WHERE status='waiting' AND approval->>'id'=$2 AND snapshot=$4` 的 SQL 把 `decision` 设为 `true`、`status` 改回 `queued`，敲响 `tiny:wake`；
2. **Worker B 跨机无缝接力**：全新 Worker B 认领任务拿到 `epoch = 2`，解压快照 `#2` 看到 `run.pending`，**跳过模型推理**，核对 `decision === true` 且提案内容分毫不差后，拉起沙箱直接改代码并完成提交点 ③；
3. **防脑裂拦截僵尸 Worker**：如果 Worker A 不是正常退场，而是卡死 20 秒超过 15 秒租约 TTL，Worker B 早已用 `epoch = 2` 接管。等 A 醒来把旧快照传上 OSS（随机键 + `IfNoneMatch: '*'`，只是无害孤儿文件），准备切 PG 指针时会被短事务 `owned()` 强校验 `(id, epoch, status='running', lease_until > clock_timestamp())` 立刻甩出 `LostLease` 拦截。

> **外部副作用的诚实边界**：对于沙箱副本里的文件修改，传 `replayIsolated = true` 重放一次完全安全；但如果工具换成“发邮件”或“调支付扣款”，则必须设为 `replayIsolated = false`（收到 `interrupted` 后先查远端状态再决策），或由工具自带远端幂等键。

## 四、四种用户控制操作的精确语义

工程落地时，产品经常把“暂停、拒绝、取消、撤销”混为一谈，但在 `tiny-agent` 的状态机里它们作用的对象和后续路径完全不同：

| 用户操作 | 变更对象 | 状态机行为 |
| :--- | :--- | :--- |
| **打断 / 继续**（`/pause` · `/resume`） | 当前 Run | 切 `paused` 并清空租约让旧 Worker 失租；继续时若仍有未决审批回 `waiting`，否则回 `queued`，**保留已耗步数** |
| **拒绝修改**（审批拒绝） | 当前工具提案 | 构造一条 `denied` 工具回执喂回模型，允许模型向用户解释或换方案 |
| **取消任务**（`/cancel`） | 当前 Run | 进入终态 `cancelled`，不可继续，未发布修改全部作废 |
| **撤销上一轮**（`/undo`） | 整个 Session | 像 `git reset` 把会话头指针拨回上一轮，工作区与对话历史同步回退，旧 Run 保留审计 |

## 五、Doom Loop（死循环）的三层保护与一个真实误报坑

真实大模型在长程任务里经常陷入三种“烧钱空转”：反复用相同参数调失败工具、在两个动作间来回横跳、或者一直探索却永不收敛。`runLoop` 里内置了三层可配置护栏：

| 护栏 | 默认阈值 | 触发条件与停止码 |
| :--- | :--- | :--- |
| **同参重复拦截**（`repeatLimit`） | 连续 `3` 次 | 连续提出相同工具名与规范化参数签名（`A → A → A`）→ 工具未执行前直接拦截，返回 `repeat` |
| **无新证据停滞拦截**（`stallLimit`） | 连续 `3` 次 | 连续多步工具执行没有产出新证据（如 `A → B → A → B → A`）→ 返回 `stalled` |
| **硬步数预算**（`maxSteps`） | `12` 步 | 即使每步都有新证据，达到总决策上限强制止损，返回 `budget` |

### 真实踩坑：为什么连续有效编辑会误触发 `stalled`？

早期版本遇到过一个极隐蔽的误报：Agent 连续三次有效编辑同一个文件（分别改成 `a + b`、`Number(a) + b`、`Number(a) + Number(b)`），每次改完跑一次 `check_js` 校验。由于 `edit_file` 返回的成功回执文本每次都是同一句 `"已更新 example/sum.js"`，旧版停滞检测看到三次一模一样的回执文字，误判成了“无新证据空转”，直接提前掐断了正常任务。

看看 `src/core/runtime.ts` 里短短 15 行的真实修复：

```ts title="src/core/runtime.ts · progress() 基于文件内容 SHA-256 的停滞检测"
export function progress(turns: Turn[]) {
  const seen = new Set<string>()
  let count = 0
  for (const { call, result } of turns) {
    // 同样返回 true 的回归测试，不同表达式代表不同验证证据
    const check = call.name === 'check_js' && result.status === 'ok'
      ? [call.args.path, String(call.args.expression).trim()] : null
    // 编辑成功回执文字恒定，改用写入后文件内容的 SHA-256（editDigest）作为证据键
    const evidence = call.name === 'edit_file' && result.status === 'ok' && result.editDigest
      ? JSON.stringify(['edit_file', call.args.path, result.editDigest])
      : JSON.stringify([check, result.status, result.text.trim().replaceAll('\r\n', '\n')])
    count = seen.has(evidence) ? count + 1 : 0
    seen.add(evidence)
  }
  return { count, distinct: seen.size }
}
```

加上 `editDigest`（写入后文件内容的 SHA-256，并在组装发给大模型的上下文前剥离该内部字段）之后：
- 三次改出**不同内容**会产生三个不同哈希，顺利推进；
- 把同一文件来回改回旧内容（`A → B → A → B → A`）命中已有哈希，依然在第 5 步被精准拦停为 `stalled`。

*(切记：绝不能把 `step`、时间戳或随机数放进证据键，否则停滞检测会形同虚设。)*

---

看懂了 `runLoop` 如何在单轮任务里稳健推进、安全停等并跨机接力，下一个核心模块就是**状态与存储**：PG 里那几张表到底各自存了什么真实字段？OSS 里的 `.json.gz` 解压开长什么样？多个 Run 又如何像 Git 分支一样拼成可无损 Undo 的多轮 Session？我们下一篇直接拆开数据层看。

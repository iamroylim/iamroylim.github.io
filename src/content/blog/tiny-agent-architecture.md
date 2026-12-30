---
title: 01｜从 POST /runs 到修好 sum.js，跟着 5 个文件读懂 Agent 的执行顺序
description: 一次修复请求怎样去重，两个 Worker 怎样认领任务，审批后又怎样从第 4 步继续？沿 tiny-agent 的 TypeScript 和 SQL，逐项核对数据库、检查点和最终回答。
pubDate: 2026-12-30T01:09:00+08:00
category: Agent
tags: [tiny-agent, AI Agent, 宏观架构, 源码导读]
coverTheme: agent
featured: true
series: industrial-agent
seriesOrder: 1
seriesStage: 卷一 · 宏观全景
---

`sum(2, 3)` 算出了 `-1`。打开练习里的 `sum.js`，原因很直接。

```js title="练习的初始文件 · src/llm/model.ts:440–441"
function sum(a, b) { return a - b }
```

浏览器发出下面的请求，想把减法改成加法。先猜一下，服务端会在什么时候返回 HTTP 响应？

```http title="最小练习请求 · 不关联会话"
POST /runs HTTP/1.1
Host: 127.0.0.1:4317
Idempotency-Key: fix-sum-001
Content-Type: application/json

{"task":"修复 sum.js","workspaceMode":"demo"}
```

任务写入数据库后，接口就可以返回 `201` 和 `{"id":"…"}`。此时，工具可能还没开始读文件。**接收请求、执行任务、读取结果是三个可以分开完成的动作。** 后文用 `R` 代指服务器返回的真实 UUID，`R/4` 表示该任务第 4 步提出的工具调用。

## 一、先看一次完整运行

本文跟踪 [tiny-agent 的固定版本 `cfd04bc`](https://github.com/iamroylim/tiny-agent/tree/cfd04bc0cc1f4be0e529c23249027e76d45e0421)，使用默认配置、连续运行和新建的练习工作区。`demo` 模式使用仓库自带的 `mockModel`，它按照工具返回值选择下一步，不需要模型密钥。先按实际发生的顺序读这张表。

| 阶段 | 先打开这个文件 | 这时能观察到什么 |
| :--- | :--- | :--- |
| 启动 | [`src/entrypoints/start.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/entrypoints/start.ts#L7-L23) | 本地同时启动 HTTP 服务和后台执行任务的 Worker |
| 提交 | [`src/api/server.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/api/server.ts#L205-L220) | API 校验请求，等待数据库提交，通知 Worker 后返回 ID |
| 认领 | [`src/infra/db.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/db.ts#L183-L202) | `queued → running`，执行权的版本号从 0 变为 1 |
| 加载 | [`src/worker/worker.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/worker/worker.ts#L139-L165) | 准备文件和循环状态，后续认领可恢复上次保存的内容 |
| 执行 | [`src/core/runtime.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/runtime.ts#L178-L288) | 询问模型、执行工具、记录结果。编辑前暂停，批准后继续 |

最后还会回到 Worker。它复核结果，再通过 `db.ts` 中的 `finishLease` 写入答案。浏览器既可以查询 `GET /runs/R`，也可以订阅 `GET /runs/R/events` 接收进度。

![浏览器、API Server、Worker 和三种存储之间的数据流](/images/tiny-agent-architecture.svg)

## 二、顺着这 5 个文件读代码

下文代码块标题标出了原文件和行号，`// ...` 表示中间省略的源码。完整上下文可从上表的链接查看。

### 1. 启动时，谁负责接收 HTTP 请求？

执行 `TINY_MODEL=mock npm run dev`。`package.json` 把 `dev` 作为参数传给 `start.ts`，所以 `process.argv[2]` 的值是 `'dev'`。

```ts title="src/entrypoints/start.ts:7-14,22-23 · 源码节选"
const role = process.argv[2]
if (!['dev', 'api', 'worker'].includes(role)) throw new Error('Choose dev, api or worker.')
const isDev = role === 'dev'
const storage = isDev
  ? await connectLocalStorage(process.env.TINY_DEV_DIR || join(homedir(), '.local', 'state', 'tiny-agent', 'dev'), process.env.TINY_DEV_REDIS)
  : await connectCloudStorage()
const model = process.env.TINY_MODEL || (isDev ? 'qwen3:4b-instruct' : 'mock')
const apiServer = role !== 'worker' ? createApiServer(storage, model) : undefined
// ...
const stopWorker = role === 'api' ? undefined
  : startWorker(storage, isDev ? 'dev' : hostname() + '-' + process.pid, 15000, { concurrency })
```

看两处调用。`createApiServer(storage, model)` 拿到数据库、对象存储和通知服务，`startWorker(storage, …)` 拿到同一组对象。两个函数可以独立工作，API 不必拿到某一台 Worker 的地址。

[`bootstrap.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/bootstrap.ts#L14-L92) 把这组依赖命名为 `StorageClients`。可以按运行方式对照着看。

| 启动方式 | 进程分工 | 数据放在哪里 |
| :--- | :--- | :--- |
| `npm run dev` | 一个进程内同时运行 API 和 Worker | PGlite 在本机提供 PostgreSQL 能力，文件保存在本地目录，默认不启动 Redis |
| `npm run api` 与 `npm run worker` | 分开启动两个角色 | 共用 PostgreSQL 和 S3 或 OSS，Redis 可选 |
| `npm run docker` | 通过项目的容器脚本启动 | 具体服务由 [部署脚本](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/scripts/compose.ts) 配置 |

`dev` 默认模型是 `qwen3:4b-instruct`。加上 `TINY_MODEL=mock` 可以明确使用固定脚本。即便连接了生成模型，显式选择 `demo` 的请求仍使用 mock。

### 2. 提交时，请求重试会不会生成两个 ID？

```ts title="src/api/server.ts:205-208,212-220 · 源码节选"
if (post && path === '/runs') {
  const key = z.string().trim().min(1).max(100).parse(req.headers['idempotency-key'])
  const parsed = runInputSchema.safeParse(await readJsonBody(req, 14 * 1024 * 1024))
  if (!parsed.success) return json(400, {
// ...
  })
  const input = parsed.data
  const workspaceMode = input.workspaceMode ?? (model === 'mock' ? 'demo' : 'project')
  if (workspaceMode === 'project' && model === 'mock') return json(503, { error: '尚未接入生成模型，无法开始项目对话。' })
  const id = await submitRun(db, key, input.task, workspaceMode === 'project' ? model : 'mock', input.session,
    input.permission, input.runtimeRevision, input.debug, { workspaceMode, files: input.files })
  eventBus.publishSignal(id, 'submit')
  return json(201, { id })
}
```

先读第 206 行。Node 把请求头名称转成小写，代码通过 `req.headers['idempotency-key']` 取值。Zod 的 `.parse()` 会按照规则检查输入，这里要求字符串去掉首尾空白后仍有 1 到 100 个字符。不合格就抛错，外层捕获后返回 400。下一行 `.safeParse()` 把成功与否放进返回对象，代码可以检查 `parsed.success` 并给出更具体的提示。

**一次用户操作只生成一个幂等键。** 假设数据库已经提交，响应却在网络中丢失。客户端带原键重试同一请求，应该得到原来的 ID。主动再做一次修复则应当生成新键。

[`submitRun`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/db.ts#L92-L180) 分两次处理这个问题。

1. 先按 `idempotency_key` 查找已有记录。找到时，`verifyDuplicateSubmission` 会比较任务文本、模型、文件摘要、权限、会话版本等字段。相同就返回原 ID，冲突则返回 409。
2. 两个请求也可能同时查不到记录。此时由 [表上的唯一约束](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/schema.sql#L2-L20) 和插入语句处理并发。

```ts title="src/infra/db.ts:149,157-158,168-169,176-179 · 源码节选"
const { rows } = await tx.query(`INSERT INTO runs(id,idempotency_key,task,model,shared_note,frozen_inputs,session_id,parent_run_id,base_revision,pause_after_tool)
// ...
  ON CONFLICT(idempotency_key) DO NOTHING RETURNING id,frozen_inputs`, [
  randomUUID(), idempotencyKey, task, model,
// ...
])
if (rows.length) {
// ...
  await appendRunEvent(tx, rows[0].id, 'queued', '已接收任务')
  return rows[0].id as string
}
return verifyDuplicateSubmission((await tx.query<RunRow>(lookupSql, [idempotencyKey])).rows[0])
```

`ON CONFLICT(idempotency_key) DO NOTHING` 表示遇到相同键，跳过这次插入。`RETURNING id,frozen_inputs` 只返回本次实际插入的行。所以只有插入成功的一方会写入 `queued` 事件。另一方拿到空数组，走第 179 行再查询、再核对。

`frozen_inputs` 保存本轮开始时选定的配置、资料和工作区起点。例如新练习的 `base.initialFiles` 取自 `sampleFiles`。这样即使等待审批期间有人改变默认设置，恢复时仍能知道这次任务原来采用什么配置。

<details>
<summary>数据库启动后有 18 张应用表，这里先读哪几张？</summary>

[`schema.sql`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/schema.sql) 定义了 15 张表。[知识库初始化](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/domains/memory/knowledge.ts#L32-L49) 还会创建 `project_prompts`、`knowledge_docs`，并调用[长期记忆初始化](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/domains/memory/long-memory.ts#L34-L41) 创建 `memory_evidence`。

跟踪一条练习任务先看 `runs` 的当前状态，再按任务 ID 查询 `run_leases` 的认领历史、`model_calls` 的决策步和 `run_events` 的事件。要核对上传过的对象，再看 `stored_objects`。一条任务可以对应多个对象，当前恢复路径以 `runs.checkpoint_path` 为准。

</details>

### 3. 两个 Worker 同时查库，哪一个能执行？

Worker 启动时会先查一次。以后收到通知会查，默认也会隔约 1 到 1.5 秒再查。三种触发方式最终都调用同一个 `claimNextRun`。

```ts title="src/infra/db.ts:183-193 · 源码节选"
export function claimNextRun(db: Pool, workerName: string, leaseMs: number) {
  return transaction(db, async tx => {
    const run = (await tx.query<LeasedRun>(`UPDATE runs SET status='running', lease_version=lease_version+1,
      lease_expires_at=clock_timestamp()+$1*interval '1 millisecond'
      WHERE id=(SELECT id FROM runs WHERE status='queued'
        OR (status='running' AND lease_expires_at <= clock_timestamp())
        ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`, [leaseMs])).rows[0]
    if (!run) return
    await tx.query("UPDATE run_leases SET outcome='expired',ended_at=now() WHERE run_id=$1 AND outcome='running'", [run.id])
    await tx.query('INSERT INTO run_leases(run_id,lease_version,worker) VALUES ($1,$2,$3)', [run.id, run.lease_version, workerName])
    await appendRunEvent(tx, run.id, 'claim', workerName + ' · lease v' + run.lease_version)
```

从最里面的 `SELECT` 开始读这条 SQL。假设只有任务 R 待处理，Worker A 和 B 同时查询。

| SQL 片段 | 在这个例子里发生的事 |
| :--- | :--- |
| `status='queued' OR …` | 可以选择排队中的 R，也允许接管已经过期的运行中任务 |
| `ORDER BY created_at` | 优先查看更早提交的候选任务 |
| `FOR UPDATE SKIP LOCKED` | A 先锁住 R 后，B 会跳过这行，继续查看其他行 |
| `LIMIT 1` | 一次最多选一条。B 没有其他候选时返回空结果 |
| `lease_version=lease_version+1` | A 取得第 1 版执行权，称为租约 |
| `clock_timestamp()+$1*interval '1 millisecond'` | 取数据库执行到此处的当前时间，加上传入的毫秒数。默认 `$1 = 15000` |
| `RETURNING *` | 把更新后的整行交给 A，因此 A 拿到的版本已经是 1 |

这里的事务把几条数据库操作合在一起，全部成功才提交，出现异常就回滚。**行锁在事务结束时释放。模型请求和工具执行期间不会一直锁着这行。** Worker 通过 [定时续租](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/worker/worker.ts#L609-L615) 维持执行权，默认每 5 秒尝试一次。

如果 A 停顿超过有效期，B 可以重新认领，版本变成 2。A 后来恢复时还可能继续运行。怎样阻止它覆盖 B 的结果？要看保存检查点的代码。

### 4. Worker 如何把内存状态和文件一起保存？

```ts title="src/worker/worker.ts:142-148,154-155 · 源码节选"
const checkpoint: Checkpoint = run.checkpoint_path
  ? await readCheckpoint(objectStore, run.checkpoint_path, workSignal, objectTimeoutMs)
  : {
      loopState: { ...createLoopState(run.task, run.model, run.shared_note), id: run.id },
      files: initialFiles ? { ...initialFiles } : await readSessionFiles(objectStore, run.frozen_inputs.base, workSignal, objectTimeoutMs),
    }
if (!checkpoint.files) throw new Error('Missing workspace files in checkpoint.')
// ...
const { loopState } = checkpoint
if (loopState.id !== run.id || loopState.stepsUsed !== run.steps_used) throw new Error('Invalid checkpoint')
```

`checkpoint_path` 为空时，Worker 新建 `LoopState`，再读取本轮的起始文件。已有路径时，`readCheckpoint` 取回压缩文件、解压、解析 JSON，随后核对 ID 和步数。两种情况最后得到的结构相同。

```ts title="src/infra/checkpoints.ts:12 · 源码节选"
export type Checkpoint = { loopState: LoopState, files: ProjectFiles }
```

这里有个 JavaScript 细节。循环里只写了 `await commitCheckpoint(loopState)`，保存函数从哪里拿到 `files`？

```ts title="src/worker/worker.ts:406-414 · 源码节选"
const hooks: LoopHooks = {
  askModel,
  executeTool,
  captureDebugFrame: (breakpoint, locals) => capture(breakpoint, { ...locals, explicitSkill }),
  async commitCheckpoint() {
    loopState.budgetUsage = budget.snapshot()
    if (loopState.toolHistory.length === completedTools) {
      return commitCheckpoint(db, objectStore, run, checkpoint, undefined, workSignal, objectTimeoutMs, measureElapsed)
    }
```

这是**闭包**。定义在 `executeRun` 内的函数可以读取外层的 `checkpoint`、`run`、`db` 等变量。第 410 行的方法即使没有声明参数，也能把包含当前文件的整个 `checkpoint` 交给第 413 行的存储函数。工具历史增长时，后面的分支还会在同一事务里记录工具结果。

打开 [`src/infra/checkpoints.ts:92–144`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/checkpoints.ts#L92-L144)，看清一次保存的顺序。

1. 生成新路径 `checkpoints/<runId>/<leaseVersion>/<uuid>.json.gz`，在 `stored_objects` 登记。
2. 将整个对象转成 JSON、压缩，再上传到新路径。这时 `runs.checkpoint_path` 仍指向上一份可恢复的文件。
3. 上传完成后进入 `withLease`。核验成功才更新 `checkpoint_path`、`steps_used` 和已用时间。步数增加时还要插入一条 `model_calls` 记录。

```ts title="src/infra/db.ts:205-212 · 源码节选"
export async function withLease<T>(db: Pool, run: LeasedRun, work: (tx: PoolClient) => Promise<T>) {
  return transaction(db, async tx => {
    const locked = await tx.query(`SELECT 1 FROM runs WHERE id=$1 AND lease_version=$2
      AND status='running' AND lease_expires_at>clock_timestamp() FOR UPDATE`, [run.id, run.lease_version])
    if (!locked.rowCount) throw new LeaseLostError()
    return work(tx)
  })
}
```

第 207–209 行要求任务 ID、版本、运行状态和有效期全部符合条件。A 拿着版本 1，数据库已是版本 2，查询就返回 0 行，抛出 `LeaseLostError`。**上传成功和成为当前检查点是两个独立结果。** A 可能留下一份尚未清理的对象，但不会改掉 B 的路径。

<details>
<summary>为什么每次都要换路径？模型输入也能用来恢复吗？</summary>

如果每次覆盖同一个文件，即使事后数据库拒绝更新，旧 Worker 也已经破坏了新内容。项目为每次写入生成新 UUID，在[本地目录及 S3](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/object-store.ts#L27-L61) 分别使用 `flag: 'wx'` 和 `IfNoneMatch: '*'` 防止覆盖。

模型输入用于检查某一步实际发送的消息。`saveModelInput` 把超过 32 KiB 的原始 JSON 另存为 `model-inputs/<runId>/<leaseVersion>/<uuid>.json.gz`。它保存 `messages` 和 `tools`，不能代替含有循环状态和文件的检查点。

</details>

### 5. 模型到底做了几次决定？

先看 [`mockModel` 选择的固定工具序列](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/llm/model.ts#L440-L483)。在默认配置下，连续运行并批准本次编辑，会得到下面的结果。

| 决策步 | 模型返回 | 这一步处理完，`toolHistory.length` 是多少 |
| ---: | :--- | :--- |
| 1 | `load_skill` 读取 `fix-js` | 1 |
| 2 | `read_file` 读取 `sum.js` | 2 |
| 3 | `check_js` 求值 `sum(2, 3)`，结果为 `-1` | 3 |
| 4 | `edit_file` 提议把 `a - b` 替换为 `a + b` | 等审批时是 3，批准执行后是 4 |
| 5 | `check_js` 同时检查两个算例 | 5 |
| 6 | 返回 `Verified both cases.` | 5 |

第 6 步直接给出回答，因此只有 5 条工具记录。再看 [`runAgentLoop`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/core/runtime.ts#L178-L288)，循环只需要调用 Worker 提供的几个函数。`askModel` 询问模型，`executeTool` 处理工具，`commitCheckpoint` 保存进度，`recordTrace` 和 `captureDebugFrame` 记录执行细节。

## 三、第 4 步等审批时，数据究竟在哪里？

把程序停在 `waiting`，分别读取数据库和检查点。下面只保留相关字段，用 `R` 和省略号缩短随机 ID。

```json title="数据库 · runs 中的一行"
{
  "status": "waiting",
  "lease_version": 1,
  "lease_expires_at": null,
  "steps_used": 4,
  "checkpoint_path": "checkpoints/R/1/….json.gz",
  "approval_request": {
    "id": "R/4",
    "tool": "edit_file",
    "path": "sum.js",
    "before": "function sum(a, b) { return a - b }\n",
    "after": "function sum(a, b) { return a + b }\n"
  },
  "approval_allowed": null
}
```

```json title="同一路径下的检查点 · 解压后的内容节选，省略已完成的三条历史"
{
  "loopState": {
    "id": "R",
    "stepsUsed": 4,
    "pendingToolCall": {
      "id": "R/4",
      "call": {
        "name": "edit_file",
        "args": { "path": "sum.js", "before": "a - b", "after": "a + b" }
      }
    }
  },
  "files": { "sum.js": "function sum(a, b) { return a - b }\n" }
}
```

比较两段 `before` 和 `after`。模型只提出替换片段，Worker 的 [`proposeChange`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/domains/project/files.ts#L94-L155) 按原文件算出整份改动供人审批。检查点里的 `files` 仍是减法。批准后，API 记录决定并重新排队，下一次认领才让 `lease_version` 从 1 增加到 2。

## 四、读到 done，怎样确认文件真的修好了？

第 5 步会检查 `sum(2, 3) === 5 && sum(-2, 2) === 0`。主循环给出答案后，Worker 发现练习中有成功的编辑，还会用 [`verifySumSolution`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/domains/demo/verify-sum.ts) 在独立的只读循环里分别检查两次。复核有自己的步数，不会把主循环的 6 改成 9。

再看 [`finishLease`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/infra/db.ts#L238-L262) 写入的结果。`GET /runs/R` 会将部分数据库字段从下划线形式转成 JavaScript 常用的驼峰形式。例如 `lease_version` 对应 `leaseVersion`。

| 返回字段 | 本例的值 | 说明 |
| :--- | :--- | :--- |
| `status` | `done` | 主循环给出了最终回答 |
| `verification.status` | `passed` | 独立复核通过 |
| `published` | `false` | 开头的请求没有关联会话，无需更新会话当前版本 |
| `files["sum.js"]` | 包含 `return a + b` | 读取本轮检查点里的实际文件 |

这三个状态需要分开看。比如拒绝编辑后，模型仍能给出解释并正常结束，`status` 也是 `done`。此时文件保持原样，也没有成功编辑需要复核。

## 五、本地复现这次请求

准备 Node.js 24 或更高版本，第一次安装依赖需要联网。

```bash title="终端一 · 使用本地数据库和 mock"
git clone https://github.com/iamroylim/tiny-agent
cd tiny-agent
git checkout cfd04bc
npm ci --ignore-scripts
TINY_MODEL=mock npm run dev
```

打开 `http://127.0.0.1:4317/#demo`，选择「连续运行」，点击「运行练习」。在浏览器开发者工具的网络面板里查看 `POST /runs` 和后续的详情请求。页面会带上会话信息，如需复现本文开头无会话的请求，可在另一个终端执行以下命令。

```bash title="终端二 · 相同的键和请求体可以重试"
curl -sS http://127.0.0.1:4317/runs \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: fix-sum-001' \
  -d '{"task":"修复 sum.js","workspaceMode":"demo"}'
```

把返回的 UUID 代入 `GET /runs/R`，依次核对 `waiting`、`stepsUsed = 4` 和 `pendingToolCall.id`。第 03 篇给出直接通过 HTTP 批准与拒绝的方法。

下一篇先处理这个过程中容易忽略的另一个问题。浏览器断开连接后，如何从上一次已收到的进度继续？[第 02 篇 · Redis 通知与 SSE 断线恢复](/posts/agent-realtime-sse-and-redis-bellringer/) 将分别跟踪任务通知和文字预览。

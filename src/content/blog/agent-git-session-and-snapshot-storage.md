---
title: 04｜状态与存储：像 Git 一样管理多轮会话、不可变快照与无损撤销
description: 「从零搭建工业级 Agent Runtime」第 04 篇：把 PG 核心表行与 OSS 解压后的 .json.gz 真实数据结构全摊开——看清协议无关快照、Claim Check 32 KiB 分级归档、不可变上传 + 孤儿 GC，以及如何用 Git 父链实现非破坏性 Undo。
pubDate: 2026-12-30T01:06:00+08:00
category: Agent
tags: [tiny-agent, PostgreSQL, OSS, 状态建模, Git]
coverTheme: git-session
series: industrial-agent
seriesOrder: 4
seriesStage: 卷二 · 状态与存储
---

做单轮问答时，存一下 `prompt` 和 `response` 就够了。但一旦 Agent 要支持**多轮连续改代码、随时中途崩溃恢复、跨模型降级重试，还要支持用户一键 Undo 撤销上一轮改动**，数据建模就会立刻变成核心难点。

在 [tiny-agent](https://github.com/iamroylim/tiny-agent) 里，我们没有把所有消息、工具日志和代码文件全塞进几张巨型关系表，而是设计了一套类似 **Git 分支 + 不可变快照** 的 PG × OSS 混合存储模型。这篇直接拿出真实的表行、真实的 OSS 文件结构与核心代码，把存储层彻底拆透。

![PostgreSQL 与 OSS 协同实现 Git 式多轮会话、不可变快照与无损 Undo](/images/series/04-pg-oss-git-session.svg)

## 一、真实数据拆解：PG 里到底存了什么？OSS 里到底存了什么？

先别谈抽象原则，直接看同一个修 Bug 会话跑完两轮后，PostgreSQL 与 OSS 里**真实躺着的数据**。

### 1. PostgreSQL：只存“小体积、强一致、要索引”的四张核心表

| 表名 | 这一行代表什么 | 真实示例行关键字段 |
| :--- | :--- | :--- |
| **`tiny_sessions`** | Git 分支头 | `id='sess-1'`, `head_run_id='run-2'`, `revision=2`, `project_files={"example/sum.js":"...v0基线"}` |
| **`tiny_runs`** | 单个 Commit | `id='run-2'`, `parent_run_id='run-1'`, `status='done'`, `epoch=1`, `steps=3`, `snapshot='state/run-2/1/7c3d.json.gz'` |
| **`tiny_dispatches`** | 每步模型账本 | `run_id='run-2'`, `step=2`, `input_tokens=1420`, `output_tokens=186`, `context_payload=<gzip>` 或 `context_key='state/.../context-a1.json.gz'` |
| **`tiny_objects`** | OSS 对象登记簿 | `key='state/run-2/1/7c3d.json.gz'`, `run_id='run-2'`, `epoch=1`, `created_at='2026-12-30T01:02:11Z'` |

此外还有审计与控制辅助表：`tiny_events`（递增 `seq` 持久事件流，支撑 SSE 断点续传）与 `tiny_attempts`（记录每次认领 `epoch` 的 Worker 与绑定沙箱）。

### 2. S3 / OSS：解压一份真实的 `.json.gz` 检查点长什么样？

很多人第一反应以为 OSS 快照存的是发给 OpenAI 的 `messages` 数组——**其实不是**。把 `state/8b3c1f20-.../2/7c3d9b4e.json.gz` 解压打开，它是一份**协议无关的完整运行态世界观**：

```json title="OSS 真实检查点 · state/8b3c1f20-.../2/7c3d9b4e.json.gz（解压后，gzip 压缩前 ~42 KB → 压缩后 ~12 KB）"
{
  "run": {
    "id": "8b3c1f20-4d1e-4a7b-9c2a-91f0a6d4c3e2",
    "task": "修复 example/sum.js 里的求和 Bug 并验证",
    "model": "route:code",
    "steps": 4,
    "turns": [
      {
        "id": "8b3c1f20-.../1",
        "call": { "name": "read_file", "args": { "path": "example/sum.js" } },
        "result": { "status": "ok", "text": "export const sum = (a, b) => a - b\n" }
      }
    ],
    "pending": {
      "id": "8b3c1f20-.../4",
      "call": { "name": "edit_file", "args": { "path": "example/sum.js", "before": "a - b", "after": "a + b" } }
    },
    "compaction": { "coveredTurns": 0, "summary": "" }
  },
  "files": {
    "example/sum.js": "export const sum = (a, b) => a - b\n",
    "README.md": "# Demo project\n"
  }
}
```

为什么要刻意存成协议无关的 `turns[]` + `files`，而不是直接存 `messages[]`？

1. **隔离供应商协议差异**：Ollama、OpenAI、Anthropic 的 `tool_calls` 结构和角色字段各不相同；存原始 `turns[]`，切模型或路由降级时可以重新按目标协议编译。
2. **支撑跨窗口重算**：主模型 128K 返回 `503` 切到 8K 备用模型时，上下文引擎需要从完整原始 `turns[]` 重新裁剪和生成摘要（下一篇和第 06 篇会展开）。

## 二、先登记、再上传、最后短事务切指针：`publish()` 源码拆解

把大快照放进 OSS 后，最棘手的工程问题就是分布式双写：**万一 OSS 传成功了但进程崩了怎么办？万一传 OSS 时慢了 5 秒、租约刚好过期被别人接管了怎么办？**

看看 `src/infra/objects.ts` 里短短 20 行的 `publish()`，每一行都在精准堵漏：

```ts title="src/infra/objects.ts · publish() 先登记、防覆盖上传、短事务核租约切指针"
export async function publish(db: Pool, objects: Objects, job: Job, value: Snapshot) {
  // 1. 上传前先查本地租约余量（默认至少留 3000ms），避免明知快过期还白传对象
  if (job.leaseDeadline !== undefined && job.leaseDeadline - Date.now() < (job.leaseGuardMs ?? 3000)) {
    throw new LostLease()
  }
  // 2. 生成不可变随机键，先在 PG tiny_objects 登记（哪怕上传后崩溃也能被 1 小时 GC 回收）
  const key = `state/${job.id}/${job.epoch}/${randomUUID()}.json.gz`
  await db.query('INSERT INTO tiny_objects(key, run_id, epoch) VALUES ($1, $2, $3)', [key, job.id, job.epoch])

  // 3. 在数据库事务外执行重 I/O，S3 用 IfNoneMatch:'*' / OSS 用 x-oss-forbid-overwrite 防覆盖
  await objects.put(key, gzipSync(Buffer.from(JSON.stringify(value))))

  // 4. 2ms 短事务核验 (id, epoch, running, lease_until > now)，原子切换指针并登记步骤预算
  await owned(db, job, async tx => {
    await tx.query('UPDATE tiny_runs SET snapshot = $2, steps = $3 WHERE id = $1', [job.id, key, value.run.steps])
    if (value.run.steps > job.steps) {
      await tx.query('INSERT INTO tiny_dispatches(run_id, step) VALUES ($1, $2)', [job.id, value.run.steps])
    }
  })
}
```

这套写法同时回答了两个高频追问：
- **为什么不把 `turns` 和 `files` 拆表存 PG？** 一来避免 PG MVCC 对大 JSONB 字段的反复整行重写放大；二来整帧状态打包成不可变对象后，**切状态只需在 PG 更新一个 50 字节的字符串指针**，天然原子，绝不会出现“多张表只更新一半”的脏态。
- **每步传 1–3 次快照，OSS 会爆吗、会慢吗？** 1 小时后后台孤儿 GC 会扫描 `tiny_objects`，把不再被 `tiny_runs.snapshot` 或 `tiny_dispatches.context_key` 引用的过期中间快照全删掉——**一次 Run 最终只保留最新那 1 份**；并且每轮快照只存本轮自己的 `turns`，绝不滚雪球复制前几轮的历史。实测 10–50 KB 的 `.json.gz` 内网读写只需 **5–20 ms**，相比 3,000–10,000 ms 的模型推理耗时占比不到 **0.5%**。

### Claim Check 模式：`> 32 KiB` 大上下文报文的分级归档

为了在调试面板里完整复现“每一步到底给模型发了什么原始 JSON”，`recordContext()` 采用经典的 **Claim Check（寄存票）** 模式：
- 压缩前 `≤ 32 KiB` → 直接 gzip 塞进 `tiny_dispatches.context_payload`（省一次对象存储网络往返）；
- 压缩前 `> 32 KiB` → 卸载到 OSS `state/<runId>/<epoch>/context-<uuid>.json.gz`，PG 只留 `context_key`；
- **观测不阻断主流程**：即便这次大报文上传 OSS 失败，也只写一条 `observation_missing` 事件，绝不阻断任务推进或改变审批状态。

## 三、多个 `Run` 怎么拼成一个连续的 `Session`？

理解多轮会话，直接类比 **Git 分支与 Commit 链表**就能一秒记住：

- **`tiny_sessions`（= Git 分支头）**：存当前最新指针 `head_run_id`、乐观锁版本号 `revision`，以及建会话时导入的“出厂初始代码” **`project_files`（v0 基线，终身只读永不修改）**；
- **`tiny_runs`（= Git Commit）**：每一轮用户提问都是一条独立记录，通过 **`parent_run_id`** 指向上一轮。

当你发第 2 轮追问（`run-2`）时，全链路严丝合缝走 3 步：

1. **入队冻结上下文**：前端提交时带上 `(session.id, session.revision)`；Control 校验版本号后插入 `run-2`（`parent_run_id = 'run-1'`），并在这一刻把当前生效的步数上限、允许工具、Prompt 版本与检索结果拍快照冻结，防止运行中途全局配置变化导致同一轮前后分裂。
2. **Worker 从两处无缝续接**：
   - **历史聊天气泡（纯查 PG，不读老 OSS）**：用 PostgreSQL `WITH RECURSIVE` 顺着 `parent_run_id` 往回爬，把已完成轮次的 `(task, answer)` 拼成历史对话；
   - **最新代码工作区（只读上一轮 1 份 OSS）**：若 `head_run_id` 非空，解压上一轮快照里的 `files`；若为首轮或全部撤回原点，直接回退读取 PG 的 `project_files`（v0）。
3. **成功才推进 `HEAD`**：执行中途失败或取消绝不污染主线；只有最终完成，Worker 才在 `release()` 里用乐观锁原子推进分支头：

```sql title="src/infra/db.ts · release() 乐观锁原子推进 Session HEAD"
UPDATE tiny_sessions
   SET head_run_id = $2,
       revision = revision + 1
 WHERE id = $1
   AND revision = $3
   AND head_run_id IS NOT DISTINCT FROM $4
   AND EXISTS (
     SELECT 1 FROM tiny_runs
      WHERE id = $2 AND session_id = $1 AND snapshot = $5
   );
```

## 四、为什么用递归父链，而不是简单的 `ORDER BY created_at`？

维护 `parent_run_id` 链表换来了两项极其干净的生产能力：

### 1. 非破坏性 Undo（无损撤销，保留审计旁支）

假设你跑完了 `run-1 → run-2`，觉得第 2 轮改坏了，点击 **Undo**：
- 系统**绝不删除 `run-2` 记录或它的 OSS 快照**，只把 `tiny_sessions.head_run_id` 像 `git reset` 一样拨回 `run-1`、`revision + 1`。
- 接着你发新指令 `run-3`，它的 `parent_run_id` 指向 `run-1`。
- 之后 `WITH RECURSIVE` 查出来的历史链是 **`run-1 → run-3`**——被撤销的 `run-2` 自动退成可审计的旁支，既保留了完整日志和 Trace，又绝不会污染后续大模型的上下文。

*(同样地，每一轮 `tiny_runs` 行都持有自己终态快照的指针，所以之前轮次的终态快照不会被孤儿 GC 误删，随时都能回滚。)*

### 2. 数据库层的单会话并发互斥锁

为了防止用户手抖连点两次发送、导致两个 Worker 同时修改同一份项目代码打架，`schema.sql` 直接在存储层焊死了一条部分唯一索引：

```sql title="src/infra/schema.sql · 单会话同时只允许一个活跃 Run"
CREATE UNIQUE INDEX one_active_run_per_session
  ON tiny_runs (session_id)
  WHERE session_id IS NOT NULL
    AND status IN ('queued', 'running', 'waiting', 'paused');
```

同一个会话下，第二次并发提交会直接撞上唯一索引约束返回 `409 Conflict`，把并发安全彻底交给数据库保证，不依赖脆弱的应用层内存锁。

---

状态已经用 Git 式的清晰结构稳稳存进了 PG 与 OSS。接下来面临最直接影响 Agent 智商、速度与账单的核心问题：**每一轮真正要把这些历史对话、工具回执、项目文档和技能说明塞进大模型窗口时，怎么排布才能吃满 KV Cache？超长了怎么精准裁剪又不破坏工具成对协议？** 下一篇我们专门用一整篇深度拆解**上下文工程**。

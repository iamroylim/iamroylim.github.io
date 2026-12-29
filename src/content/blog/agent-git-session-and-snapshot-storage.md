---
title: 像 Git 一样管理 Agent 多轮会话：PG 父链、OSS 不可变快照与无损撤销
description: 拆解有状态 Agent 的存储与多轮对话建模：OSS 快照里为什么不存 messages 而存协议无关的 turns 与 files，如何避免 PG 写放大与 OSS 膨胀，以及如何用 Git 分支与 HEAD 指针实现单会话防并发和非破坏性 Undo。
pubDate: 2026-12-30T00:15:00+08:00
category: Agent
tags: [AI Agent, PostgreSQL, OSS, 状态建模, tiny-agent]
coverTheme: git-session
---

做单轮问答时，存一下 `prompt` 和 `response` 就够了。但一旦 Agent 要支持**多轮连续改代码、随时中途崩溃恢复、跨模型降级重试，还要支持用户一键 Undo 撤销上一轮改动**，数据建模就会立刻变成核心难点。

在 [tiny-agent](https://github.com/iamroylim/tiny-agent) 里，我们没有把所有消息、工具日志和代码文件全塞进几张巨型关系表，而是用了一套类似 **Git 分支 + 不可变快照** 的混合存储模型。下面把最容易混淆的 5 个问题一次拆清。

## 一、OSS 快照里到底存了什么？为什么不直接存 `messages`？

很多人第一反应是：“快照不就是把发给 OpenAI 的 `messages` 数组存成 JSON 吗？”

其实不是。`tiny-agent` 存进 OSS 的 `.json.gz` 快照是一份**协议无关的完整运行态世界观**，核心包含两大块：

- **`run`（运行态元信息与原始步骤）**：包含 `id`、`task`、`model`、`steps`、`turns[]`、`pending?`（待执行/待审批的工具提案）、`compaction?`（已缓存的上下文摘要）、`projectGuidance?`（首轮冻结的引导文档与 Skills）以及终态结果 `end?`。
- **`files`（完整虚拟工作区）**：`Record<相对路径, 完整文件文本>`，相当于一块轻量虚拟硬盘。注意，`read_file` 读出来的日志存在对应步骤的 `turn.result.text` 里，而 `files` 存的是每次 `edit_file` / `write_file` 之后**整个项目的最新全量代码**。

### 为什么不直接存 `messages`？

1. **隔离模型协议差异**：Ollama、OpenAI、Anthropic 等不同提供商的 `tool_calls` 结构和角色字段各不相同；存成协议无关的原始 `turns[]`，切模型或路由降级时可以重新按目标模型格式编译。
2. **适配不同窗口预算**：备用模型的上下文窗口可能比主模型小，保留原始 `turns[]` 才能重新走确定性上下文裁剪引擎。在发给模型前，每个 `turn = { id, call, result }` 会被严格展开成成对的两条消息：`assistant(tool_calls)` + `tool(result)`。

## 二、每步存快照不会把 OSS 写爆、拖慢速度吗？为什么不拆表存 PG？

在 `tiny-agent` 里，为了贯彻“先落库再干活，干完再切指针”（WAL 预写思想），每跑 1 个决策步最多会向 OSS 写 3 份不可变快照：

1. 预扣预算 `steps++` 后写 `#1`（先记账再调 LLM）；
2. 模型返回 `tool_call` 写入 `pending` 后写 `#2`（防止等审批或崩溃丢掉已付费的模型决策）；
3. 工具执行完成写入 `turns`、清空 `pending` 并更新 `files` 后写 `#3`。

这自然会引出两个经典追问：

### 1. 为什么不把 `turns` 和 `files` 拆表存进 PostgreSQL？

先区分清楚：**轻量元数据本来就在 PG 里**——`tiny_runs` 直接存 `status`、`steps`、`epoch`、`approval`、`answer`、`snapshot` 指针，`tiny_dispatches` 存每步的 Token 用量。

不把几百 KB 到数 MB 的 `turns` 和 `files` 也塞进 PG，有三个现实原因：
- **避免 PG MVCC 写放大**：数据库每更新一次大字段都会在磁盘整行重写并产生大量 WAL 日志，跑 20 步就会拖慢队列扫描；
- **原子切换极其简单**：整帧状态打包成一份不可变对象后，**切状态只需在 PG 里更新一个 50 字节的 `snapshot` 字符串指针**，天然原子，绝不会出现“多张表只更新了一半”的半成品状态；
- **观测大报文走 Claim Check（寄存票）模式**：发给大模型的完整输入报文留档（供回看调试）采用分级存储——`≤ 32 KiB` 直接压缩存 PG 省一次网络，`> 32 KiB` 自动卸载到 OSS；且上传失败只记一条提示，**绝不阻断主流程**。

### 2. OSS 会不会无限膨胀、读写变慢？

算一笔实账就很清楚：
- **单次任务只留 1 份**：虽然跑 10 步会产生二十多份中间快照，但 1 小时后后台孤儿 GC 会把不再被 `tiny_runs.snapshot` 引用的旧快照全部清理掉，**一次 Run 最终只保留最新那 1 份**。
- **多轮对话不滚雪球复制历史 `turns`**：第 2 轮 Run 的快照里只存第 2 轮自己这几步的工具记录，不会把第 1 轮的历史 `turns` 再拷贝一遍。
- **耗时占比极低**：工作区限额 `≤ 2 MiB`，gzip 压缩后通常只有 **10~50 KB**，内网读写 OSS 只需 **5~20 ms**；相比一次 3,000~10,000 ms 的大模型推理，占比不到 **0.5%**。

*(演进提示：如果未来要托管几百 MB 的大型代码仓库，只需把全量 `files` 升级成 Git 式内容寻址增量存储——每个文件按 `sha256` 单独存 OSS，改 1 个文件就只传 1 个新对象，快照里只留几 KB 的路径哈希表；同时给 OSS 桶配 Lifecycle 生命周期规则，30 天自动转低频归档即可控住长期成本。)*

## 三、多个 `Run` 怎么拼成一个连续的 `Session`？

理解多轮会话，把它直接类比成 **Git 分支与 Commit 链表** 就能一秒记住：

- **`tiny_sessions`（会话表 = Git 分支）**：只存当前最新指针 `head_run_id`、乐观锁版本号 `revision`，以及建会话时导入的“出厂初始代码” **`project_files`（v0 基线，终身只读永不修改）**。
- **`tiny_runs`（单轮任务表 = Git Commit）**：每一轮提问都是独立一行，通过 **`parent_run_id`** 指向上一轮。

```text
tiny_sessions (sess-1)
  • head_run_id = run-2
  • revision    = 2
  • project_files = { ...v0 出厂初始代码 }

tiny_runs (Commit 链)
  [run-1 (done)]  ◀── parent_run_id ──  [run-2 (done)] ◀── HEAD
   • answer: "已修复"                    • answer: "测试已通过"
   • snapshot: oss://.../run1.gz         • snapshot: oss://.../run2.gz
```

当你发第 2 轮追问（`run-2`）时，全链路严丝合缝走 3 步：

1. **入队冻结上下文**：前端提交时带上 `(session.id, session.revision)`；Control 校验版本后创建 `run-2`（绑定 `parent_run_id = 'run-1'`），并在入队这一刻把当前生效的步数上限、允许工具、Prompt 版本和 RAG 检索结果**拍快照冻结**，防止执行中途全局配置改动导致同一轮行为前后分裂。
2. **Worker 从两处无缝续接记忆与代码**：
   - **聊天气泡记忆（纯查 PG，不读老 OSS）**：用 PostgreSQL 递归查询（`WITH RECURSIVE`）顺着 `parent_run_id` 往回爬，把历史上已完成轮次的 `(task, answer)` 按顺序拼成 `user → assistant` 历史对话；
   - **项目代码工作区（只读上一轮 1 份 OSS）**：如果 `head_run_id` 存在，读取上一轮快照里的 `files`；如果是第 1 轮或全部被撤销回原点（`head_run_id = NULL`），直接回退读取 PG 的 `project_files`（v0）。
3. **成功才推进 `HEAD`**：跑的过程中 `head_run_id` 纹丝不动，中途失败或取消绝不污染主线；只有成功完成，Worker 才用带乐观锁的原子 SQL 推进分支头：

```sql
UPDATE tiny_sessions
SET head_run_id = 'run-2', revision = revision + 1
WHERE id = 'sess-1' AND revision = 1 AND head_run_id = 'run-1';
```

## 四、为什么用递归父链，而不是 `ORDER BY created_at`？

费劲维护 `parent_run_id` 递归链，换来了两个极实用的生产特性：

### 1. 非破坏性 Undo（撤销不删历史、不污染上下文）

假设你跑完了 `run-1 → run-2`，觉得第 2 轮改坏了，点击 **Undo**：
- 系统**绝不删除 `run-2` 及其 OSS 快照**，只把 `tiny_sessions.head_run_id` 像 `git reset` 一样拨回 `run-1`、`revision + 1`。
- 接着你发新指令 `run-3`，它的 `parent_run_id` 指向 `run-1`。
- 此时递归 SQL 查出的历史链是 **`run-1 → run-3`**——被撤销的 `run-2` 自然变成一条可审计的旁支，既保留了完整日志与 Trace，又绝不会混进后续大模型的对话历史里。

```text
                 ┌── [run-2 (已撤销旁支，保留审计)]
[run-1 (done)] ◀─┤
                 └── [run-3 (新主线)] ◀── HEAD
```

这也是为什么之前轮次的 `run-1.snapshot` **不会被孤儿 GC 清理**——每一轮在 `tiny_runs` 里都有独立的行指针引用着自己的终态快照，只有同一轮内部的过期中间步骤快照才会被 1 小时 GC 回收。

### 2. 数据库底层的单会话防并发

为了防止用户手抖连点两次发送、导致两个 Worker 同时改同一套项目代码打架，PG 里直接建了一条部分唯一索引 `one_active_run_per_session`：

- 同一个 `session_id` 下，同时最多只能存在 1 条处于 `queued / running / waiting / paused` 状态的记录；
- 第二次并发提交会被数据库直接拦截返回 `409 Conflict`，把并发控制稳稳锁死在存储层。

回顾整套设计，核心依然非常克制：**Session 只当 Git 分支头，Run 像 Commit 靠父链串起，重状态用不可变 OSS 快照做原子指针切换。**

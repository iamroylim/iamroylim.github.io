---
title: 08｜分层沙箱隔离、防篡改项目校验与大文件演进架构
description: 「从零搭建工业级 Agent Runtime」第 08 篇：精读 tiny-agent@cfd04bc 的 lease-sandbox、tool-process、QuickJS WASM、Seatbelt/Bubblewrap + node --permission、Firecracker 与 verifyProjectState 实现，再基于 ADR 0002/0004 讲清 200MB 多模态资产指针与可休眠 MicroVM 的生产演进边界。
pubDate: 2026-12-30T01:02:00+08:00
category: 工程
tags: [tiny-agent, 沙箱, MicroVM, 多模态, Presigned URL]
coverTheme: multimodal
series: industrial-agent
seriesOrder: 8
seriesStage: 卷三 · 沙箱与演进
---

前面七篇已经把任务调度、快照检查点、上下文预算、模型路由和记忆安全边界全部串了起来。真正执行代码读写、测试和 Shell 命令时，还有三个绕不开的工程问题：
1. **代码与测试应该隔离到什么程度？** 为什么把 Worker 放进 Docker Compose 容器里再直接执行 `npm test` 仍然不安全？
2. **沙箱实例与任务生命周期怎样解耦？** 跨 Worker 恢复审批时，为什么 `sandbox_id` 绝不能混进审批编号，且崩溃遗留的沙箱如何审计？
3. **重型业务演进要不要重写核心运行时？** 当输入从 2 MiB 纯文本代码扩展到 **200MB 视频/高清截图** 或 **500MB 全栈项目** 时，哪些表和组件需要扩展，哪些核心代码可以保持不动？

这篇前半部分精读 [`tiny-agent@cfd04bc`](https://github.com/iamroylim/tiny-agent/tree/cfd04bc0cc1f4be0e529c23249027e76d45e0421) 的 8 个真实沙箱与验证文件；后半部分严格区分**当前已实现代码**与基于 [ADR 0002](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/docs/decisions/0002-sandbox.md) / [ADR 0004](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/docs/decisions/0004-sandbox-lifecycle.md) 的**生产扩展架构**。

![分层沙箱隔离架构与多模态大文件零拷贝资产指针演进图](/images/series/08-multimodal-sandbox-evolution.svg)

## 一、为什么把 Worker 放进 Docker Compose 也不等于沙箱？

很多人部署时把 Worker 跑在 Docker 容器里，便认为在 Worker 进程内直接 `exec('npm test')` 已经足够安全。实际上，Docker Compose 只提供了**应用部署边界**，而不是**不可信代码执行沙箱**：

- **Worker 进程自身持有全部敏感凭据**：`TINY_PG_URL`、`TINY_S3_SECRET`、`TINY_REDIS_URL`、`OPENAI_API_KEY` 都在 Worker 环境变量或挂载密钥里；
- **Worker 与核心基础设施处于同一内网**：Worker 可以直连 PostgreSQL、Redis 和对象存储。只要不可信项目里的测试脚本或依赖代码执行一次读取环境变量或内网探测，所有租户数据和凭据就会暴露。

因此针对执行不可信代码与命令的场景，沙箱设计的第一条硬约束非常明确：**持有数据库/对象存储凭据的 Worker，与执行不可信测试或 Shell 的环境必须拆成不同信任域**——在高风险执行层清空环境变量、限制文件系统读写边界、阻断默认网络出口，且执行完毕立即销毁，结果经 Worker 校验后再落盘。而在 `tiny-agent` 中，不同工具按风险分别落在 L0–L3 四个隔离等级，**并非 L0–L3 每一层都施加了相同的凭据清空与 OS 级网络/文件系统隔离**。

## 二、`tiny-agent` 的 L0–L3 分层隔离实现

不是所有动作都需要百毫秒级的虚拟机冷启动。`tiny-agent@cfd04bc` 按工具风险把执行环境拆成 4 个实际隔离等级：

| 隔离等级 | 真实实现文件 | 真实隔离边界与约束机制 | 典型启动开销 | 适用工具 |
| :--- | :--- | :--- | :--- | :--- |
| **L0 · 进程内执行（无 OS 隔离）** | [`src/worker/worker.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/worker/worker.ts)、[`src/domains/project/files.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/domains/project/files.ts) | 直接运行在 Worker 进程内，仅做路径、编码与体积校验（如 `projectFilesSchema` / `isFilePath`），**无子进程或 OS 隔离**，也不向 `run_leases` 登记 `sandbox_id` | 0 ms | 纯文本回复、知识检索、`load_skill`、`update_plan`、变更提案校验等不执行用户代码的进程内操作 |
| **L1 · 空环境进程 + QuickJS WASM** | [`src/sandbox/tool-process.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/tool-process.ts)、[`src/sandbox/js-check-client.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/js-check-client.ts)、[`src/sandbox/js-check-server.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/js-check-server.ts) | `fork('--tool-process', { env: {}, execArgv: [] })` 清空 Worker `process.env` 凭据并经 v8 IPC 传递 `files: ProjectFiles`，但**单独的 Node 子进程不增加 OS 级网络或文件系统命名空间隔离**；仅在 `check_js` 时再经 MCP stdio 启动独立 QuickJS WASM（8 MiB 堆、256 KiB 栈、200 ms 中断、无 `fs`/联网）隔离求值同步 JS | 几毫秒 | `list_files`、`read_file`、`search_files`、`diff_files`、`edit_file`、`write_file`、`delete_file`、`rename_file`（均在内存中操作 `ProjectFiles`）、`check_js`（QuickJS WASM） |
| **L2 · OS 级沙箱 + Node 权限模型** | [`src/sandbox/project-check.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/project-check.ts)、[`src/sandbox/shell-sandbox.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/shell-sandbox.ts)、[`src/sandbox/bwrap.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/bwrap.ts)、[`src/sandbox/seatbelt.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/seatbelt.ts) | **实施 OS 级文件系统与网络隔离**：`project-check.ts` 强制走 macOS `sandbox-exec`（`seatbelt+node-permission`）或 Linux `bwrap --unshare-all --die-with-parent --new-session --clearenv`（`bwrap+node-permission`），叠加 Node 24 `--permission` 锁定读写路径并禁网，无可用后端直接抛 `ProjectSandboxUnavailableError`；`shell-sandbox.ts` 的 `runShell` 与多文件 `runProjectShell` 同样通过 Seatbelt / Bubblewrap 施加 OS 级隔离 | 十几毫秒 | `run_project_check`（`test` / `typecheck` / `syntax`）及经审批的 `run_shell`（单文件 `runShell` 与多文件 `runProjectShell` 均支持 `seatbelt` / `bwrap`） |
| **L3 · Firecracker MicroVM** | [`src/sandbox/firecracker.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/firecracker.ts)、[`src/sandbox/shell-sandbox.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/shell-sandbox.ts) | 基于 Linux KVM 的硬件虚拟化独立客体内核微型虚拟机；宿主机经受限控制脚本拉起，仅通过 `vsock`（port `5000`）交换有界 JSON 帧（256 KiB 上限），`finally` 强制 `stop` | 百毫秒级 | 显式设置 `TINY_SANDBOX_PROVIDER=firecracker` 时的**单文件 `runShell`**（[`shell-sandbox.ts:32, 70-78`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/shell-sandbox.ts#L31-L81) 中 `runProject: undefined`）；**多文件 `runProjectShell` 当前仅支持 `seatbelt` 与 `bwrap`，尚不支持 Firecracker** |

> **为什么多租户生产环境仍需从 L2 容器/命名空间演进到 L3 Firecracker MicroVM？**
> 普通容器和 Linux namespace 共享同一份宿主机内核，一旦不可信代码触发内核提权漏洞就可能越权访问宿主机或其他租户。Firecracker MicroVM 为每次执行提供独立的硬件虚拟化边界与精简客体内核，同时把启动耗时控制在百毫秒级。

### 逐层看清三处最容易被忽略的工程细节

1. **`tool-process.ts` 的干净 IPC 与 `(runId, leaseVersion, callId)` 幂等去重**：
   `startToolProcess()` 把整个工作区统一序列化为 `files: ProjectFiles`（v8 `serialize` 上限 10 MiB、请求超时 8 秒、并发在途上限 16）。子进程内维护最多 256 条内存回执缓存：遇到更旧的 `leaseVersion` 直接抛 `Stale leaseVersion.`；遇到同一 `callId` 时用 `isDeepStrictEqual(hit.input, input)` 严格比对入参，参数被改过则拒绝复用。
2. **`project-check.ts` 堵住三个“假通过”漏洞**：
   - **空测试文件假通过**：`runProjectCheck()` 在 `kind === 'test'` 时往只读临时目录 `meta` 写入自定义 `reporter.mjs` 并嵌入随机 UUID 标记 `__TINY_TEST_SUMMARY_<uuid>__:`，只在 `exitCode === 0 && realTests > 0 && realPassed > 0 && failed === 0 && cancelled === 0` 时才判 `passed: true`，防止零断言文件仅凭退出码 0 误判为通过；
   - **`tsconfig.json` 越界逃逸**：`resolveProjectCompilerOptions()` 用 TypeScript 自带 JSONC 解析器读取配置，仅放行白名单 `safeCompilerOptionKeys`，显式拒绝 `extends`、`references` 以及指向工作区之外的 `baseUrl` 或 `paths`；
   - **硬容器里的 `bwrap` 兼容**：`src/sandbox/bwrap.ts:13-44` 启动探针会先试挂载 `--proc /proc`，在受限容器屏蔽 procfs 子路径时自动退到不挂 `/proc` 的最小沙箱参数，依然保持 `--unshare-all --clearenv`。
3. **可选宿主机 NAS 缓存边界**：
   在单文件 `runShell()` 路径中，[`src/sandbox/shell-workspace.ts:66-85`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/shell-workspace.ts#L66-L85) 支持通过 `TINY_SANDBOX_NAS_ROOT` 按 `sha256(sessionId) / sha256(source)` 复用缓存，但只有 Worker 宿主机侧读缓存再拷入一次性临时副本，**沙箱进程绝无权直连 NAS 目录**，权威真相始终在对象存储检查点中。

## 三、为什么 `sandbox_id` 必须与 `runId` / `leaseVersion` / `approvalRequest.id` 彻底解耦？

`tiny-agent` 在数据模型里严格区分了 5 个身份字段：

| 身份字段 | 生成与存储位置 | 职责边界 |
| :--- | :--- | :--- |
| **`run_id`** | API Server 入队创建（`runs.id`） | 标识整轮任务与检查点链条，全生命周期不变 |
| **`lease_version`** | PG `claimNextRun()` 每次认领递增（`runs.lease_version`） | 分布式写入栅栏令牌，由 `withLease()` 在每次提交前核验 |
| **`call_id`** | `runAgentLoop()` 生成 `run_id/step` | 标识具体一步工具调用，绑定 `approval_request` 与 `tool-process` 去重 |
| **`sandbox_id`** | Worker 生成随机 UUID，首次文件调用才写入 `run_leases.sandbox_id` | 仅标识这一次租约内按需创建的物理执行进程，带唯一索引防跨租约复用 |
| **`session_id + generation`** | 未来远端长活沙箱扩展设计（ADR 0004） | 仅当跨轮复用远端沙箱池时追踪实例代次，不与单次 Run 的 `lease_version` 混淆 |

看一条跨 Worker 审批任务的真实时间线，就能明白为什么 `sandbox_id` 不能写进审批 ID：

| 步骤 | 执行者与租约 | 沙箱实例（`run_leases.sandbox_id`） | 发生的真实状态变化 |
| :--- | :--- | :--- | :--- |
| 第 1 步 `load_skill` | Worker A（`lease_version = 1`） | **`NULL`**（不创建） | 未触碰工作区文件，`createLeaseSandbox` 不触发绑定也不 fork 进程 |
| 第 2–3 步 `read_file` / `check_js` | Worker A（`lease_version = 1`） | **`uuid-101` 绑定** | 首次 `execute()` 在 `withLease()` 内写入 `sandbox_id` 与 `sandbox_bound_at`，退出事务后 fork `tool-process` |
| 第 4 步提议 `edit_file` | Worker A 退出 | **`uuid-101` 销毁** | 保存 `pendingToolCall`（`call_id = R/4`），先 `sandbox.close()` 写入 `sandbox_closed_at`，再将任务置 `waiting` 并释放租约 |
| 3 小时后用户点击批准 | Worker B（`lease_version = 2`） | **`uuid-104` 新建** | B 核验 `approval_request` 的 `id/tool/path/before/after` 与 `R/4` 完全一致，在全新 `uuid-104` 中基于检查点文件副本执行修改 |
| 第 5–6 步校验与结束 | Worker B 退出 | **`uuid-104` 销毁** | 先关闭 `uuid-104`，执行独立复核，通过后推进会话版本并提交终态 |

而且在 [`src/sandbox/lease-sandbox.ts:24-26`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/sandbox/lease-sandbox.ts#L24-L26) 里，`destroy()` 写回关闭时间时精确限定了三元组条件：

```sql title="src/sandbox/lease-sandbox.ts:25-26 · 迟到的关闭回执只能更新它自己历史绑定的那一行"
UPDATE run_leases SET sandbox_closed_at = clock_timestamp()
 WHERE run_id = $1 AND lease_version = $2 AND sandbox_id = $3 AND sandbox_closed_at IS NULL
```

即便 Worker A 假死失去租约、Worker B 已经接管到 `lease_version = 2` 并启动了 `uuid-104`，A 迟到的清理回执也绝不会误把 B 的沙箱标为已关闭。运维排查异常崩溃遗留的未确认清理沙箱，也只需查一张表：

```sql title="基于 run_leases 与 runs 联表审计崩溃遗留的未关闭沙箱"
SELECT l.run_id, l.lease_version, l.worker, l.sandbox_id, l.sandbox_bound_at
  FROM run_leases l
  JOIN runs r ON r.id = l.run_id
 WHERE l.sandbox_id IS NOT NULL
   AND l.sandbox_closed_at IS NULL
   AND (r.status <> 'running' OR r.lease_version <> l.lease_version);
```

## 四、独立防篡改验证：`verifyProjectState()` 如何拦住删测、弱测与虚假完成？

代码在沙箱里跑完，还不代表改动真的正确。在 `project` 模式下，模型输出最终回答前，[`src/worker/worker.ts:478-514`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/worker/worker.ts#L478-L514) 通过 `beforeFinish` 钩子触发 [`src/domains/project/verify.ts`](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/src/domains/project/verify.ts) 的 `verifyProjectState()`，专门拦截四类常见测试绕过或误判：

1. **绕过模型工具上限全量扫描**：模型调 `run_project_check` 默认有 50/100 文件上限，但 `verifyProjectState()` 调用 `discoverProjectTargets(..., Infinity)` 检查全工作区测试与 TypeScript 文件；
2. **拦截删除基线测试（L88–L93）**：只要初始工作区存在测试文件且候选工作区删除了其中任意一个，直接判定 `baseline_tests` 失败；
3. **拦截改弱基线测试（L94–L126）**：若模型修改了已有基线测试文件，验证器构造 `baselineOverlay`（保留模型改过的源码，把修改过的测试文件恢复为 `initialFiles[path]`），在隔离沙箱里重跑原始基线测试，并单独校验修改后的测试文件仍能通过；
4. **区分“行为验证通过”与“仅静态检查”**：只有可执行行为测试（`test`）或 `check_js` 断言实际通过，才标为 `status: 'passed'`；若验证失败，`publishable` 为 `false` 阻断 `sessions.head_run_id` 推进，并把失败输出包装成不可信反馈回灌给模型自主修复（最多 `maxProjectRepairs = 2` 轮）。

## 五、生产演进架构（ADR 0002 / ADR 0004 扩展设计，非当前仓库内置代码）

> **实现边界说明**：下面两节讨论的大文件直传资产表与可休眠 MicroVM 池属于基于 `ADR 0002` 与 `ADR 0004` 的**生产架构扩展方案**，尚未写入 `tiny-agent@cfd04bc` 源码；当前仓库聚焦 `≤ 2 MiB` 纯文本项目工作区与按次销毁沙箱。

### 1. 多模态大文件（如 200MB 视频）：Presigned URL + 资产指针零拷贝

如果把一个 **200MB 的视频文件**按纯文本工作区的思路塞进 JSON 请求体（Base64 编码后膨胀 33% 约 **266 MB**）并发给 API Server，再把二进制内容塞进每一步检查点，会立即触发两个硬故障：
- **API Server 内存 OOM**：4 个并发上传请求即可打满 1 GB 内存；
- **检查点存储放大 20 倍**：20 步任务会把同一个 200MB 视频重复打包 20 份（**4 GB**），每步检查点读写退化到秒级。

沿着本系列“API Server 保持轻量、大对象走对象存储、数据库只存指针”的架构原则，扩展只需增加 4 步协议，且不改动 `runAgentLoop()` 核心状态机：

1. **申请短时效预签名上传 URL**：客户端向 API Server 申报文件大小、MIME 与 `sha256`；API Server 在新增的资产元数据表中登记 `asset_id` 与目标路径 `assets/sha256_<digest>.mp4`，签发 5 分钟有效的对象存储 Presigned PUT URL；
2. **客户端直传 S3 / OSS**：浏览器直接 `HTTP PUT` 上传 200MB 视频至对象存储，二进制流完全绕过 API Server 内存；
3. **提交任务与检查点只保存指针**：`POST /runs` 仅携带 `"attachments": ["asset_9a8f"]`；每步 `checkpoints/<runId>/...json.gz` 也只存几十字节的指针对象，200MB 原始文件在 `assets/` 前缀下仅存 1 份，并与 `checkpoints/` 的垃圾回收策略解耦；
4. **Worker 按需消费并压缩旧视觉上下文**：
   - 图片类资产在调模型前签发短时效读取 URL，按视觉 Tile 计入上下文预算；触发微压缩时把历史轮次图片替换为占位符 `[image asset_9a8f omitted]`；
   - 视频类资产支持原生模型 File API 注册，或在隔离沙箱内按需抽帧与提取字幕；工具产出的新剪辑文件回传至 `assets/` 并分配新 `asset_id` 记入检查点。

### 2. 重型全栈项目（500MB 仓库 + `node_modules`）：可休眠 MicroVM 与存算分离

当工作区包含上百 MB 依赖且启动一次 `pnpm install` 需 1–2 分钟时，每次等待人工审批都彻底销毁并重建环境会造成显著延迟。基于 ADR 0004 第 4 节的设计，在不改动 API Server、PostgreSQL 状态机、`lease_version` 与审批校验的前提下，只需升级底层沙箱供给层：

| 演进维度 | 当前轻量实现（`tiny-agent@cfd04bc`） | 重型多模态 / 全栈生产演进（ADR 0002 / 0004） |
| :--- | :--- | :--- |
| **工作区上传** | JSON 传入 `files: ProjectFiles`（上限 200 文件 / 2 MiB） | Presigned URL 客户端直传 S3/OSS + PG 资产目录表 |
| **检查点体积** | 压缩后通常 10–50 KB（内嵌纯文本源码） | 保持十几 KB，大二进制文件全部以 `asset_id` 指针引用 |
| **沙箱生命周期** | 单次租约按需创建，审批/退出即销毁（`tool-process` / `bwrap` / `seatbelt` / `firecracker`） | **Pause / Resume 可休眠 MicroVM**：审批等待时冻结内存与磁盘快照（零空闲 CPU 费用），恢复时百毫秒热唤醒 |
| **依赖持久化** | 每次检查物化到独立临时目录，退出删除 | **存算分离（Persistent Volume）**：仓库与 `node_modules` 挂独立云盘，节点故障秒级重新挂载 |
| **跨 Worker 复用** | `sandbox_id` 严格绑定本机单次 `lease_version` | **远端沙箱池（Remote Sandbox Pool）**：PG 按 `session_id + generation` 仲裁所有权，Worker 切换后可重连同一实例，但发布权仍归 PG 租约校验 |

## 六、本地验证命令

```bash title="验证沙箱绑定解耦、OS 级隔离与 QuickJS 边界"
npm run experiment -- sandbox-id  # 验证跨 Worker 审批换新 sandbox_id，且旧沙箱迟到关闭不影响新租约
npm run experiment -- isolation   # 验证 Seatbelt / Bubblewrap 路径限制与退出回收
npm run experiment -- sandbox     # 验证 QuickJS WASM 死循环中断、堆/栈上限与零宿主 API 桥接
```

---

单 Agent 的模型决策、状态机、网关、记忆边界与隔离执行已经全部落位。收官的第 09 篇聚焦生产落地的最后三件事：**什么时候该派发只读子 Agent 并行查证？怎样依靠 14 张表透视、7 断点单步调试与 `SAVEPOINT` 观测隔离快速排障？以及如何用 20 项故障实验和不可变夹具编码评测验证整套系统？**

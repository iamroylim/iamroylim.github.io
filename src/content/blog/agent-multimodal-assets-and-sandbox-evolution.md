---
title: 08｜沙箱隔离与多模态演进：从 envd 到可休眠 MicroVM 与资产指针
description: 「从零搭建工业级 Agent Runtime」第 08 篇：结合 ADR 0002 & 0004 拆解沙箱生命周期与五重身份解耦（为什么 sandbox_id 不能进审批 ID）、L0–L3 隔离与 NAS 缓存，以及面向 200MB 视频和重型 Web 工程的 Presigned URL 资产指针与可休眠 MicroVM 演进路线。
pubDate: 2026-12-30T01:02:00+08:00
category: 工程
tags: [tiny-agent, 沙箱, MicroVM, 多模态, Presigned URL]
coverTheme: multimodal
series: industrial-agent
seriesOrder: 8
seriesStage: 卷三 · 沙箱与演进
---

走完前七篇，我们已经拥有了一套边界极清晰、能抗崩溃与注入的纯文本代码 Agent Runtime（工作区上限 2 MiB）。

进入卷三，我们直面两个最考验架构生命力的生产追问：

1. **沙箱怎么管才既安全又省资源？**——沙箱生命周期和任务 `epoch`、人工审批怎么解耦？进程崩溃后怎么追查有没有漏关的僵尸沙箱？
2. **业务变重了架构要不要推倒重写？**——当用户开始上传 200MB 演示视频、高清报错截图，或者要在几百 MB 带 `node_modules` 和热更新开发服的重型全栈工程里写代码时，这套架构该怎么平滑演进？

![多模态资产零拷贝指针与 L0–L3 到可休眠 MicroVM 的沙箱演进架构](/images/series/08-multimodal-sandbox-evolution.svg)

## 一、沙箱的五重身份边界：为什么 `sandbox_id` 绝不能放进审批 ID？

在 `tiny-agent` 的 [ADR 0004](https://github.com/iamroylim/tiny-agent/blob/main/docs/decisions/0004-sandbox-lifecycle.md) 中，沙箱不是一个“随便起个容器放那跑”的临时脚本，而是被纳入严格身份模型的可审计资源。整套执行链里清晰切开了 **5 种身份**：

| 身份 ID | 生命周期 | 职责与核心约束 |
| :--- | :--- | :--- |
| **`run_id`** | 整轮任务 | 业务任务本身，跨机器、跨审批恒定不变 |
| **`epoch`** | 单次 Worker 认领 | 控制 PG 与 OSS 的写入所有权 |
| **`call_id`** | 单步工具提案（`run_id/step`） | 人工审批与工具结果幂等对齐的唯一依据 |
| **`sandbox_id`** | **单次认领内按需绑定** | 物理隔离执行实例；在 `tiny_attempts` 上受部分唯一索引约束 |
| **`session_id + generation`** | 演进态长会话工作区 | 未来引入可休眠 MicroVM 后的有状态卷代次（非本轮写锁） |

这里藏着一条很容易踩错的红线：**`sandbox_id` 绝对不能拼进审批 ID 里！**

道理很简单：第 4 步模型提出修改 `example/sum.js` 时，Worker A 释放租约并关闭沙箱 `sbx-101`；3 小时后用户点“批准”，Worker B 用 `epoch = 2` 接管，按需拉起全新沙箱 `sbx-204` 来执行编辑。审批绑定的是业务内容（`call_id + path + before + after`），而不是某台已经销毁的一次性沙箱实例。

### 真实审计 Case：怎么用一条 SQL 查出崩溃后未回收的沙箱？

在 `tiny-agent` 里，纯问答或纯知识检索不会浪费资源起沙箱（**按需绑定**：只有首次遇到文件/执行类工具调用时才生成 `sandbox_id` 并写进 PG `tiny_attempts`）；Worker 退出时写回 `sandbox_closed_at`。如果某台机器突然断电导致孤儿沙箱滞留，运维靠下面一条 SQL 就能秒级定位并回收：

```sql title="src/infra/schema.sql · tiny_attempts 沙箱绑定审计与孤儿排查 SQL"
SELECT a.run_id, a.epoch, a.worker, a.sandbox_id, a.sandbox_bound_at
  FROM tiny_attempts a
  JOIN tiny_runs r ON r.id = a.run_id
 WHERE a.sandbox_id IS NOT NULL
   AND a.sandbox_closed_at IS NULL
   AND (r.status <> 'running' OR r.epoch <> a.epoch);
```

## 二、L0–L3 四级可插拔隔离与可选 NAS 缓存

并不是每个 Agent 任务都需要拉起一台 Linux 虚拟机。`tiny-agent` 按风险与成本把执行面做成可插拔 Provider，分成四级隔离：

- **L0 无沙箱**：纯聊天、知识检索或日历查询，不启动任何隔离进程（零延迟、零内存开销）；
- **L1 默认 `envd + QuickJS`**：清空父进程敏感环境变量的轻量子进程，配合 WebAssembly QuickJS 做表达式和单测校验，几毫秒拉起，默认禁用任意 Shell；
- **L2 macOS Seatbelt**（`TINY_SANDBOX_PROVIDER=seatbelt`）：通过 `sandbox-exec` 限制读写目录与禁网，显式开启后才允许在逐条人工审批下执行受限 `run_shell`；
- **L3 Firecracker MicroVM**（`TINY_SANDBOX_PROVIDER=firecracker`）：Linux KVM + Jailer + 独立内核与 `AF_VSOCK` 通信，实现硬件级租户隔离。

在多台 Worker 横向扩展场景下，如果高频复用同一套工作区文件，还可以外挂**可选 NAS 内容哈希缓存**（路径按 `sha256(sessionId)/sha256(source)` 落盘并配合原子 `rename` 防半截读）。但有两条硬红线不动摇：**沙箱进程无权直连 NAS（防越权串改其他会话），且权威真相永远在 OSS，NAS 挂了直接回退读 OSS。**

## 三、多模态大文件演进：Presigned URL 直传 + `asset_id` 零拷贝指针

回到第二个核心问题：当业务升级到处理 **200MB 视频、几十 MB 高清 PDF 或截图**时，绝不能把二进制转成 Base64 塞进请求 JSON 发给 Control（Base64 会瞬间膨胀 33%，几个并发就会打 OOM 无状态网关），更不能把视频塞进每步的 `.json.gz` 检查点里反复复制。

沿用本系列“控制面轻量、大对象走对象存储”的同一哲学，平滑升级成 **资产指针架构（Asset Reference）** 只需三步：

### 1. 上传阶段：浏览器经 Presigned URL 直传 OSS

Control 只管签发 5 分钟有效的预签名上传链接，并在 PG 新增一张轻量表 `tiny_assets`（记录 `asset_id / sha256 / mime / size / oss_key / status`）。浏览器把 200MB 二进制流直接 `PUT` 到 OSS，大流量完全绕开 Control 内存。上传完成后，提交 Run 的 JSON 依然只有几十字节：

```json title="多模态演进 Case · 提交任务与 OSS 检查点只存几十字节资产指针（零拷贝）"
{
  "task": "找出这段产品演示视频里的卡顿片段，并截出 3 张关键帧",
  "attachments": ["asset_9a8f"],
  "checkpointAssetRef": {
    "id": "asset_9a8f",
    "mime": "video/mp4",
    "ossKey": "assets/sha256_3f8c9a12.mp4",
    "size": 52428800
  }
}
```

### 2. 快照阶段：全生命周期只存 1 份二进制

- **零重复拷贝**：哪怕任务跑 20 步写 20 次检查点，200MB 视频在 OSS 里永远只有 1 份，每步快照依然只有十几 KB；
- **按内容哈希去重与 GC 隔离**：素材按 `sha256` 落在独立 `assets/` 前缀目录，按引用计数清理，与 `state/` 下每小时运行的检查点孤儿 GC 互不干扰。

### 3. 消费阶段：按“看图 / 看视频 / 工具剪辑”分流

- **看图**：调模型网关前按 `ossKey` 签发短时效下载链接传 `image_url`，上下文预算引擎按视觉 Tile 折算 Token；旧轮次微压缩时把已读图片替换为 `[image asset_9a8f omitted]`，避免后续每轮重复付视觉 Token 费；
- **看视频**：支持原生视频的模型由 Worker 流式注册到模型侧 File API；不支持的模型则在沙箱内用 `ffmpeg` 按需抽关键帧与音轨字幕；
- **工具生成新媒体**：沙箱产出新剪辑 `clip.mp4` 后回传 OSS `assets/` 换取新 `asset_id`，检查点里依然只落新指针。

## 四、重型 Web Coding / 云端 IDE 演进三板斧

当工作区变成几百 MB 的前后端全栈工程、装完 `node_modules` 要 2 分钟、里面还跑着热更新开发服时，外层的 **Control、PG 状态机、`epoch` 租约与人工审批一行都不用改**，只需把 Sandbox Provider 沿以下三步演进：

1. **可休眠微虚拟机（Pause / Resume MicroVM，如 Firecracker / E2B / Fly）**：等待人工审批或闲置时，把整台 VM 的磁盘与内存快照冻结休眠（零 CPU 计费）；几小时后几百毫秒原地热唤醒，连 `npm run dev` 进程都还在。
2. **存算分离（Persistent Volume / 云盘挂载）**：代码与 `node_modules` 落在持久化卷上，沙箱计算节点故障也能秒级挂回同一块盘，不用重装依赖。
3. **远端沙箱池（Remote Sandbox Pool）**：沙箱跑在独立远端集群，Worker 仅在快照里持 `sandbox_id` 经 RPC 下发命令——就算 Worker A 宕机换 Worker B 接管，B 照样连回同一台活沙箱继续干活。

### 轻量态 vs 重型生产态全景对照

| 维度 | 轻量纯文本 Agent（`tiny-agent` 当前） | 多模态与重型工程 Agent（生产演进态） |
| :--- | :--- | :--- |
| **输入上传** | 随 JSON 请求体提交（`≤ 2 MiB`） | **Presigned URL 浏览器直传 OSS**（零经过 Control 内存） |
| **PG 元数据** | `project_files`（v0 基线）+ 任务元数据 | `tiny_assets` 资产目录表（`id / sha256 / mime / oss_key`） |
| **每步快照** | 完整 `files` 文本映射（gzip 后 10–50 KB） | **仅存 `asset_id` 指针**（二进制零拷贝，内容寻址去重） |
| **上下文预算** | 文本 Tokenizer 计数 + 四级确定性降载 | 视觉 Tile / 视频时长折算 Token + 旧媒体占位卸载 |
| **沙箱生命周期** | 按需即用即毁（`envd` / Seatbelt / MicroVM） | **Pause / Resume 休眠热唤醒** + 持久化卷 + 远端沙箱池 |

---

单 Agent 的执行内核、存储、上下文、网关、安全防线和沙箱演进到这里已经全链路闭环。但真正的工业级系统还有最后三道终极拷问：**复杂任务如何安全地拆分给多个子 Agent 并行查证而不失控？线上出错如何一眼看穿 7 层内部状态？以及——怎么用自动化实验证明整套架构的每一条分布式承诺都不是嘴上说说？** 下一篇收官，我们一起把编排、可观测与 20 项故障注入实验彻底跑穿。

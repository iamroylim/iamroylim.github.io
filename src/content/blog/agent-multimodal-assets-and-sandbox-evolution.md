---
title: 当 Agent 要处理视频、大图与重型工程：资产指针架构与沙箱演进
description: 轻量文本代码 Agent 走向生产级多模态与云端 IDE 时，架构上必须跨过哪两道坎？拆解大文件 Presigned URL 直传与 asset_id 零拷贝指针方案，以及从一次性子进程到可休眠 MicroVM 与远端沙箱池的演进路线。
pubDate: 2026-12-30T00:10:00+08:00
category: 工程
tags: [AI Agent, 多模态, 沙箱, MicroVM, 架构演进]
coverTheme: multimodal
---

前面几篇拆解 [tiny-agent](https://github.com/iamroylim/tiny-agent) 时，它定位在“轻量级纯文本代码任务”（工作区上限 2 MiB）。这套定位下，代码直接随 JSON 提交、每步打成几十 KB 的 `.json.gz` 快照、换 Worker 时几毫秒重新拉起一个 `envd` 子进程灌入代码——简洁得几乎没有冗余。

但只要把场景往真实生产再推进一步，立刻会碰到两个非常硬核的架构升级问题：

1. **如果用户要在对话里上传 10 张高清截图、一份 50MB 的 PDF，甚至一段 200MB 的视频让 Agent 分析和剪辑，还能把文件塞进 JSON 和每步快照里吗？**
2. **如果做的是重型 Web Coding / 云端 IDE Agent（像 Devin、Cursor Background Agent），仓库几百 MB、装了半天 `node_modules`、还跑着 `vite` 开发服务器，每次等人工审批或换 Worker 都把沙箱毁掉重来，岂不是要等死？**

这两个问题恰恰划清了“轻量无状态运行时”和“重型多模态云端 Agent 平台”的演进边界。

## 一、多模态大文件：元数据与二进制彻底分离（Asset Reference）

绝不能把 200MB 视频转成 Base64 塞进请求 JSON 发给 Control——Base64 会让体积再膨胀 33% 变成 266MB，几个并发上传就能把无状态 Control 容器直接打 OOM；更不能把它复制进每一步的断点快照里。

工业界的标准解法是**资产指针架构（Asset Reference）**，分上传、快照、消费三个阶段彻底解耦：

### 1. 上传阶段：Presigned URL 浏览器直传 OSS

大文件流量必须完全绕开 Control 进程内存：

1. **申请门票**：浏览器先向 Control 申请上传（声明文件名、MIME 类型与大小）；Control 校验配额后，在 PG 建一张轻量表 `tiny_assets`（记录 `asset_id`、`sha256`、`mime_type`、`size`、`oss_key`、`status='pending'`），并向 OSS 签发一个 5 分钟有效的**预签名上传 URL**。
2. **浏览器直传**：前端直接 `PUT` 二进制流到 OSS，Control 全程零流量转发。
3. **带指针发任务**：上传完成后，提交 Run 的 JSON 里只传几十字节的引用 ID：

```json
{
  "task": "帮我找出这段演示视频里的卡顿片段并截出关键帧",
  "attachments": ["asset_9a8f"]
}
```

### 2. 状态与快照阶段：全生命周期只存 1 份二进制

无论是 PG 的会话记录，还是 Worker 每跑一步上传到 OSS 的 `.json.gz` 检查点，里面**永远只放几十字节的指针元数据，不放图片/视频本体**：

```json
{
  "assets": [
    {
      "id": "asset_9a8f",
      "mime": "video/mp4",
      "ossKey": "assets/sha256_3f8c9a12.mp4",
      "size": 52428800
    }
  ]
}
```

这样同时拿到三个工程红利：
- **零重复拷贝**：任务跑 20 步、存 20 次断点快照，那份 200MB 视频在 OSS 里永远只有 1 份，每步快照体积依然停留在十几 KB、读写毫秒级。
- **内容寻址去重**：按文件 `sha256` 命名对象键，同一份素材被多个会话上传 10 次也只占 1 份存储。
- **GC 安全隔离**：二进制资产放在独立的 `assets/` 前缀目录，按引用计数或 Session 生命周期清理，与 `state/` 下每小时扫一次的检查点孤儿 GC 互不干扰。

### 3. 消费阶段：按“看图 / 看视频 / 工具处理”分流

Worker 领到任务、需要真正消费这些多模态附件时，按用途走三条路：

- **给大模型“看”图片**：调 Model Gateway 前按 `ossKey` 签发短时效预签名下载链接（或对小图按需转 Base64）塞进 `image_url`。同时上下文预算引擎必须适配视觉计费——按分辨率 Tile 块折算图像 Token，在旧轮次微压缩时把已经看过的历史图片替换成占位符 `[image asset_9a8f omitted]`，避免后续每一轮重复支付高昂的视觉 Token 成本。
- **给大模型“看”视频**：若目标模型原生支持视频（如 Gemini），由 Worker 将 OSS 视频流式注册到模型侧 File API，传递 `file_uri`；若模型不支持视频输入，则在沙箱里用 `ffmpeg` 按需抽关键帧 + 提取音轨转字幕文本后再喂给模型。
- **让沙箱工具处理媒体**：Worker 将对应 `ossKey` 流式下载或挂载进沙箱；工具剪辑出新文件 `clip.mp4` 后，Worker 把新产物上传回 OSS `assets/` 生成新的 `asset_id`，快照里依然只记录新指针。

## 二、沙箱演进：从“即用即毁”到可休眠 MicroVM 与远端沙箱池

回到第二个问题：沙箱到底该每次重起，还是长期保活？答案完全取决于工作区体量和进程状态。

### 1. 轻量级可插拔 4 级隔离（`tiny-agent` 当前架构）

对于 `≤ 2 MiB` 的轻量代码与脚本任务，无状态恢复反而优势巨大。`tiny-agent` 已经把沙箱抽象成 4 级可插拔 Provider + 可选 NAS 缓存：

- **L0 无沙箱**：纯聊天、知识检索或日历查询，压根不启动任何隔离进程（零开销）。
- **L1 默认 `envd + QuickJS`**：清空环境变量的轻量子进程加 WebAssembly 验证，启动只需几毫秒。
- **L2 / L3 可插拔硬件级沙箱**：显式开启 `TINY_SANDBOX_PROVIDER=seatbelt`（macOS）或 `firecracker`（Linux KVM + Jailer + `AF_VSOCK` MicroVM）后才允许执行 `run_shell`，且每条命令单独走审批。
- **可选 NAS 版本缓存**：挂载共享缓存目录后，多台 Worker 通过 `sha256(sessionId)/sha256(source)` 和原子 `rename` 复用缓存，但**沙箱本身无权直连 NAS，权威状态永远在 OSS**。

### 2. 重型 Web Coding / 云端 IDE Agent 的三板斧

当工作区变成几百 MB 的前端/后端工程，装完 `node_modules` 要 2 分钟，里面还跑着热更新开发服务器和本地数据库时，业界普遍会沿着同一个 Provider 接口做三步演进：

1. **有状态可休眠微虚拟机（Pause / Resume MicroVM，如 Firecracker / E2B / Fly）**：
   等待用户审批或会话闲置时，**不销毁沙箱，而是把整个 VM 的内存与磁盘状态冻结成快照休眠（停计 CPU 费用）**；用户 3 小时后回来点击继续，几百毫秒原地热唤醒，连之前跑着的 `npm run dev` 进程都原封不动在运行。
2. **计算与磁盘分离（Persistent Volume / 云盘挂载）**：
   把代码仓库和 `node_modules` 放在独立的持久化卷上，即便沙箱宿主机宕机，新容器也能秒级重新挂回同一块磁盘，彻底省去反复 `npm install`。
3. **沙箱池独立于 Worker（Remote Sandbox Pool）**：
   把沙箱从 Worker 本机拆出去，放到独立的远端沙箱集群管理。Worker 只在快照里保存 `sandbox_id` 通过 RPC 下发命令——**就算 Worker A 崩溃换 Worker B 接管，Worker B 依然连回同一台活着的沙箱继续执行**，外层的 Control、PG、`epoch` 栅栏与审批状态机一行都不用改。

## 三、架构演进全景对照

| 维度 | 轻量纯文本代码 Agent（`tiny-agent` 当前） | 多模态与重型工程 Agent（生产演进态） |
| :--- | :--- | :--- |
| **输入上传** | 随 JSON 请求体提交（`≤ 2 MiB`） | **Presigned URL 浏览器直传 OSS**（完全绕开 Control） |
| **PG 存什么** | `project_files`（v0 小文本基线）+ 任务元数据 | `tiny_assets` 资产元数据表（`id / mime / size / oss_key`） |
| **每步快照存什么** | 完整 `files` 文本映射（压缩后 10~50 KB） | **仅存 `asset_id` 指针**（二进制零拷贝，按 `sha256` 去重） |
| **上下文压缩** | 文本 Tokenizer 计数 + 4 级裁剪 | 视觉 Tile / 时长折算 Token + 旧轮媒体压缩为占位符 |
| **沙箱生命周期** | 即用即毁（几毫秒拉起 `envd` / MicroVM） | **Pause / Resume 休眠热唤醒** + 持久化卷 + 远端沙箱池 |

把这两张版图放在一起看，你会发现底层原则始终没变：**控制面无状态、PG 守元数据与指针、OSS 承大体积不可变本体、执行资源按需隔离与解耦。** 不管业务从纯文本代码长到视频剪辑还是云端全栈 IDE，只要这几条边界立住了，系统就能平滑演进而不用推倒重来。

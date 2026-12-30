---
title: 10｜为什么 Coding Agent 离不开 PTY + 进程组 + MicroVM，而不是 exec 或裸 Docker？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 10 篇：用可运行 OS 缓冲与进程树 Demo 拆解管道 4KB 全缓冲卡死、ANSI 色码烧 Token、kill 杀不死孙进程的 PGID 解法，以及为什么裸 Docker 不是多租户安全沙箱。
pubDate: 2026-12-30T12:30:00+08:00
category: 工程
tags: [Agent 生态, PTY, PGID, Docker, Firecracker, 沙箱隔离]
coverTheme: pty-sandbox
series: agent-ecosystem
seriesOrder: 10
seriesStage: 卷四 · 执行与护航
---

几乎每个自己动手写过 Coding Agent 的人，在给大模型加上 `run_shell` 工具时，第一版代码都长得极其朴素：Node.js 里调一下 `child_process.exec(cmd, { timeout: 30_000 })`，或者外面包一层 `docker run --rm`。

结果刚跑了不到三天，三个莫名其妙的操作系统暗坑准时来敲门：
1. **输出诡异卡死**：Agent 跑 `pytest` 或 `npm run dev`，终端前 25 秒一个字都不吐，Agent 以为命令挂了直接超时掐掉——可你在自己电脑终端里跑，明明每秒都在哗哗刷日志！
2. **端口永远被占死**：上次 Agent 起了个测试服务超时被 `child.kill()` 杀掉了，可下一次再跑测试却报错 `EADDRINUSE: port 3000 already in use`——一看进程表，**子进程生的“孙进程”还活蹦乱跳占着 3000 端口！**
3. **安全同学连夜喊停**：安全审计看完你的架构直接拉响警报：“你居然让不可信的大模型代码跑在共享宿主机内核的裸 Docker 容器里？”

这三个坑，其实全都在操作系统最底层。今天我们用大白话把 **PTY（伪终端）、PGID（进程组）和 MicroVM（微虚拟机）** 为什么不可替代彻底讲透。

![PTY 伪终端、PGID 进程组回收与 Docker 对比 MicroVM 隔离边界示意图](/images/ecosystem/10-pty-pgid-microvm.svg)

## 一、为什么普通管道 `exec` 会卡死输出？—— Pipe vs PTY

你在终端里跑 `python test.py`，每 `print` 一行屏幕立刻显示一行；可一旦你的 Agent 用 `child_process.exec` / `spawn`（底层走操作系统**匿名管道 Pipe**）去跑同一个脚本，前 20 秒居然一字节输出都没有！

幕后元凶是 **C 标准库（glibc）一条写了四十年的性能优化规则**：
- 程序启动时会调一次 `isatty(stdout)` 问操作系统：“我对面连着的是真终端（人眼在看），还是普通管道/文件？”
- 如果连着**真终端（TTY）**，采用**行缓冲（Line-buffered）**——遇到 `\n` 立刻刷新输出；
- 如果连着**普通管道（Pipe）**，C 库觉得反正没人在实时盯着看，直接切到 **4KB / 8KB 全缓冲（Block-buffered）**——不攒满 4096 字节绝不往外倒，结果你的 Agent 傻等半天一个字收不到，直接误判卡死！

而 **PTY（Pseudo-Terminal，伪终端）** 就是操作系统提供的一对“假终端设备”：把子进程挂在 PTY 上，子进程问 `isatty()` 时收到 `true`，立刻乖乖逐行实时吐日志；遇到 `ssh`、`git` 或交互式 CLI 弹窗时，Agent 还能往 PTY 里写确认或直接识别并及时终止。

**不过挂上 PTY 也有一个必须顺手处理的副作用**：因为程序以为对面是真终端，它会疯狂吐出彩色 ANSI 转义码（`\x1b[32mPASS\x1b[0m`）和用 `\r` 反复原地覆盖刷新的进度条（比如 `npm install` 刷出 500 行 `Downloading 1%... 2%...`）——**如果不先清洗就原样塞给大模型，光是无意义的进度条和色码就能白烧掉 70% 的 Token！**

## 二、为什么超时调 `child.kill()` 杀不死孙进程？—— PID vs PGID

假设 Agent 执行了这条再普通不过的命令：

```bash title="一条平平无奇却会留下僵尸孙进程的命令"
sh -c "node dev-server.js"
```

操作系统里其实生出了**两代进程**：
- 父进程：`sh`（`PID = 100`）
- 孙进程：`node dev-server.js`（`PID = 101`，监听 `3000` 端口）

30 秒超时到了，你的代码调了一句 `child.kill('SIGTERM')`。**它只杀了 `PID 100`（`sh`）！** `sh` 死了以后，它的儿子 `PID 101`（`node`）根本没人通知它死，立刻被操作系统过继成孤儿进程，**继续稳稳霸占 3000 端口直到宿主机重启！**

Unix 早就准备好了专治进程树的武器——**进程组（Process Group ID，简称 PGID）**：启动子进程时设 `detached: true` 让它成为新进程组的组长（`PGID = 100`），它生出来的儿子、孙子、重孙全都会自动继承 `PGID = 100`；超时清理时，**给负号 PID 发信号 `process.kill(-100, 'SIGTERM')`**，操作系统就会一键把整个进程组连根拔起！

### 点一下试试：亲眼看 4KB 管道憋死测试日志，以及 `kill(pid)` 如何留下占死端口的孙进程

下面这个 Demo 有两个实验标签——先在 **① Pipe vs PTY** 体验普通管道如何把输出憋死，再切到 **② 超时杀进程树** 对比 `child.kill(100)` 与 `kill(-100)` 对 `:3000` 端口的清理差异：

<div class="demo-mount" data-demo="pty-process"></div>

### 落地伪代码：进程组回收 + ANSI/进度条清洗

```ts title="sandbox/safe-command-runner.pseudo.ts · 绝不留孤儿进程、绝不塞脏色码的命令执行器"
import { spawn } from 'node:child_process'

// 1. 清洗 ANSI 颜色码 + 把 \r 反复覆盖的进度条只保留最后一帧，立省 60%+ Token
function cleanTerminalOutput(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '') // 剥离 ANSI 颜色与光标控制码
    .split('\n')
    .map((line) => line.split('\r').at(-1) ?? '') // 进度条只留最终状态
    .join('\n')
}

// 2. detached: true 独立建进程组，超时用负号 -pid 把整棵父子孙进程树一锅端
function runWithGroupCleanup(cmd: string, timeoutMs: number) {
  const child = spawn('sh', ['-c', cmd], { detached: true })

  let cleaned = false
  const killWholeTree = () => {
    if (cleaned || !child.pid) return
    cleaned = true
    try {
      process.kill(-child.pid, 'SIGTERM') // 负号 = 杀整个 PGID 进程组！
    } catch {
      return // ESRCH：整个进程组已空，无需再挂 SIGKILL 定时器
    }
    setTimeout(() => {
      try { process.kill(-child.pid!, 'SIGKILL') } catch {} // 2 秒不听话直接强杀
    }, 2000).unref()
  }

  const timer = setTimeout(killWholeTree, timeoutMs)
  // 关键：即便主 shell 提前退出（比如命令里有 `sleep 20 &` 后台任务），也要清扫整个残留进程组，防孤儿常驻！
  child.on('exit', () => {
    clearTimeout(timer)
    killWholeTree()
  })
}
```

## 三、为什么“裸 Docker 容器”不算多租户安全沙箱？

很多人以为“我把 Agent 塞进 Docker 了，再加个 `--network=none` 和只读根目录，绝对安全！”

这里一定要分清一个被长期混淆的概念：**Docker 的本质是“应用打包与轻量资源隔离”（靠 Linux Namespaces + cgroups），所有容器底层依然共用宿主机上同一个 Linux 内核！**

把 4 种主流隔离底座摆到桌面上对比，选型逻辑一眼就通透：

| 隔离方案 | 底层机制 | 启动速度 | 多租户安全边界 | 最佳适用场景 |
| :--- | :--- | :--- | :--- | :--- |
| **OS 轻量沙箱（Seatbelt / Bubblewrap）** | 限制当前进程的文件读写与网络系统调用 | **< 10ms** | 弱（仍跑在宿主机进程空间） | **开发者个人本机 CLI Agent**（防误删 `~` 目录、防乱发外网） |
| **裸 Docker 容器** | Linux Namespaces + cgroups + seccomp | ~300ms | **中（共享宿主机内核，存在内核提权逃逸面）** | **公司内部可信代码、单租户私有环境**（务必加上 `--pids-limit` 防 Fork Bomb 炸弹！） |
| **gVisor / Kata** | 用户态内核拦截 syscall / 轻量虚拟化 | ~500ms | **高**（截断容器直接打宿主机内核） | **K8s 集群里想无痛加固多租户容器**（代价是密集文件 I/O 有损耗） |
| **Firecracker MicroVM ★** | KVM 硬件虚拟化，每个沙箱跑**独立裁剪 Linux 内核** | **~125ms** | **极高（云端多租户天花板）** | **对外公开的云端 Coding Agent 平台**（如 E2B / Modal / Devin，还支持内存快照休眠秒恢复） |

*(如果你想看业务架构层如何把这 4 级沙箱做成可插拔策略，并追踪孤儿沙箱和文件资产，可以回看专栏一第 08 篇 [沙箱隔离与多模态演进](/posts/agent-multimodal-assets-and-sandbox-evolution/)。)*

## 四、它的反面：什么时候没必要一上来就上 Firecracker MicroVM？

1. **只跑在你自己 Mac 电脑上的个人工具**：根本不需要裸金属 KVM 集群，macOS 原生 Seatbelt（`sandbox-exec`）或只读权限 + 人工审批（HITL）就轻快又够用。
2. **只执行固定白名单只读查询的企业内部机器人**：如果根本不允许执行任意 Shell / 代码，老老实实做强校验参数化 API 就好，能不给 Shell 就绝不给 Shell。

---

操作系统底层的坑填平了，接下来把 Agent 接进真实的工作流入口——**当你把 Agent 接进飞书、Slack 或 GitHub 时，为什么不能同步等 Agent 跑完再回 HTTP 200，慢一秒为什么会让你的工具被连续执行 3 遍？**

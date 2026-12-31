---
title: 10｜怎样读取命令输出、停止进程并限制文件访问？
description: 从 Python 的三行测试日志开始，分别检查应用缓冲、PTY、进程组信号和退出状态，再比较 gVisor、Kata 与 Firecracker 的隔离方式。
pubDate: 2026-12-30T12:30:00+08:00
category: 工程
tags: [Agent 生态, PTY, PGID, Docker, Firecracker, 沙箱隔离]
coverTheme: pty-sandbox
series: agent-ecosystem
seriesOrder: 10
seriesStage: '卷四 · 命令执行、平台事件与用量观测'
---

```py title="check.py · 每秒打印一行测试结果"
import time
for line in [
    "test_auth.py::test_login PASSED",
    "test_sse.py::test_reconnect PASSED",
    "test_db.py::test_skip_locked PASSED",
]:
    print(line)
    time.sleep(1)
```

执行器启动 `python3 check.py`。假设父进程通过管道读取输出，可能直到脚本结束才收到三行。把 `print(line)` 改成 `print(line, flush=True)` 再试，接收时间可能变了，三行的内容和总字节数依然一样。

一次命令执行有三个独立问题。**什么时候收到输出，取消时通知哪些进程，进程被允许访问哪些文件。** 先从能直接观察到的输入输出开始。

## 一、输出在哪一步等待

管道是操作系统提供的字节通道。程序可以在调用系统写入接口之前，先把内容留在语言运行库的缓冲区。刷新（flush）把这些内容交给底层输出流。父进程也需要持续读取，否则有限的管道空间用完后，写入方就可能阻塞。

```js title="Node.js · 在 Unix 系统上启动独立进程组并消费两条流"
import { spawn } from 'node:child_process'

const child = spawn('python3', ['check.py'], {
  detached: true, stdio: ['ignore', 'pipe', 'pipe']
})
child.once('error', err => console.error('子进程错误', err.message))
child.once('spawn', () => console.error('已启动', child.pid))
child.stdout.pipe(process.stdout)
child.stderr.pipe(process.stderr)
child.once('close', (code, signal) => console.error('已关闭', { code, signal }))
```

这里使用 [`spawn`](https://nodejs.org/api/child_process.html) 逐步读取数据。`exec` 的完成回调会收集输出后再交给调用方，这又是另一层等待。`close` 表示子进程已经结束且相关标准流关闭，若其他进程继承了写端，它可能比 `exit` 更晚到达。

[Python 的标准输出](https://docs.python.org/3/library/sys.html#sys.stdout) 在交互环境中通常按行缓冲，非交互时通常按块缓冲。能控制代码就显式刷新，或试 `python3 -u check.py`。程序也可能通过 C 接口 `isatty(STDOUT_FILENO)` 判断标准输出是否连接终端。

伪终端（Pseudo-Terminal，PTY）让子进程使用终端接口。依赖终端行为的交互程序可能因此切换刷新方式，也可能输出颜色、进度和控制字符。PTY 无法强制所有程序逐行刷新。

<div class="demo-mount" data-demo="pty-process"></div>

默认模式模拟应用在正常退出时刷新。前三步缓存依次为 32、67、103 字节，最后一步已接收 103 字节。切到 PTY 假设后，观察同一组数字怎样出现在已接收一侧。演示用 UTF-8 编码器计算清理后的内容，每行含一个 `\n`。本次用 Node.js 通过管道读取上面的 Python 脚本，默认设置下约 3 秒后一次收到 103 字节。加上 `flush=True` 后，约在第 0、1、2 秒分别累计收到 32、67、103 字节。不同运行环境的到达时刻可能变化。

## 二、为什么清洗后只剩一个换行

终端常用回车 `\r` 回到行首，用换行 `\n` 移到下一行。`\r\n` 通常共同表示一处换行。若先把每行最后一个 `\r` 之前的内容删掉，`"PASS\r\n"` 就只剩 `"\n"`。

```js title="完整记录的简化清洗器 · 与演示使用相同规则"
function cleanOutput(raw) {
  return raw.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;]*m/g, '')
    .split('\n').map(line => line.slice(line.lastIndexOf('\r') + 1)).join('\n')
}
console.assert(cleanOutput('PASS\r\n') === 'PASS\n')
console.assert(cleanOutput('running\r\x1b[32mPASS\x1b[0m\r\n') === 'PASS\n')
```

这里只处理 ANSI 终端控制序列中设置文字样式的部分，并假设进度更新会覆盖整行。真实回车不会擦除行尾。若一条控制序列或 `\r\n` 跨两次读取，先保留未完成的内容，再处理完整记录。多行光标移动需要终端解析器。

## 三、为什么父进程退出后端口仍被占用

切到演示的「PID 与 PGID」。下面是模拟的 Unix 进程表。PID 是进程编号，PPID 是父进程编号，PGID 是进程组编号。

| 程序 | PID | PPID | PGID | 资源 |
| :--- | ---: | ---: | ---: | :--- |
| 启动器 | 100 | 90 | 100 | 持有子进程句柄 |
| 服务 | 101 | 100 | 100 | 监听端口 3000 |

这里明确假设启动器保留自身并启动另一个服务。`sh -c` 也可能用目标程序直接替换自身，因此需要先查实际进程表。

- `child.kill('SIGTERM')` 向这个子进程发送终止请求。`child.kill(100)` 中的数字是信号编号，不能用它选择 PID 100。
- `process.kill(-100, 'SIGTERM')` 请求系统通知进程组 100 中当前有权通知的成员。只有确认这是本次任务创建的独立组时才适合这样做。若 101 已另建组，它仍可能占用端口。
- [`kill(2)`](https://man7.org/linux/man-pages/man2/kill.2.html) 负责发送信号。进程可能处理或忽略 `SIGTERM`。[`wait(2)`](https://man7.org/linux/man-pages/man2/wait.2.html) 等待子进程状态变化并可回收已退出的子进程。Node 的子进程管理会处理直接子进程的等待。

父进程先退出、子进程仍在运行时，后者会被其他进程接管。已退出但尚未被回收的子进程称为僵尸进程，它已经不再监听端口。超时处理应分别记录信号发送错误、进程退出状态和端口复查结果。延迟升级为强制终止前还要核实任务归属，避免数字编号被复用。

![输出缓冲、进程组终止与三种隔离机制分别作用在哪一步](/images/ecosystem/10-pty-pgid-microvm.svg)

## 四、限制文件访问需要什么机制

假设沙箱只允许读取项目文件。相同的系统调用 `open(path, O_RDONLY)` 读取 `/work/pay.ts` 可以返回文件描述符 3，读取受限路径则可能返回 `-1`，错误码 `EACCES` 表示权限不足。若该路径未挂载，也可能得到 `ENOENT`。PTY 和进程组都不决定这个结果。

| 方案 | 谁处理程序的系统调用 | 部署时仍要配置什么 |
| :--- | :--- | :--- |
| 普通 Linux 容器 | 使用宿主内核，按命名空间与权限策略限制访问 | 挂载、用户、系统调用和资源限制 |
| [gVisor](https://gvisor.dev/docs/) | 用户态应用内核实现 Linux 接口 | 文件共享方式和所需接口兼容性 |
| [Kata Containers](https://katacontainers.io/) | 轻量虚拟机中的客户机内核运行容器工作负载 | 虚拟机划分、共享目录与设备 |
| [Firecracker](https://firecracker-microvm.github.io/) | 虚拟机监控器管理微虚拟机，客户机运行独立内核 | 哪些任务共用一台微虚拟机、磁盘及网络策略 |

检查隔离效果时，用同一身份分别读取允许和禁止的路径，再核对任务结束后的资源。可继续看[工业级 Agent 第 08 篇](/posts/agent-multimodal-assets-and-sandbox-evolution/)，了解 tiny-agent 怎样限制工具进程的文件访问和记录沙箱生命周期。该文还区分了已实现的行为和大文件、休眠池等扩展设计。

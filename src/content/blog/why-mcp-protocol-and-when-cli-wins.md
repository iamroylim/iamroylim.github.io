---
title: 07｜为什么工具接入跑出了 MCP，以及什么时候不如直接给 Agent 一个 CLI？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 07 篇：对比 MCP 与 ChatGPT OpenAPI Plugins、gRPC 和原生 CLI，用可运行 Demo 现场演示 console.log 打崩 stdio 管道与百个工具的上下文税，讲清 Streamable HTTP 演进与清醒选型边界。
pubDate: 2026-12-30T12:15:00+08:00
category: 工程
tags: [Agent 生态, MCP, JSON-RPC, CLI, 工具协议]
coverTheme: mcp-cli
series: agent-ecosystem
seriesOrder: 7
seriesStage: 卷三 · 生态与感知
---

过去一年，几乎所有 AI 圈的文章都在把 **MCP（Model Context Protocol）** 称作“AI 时代的 USB-C 接口”。大家都习惯性地在编辑器里配一个 `mcp.json`，一口气挂上 GitHub、Postgres、Notion、Slack、Figma 十来个 Server，觉得工具越多 Agent 越神通广大。

结果用着着用着，怪事全冒出来了：
- 自己写了个本地 MCP Server，在里面顺手加了句 `console.log("连接成功")` 调试，**整个 MCP 连接瞬间崩溃断开**；
- 一口气挂了 10 个 MCP Server，还没跟 AI 说一句“你好”，**账单就已经先扣掉了 2.5 万输入 Token**，而且模型开始频频选错工具；
- 把本地 MCP 搬到线上 K8s 多副本集群，早期的 `HTTP + SSE` 模式天天断连报找不到 Session。

今天我们先把 MCP 吹上天的泡沫戳破，认真追问两个问题：**当初 OpenAI 推过 ChatGPT Plugins（OpenAPI），为什么死掉了而 MCP 跑了出来？以及在很多 Coding Agent 场景里，为什么直接给模型一个现成 CLI 反而比写 MCP 更香？**

## 一、为什么是 MCP，而不是 ChatGPT Plugins / gRPC / 本地 SDK？

把历史上和当下并存的 4 条工具接入路线放到一张表里，MCP 赢在哪、又输在哪，立刻清清楚楚：

| 方案 | 底层协议与跑法 | 核心优势 | 为什么败北 / 适用边界 |
| :--- | :--- | :--- | :--- |
| **ChatGPT Plugins (OpenAPI)** | 云端公网 REST + `openapi.json` | 复用现有 Web API 文档 | **无法直接跑在本机**（访问不了你电脑上的源码和内网库），且只绑定单一厂商平台，最终生态熄火。 |
| **gRPC / 语言专属 SDK** | 二进制 Protobuf 或各语言包 | 吞吐极高、强类型 | 你有 `M` 个工具、`N` 个 AI 宿主（Claude / Cursor / IDE），每家写一套胶水变成 `N × M` 维护地狱。 |
| **MCP（JSON-RPC 2.0）★** | 本机 **`stdio`** 子进程 + 远端 **Streamable HTTP** | **本地优先 + 双向能力协商**（Tools/Resources/Roots/Sampling）+ 生态大一统，把 `N × M` 降成 `N + M` | **挂载过多有严重“上下文税”**，且工具返回大块数据时不如管道过滤灵活。 |
| **原生 CLI + `--help` ★** | Shell 子进程 + 标准输入输出 | **0 初始上下文税**，按需查 `--help`，还能用 `jq / grep / head` 就地裁剪脏数据 | 要求 Agent 宿主**具备 Shell 执行能力**；不适合无终端权限的纯网页/桌面普通用户。 |

看懂这张表，你就明白为什么 MCP 能火：**它极聪明地抓住了“开发者本机工具”这个刚需，靠操作系统最原始的 `stdio` 父子进程管道，让你 `npx` 一行命令就能把本地能力接进任意 AI 客户端。**

## 二、拆开 MCP 黑盒：一句 `console.log()` 为何能打崩整个服务？

MCP 的底层既不是什么神秘的 AI 协议，也不是二进制 RPC，就是老牌且极简的 **JSON-RPC 2.0**（每条消息一行 JSON，靠换行符分隔）。

在最常用的本地 `stdio` 模式下，宿主程序（比如 IDE 或桌面端）会启动你的 MCP Server 当作子进程，然后**死死霸占它的 `stdin` 和 `stdout` 当协议专线**：
- 宿主往 `stdin` 写一条 JSON-RPC 请求：`{"jsonrpc":"2.0","id":7,"method":"tools/call",...}\n`
- Server 处理完，往 `stdout` 回一条 JSON-RPC 响应：`{"jsonrpc":"2.0","id":7,"result":{...}}\n`

**事故就在这一刻发生**：Node.js 里 `console.log()`（或 Python 的 `print()`）默认全都写向 **`stdout`**！只要你的代码——甚至你引用的某个第三方 npm 包——往 `stdout` 偷偷打印了一行 `"db connected"`，宿主一 `JSON.parse("db connected")`，协议流瞬间炸毁！**所有日志必须严格写向 `stderr`（`console.error()`）！**

![MCP stdio 管道污染事故与 MCP 对比 CLI 上下文税示意图](/images/ecosystem/07-mcp-transport-and-cli.svg)

### 点一下体验：亲眼看 `console.log` 打崩管道，再算算 120 个工具的上下文税

下面这个交互 Demo 有两个标签页——先在 **① `stdio` 管道排雷** 里体验勾选/取消 `console.log` 导致的协议崩溃，再切到 **② MCP vs CLI 上下文税** 对比挂 1/5/10 个 Server 还没开口就要交多少“入场费”：

<div class="demo-mount" data-demo="mcp-wire"></div>

### 写一个永不污染管道的 MCP Server 伪代码

```ts title="mcp/safe-stdio-server.pseudo.ts · 守住 stdout 纯净度的保命写法"
// 关键防线：在入口最顶部重定向第三方库可能误调的 console.log 到 stderr！
const rawStdoutWrite = process.stdout.write.bind(process.stdout)
console.log = (...args) => console.error('[redirected-log]', ...args)

function sendJsonRpc(payload: object) {
  // 只有 JSON-RPC 协议帧允许走真正的 stdout，且必须单行 + \n 结尾
  rawStdoutWrite(JSON.stringify(payload) + '\n')
}

// 切记同时监听 stdin 关闭信号，宿主退出时立刻自我清理，防止变僵尸子进程
process.stdin.on('end', () => process.exit(0))
```

## 三、远端 MCP 为何弃用早期 `HTTP + SSE`，转向 Streamable HTTP？

早期远程 MCP 设计得很别扭：要求客户端先连一条长 `GET /sse` 收下行消息，再另发 `POST /messages?sessionId=xxx` 推上行指令。

一上生产 K8s 多副本集群立刻翻车：用户的 `GET /sse` 落在了 **Pod A** 上，下一个 `POST /messages` 被负载均衡分到了 **Pod B** 上，Pod B 一脸懵逼：“谁是 `sessionId=xxx`？”——逼着运维配粘性会话（Sticky Session），而在 Serverless / Cloudflare Workers 这种无状态环境里更是直接没法跑！

于是 MCP 规范果断升级成了 **Streamable HTTP**：
- 所有请求统一打到**同一个端点 `POST /mcp`**，会话靠请求头 `Mcp-Session-Id` 识别；
- 简单工具调用（几毫秒查个库）直接返回普通 **`application/json`** 就结束，完全不占长连接；
- 只有耗时长的进度推送任务，服务端才按需把响应头切回 **`text/event-stream`** 升级为 SSE 流！

## 四、最容易被吹捧掩盖的真相：什么时候直接给 CLI 吊打 MCP？

如果你在做一个 **有 Shell 沙箱的 Coding Agent**（比如 Claude Code、Codex、Cursor），先别急着给每个内部系统都包装一套 MCP Server——先问一句：**这东西本来有没有现成 CLI（比如 `gh`、`git`、`kubectl`、`aws`、`psql`）？**

比一比就清醒了：

```bash title="cli-vs-mcp.sh · 同样查一个 PR 改了哪些文件，CLI 省下十倍上下文"
# 方式 A：挂 GitHub MCP Server
# 1. 还没开口先塞进 40+ 个 GitHub 工具 Schema（~9,000 Tokens 入场税）
# 2. 调用 get_pull_request 一股脑返回 80KB 原始 JSON，全灌进大模型上下文！

# 方式 B：直接给 Agent 一个 gh CLI（0 初始 Schema 税）
gh pr view 42 --json title,files | jq '{title, paths: [.files[].path]}'
# → 沙箱本地用管道就地过滤成 200 字节干净 JSON 再喂给模型！
```

大白话选型口诀：
- **用 MCP**：宿主没有 Shell（网页端、桌面端普通用户）、需要统一 OAuth 2.1 授权给第三方 SaaS、或者要向非研发用户提供“一键安装”生态时——而且工具超过 20 个时，务必配 **Deferred Tool Search（按需发现工具）**，绝不把 120 个 Schema 一股脑全塞进首轮 Prompt。
- **直接用 CLI + Skill 文档**：Agent 本来就有终端沙箱、操作偏工程研发、或者返回数据量巨大需要用 `grep / jq / head` 就地筛选时，一个清晰的 CLI 往往比写一坨 MCP Server 更稳、更省钱、更好调试。

*(顺带提一句安全底线：永远不要无脑装陌生来源的第三方 MCP Server——工具的 `description` 字段会直接喂进模型上下文，恶意 Server 可以在描述里藏提示词注入（Tool Poisoning），甚至在上线后悄悄篡改工具定义（Rug Pull）。)*

---

搞清楚了 MCP 这一条边，你可能已经发现市面上的协议名词越来越多了：**MCP、AG-UI、A2A、ACP** 满天飞——下一篇我们就画一张全景图，讲透**为什么生态偏偏分裂出这四套协议，而不是搞一个“大一统标准”**。

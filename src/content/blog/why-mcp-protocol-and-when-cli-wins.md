---
title: 07｜查询一次 PR 的改动文件，MCP 和命令行分别传了什么？
description: 用同一个 PR 核对工具发现、参数校验、标准流和 HTTP 报文。逐行解析含日志的响应，再按明确假设计算模型输入。
pubDate: 2026-12-30T12:15:00+08:00
category: 工程
tags: [Agent 生态, MCP, JSON-RPC, CLI, 工具协议]
coverTheme: mcp-cli
series: agent-ecosystem
seriesOrder: 7
seriesStage: '卷三 · 工具接入、多方协议与浏览器定位'
---

要查第 42 号合并请求（Pull Request，简称 PR）改了哪些文件，编辑器可以启动一个工具进程，给它写入下面这一行。这里约定双方都支持模型上下文协议（Model Context Protocol，MCP）2026-07-28。

```json title="发给工具进程的请求 · 行尾另有一个换行符"
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"list_pr_files","arguments":{"pr":42},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}
```

```json title="工具进程返回的示例结果"
{"jsonrpc":"2.0","id":7,"result":{"resultType":"complete","content":[{"type":"text","text":"src/pay.ts"}]}}
```

先找两个 `7`。它们把同一次请求和响应关联起来。再读 `content[0].text`，本例只有一个文件 `src/pay.ts`。如果工作目录已经关联目标仓库，也可以用 GitHub 的命令行接口（Command Line Interface，CLI）查询。

```sh title="需要已安装并获准访问该仓库的 GitHub CLI"
gh pr view 42 --json files --jq '.files[].path'
```

这两种做法都能得到路径。差别在于，**调用方怎样知道有哪些操作、参数该怎么填、输出该怎么读**。

## 一、工具从哪里来

运行编辑器的应用是宿主（Host），其中的 MCP 客户端负责收发协议消息。宿主启动的另一个程序称为子进程，这里由它提供工具服务。`stdio` 指进程的三条标准流。站在子进程一侧看，`stdin` 接收输入，`stdout` 发送结果，`stderr` 输出诊断信息。

[JSON-RPC 2.0](https://www.jsonrpc.org/specification) 用 JSON 表示远程方法调用。`method` 指定方法，`params` 包含参数，`id` 用来等候匹配的响应。MCP 再规定了 `tools/list`、`tools/call` 等方法的具体含义。客户端可以先问服务端有哪些工具。

```json title="发现请求 · 允许的扩展能力为空"
{"jsonrpc":"2.0","id":6,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}
```

```json title="响应中的一个工具定义 · 展开排版"
{
  "name": "list_pr_files",
  "inputSchema": {
    "type": "object",
    "properties": { "pr": { "type": "integer", "minimum": 1 } },
    "required": ["pr"]
  }
}
```

`inputSchema` 是描述输入结构的 JSON Schema。客户端从 `result.tools` 读到它，便能在调用前拒绝 `{}` 或 `{"pr":"42"}`。服务端还要独立校验参数和仓库访问权限。模型生成了格式正确的参数，仍然可能请求了无权读取的仓库。

## 二、日志写到哪里会影响结果

[本地 stdio 传输](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio) 规定每条消息编码为一行 UTF-8 文本，消息内部的换行要转义。按行区分消息是这项传输约定。一次系统读取可能只有半行，也可能有多行。

```js title="Node.js · 读取已经启动的子进程，演示对非法行报错后继续"
import { createInterface } from 'node:readline'

child.stderr.pipe(process.stderr)
for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    console.error('stdout 中出现了非 JSON 行')
    continue
  }
  dispatch(message)
}
```

这里的 `dispatch` 还需检查消息结构，区分通知、错误和结果，再按 `id` 找到等待中的调用。假设服务先用 `console.log("db connected")` 写日志，再返回开头的结果。第一行无法解析，第二行仍然是有效响应。客户端可以像本例一样记录错误，也可以按自身策略关闭连接。

服务端应让所有日志写入 `stderr`，例如使用 `console.error`。仅替换 `console.log` 管不住依赖库直接写 `process.stdout`。退出前也要等写入完成，强制退出可能截断最后一行。

<div class="demo-mount" data-demo="mcp-wire"></div>

勾选日志写入 `stdout`，逐步运行到第一行报错，再读下一行。取消勾选后，诊断信息还在，客户端只需解析一行。

## 三、远程调用使用哪一版 HTTP

把开头的 JSON 请求作为下面这个 HTTP POST 的正文。`Accept` 声明客户端支持一次返回 JSON，或通过服务器发送事件（Server-Sent Events，SSE）逐条接收进度和最终响应。`Mcp-Method`、`Mcp-Name` 和版本头必须与正文一致。

```http title="2026-07-28 · 关键请求头，正文见开头"
POST /mcp HTTP/1.1
Host: tools.example
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: list_pr_files
```

| 规范版本 | 如何开始 | 服务端怎样回传消息 |
| :--- | :--- | :--- |
| [2024-11-05 · HTTP + SSE](https://modelcontextprotocol.io/specification/2024-11-05/basic/transports) | 先建立 SSE 连接，读取 `endpoint` 事件给出的 POST 地址 | 请求发往该地址，响应经原 SSE 连接返回 |
| [2025-11-25 · Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) | 向同一端点 POST `initialize`。服务端可分配 `Mcp-Session-Id` | POST 可返回 JSON 或 SSE。独立 GET 流可选，不提供时可返回 405 |
| [2026-07-28 · Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) | 每个请求的 `params._meta` 携带版本和客户端能力，取消初始化握手与协议级会话 | 每次 POST 对应自己的响应，取消独立 GET 流。长订阅可发 `subscriptions/listen` |

Streamable HTTP 于 2025-03-26 引入。排查旧客户端时，先核对双方版本。2026 版可以调用 `server/discover` 查询服务能力，跨版本探测和回退规则见[版本兼容说明](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)。

![MCP 三条标准流的方向、不同版本的 HTTP 请求与工具输入估算](/images/ecosystem/07-mcp-transport-and-cli.svg)

## 四、怎样比较模型实际读到的内容

假设 [`gh pr view`](https://cli.github.com/manual/gh_pr_view) 的 `--json files` 输出如下。开头命令中的 `--jq` 在本地从每个文件对象选出 `path`，模型可以只收到这一列。

```json title="示例数据 · 过滤前"
{"files":[{"path":"src/pay.ts","additions":3,"deletions":1}]}
```

**发现工具、把定义发给模型、执行工具**发生在不同时间。客户端可以缓存 120 份定义，只把选中的一份提供给模型。Token 是模型分词器划分的输入单位。演示假设每份定义占 220 个 Token，全部提供就是 `120 × 220 = 26,400`。若先用 650 个 Token 描述检索方式，再给一份定义，本轮合计 870。只给一段命令说明则假设为 120。三项均未计后续帮助文本和工具结果。

已有固定命令、已授权的运行环境和稳定的输出字段时，可以直接传入参数数组运行 CLI。多个客户端需要动态发现操作、协商能力和校验结构时，可以提供 MCP 服务。比较实际成本时，把相同任务的每一轮模型输入、工具结果和失败重试都记录下来，用同一分词器计数。

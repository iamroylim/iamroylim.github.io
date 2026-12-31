---
title: 08｜编辑器、工具、审查服务和网页怎样共同处理一次修改？
description: 从检查 pay.ts 的请求开始，用 ACP、MCP、A2A v1.0 与 AG-UI 的实际字段跟踪会话、补充输入和审批恢复。
pubDate: 2026-12-30T12:20:00+08:00
category: 工程
tags: [Agent 生态, MCP, AG-UI, A2A, ACP, 协议架构]
coverTheme: protocol-layers
series: agent-ecosystem
seriesOrder: 8
seriesStage: '卷三 · 工具接入、多方协议与浏览器定位'
---

在编辑器输入「检查 pay.ts」，编辑器把这条请求发给编程 Agent，也就是接收任务并决定下一步操作的程序。

```json title="Agent Client Protocol（ACP）· 已创建会话 s1"
{"jsonrpc":"2.0","id":1,"method":"session/prompt","params":{"sessionId":"s1","prompt":[{"type":"text","text":"检查 pay.ts"}]}}
```

`sessionId` 指向已有会话，`prompt` 是用户提供的内容块数组。`id:1` 只标识这次请求。同一个编辑器会话可以连续发出许多次请求。

假设程序接下来要核对订单表、请独立服务审查改动，再让用户在网页上批准修改。逐条看这些消息，先确认**谁在等谁的哪一份结果**。

| 发起方 → 接收方 | 本例使用的协议 | 需要继续关联的对象 |
| :--- | :--- | :--- |
| 编辑器 → 编程 Agent | [ACP · Agent Client Protocol](https://agentclientprotocol.com/protocol/v1/prompt-turn) | 会话 `s1` 与本次请求 `1` |
| 编程 Agent → 工具服务 | [MCP · 模型上下文协议](/posts/why-mcp-protocol-and-when-cli-wins/) | 工具请求 `7` |
| 编程 Agent → 审查 Agent | [A2A · Agent2Agent](https://a2a-protocol.org/latest/specification/) | 审查任务 `t1` 和上下文 `c1` |
| 应用服务 ↔ 审批网页 | [AG-UI · Agent User Interaction Protocol](https://docs.ag-ui.com/introduction) | 网页线程 `th1`、运行 `r1/r2`、待答事项 `i1` |

这些标识来自不同系统。应用自己保存它们的关联。可以按需选择这些协议，并没有强制的调用顺序。

## 一、先分清编辑器会话和工具调用

[ACP 文件接口](https://agentclientprotocol.com/protocol/v1/file-system)和终端接口要看初始化时客户端声明了哪些能力。用户在消息里写了文件名，编程 Agent 仍要核实能否读文件、是否需要额外授权。假设它读到代码使用了 `orders.status`，便可向工具服务询问字段。

```json title="MCP 2026-07-28 · 查询 orders 表"
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"describe_table","arguments":{"table":"orders"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}
```

```json title="本次调用成功返回两个字段"
{"jsonrpc":"2.0","id":7,"result":{"resultType":"complete","content":[{"type":"text","text":"id,status"}]}}
```

`table` 是工具的输入，放在 `params.arguments`。如果工具还需要通过表单向用户补充数据库名，客户端须先在 `io.modelcontextprotocol/clientCapabilities` 中声明 `elicitation: { form: {} }`，2026 版服务端才能据此返回 `resultType:"input_required"` 请求补充信息（上例能力为空，只处理完整参数调用）。长任务还可按双方支持情况使用 [Tasks 扩展](https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks)。不能根据一次调用的耗时来区分协议。

## 二、让审查服务保留同一项任务

审查服务公开的 Agent Card 是一份描述能力和通信地址的文档。读取 `GET https://review.example/.well-known/agent-card.json` 后，从 `supportedInterfaces` 选择双方支持的协议版本和传输方式，并核对地址与身份要求。

```json title="A2A v1.0 · Agent Card 节选"
{"supportedInterfaces":[{"url":"https://review.example/a2a","protocolBinding":"JSONRPC","protocolVersion":"1.0"}]}
```

```http title="向卡片声明的接口提交任务 · 省略认证头"
POST /a2a HTTP/1.1
Host: review.example
A2A-Version: 1.0
Content-Type: application/json

{"jsonrpc":"2.0","id":8,"method":"SendMessage","params":{"message":{"role":"ROLE_USER","messageId":"m8","parts":[{"text":"审查 pay.ts，字段为 id,status"}]}}}
```

本例等待服务端提出问题。若希望任务创建后尽快返回当前状态，可在 `params.configuration` 设置 `returnImmediately:true`，再通过查询或订阅跟踪进展。下面是任务需要输入时的结果。

```json title="审查服务需要调用方补充分支"
{
  "jsonrpc": "2.0", "id": 8,
  "result": {
    "task": {
      "id": "t1", "contextId": "c1",
      "status": {
        "state": "TASK_STATE_INPUT_REQUIRED",
        "message": {"role":"ROLE_AGENT","messageId":"q1","parts":[{"text":"哪个分支？"}]}
      }
    }
  }
}
```

下一次仍向 `/a2a` 发 `SendMessage`。为新消息分配 `m9`，把已有任务和上下文放回 `message`。若只发一句「main」，服务端可能创建另一项任务。

```json title="继续 t1 · 仍带 A2A-Version 1.0 请求头"
{"jsonrpc":"2.0","id":9,"method":"SendMessage","params":{"message":{"role":"ROLE_USER","messageId":"m9","taskId":"t1","contextId":"c1","parts":[{"text":"main"}]}}}
```

当 `result.task.status.state` 变为 `TASK_STATE_COMPLETED`，应用可以读取审查结果。旧资料中的 `message/send` 属于早期协议，迁移时还需核对[接口声明和枚举的变化](https://a2a-protocol.org/latest/whats-new-v1/)。

![四种协议各自的发送方、接收方、方法和关联标识](/images/ecosystem/08-four-protocols-map.svg)

## 三、审批结束后怎样继续

AG-UI 规定应用与界面交换的事件及输入结构，可以通过服务器发送事件（SSE）等方式传输。一次运行是服务端处理一次输入的过程。一个线程可以包含多次运行。下面省略运行开始事件，先看应用提出的工具调用。

```jsonl title="运行 r1 · 参数收齐后等待审批，尚未修改文件"
{"type":"TOOL_CALL_START","toolCallId":"call1","toolCallName":"apply_diff"}
{"type":"TOOL_CALL_ARGS","toolCallId":"call1","delta":"{\"file\":\"pay.ts\"}"}
{"type":"TOOL_CALL_END","toolCallId":"call1"}
{"type":"RUN_FINISHED","threadId":"th1","runId":"r1","outcome":{"type":"interrupt","interrupts":[{"id":"i1","reason":"tool_call","toolCallId":"call1"}]}}
```

`TOOL_CALL_END` 表示提案参数发送完毕。`RUN_FINISHED` 的 `outcome` 说明这次运行以等待输入结束。网页显示待审批的具体改动，用户同意后，在同一个线程开启新的运行。

```json title="AG-UI v1.0 RunAgentInput · 使用新 runId，携带累积消息与状态并回答 i1"
{"version":"1.0","threadId":"th1","runId":"r2","messages":[{"id":"m1","role":"user","content":"修改 pay.ts 的订单状态判断"},{"id":"m2","role":"assistant","toolCalls":[{"id":"call1","function":{"name":"apply_diff","arguments":"{\"file\":\"pay.ts\"}"}}]}],"tools":[{"name":"apply_diff"}],"context":[],"state":{"file":"pay.ts","pendingInterruptId":"i1"},"forwardedProps":{},"resume":[{"interruptId":"i1","status":"resolved","payload":{"approved":true}}]}
```

按 [AG-UI v1.0 中断与恢复规范](https://docs.ag-ui.com/spec/1.0/basic/patterns/interrupt-resume)，客户端发包前就应校验 `resume` 是否覆盖全部未决的 `interruptId`（若传入错误的 `i2`，客户端直接拒绝发送，不会进入 `RUN_STARTED`）。服务端收到后再次核对操作者、线程、待审批项和改动版本，再按决定执行。拒绝也可以是 `resolved`，此时 `approved:false`。服务端完成原提案后返回原 `toolCallId` 的结果。

```json title="运行 r2 中的工具结果"
{"type":"TOOL_CALL_RESULT","messageId":"res1","toolCallId":"call1","role":"tool","content":"已应用修改"}
```

<div class="demo-mount" data-demo="protocol-router"></div>

第一次按顺序播放，观察 `s1` 如何回到空闲。再勾选「恢复时改错 interruptId」，此时 `i1` 仍然等待用户回答，`call1` 没有执行。

## 四、按通信双方选择接口

```ts title="只为当前这一次通信选择协议"
type Need = 'editorSession' | 'tool' | 'remoteTask' | 'webInteraction'

function protocolFor(need: Need) {
  switch (need) {
    case 'editorSession': return 'ACP'
    case 'tool': return 'MCP'
    case 'remoteTask': return 'A2A'
    case 'webInteraction': return 'AG-UI'
  }
}
```

这个函数的输入是应用已经确认的交互需求。若审查逻辑只是进程内的一次函数调用，就可以直接调用。只有对方也实现对应协议、版本和能力时，上表中的接口才适用。

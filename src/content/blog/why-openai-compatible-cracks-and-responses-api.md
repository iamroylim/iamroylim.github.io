---
title: 03｜Chat Completions 和 Responses 怎样返回工具调用？
description: 并行读取 a.ts 和 b.ts，跟踪工具下标、调用 ID、参数增量和用量帧，再对照 Responses 与 Claude Messages 的字段。
pubDate: 2026-12-30T11:50:00+08:00
category: 工程
tags: [Agent 生态, OpenAI API, Responses API, Reasoning, 模型适配]
coverTheme: api-compat
series: agent-ecosystem
seriesOrder: 3
seriesStage: 卷一 · HTTP 流式响应、页面渲染与模型接口
---

```json title="输入 · Chat Completions 请求节选"
{
  "messages": [{"role":"user","content":"读取 a.ts 和 b.ts，查找 ERR_4092"}],
  "tools": [{
    "type":"function",
    "function":{
      "name":"read_file",
      "parameters":{
        "type":"object",
        "properties":{"path":{"type":"string"}},
        "required":["path"],
        "additionalProperties":false
      }
    }
  }],
  "stream":true,
  "stream_options":{"include_usage":true}
}
```

```json title="输出 · 第一条数据帧的 JSON 正文，省略模型和时间字段"
{
  "choices": [{
    "index":0,
    "delta":{"tool_calls":[
      {"index":0,"id":"call_A","type":"function","function":{"name":"read_file","arguments":"{\"path\":\"a"}},
      {"index":1,"id":"call_B","type":"function","function":{"name":"read_file","arguments":"{\"path\":\"b"}}
    ]},
    "finish_reason":null
  }]
}
```

接下来两条数据帧里的 `arguments` 都是 `.ts"}`。第一条的工具下标为 1，第二条为 0。最终应有两条可独立核对的记录。

| 调用 ID | 工具下标 | 拼接后的参数 |
| :--- | ---: | :--- |
| `call_A` | 0 | `{"path":"a.ts"}` |
| `call_B` | 1 | `{"path":"b.ts"}` |

工具调用是模型返回的函数名和参数请求。模型还没有读取文件，执行权在应用。上游指返回报文的模型服务。上游 ID 是它分配给本次调用的标识，稍后应用需要带着它交回结果。

## 一、两个 index 分别标记什么？

`choices` 是候选回答数组，外层 `index` 选中某个回答。`delta` 表示这个回答本次新增的内容。内层 `tool_calls[].index` 指定回答中的第几次工具调用。上面的数据只有一个候选回答，却同时有两个调用。

外层 JSON 已经合法，里面的 `function.arguments` 仍是未完成的字符串。先解析外层，按下标追加字符串，正常结束后再解析内层。下面的 TypeScript 示例每轮新建一份记录，只接受候选 0。

```ts title="按工具下标归并参数 · 遇到归属不明的增量立即停止"
type Part = {
  index?: number
  id?: string
  function: { name?: string; arguments?: string }
}
type Call = { id?: string; name?: string; raw: string }
const slots = new Map<number, Call>()

function append(choiceIndex: number, part: Part) {
  if (choiceIndex !== 0) throw Error('本例只处理候选 0')
  const i = part.index
  if (i === undefined || !Number.isInteger(i) || i < 0) throw Error('缺少有效工具下标')
  const call: Call = slots.get(i) ?? { raw: '' }
  if (part.id && call.id && part.id !== call.id) throw Error('调用 ID 冲突')
  if (part.function.name && call.name && part.function.name !== call.name) throw Error('工具名冲突')
  call.id ??= part.id
  call.name ??= part.function.name
  call.raw += part.function.arguments ?? ''
  slots.set(i, call)
}
```

同时接收多个候选时，要把候选下标和工具下标一起作为键。不能用 `slots.size - 1` 推断归属。上例中两条记录都已建立，这个表达式永远得到 1，最后一次追加会把 A 的结尾写进 B。上游缺少 ID 时，可以保留本地错误记录，但不能伪造一个 ID 回传。

<div class="demo-mount" data-demo="openai-adapter"></div>

先运行「Chat 并行」，再切换到「缺少下标」「缺少 ID」与「被截断」。观察最后一列。`tool_ready` 是本例通过检查后生成的内部记录，演示不会读取真实文件。

## 二、工具结束和用量统计分开发送

```text title="Chat Completions · 两条事件的 data 字段"
data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}

data: {"choices":[],"usage":{"prompt_tokens":812,"completion_tokens":44,"total_tokens":856}}


```

`finish_reason` 说明候选为何结束。`tool_calls` 表示生成了工具请求，仍要检查 ID、工具名、原始参数和文件权限。`length` 表示到达长度限制，即使局部参数看起来合法，也不能把这一轮当成正常完成。`stop` 通常表示普通回答结束。

[Chat Completions 的流式用量选项](https://developers.openai.com/api/reference/resources/chat)允许单独发送 `usage`。输入 812、输出 44，合计 856 个 Token（模型处理文本的编码单元）。先读取用量，再遍历 `choices`，这样空数组也不会报错。断线时可能收不到用量，应记录为未知。

执行后，把助手原始的工具调用消息和对应结果放回对话。A 的结果消息可以写成 `{"role":"tool","tool_call_id":"call_A","content":"找到 ERR_4092"}`。B 有自己的结果消息。

## 三、Responses 和 Messages 怎样标记同一次调用？

![Chat Completions、Responses 与 Claude Messages 的调用标识、参数事件和回传字段](/images/ecosystem/03-completions-vs-responses.svg)

[Responses](https://developers.openai.com/api/docs/guides/function-calling/) 把一次响应拆成多个输出项。先记录函数输出项的 `id` 与 `call_id`，接着按事件里的 `item_id` 找到它。下面每行只保留和参数有关的字段。

```text title="Responses · 事件 JSON 节选"
{"type":"response.output_item.added","output_index":0,"item":{"type":"function_call","id":"fc_1","call_id":"call_A","name":"read_file","arguments":""}}
{"type":"response.function_call_arguments.delta","item_id":"fc_1","output_index":0,"delta":"{\"path\":\"a.ts\"}"}
{"type":"response.function_call_arguments.done","item_id":"fc_1","output_index":0,"arguments":"{\"path\":\"a.ts\"}"}
```

`done` 提供完整参数，可与累计值核对，不能再追加一次。确认响应成功结束、检查并执行工具后，下一次输入用 `{"type":"function_call_output","call_id":"call_A","output":"找到 ERR_4092"}`。`fc_1` 只能定位输出项。使用 `previous_response_id` 关联前一轮时，应用依然可以按自己的审计和保留策略保存本地记录。

[Claude Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) 用 `content_block_start` 登记工具内容块，用相同 `index` 收集 `input_json_delta.partial_json`。等待内容块结束并核对 `stop_reason`，再用 `tool_result.tool_use_id` 引用原始 `tool_use.id`。示例从 `message_start.message.usage` 读取输入量，从 `message_delta.usage` 读取累计输出量，不能把累计值再相加。

## 四、切换接口时先检查哪些字段？

![从一个工具请求逐项检查消息结构、工具声明、流事件、调用标识和结束原因](/images/ecosystem/03-openai-compat-cracks.svg)

所谓兼容接口，通常指支持某种请求格式。可以用上面的两次文件读取作为契约测试，逐项对照。

1. **消息与工具声明。** Claude Messages 使用顶层 `system` 和工具的 `input_schema`。Chat 的工具定义在 `function` 下，Responses 的函数定义直接放在工具项上。只合并相邻的用户消息不能完成这些转换。
2. **历史记录。** [DeepSeek 思考模式](https://api-docs.deepseek.com/guides/thinking_mode/) 的工具续调需要按文档保留 `reasoning_content`。[OpenAI 推理项](https://developers.openai.com/api/docs/guides/reasoning)在特定无状态用法中可携带 `encrypted_content`。Claude 的思考块签名与 Gemini 的 `thoughtSignature` 各自属于原接口，按对应模型要求保留，不跨接口替换。
3. **结果与失败。** 验证同一请求下交错到达的两组参数、异常结束、空候选数组和缺失用量。某个端点无法表达原始调用记录时，应明确拒绝该次迁移。

跨厂商续聊是这里的独立示例。[模型网关与路由](/posts/agent-model-gateway-and-routing/) 里的 tiny-agent 实现了 OpenAI 兼容端点与 Ollama 的接入，是否能切换还取决于失败阶段及已有输出，不能据此推断任意两家接口都能直接续聊。

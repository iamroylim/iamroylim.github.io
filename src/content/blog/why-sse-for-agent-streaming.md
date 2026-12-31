---
title: 01｜浏览器怎样逐段读取 SSE 响应，并处理断线与取消？
description: 发送一次错误码查询，把「你」分成两段字节，观察解码、分行、事件派发、重连与取消各自改变了什么。
pubDate: 2026-12-30T11:30:00+08:00
category: 工程
tags: [Agent 生态, SSE, WebSocket, 流式传输, HTTP]
coverTheme: sse-wire
series: agent-ecosystem
seriesOrder: 1
seriesStage: 卷一 · HTTP 流式响应、页面渲染与模型接口
---

```http title="请求节选 · 省略 Host 与正文长度"
POST /chat HTTP/1.1
Content-Type: application/json
Accept: text/event-stream

{"question":"ERR_4092 怎么解决？"}
```

```text title="同一次响应的开头与结尾 · 中间四条增量略去"
HTTP/1.1 200 OK
Content-Type: text/event-stream

id: 101
event: delta
data: {"text":"你"}

id: 102
event: delta
data: {"text":"可以先"}

data: [DONE]


```

浏览器先显示「你」，再显示「你可以先」。完整回答是「你可以先核对支付请求标识与参数。」这里的 `ERR_4092` 是示例支付系统的错误码。两次页面更新只用了一次 HTTP 请求。

**SSE（Server-Sent Events，服务端发送事件）规定了怎样把文本分成一条条事件。** `id` 标记事件编号，`event` 给事件命名，`data` 存放内容。`delta` 表示新增文字，`[DONE]` 表示本次回答结束，两者都是本例约定。最后一行按字节写成 `data: [DONE]\n\n`，只有一个换行时，连接结束也不会触发最后这次派发。

## 一、先判断延迟发生在哪里

如果你的本地服务实现了上面的接口，可以用 [curl](https://curl.se/docs/manpage.html) 对照浏览器和终端。`-i` 显示响应头，`-N` 关闭 curl 自己的输出缓冲。

```bash title="在本地接口上观察每条事件的到达时间"
curl -iN http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' \
  -d '{"question":"ERR_4092 怎么解决？"}'
```

先直连应用，再通过反向代理访问。反向代理是接收并转发请求的中间服务。如果直连能逐条看到数据，经代理却一次出现整段，检查代理缓冲和压缩设置。如果终端正常，页面仍不更新，就检查浏览器的解码、事件处理与渲染。

<div class="demo-mount" data-demo="sse-pipeline"></div>

先选 SSE，逐步执行。再分别勾选代理缓冲和独立解码。两项同时启用时，浏览器在响应末尾才读到字节，首字仍会乱码。缓冲改变**何时**收到字节，解码方式决定**怎样**处理字节。示例的等待时间与分段位置均为预设。

## 二、从字节还原出一条事件

UTF-8 是把字符编码成字节的规则。「你」占三个字节，十六进制表示为 `E4 BD A0`。浏览器第一次可能只读到 `E4 BD`，下一次才读到 `A0`。同一个 `TextDecoder` 可以保留未完成的序列。

```js title="可在浏览器控制台运行"
const decoder = new TextDecoder()
decoder.decode(Uint8Array.of(0xe4, 0xbd), { stream: true }) // ""
decoder.decode(Uint8Array.of(0xa0), { stream: true })       // "你"
decoder.decode()                                          // ""
```

再看分行。假设第一次读到 `data: {"te`，第二次读到 `xt":"你"}\n\n`。前半行还不能作为 JSON（用文本表示对象等数据的格式）解析。下面的函数只处理本例的 `delta` 和结束标记，调用方传入 `fetch` 返回的响应和追加文字的回调。

```ts title="浏览器读取示例 · 仅处理本接口约定的事件"
async function readAnswer(res: Response, append: (text: string) => void) {
  const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!res.ok || type !== 'text/event-stream' || !res.body) throw Error('响应类型或状态错误')
  const decoder = new TextDecoder()
  let buffer = '', name = ''
  let data: string[] = []
  for await (const bytes of res.body) {
    buffer += decoder.decode(bytes, { stream: true })
    for (;;) {
      const end = buffer.search(/[\r\n]/)
      if (end < 0 || (buffer[end] === '\r' && end + 1 === buffer.length)) break
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + (buffer.startsWith('\r\n', end) ? 2 : 1))
      if (line === '') {
        const payload = data.join('\n')
        if (payload === '[DONE]') return
        if (name === 'delta' && data.length) append(JSON.parse(payload).text)
        name = ''
        data = []
      } else if (line.startsWith('event:')) name = line.slice(6).replace(/^ /, '')
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
  }
  decoder.decode()
  throw Error('未收到完整结束事件')
}
```

这里约定服务端用 `\n` 或 `\r\n` 结束每一行。末尾单独的 `\r` 会暂留，等下一段确认是否组成 `\r\n`。通用实现还要处理单独回车结束的最后一行、无冒号字段、`id` 和重连间隔等细节，见 [SSE 解析规范](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation)。同一事件的多行 `data` 之间应插入换行，空行才触发派发。

## 三、为什么这里用 HTTP 响应流？

问题一次提交，回答沿一个方向返回。用 `fetch` 可以带上 POST 正文，按 SSE 格式自行处理响应。浏览器原生的 `EventSource` 会处理 SSE 分行与自动重连，适用于用 GET 订阅已有任务的场景，不能直接设置本例的 POST 正文。

![六种传输方式的消息方向、边界和连接生命周期](/images/ecosystem/01-streaming-6-protocols.svg)

| 需要的交互 | 可以采用的方式 |
| :--- | :--- |
| 订阅带名称和编号的通知 | SSE。原生 EventSource 可在断线后尝试重连 |
| 单向返回一组 JSON 对象 | NDJSON，每行一份独立 JSON，事件编号与恢复方式由应用规定 |
| 双方随时主动发消息 | WebSocket，建立连接后双向发送消息，应用约定取消与重连 |
| 已有强类型的远程函数调用 | gRPC 使用服务定义描述方法与消息。浏览器可用 gRPC-Web 或 [Connect](https://connectrpc.com/docs/faq/) 支持的请求方式 |
| 音视频会话内传输数据 | [WebRTC 数据通道](https://www.rfc-editor.org/rfc/rfc8831.html) 支持可靠与部分可靠传输，需要先建立对等连接 |
| 只需间歇查询任务进度 | 短轮询按间隔请求，可复用 HTTP 连接。长轮询让服务端等到有更新或超时才返回，客户端再发下一次请求 |

## 四、代理缓冲、慢客户端和断线分别怎么处理？

![从应用写入到页面解码，以及停止读取后向上游传播取消信号](/images/ecosystem/01-sse-production-traps.svg)

**应用写得太快。** 在 Node.js 中，`res.write(chunk)` 返回 `false` 表示本次内容已交给写入缓冲区，但应暂停继续写入，等 `drain` 事件再恢复。这种限制生产速度的机制叫背压。等待时也要处理连接关闭和错误，避免一直等下去。

**代理没有及时发出。** [Nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering) 可在相应路径配置 `proxy_buffering off`，或在代理允许时由应用返回 `X-Accel-Buffering: no`。压缩也可能累积数据，需分别验证。`Cache-Control: no-cache` 允许存储但复用前要重新验证，`no-transform` 限制中间服务改写内容，两者都不能替代关闭代理缓冲。`Connection: keep-alive` 只适用于 HTTP/1.x，[HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html#section-8.2.2) 禁止这类连接专用头。

**多标签页排队。** HTTP/1.1 下浏览器常见的同源连接限制是 6 条，具体取决于实现。HTTP/2 可以在一条连接上同时传输多个请求，并发流数量由双方协商。排查时先看请求有没有发出。

**意外断线。** 最后一条已处理的编号为 102 时，原生 EventSource 重连可发送 `Last-Event-ID: 102`。使用 `fetch` 要自行保存编号和恢复请求。服务端要能查到后续记录，客户端要能去重。直接重复创建任务的 POST 可能重复执行，应按已有任务编号恢复。[Redis 通知与 SSE 断线恢复](/posts/agent-realtime-sse-and-redis-bellringer/) 中能补读的是已保存的事件，临时文字预览仍可能丢失。

**主动停止。** `AbortController.abort()` 会把关联的 `AbortSignal` 取消信号置为已触发。浏览器把信号交给 `fetch`，服务端检测到响应提前关闭后，也要取消它向上游模型服务发出的请求。远端何时停止计算和计费，仍需查询服务记录。WebSocket 可以约定单独的取消消息，短轮询停止查询后，后台任务则可能继续运行。

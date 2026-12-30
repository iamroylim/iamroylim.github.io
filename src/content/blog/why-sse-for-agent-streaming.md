---
title: 01｜为什么流式输出选了 SSE，而不是 WebSocket、gRPC 或长轮询？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 01 篇：用大白话横向对比 6 种流式传输方案的优劣，通过可运行交互 Demo、原理图与精简伪代码，拆解 SSE 胜出的底层逻辑，以及 Nginx 吞字、6 连接死锁、中文裂成乱码与断流省钱的实战坑。
pubDate: 2026-12-30T11:30:00+08:00
category: 工程
tags: [Agent 生态, SSE, WebSocket, 流式传输, HTTP]
coverTheme: sse-wire
series: agent-ecosystem
seriesOrder: 1
seriesStage: 卷一 · 通信与呈现
---

写 AI 应用的第一天，大家都会顺手在 SDK 里加上一行 `stream: true`，浏览器里立刻出现酷炫的“打字机效果”。

顺手归顺手，但你有没有停下来想过几个很少有人细问的问题：

- 同样是把数据“一点一点”推到浏览器，市面上明明有 **WebSocket、gRPC Streaming、HTTP Chunked (NDJSON)、WebRTC、长轮询** 一堆成熟方案——**为什么全世界的 AI 大模型和 Agent，几乎清一色选了 15 年前的老协议 SSE？**
- 为什么本地 `localhost` 上打字机顺滑得像德芙，一部署到测试或生产环境，就经常**憋 10 秒没反应，然后“砰”一口气把整段话吐出来**？
- 为什么用户只是顺手关掉了网页，你的大模型账单还在后台疯狂扣钱？

这篇文章不掉书袋，我们先把 6 种传输方案拉到台面上做一次大白话对比，再把一个**可点击运行的链路 Demo** 放进正文里，让你亲眼看着数据是怎么从大模型流到浏览器、又是怎么在半路被卡住的。

![六种流式传输方案全景对比图：SSE、WebSocket、NDJSON、gRPC、WebRTC 与长轮询](/images/ecosystem/01-streaming-6-protocols.svg)

## 一、先做一次“大白话选型”：为什么最后赢家是 SSE？

很多人学网络编程时有个直觉：“要做实时推送？上 WebSocket 啊，全双工多高级！”

但如果你站在**大模型怎么生成文字**这个第一性原理上看，就会发现 WebSocket 反而“用力过猛”了：

- **大模型的说话方式天生是单向的**：你把一段 Prompt 发出去，接下来 5 到 60 秒里，全是服务端一个 Token 接一个 Token 往外吐，前端根本不需要每秒给服务端发几十条反向指令。
- **SSE 就像收音机直播，WebSocket 像拉一条电话专线**：听广播只需要一条普通 HTTP 响应通道，浏览器连着听就行；拉电话专线则要双方握手升级协议、后端常驻记住这条连接、网关还得专门开长连接粘性，只为了单向念一段文字，运维成本直接翻倍。

把 6 种常见流式传输方案放在一张表里对比，优劣一眼就能看清：

| 方案 | 大白话比喻 | 通信方向 | 过 Nginx / CDN / 边缘函数 | 协议自带能力 | 在 Agent 里的最佳位置 | 为什么没通吃 / 核心短板 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SSE (`text/event-stream`)** | 收音机单向广播 | 服务端 → 前端 | **极佳**（纯 HTTP 响应） | 原生支持 `event`、`id`、`: ping` 心跳注释 | **文本/工具流输出事实标准** | 不能单连接双向发消息；原生 `EventSource` 不支持 `POST` 和自定义 Header |
| **WebSocket (`wss`)** | 拉一条双工电话专线 | 双向随时插嘴 | **较差**（有状态长连，扩缩容与 K8s 滚动发布麻烦） | 极低帧头，支持二进制 | **实时语音打断、协同画布、本地 IM 出站隧道** | 需自己写心跳、重连、断点补发；单向吐字场景属于杀鸡用牛刀 |
| **HTTP Chunked + NDJSON** | 按换行符 `\n` 一行行扔纸条 | 服务端 → 前端 | **极佳**（纯 HTTP 响应） | 几乎为零，省掉 `data:` 前缀 | **Ollama 本地模型、后端服务间极简流** | 没有标准注释心跳行（容易被中间网关空闲掐断），也没标准 `id` 续传语义 |
| **gRPC / Connect Streaming** | 工厂内部集装箱专线 | 单向 / 双向皆可 | 浏览器端需网关转译，普通抓包不直观 | Protobuf 强类型、HTTP/2 极高吞吐 | **微服务内网**（网关 ↔ 推理引擎 / Worker ↔ 沙箱） | 面向开放生态与前端调试门槛太高，curl 看不了明文 |
| **WebRTC** | 微信实时语音通话 | 双向（UDP 优先） | 需 STUN / TURN 穿透，部署最重 | 天然抗弱网抖动、毫秒级低延迟 | **端到端语音/视频多模态 Agent** | 为了不卡宁愿丢包，文本和代码绝不允许丢字 |
| **短轮询 / 长轮询** | 每隔 1 秒跑去问“写完没” | 前端反复拉取 | **100% 穿透**最古董的企业防火墙 | 零学习成本 | **受限内网或防火墙掐流时的降级兜底** | 没法做丝滑逐字输出，高并发空转白耗服务器资源 |

你看，SSE 胜出并不是因为它“技术最炫酷”，恰恰是因为它**足够克制**：

1. **它是 100% 合法的普通 HTTP 响应**：不用搞 `101 Switching Protocols` 协议升级，现有的 HTTPS 证书、鉴权中间件、负载均衡、Cloudflare Workers / Vercel Edge 全都天生认识它。
2. **协议简单到用肉眼都能调试**：你拿 `curl -N` 就能直接看到服务端吐出来的明文，排查线上问题比拆二进制帧省十倍力气。
3. **自带两个极贴心的“免费零件”**：一行以冒号开头的 `: ping` 注释专门用来保活防断连；一个 `id:` 字段配合请求头 `Last-Event-ID` 天然支持断网续传。

*(如果你想知道在分布式多进程架构里，`Last-Event-ID` 怎么配合 PostgreSQL 和 Redis 把断网漏掉的字无缝补齐，可以直接看专栏一第 02 篇 [跨模块连接协议：Redis 门铃、打字机 Delta 转发与 SSE 断点续传](/posts/agent-realtime-sse-and-redis-bellringer/)。)*

## 二、点一下试试：亲眼看数据怎么流，又怎么在半路翻车

光看文字太抽象。下面这个交互演示直接模拟了 **A（上游 LLM）→ B（你的业务后端）→ C（Nginx/CDN 网关）→ D（浏览器）** 的整条链路。

建议你按这个顺序点 3 次体验一下：
1. 先直接点 **「运行一次请求」**，看正常 SSE 怎么逐字透传；
2. 勾选 **「开启 Nginx 缓冲」** 或 **「漏传 `stream: true`」** 再运行，看生产环境最经典的“憋大招”和中文乱码 &#xFFFD; 怎么当场复现；
3. 运行到一半点 **「点停止」**，观察取消信号怎么一路传回上游停掉扣费；最后再切到顶部 **WebSocket / 短轮询** 对比体感差异。

<div class="demo-mount" data-demo="sse-pipeline"></div>

## 三、SSE 协议长什么样？10 秒看懂底层报文

别被名字吓到，SSE 的底层格式朴素到像记事本。服务器只要把响应头设成 `Content-Type: text/event-stream`，然后源源不断往连接里写纯文本，**每两条消息之间用两个换行符 `\n\n` 隔开**就行了：

```text title="curl -N 抓到的真实 SSE 报文帧"
HTTP/2 200
content-type: text/event-stream; charset=utf-8
cache-control: no-cache, no-transform
x-accel-buffering: no

: keep-alive

id: 101
event: delta
data: {"chunk":"大白话讲，"}

id: 102
event: delta
data: {"chunk":"SSE 就像收音机直播"}

event: done
data: [DONE]
```

里面只有 4 个规则值得记住：
- **`data:`**：真正的正文，如果内容有多行就连续写多个 `data:`。
- **`event:`**：给消息起名字（比如 `delta`、`tool_call`、`error`），不写就默认叫 `message`。
- **`id:`**：事件编号，断网重连时可以用来告诉服务器“我刚才听到 102 号了，把后面的补给我”。
- **`:` 开头的行**：注释行，客户端解析器会自动忽略它——**但对中间的负载均衡和 CDN 来说，连接上有数据流动，就不会把你当成死连接掐掉！**

## 四、大家默认在用，却最容易踩的 5 个生产暗坑

明白了协议有多简单，我们再来看看为什么 90% 的人在“从 Demo 走向生产”时都会在 SSE 上栽跟头。下面这张链路解剖图把 5 个坑全标在了对应节点上：

![生产环境 SSE 链路五大隐形坑：浏览器连接池、Nginx缓冲、Gzip攒包、UTF-8劈裂与断流止损](/images/ecosystem/01-sse-production-traps.svg)

### 坑 1：为什么大家都不用浏览器原生的 `EventSource`？

查文档时教程都会教你 `new EventSource('/api/chat')`，但写 AI 应用你很快会撞上两堵硬墙：
1. **原生 `EventSource` 只支持 `GET`**，但用户的对话历史动辄几十 KB，塞进 URL Query 直接超长报错；
2. **原生 `EventSource` 不允许加自定义 Header**，连最基本的 `Authorization: Bearer xxx` 都塞不进去！

所以业界最后分化成了两条成熟路线：
- **路线 A（最常见，如 OpenAI / Vercel AI SDK）**：直接用 `fetch()` 发 `POST`，手动读 `response.body.getReader()` 自己按 `\n\n` 切帧。代价是**你失去了原生 `EventSource` 的自动重连和 `Last-Event-ID`**，需要自己在前端补上。
- **路线 B（重型长任务 Agent，如 `tiny-agent`）**：拆成两步——先 `POST /runs` 提交 Prompt 拿到一个 `runId`，再用带鉴权 Cookie 或短期 Token 的 `GET /runs/:id/events` 建立连接，这样既能发大请求体，又能白嫖原生断点续传。

### 坑 2：本地逐字丝滑，一上生产“憋 10 秒一口气全吐出来”

这是生产上线排第一的诡异 Bug。代码一行没改，为什么一挂上 Nginx 或 Cloudflare 就卡死不动？

原因特别接地气：**反代网关和压缩模块就像快递驿站——为了省油钱，默认要攒满一麻袋（比如 4KB 或 8KB）才发一趟车**。而大模型一个词只有十几个字节，驿站死活等不到装满，一直扣着不发，直到最后流关掉了，驿站才把整麻袋一次性倒给浏览器！

下面这段后端伪代码，把防“憋大招”最关键的 4 个动作直接焊死在出口：

```ts title="server/sse-handler.pseudo.ts · 后端吐 SSE 的防吞字保命写法"
async function handleChatStream(req, res) {
  // 1. 告诉整条链路上的每一层：别缓存、别压缩、别攒包！
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform') // no-transform 防代理偷偷开 Gzip 攒包
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')                 // 专门命令 Nginx 立刻关掉 proxy_buffering
  res.flushHeaders() // 立刻把响应头推给客户端，别等第一行正文

  // 2. 每 15 秒发一行注释心跳，防止 ALB / Cloudflare 60 秒空闲超时把连接掐断
  const closeCtrl = new AbortController()
  res.once('close', () => { if (!res.writableFinished) closeCtrl.abort() })
  const heartbeat = setInterval(() => {
    // 背压积压中或连接已毁时绝不盲写心跳，防止继续撑爆发送缓冲
    if (!res.writableEnded && !res.destroyed && !res.writableNeedDrain) {
      res.write(': ping\n\n')
    }
  }, 15_000)

  try {
    for await (const chunk of callUpstreamLLM(req.body, closeCtrl.signal)) {
      const ok = res.write(`event: delta\ndata: ${JSON.stringify({ chunk })}\n\n`)
      // 3. 背压保护：必须挂 closeCtrl.signal，防止客户端在背压等待期间断连把 drain 永久挂死、泄漏心跳定时器！
      if (!ok) await once(res, 'drain', { signal: closeCtrl.signal })
    }
    res.write('event: done\ndata: [DONE]\n\n')
  } catch (err) {
    if (!closeCtrl.signal.aborted) throw err
  } finally {
    clearInterval(heartbeat)
    if (!res.writableEnded && !res.destroyed) res.end()
  }
}
```

### 坑 3：打开 6 个标签页，整个网站所有按钮全卡死！

很多团队本地测得好好的，一交付给重度用户，对方反馈：“我同时开了 6 个聊天窗口让 AI 帮我分析报告，怎么点个人中心、退出登录全都转圈圈加载不出来了？”

罪魁祸首是 **HTTP/1.1 的浏览器硬限制**：对同一个域名，浏览器最多只允许同时建立 **6 条 TCP 连接**。你每开一个 SSE 长连接就占死一个坑位，开到第 6 个，连普通的 `/api/user` 接口都被堵在队列外面进不去！

解法只有两条，而且非常简单：
- **正解**：全站强制上 **HTTPS + HTTP/2**。在 HTTP/2 下，同域名上百条 SSE 流复用同一条 TCP 连接（默认 `MAX_CONCURRENT_STREAMS` 至少 100），6 连接死锁直接灰飞烟灭。
- **实在升不了 H2 的备选**：把流式接口拆到独立子域名（如 `stream.yourdomain.com`），避免把主站 API 的 6 个名额占光。

### 坑 4：中文偶尔蹦出黑菱形问号 &#xFFFD;，或 `JSON.parse` 莫名报错

用 `fetch()` 手搓 SSE 解析器时，90% 的新手会写出下面这种“看起来完全没错”的翻车代码：

```ts title="client/bad-sse-parser.pseudo.ts · 新手必踩的两个分包雷区"
// ✕ 翻车写法：假设每个 TCP 包刚好是一整条完整的 JSON 事件 + 完整汉字
while (true) {
  const { value, done } = await reader.read()
  if (done) break
  const text = new TextDecoder().decode(value) // 雷①：漏传 { stream: true }，3字节汉字劈开变 U+FFFD 乱码
  const json = JSON.parse(text.replace('data: ', '')) // 雷②：半包或两包粘一起直接抛 SyntaxError！
}
```

网络层（TCP）只管按字节搬运快递，**它根本不管你的汉字占 3 个字节，也不管你是不是刚写到 JSON 一半**。一个汉字 `[0xE4, 0xBD, 0xA0]` 完全可能前 2 字节落在包 A，后 1 字节落在包 B。

稳健的前端流式解析器只需要多写 10 行——**流式解码 + 行缓冲区按 `\n\n` 切事件**：

```ts title="client/safe-sse-parser.pseudo.ts · 对齐 WHATWG 切帧与 event/data 解析的稳健 SSE 解析器"
async function readSseStream(response: Response, onEvent: (ev: string, data: string) => void) {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = '', skipLf = false, eventName = ''
  const dataLines: string[] = []

  const handleLine = (line: string) => {
    if (line === '') { // 空行派发事件；空 eventName 按规范回退为 'message'
      if (dataLines.length > 0) onEvent(eventName || 'message', dataLines.join('\n'))
      eventName = ''; dataLines.length = 0
      return
    }
    if (line.startsWith(':')) return // 跳过 : ping 心跳注释
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '') // 仅去至多 1 个前导空格
    if (field === 'event') eventName = value
    if (field === 'data') dataLines.push(value)
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    // 关键：{ stream: true } 保留半截汉字；skipLf 吃掉跨包 \r+\n 的第二个换行，同时立即可派发 \r\r
    let text = decoder.decode(value, { stream: true })
    if (!text) continue
    if (skipLf && text.startsWith('\n')) text = text.slice(1)
    skipLf = text.endsWith('\r')
    buffer += text.replace(/\r\n|\r/g, '\n')

    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) handleLine(line)
  }
}
```

### 坑 5：用户都关掉页面了，上游大模型还在疯狂给你扣钱

这也是极容易被忽视的成本黑洞：用户提了个复杂问题，看模型前两行跑偏了，直接点“停止生成”或者叉掉了浏览器标签页。如果你的后端没有把取消信号往下传，**你的服务器会傻傻地把剩下 4000 个输出 Token 全部等完、全部付完账单，然后扔进垃圾桶**。

正确姿势是把浏览器传来的断开事件，用一根 `AbortController` 绳子一路栓到上游大模型请求上：

```ts title="server/abort-cascade.pseudo.ts · 从浏览器到上游 LLM 的级联止损"
async function proxyWithCancel(req, res) {
  const upstreamAbort = new AbortController()

  // 坑点注意：Node.js 里 POST 请求体读完就会触发 req.on('close')，必须监听 res.on('close') 并检查 writableFinished！
  res.on('close', () => {
    if (!res.writableFinished) {
      upstreamAbort.abort()
    }
  })

  // 把同一个 signal 塞给上游 fetch / OpenAI SDK
  const llmStream = await fetch('https://api.example.com/v1/chat/completions', {
    method: 'POST',
    signal: upstreamAbort.signal, // 关键：触发后会立即断开上游 TCP，模型停止生成！
    body: JSON.stringify({ model: '...', stream: true, messages: req.body.messages }),
  })

  // 透传给浏览器 ...
}
```

*(补充一个业务取舍：如果是后台自主跑任务的长 Agent，用户合上手机盖子是希望任务**继续在后台跑完**、回来还能看结果，那就不该在 `res.on('close')` 里掐上游，而是只在用户显式点“取消任务”按钮时才中断 Worker。)*

## 五、它的反面：什么时候绝不该选 SSE？

没有银弹，选错协议比写错代码更难返工。遇到下面 4 种场景，请果断放弃 SSE：

1. **实时语音 / 视频通话 Agent（需要随时插嘴打断）**：SSE 只能单向吐字，你一插嘴再另发 HTTP 延迟根本压不住。这类场景直接上 **WebRTC**（首选，抗弱网丢包）或 **WebSocket**。
2. **后端微服务之间的高吞吐内网调用**：比如你自己的模型网关连内部 vLLM 推理集群，或者 Worker 连云端沙箱守护进程，直接用 **gRPC Streaming**，强类型二进制传输比纯文本省 CPU 和带宽。
3. **本机 CLI 工具或极简本地推理接口**：如果只是命令行读本机 Ollama 的输出，根本不需要经过 CDN 和浏览器，直接用 **HTTP Chunked + NDJSON** 按行吐 JSON 更干脆。
4. **极端封闭的企业内网代理**：如果客户的传统安全网关会强行缓冲甚至掐断所有长响应流，别硬刚，老老实实准备一套 **短轮询降级开关** 兜底。

---

数据现在已经顺顺当当流进浏览器了。下一篇我们接着看紧挨着它的下一个盲区：**字已经一粒一粒吐出来了，为什么大模型输出偏偏是 Markdown 和半截 JSON，前端直接往组件里塞为什么一聊长就卡成 PPT？**

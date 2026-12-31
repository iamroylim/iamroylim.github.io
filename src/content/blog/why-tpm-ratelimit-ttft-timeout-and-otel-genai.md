---
title: 12｜怎样限制模型用量、判断流式超时并记录每一步耗时？
description: 从一笔预估 8,000、实际使用 6,200 个 Token 的请求开始，计算额度恢复，区分首块和首段文字，并按 OTel GenAI v0.1.0 记录推理调用。
pubDate: 2026-12-30T12:40:00+08:00
category: 工程
tags: [Agent 生态, AI 网关, TPM 限流, 超时控制, OpenTelemetry]
coverTheme: ai-gateway-ops
series: agent-ecosystem
seriesOrder: 12
seriesStage: '卷四 · 命令执行、平台事件与用量观测'
---

```http title="应用 → 示例模型网关 · 请求一段流式回答"
POST /chat HTTP/1.1
Content-Type: application/json

{"model":"demo-model","stream":true,"messages":[{"role":"user","content":"总结随请求关联的文档"}],"max_output_tokens":3000}
```

假设网关补入文档后，分词器把输入划分为 5,000 个 Token。Token 是模型处理文本等内容的计量单位。若按输出上限 3,000 预留，这次请求需要 `5,000 + 3,000 = 8,000`。请求结束后，服务商只报告了 1,200 个输出 Token，合计 6,200。

同样一次请求，发送前要决定能否接收，等待中要判断是否超时，结束后要知道实际用量与耗时。分别看三个时刻。

## 一、发送前先预留，返回后只结算一次

RPM 是每分钟请求数，TPM 是每分钟 Token 数。服务可能同时限制两者。假设一分钟的额度是 100 万 Token，11 个各需 10 万 Token 的请求合计 110 万。即使请求数未超限，用量也已超过额度。

演示采用应用侧令牌桶算法。桶内余额表示现在还能预留的用量，最多 10,000，每分钟恢复 10,000。它允许短时间集中使用额度，和严格统计最近 60 秒内所有请求的算法不同。

| 时间与动作 | 余额变化 | 原因 |
| :--- | :--- | :--- |
| 第 0 秒，请求 A 预扣 8,000 | 10,000 → 2,000 | 记录 A 的预留值 |
| 同时，请求 B 也需要 8,000 | 2,000 → 2,000 | 可用额度不足，拒绝 B |
| 在模拟时钟不动时结算 A | 2,000 → 3,800 | 退回 `8,000 − 6,200` |
| 重复收到 A 的结算 | 3,800 → 3,800 | A 已经结算 |
| 推进 6 秒 | 3,800 → 4,800 | 恢复 `6 × 10,000 / 60` |

<div class="demo-mount" data-demo="gateway-ops"></div>

重置后，每次预扣 400，结算时实际使用 2,600，连续做四次。余额变为 `10,000 − 4 × 2,600 = −400`。推进 6 秒，余额变为 600，又可以预扣 400。

```ts title="余额计算 · 预留和结算分别需要原子执行"
const refill = (balance: number, elapsedSeconds: number) =>
  Math.min(10_000, balance + elapsedSeconds * 10_000 / 60)

const settle = (balance: number, reserved: number, actual: number) =>
  Math.min(10_000, balance + reserved - actual)
```

真实网关要在共享存储中按时间差恢复余额，再把检查、扣减和写入请求编号放进一次原子操作。结算时只处理仍处于待结算状态的编号。若连接中断，用量未知，先保留预留记录并按明确的对账策略处理，不能直接填零。

上游可能分别限制输入、输出及不同模型，缓存命中对配额和价格的影响也可能不同，参见[服务商的限流口径示例](https://platform.claude.com/docs/en/api/rate-limits)。本地估算无法保证上游一定接受请求。

## 二、流已经开始，为什么首段文字还没到

下面是一次教学记录，所有时间都从发出请求开始。假设输出只包含文字。

| 时间 | 观察到的事件 | 能得出什么结论 |
| :--- | :--- | :--- |
| 0 秒 | 开始调用 | 启动总计时 |
| 0.15 秒 | 收到第一个响应字节 | 可以计算首字节耗时（TTFB） |
| 0.2 秒 | 读完响应头 | 已知 HTTP 状态 |
| 0.3 秒 | 首个事件只带角色 | 尚无有效输出 |
| 2 秒 | 收到第一段非空文字 | 记录首段文字耗时，开始计算输出间隔 |
| 6 秒、9 秒 | 两次维持连接的心跳 | 最后有效文字仍在第 2 秒 |
| 10 秒 | 已连续等待 8 秒 | 按本例策略取消 |

首个 Token 耗时（TTFT）要以供应商可观测的 Token 边界为准。一段文字可能包含多个 Token，应用通常只能测出首段文字到达时间。平均每个输出 Token 的耗时（TPOT）也需要明确的分母。例如已知逐个 Token 的到达时刻时，可以用 `(最后一个时刻 − 第一个时刻) / (输出数量 − 1)`，数量必须大于 1。

## 三、让取消请求传到上游

切到演示的「流式超时」。本例要求首段文字在 30 秒内到达，此后允许空闲 8 秒，总时长最多 90 秒。每个事件到来时先检查旧截止时间，再决定是否更新。若第 11 秒才收到下一段文字，第 10 秒的超时已经发生。

```js title="仅处理文字输出 · readEvents 负责解码，enqueue 同步写入有界队列"
async function readText(url, body, readEvents, enqueue) {
  const controller = new AbortController()
  const start = performance.now()
  const total = start + 90_000
  let deadline = start + 30_000
  let timer
  function arm() {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), Math.max(0, deadline - performance.now()))
  }
  arm()
  try {
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: controller.signal
    })
    if (!res.ok) throw Error('HTTP ' + res.status)
    for await (const event of readEvents(res.body)) {
      const now = performance.now()
      if (now >= deadline) throw Error('timeout')
      if (event.type === 'done') return
      if (event.type !== 'text' || !event.text) continue
      deadline = Math.min(total, now + 8_000)
      arm()
      enqueue(event.text)
    }
    throw Error('stream ended without done')
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
```

`AbortController` 通过 `signal` 把取消通知传给 `fetch` 和响应体读取。取消本地网络请求仍需结合服务商记录确认远端是否停止计算。这里让独立的读取任务记录到达时间，下游另行消费。若队列已满，示例约定 `enqueue` 抛出错误。若直接在读取循环里等待缓慢的页面绘制，就可能把下游等待误记成模型停顿。

已经给用户展示部分文字或执行过工具时，超时后保留已知结果，先查任务状态与续传能力。直接重发整个请求可能造成重复输出或重复操作。

![用量超过每分钟预算、文字流的三个截止时间和同一追踪中的三个操作](/images/ecosystem/12-tpm-timeout-otel.svg)

## 四、把用量与耗时放回同一次任务

OpenTelemetry（OTel）用一次追踪（Trace）关联同一任务的多个操作。每个有起止时间的操作叫 Span。假设模型调用 1.6 秒，工具执行 0.8 秒，第二次模型调用 2.4 秒。三步串行且没有间隔时共 4.8 秒。若并发执行，则需要看它们在时间上如何重叠。

以下固定使用 [OTel GenAI v0.1.0 推理语义约定](https://github.com/open-telemetry/semantic-conventions-genai/blob/v0.1.0/docs/gen-ai/client-inference.md)，该约定处于 Development 阶段。远端推理使用 `CLIENT`，名称按操作名和请求模型组成，例如 `chat demo-model`。

```ts title="TypeScript · 在同一任务的活动上下文中记录一次推理"
import { SpanKind, SpanStatusCode } from '@opentelemetry/api'

await tracer.startActiveSpan('chat ' + model, {
  kind: SpanKind.CLIENT,
  attributes: {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': provider,
    'gen_ai.request.model': model,
    'gen_ai.request.stream': true
  }
}, async span => {
  const start = performance.now()
  let first = true
  try {
    const usage = await infer(() => {
      if (!first) return
      first = false
      span.setAttribute('gen_ai.response.time_to_first_chunk', (performance.now() - start) / 1000)
    })
    if (usage.input != null) span.setAttribute('gen_ai.usage.input_tokens', usage.input)
    if (usage.output != null) span.setAttribute('gen_ai.usage.output_tokens', usage.output)
    if (usage.cacheRead > 0) span.setAttribute('gen_ai.usage.cache_read.input_tokens', usage.cacheRead)
  } catch (err) {
    span.setAttribute('error.type', err instanceof Error ? err.name : '_OTHER')
    span.setStatus({ code: SpanStatusCode.ERROR })
    throw err
  } finally {
    span.end()
  }
})
```

这里约定 `infer` 只在解码出新的有效输出时调用回调。只有角色、用量或心跳的事件不计入首块。非空推理内容、工具参数也可构成有效输出，所以标准属性 `gen_ai.response.time_to_first_chunk`（秒）可能早于首段文字。若另外记录首段文字时间，应使用自己的应用字段。缓存用量未知时省略该属性。

想继续核对任务、工具和可观测记录的关系，可以读[工业级 Agent 第 09 篇](/posts/agent-orchestration-observability-and-fault-eval/)。该版本的 [20 个可复现实验](https://github.com/iamroylim/tiny-agent/blob/cfd04bc0cc1f4be0e529c23249027e76d45e0421/scripts/experiment.ts#L3-L24) 也涵盖上下文、记忆和评测。

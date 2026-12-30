---
title: 12｜为什么传统 QPS 限流、固定 HTTP 超时和常规 APM 在 Agent 场景全失灵？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 12 篇（收官篇）：拆解传统 Web 运维老三样在 AI 网关上的集体失效，用可交互 TPM 令牌桶与超时裁判 Demo，讲透双阶段 TPM 限流、TTFT 与字间超时拆解、退避防重试风暴及 OpenTelemetry GenAI 埋点规范。
pubDate: 2026-12-30T12:40:00+08:00
category: 工程
tags: [Agent 生态, AI 网关, TPM 限流, 超时控制, OpenTelemetry]
coverTheme: ai-gateway-ops
series: agent-ecosystem
seriesOrder: 12
seriesStage: 卷四 · 执行与护航
---

系统开发完了，最后上线前大家往往习惯性地把公司现成的 Web 网关模板直接套上去：
- 限流：配一个 `10 QPS`（每秒最多 10 次请求）；
- 超时：配一个标准 `30s` HTTP 请求总超时；
- 监控：挂上公司现有的 APM（看状态码 200/500、P99 响应时间）。

看起来规规矩矩，结果真实流量一灌进来，**这三套在传统 Web 时代百试百灵的基建，在 Agent 场景下全线失灵**：
- 才进来 8 个请求（远没到 10 QPS！），上游大模型 API 却铺天盖地甩回来 `HTTP 429 Rate Limit`；
- 深度思考模型正在老老实实写一份 2000 字报告，刚写到第 30 秒，被你网关的“30s 固定总超时”一刀腰斩，前面白烧的 Token 全部打水漂；而另一条第 2 秒就断气的僵死流，却白白占着连接直到第 30 秒！
- 用户投诉“AI 今天又慢又贵还老胡说”，你打开 APM 面板一看：**HTTP 200 占比 99.8%，平均延迟一切正常**——传统监控对 Agent 内部发生了什么完全是个瞎子！

作为本专栏的收官篇，我们把这“最后 10 公里”的线上治理彻底拆开，讲清为什么 AI 网关必须换上三把全新尺子。

![AI 网关最后十公里：双阶段 TPM 限流、TTFT 与字间超时拆解及 OTel GenAI 观测](/images/ecosystem/12-tpm-timeout-otel.svg)

## 一、限流为什么不能只看 QPS？—— 双阶段 TPM（预扣 + 多退少补）

传统 Web 接口里，一次查询用户信息和下一次查询，消耗的 CPU 差不了两倍，所以按请求次数（QPS / RPM）限流非常准。

但大模型彻底打破了这个前提：**一个简单“你好”只吃 50 个 Token，一个带着整个仓库代码的 Agent 请求能吃掉 120,000 个 Token——单次请求的资源重量相差超过 2000 倍！** 上游厂商卡你的核心红线也从来不只是 RPM，而是 **TPM（Tokens Per Minute，每分钟总 Token 吞吐）**。

如果等模型全部吐完拿到 `usage` 再去扣配额，并发高峰瞬间就会透支打穿上游 429；如果只按最大 `max_tokens` 死扣，配额又会被虚高占满。

生产级 AI 网关的解法，就像**住酒店前台刷信用卡预授权**——**双阶段 TPM 令牌桶（Reserve + Settle）**：
1. **入场预扣（Reserve）**：请求进来时，快速估算 `预估输入 + 合理预估输出`，先从 Redis 令牌桶里原子预扣这部分额度；不够立刻在自家网关层有序排队或返 429，不把上游打挂。
2. **完工双向结算（Settle）**：流式结束后拿到真实 `usage`（顺手扣掉 Prompt Cache 命中折扣），按**带符号差额 `actual - est`** 原子结算——**高估了就退回多余额度，低估了必须把超用部分补扣进令牌桶（允许桶余额暂时为负欠债）**，堵死“靠反复低估绕过 TPM 预算”的漏洞！

```ts title="gateway/two-phase-tpm.pseudo.ts · 像酒店预授权一样的双阶段双向 TPM 限流"
async function withTpmGuard<T>(tenantId: string, estTokens: number, fn: () => Promise<{ res: T; actualTokens: number }>) {
  // 阶段①：请求发出前按估算值原子预扣（若桶内余额不足或尚有未还欠债，立刻 429 拦截）
  const reserved = await tokenBucket.tryReserve(tenantId, estTokens)
  if (!reserved) {
    throw new RateLimitError('TPM 额度紧张，请按 Retry-After 退避重试')
  }

  let actualTokens = estTokens
  try {
    const { res, actualTokens: used } = await fn()
    actualTokens = used
    return res
  } finally {
    // 阶段②：按带符号差额 (actual - est) 原子双向结算！
    // delta < 0 → 返还多扣额度；delta > 0 → 补扣超用额度（余额可暂时扣成负值，由下笔准入自动拦住补齐）
    const delta = actualTokens - estTokens
    if (delta !== 0) await tokenBucket.settleSigned(tenantId, delta)
  }
}
```

## 二、超时为什么绝不能一刀切 `30s`？—— 拆成“首字 TTFT”与“字间超时”

流式 LLM 请求的时间线分成截然不同的两段：
- **第一段（TTFT，首字等待）**：模型在读完 5 万字上下文并做深度思考，期间 15–25 秒不吐一个字完全正常；
- **第二段（TPOT / 吐字过程）**：一旦开始往外吐字，正常情况下每几十毫秒就会蹦一个新 Chunk，整篇长文流畅写完可能需要 60–90 秒。

把这两段混在一把 `30s` 总超时尺子里，**一定会同时犯两个错：误杀正常写长文的好请求，放过第 2 秒就卡死的僵死流！**

正确姿势是把超时拆成两把独立的尺子：
- **尺子① 首字超时（TTFT Timeout，例如 30s）**：从发出请求到收到**第 1 个有效字节**，超过 30s 还没动静就判死；
- **尺子② 字间超时（Inter-Token Timeout，例如 8s）**：每收到一个新 Chunk 就把倒计时重置回 8s——只要还在稳定吐字，哪怕写 2 分钟都稳稳放行；一旦半路断气超过 8 秒不吐下一个字，立刻秒杀释放连接！

```ts title="gateway/split-timeout.pseudo.ts · 首字超时 + 逐帧喂狗的字间超时裁判"
async function* streamWithSplitTimeout(
  upstream: AsyncIterable<Chunk>,
  abortCtrl: AbortController,
  { ttftMs = 30_000, idleMs = 8_000 }
) {
  let gotFirstChunk = false
  let timer = setTimeout(() => abortCtrl.abort('TTFT_TIMEOUT'), ttftMs)

  try {
    for await (const chunk of upstream) {
      // 每收到一个字就立刻“喂狗”重置倒计时，切换成更灵敏的字间超时！
      clearTimeout(timer)
      gotFirstChunk = true
      timer = setTimeout(() => abortCtrl.abort('INTER_TOKEN_TIMEOUT'), idleMs)
      yield chunk
    }
  } finally {
    clearTimeout(timer)
  }
}
```

顺带提一句重试风暴（Retry Storm）纪律：遇到上游 `429` 或 `503`，**绝不要写死 `sleep(1000)` 让 500 个失败请求在下一秒齐步撞墙**！必须优先尊重上游响应头里的 `Retry-After`，没有就走 **指数退避 + 随机抖动（Full Jitter）**，把重试流量打散。

### 点一下试试：亲手测试双阶段 TPM 令牌桶与两把超时尺子

下面这个交互 Demo 包含两个实测模块——先在 **① TPM 预扣+返还** 里连点两次「长文档请求」看看令牌桶怎么防透支并自动退差额，再切到 **② 30s 总超时 vs 分离超时** 对比两种真实流式场景：

<div class="demo-mount" data-demo="gateway-ops"></div>

## 三、为什么传统 APM 看瞎了眼？—— OpenTelemetry GenAI 语义规范

传统监控只关心 `HTTP 200` 和总耗时 `18.4s`，但对于一个跑了 4 步工具调用的 Agent，真正能帮你定位“为什么变慢、为什么变贵、为什么答偏”的指标，全藏在流式过程内部：
- 这次总耗时 18.4s 里，**TTFT 首字思考占了多久？流式吐字占了多久？哪一个工具调用卡了 9 秒？**
- 这轮输入的 12,000 Token 里，**Prompt Cache 到底命中了 88% 还是莫名跌成了 0%？**
- 哪一步触发了模型降级切换、谁的租户账号产生了这笔账单？

所以业界正在快速统一到 **OpenTelemetry GenAI Semantic Conventions（OTel GenAI 语义规范）**：不用把追踪代码写死在某一家商业监控平台上，而是用标准的 OTel Trace 把每一次 Agent 回合画成一棵**嵌套瀑布树**（`agent.turn` → `llm.chat #1` → `tool.sql_query` → `llm.chat #2`），并在 Span 上挂齐标准属性：

```ts title="observability/otel-genai.pseudo.ts · 标准 OTel GenAI 流式 Span 埋点与防泄密规范"
const span = tracer.startSpan('gen_ai.chat', {
  attributes: {
    'gen_ai.provider.name': provider,
    'gen_ai.request.model': model,
    'app.tenant.id': tenantId,
  },
})

// 1. 收到第 1 个字立刻打事件，把“首字思考慢”和“吐字慢”拆开看
span.addEvent('gen_ai.first_token', { ttft_ms: Date.now() - startedAt })

// 2. 流结束后记录标准用量属性（绝不要把 50KB 完整 Prompt 明文直接塞进 Span，会打爆日志带宽且泄露 PII！）
span.setAttributes({
  'gen_ai.usage.input_tokens': usage.input,
  'gen_ai.usage.output_tokens': usage.output,
  'gen_ai.usage.cache_read.input_tokens': usage.cacheRead ?? 0,
  'gen_ai.response.finish_reasons': [finishReason],
  'app.prompt_snapshot_ref': ossSnapshotKey, // 大文本只存脱敏后的 OSS 指针！
})
span.end()
```

---

## 全专栏收官回顾：12 个“为什么是它”的底层共识

走到第 12 篇，《为什么是它：AI Agent 周边生态技术深潜》**4 卷 12 篇**全部完结。回头看这 12 个大家每天都在顺手使用、却很少停下来拆开的技术底座，你会发现背后贯穿着同一条朴素的工程主线：

- **卷一（通信与呈现）**：SSE 赢在纯 HTTP 克制、Markdown + Partial JSON 赢在流式容错、Responses/Messages API 取代老接口是为了接住积木块与加密思考链；
- **卷二（编码与检索）**：BPE 与精确前缀缓存靠确定性省钱、受限解码靠采样前封嘴保合法、Hybrid Search + RRF 靠双路互补补齐向量盲区；
- **卷三（互操作与感知）**：MCP 靠本地 `stdio` 破局但要警惕上下文税与 CLI 边界、四套协议因信任边不同自然分层、CDP + 无障碍树用 2% 的 Token 拿下了高信噪比界面操控；
- **卷四（OS 执行与护航）**：PTY + PGID + MicroVM 补齐了操作系统缓冲、孤儿进程与内核隔离三块底板，异步 3 秒 ACK 挡住了 IM 重试风暴，TPM + 分离超时 + OTel GenAI 则守住了线上流量的最后 10 公里。

如果你希望把这 12 块周边底座真正拼装进一套**控制面与执行面解耦、可恢复、可审批、经得起 20 项故障注入验收**的完整 Agent 系统，欢迎搭配阅读本博客的姊妹专栏：[《从零搭建工业级 Agent Runtime》（全 9 篇）](/series/industrial-agent/)。

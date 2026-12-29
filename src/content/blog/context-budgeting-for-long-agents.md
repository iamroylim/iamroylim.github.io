---
title: 05｜上下文工程：KV Cache 稳定前缀、精确 Token 预算与四级确定性降载
description: 「从零搭建工业级 Agent Runtime」第 05 篇（上下文工程独立专篇）：拆解执行记录与模型输入分离、KV Cache 友好的冷热分层布局、精确 Token 预算公式、四级确定性降载源码与 240 轮实测数据，以及观察值卸载和 Skill 渐进披露。
pubDate: 2026-12-30T01:05:00+08:00
category: Agent
tags: [tiny-agent, Context Engineering, KV Cache, Token 预算, 上下文压缩]
coverTheme: context
series: industrial-agent
seriesOrder: 5
seriesStage: 卷二 · 上下文工程
---

很多团队把 Agent 的效果不好归咎于“模型不够聪明”，但真把每一步发给大模型的原始 JSON 抓出来看，往往会发现问题出在**上下文工程（Context Engineering）**：

- 每步把动态时间戳塞在 System Prompt 第一行，或者动态增删工具定义，导致 Prompt Cache（KV Cache）命中率归零，延迟翻倍、账单翻十倍；
- 简单粗暴按“保留最近 10 轮”截断，结果一条日志撑爆窗口，或者把 `tool_call` 切掉了却留下孤立的 `tool` 回执，直接把接口打成 `HTTP 400`；
- 为了省 Token 直接把原历史数组删掉，结果死循环检测失效、人工审批丢失证据，更没法在故障时切去小窗口备用模型。

在 `tiny-agent` 里，上下文编译器（`src/core/context.ts`）是一套完全独立、可离线压测的确定性管道。这一篇专门把它拆成 **5 条硬工程纪律** 讲透。

![上下文编译器：KV Cache 稳定前缀、精确 Token 预算与四级确定性降载管道](/images/series/05-context-budget-compaction.svg)

## 一、第一铁律：执行记录 ≠ 模型输入

长程 Agent 的第一条工程底线，就是把**持久化执行记录**和**单步模型输入**彻底拆开：

- **执行记录（权威真相）**：完整保存在 OSS 不可变快照的 `turns[]` 与 PG `parent_run_id` 父链中；循环保护、崩溃接管、审批校验与事后审计**永远只读完整权威记录**。
- **模型输入（有损编译视图）**：每步推理前，由上下文编译器按**当前目标模型的真实窗口、分词器与协议格式**即时编译出一份临时的 `messages + tools` 视图。

看看 `src/core/context.ts` 里的 `pair()` 是如何把一份协议无关的 `Turn` 严格编译成成对消息的：

```ts title="src/core/context.ts · pair() 协议无关 Turn 到模型消息的成对编译"
function pair({ call, result }: Turn, index: number, protocol: 'openai' | 'ollama') {
  const content = JSON.stringify({ status: result.status, text: result.text })
  const id = 'call_' + index
  return protocol === 'ollama' ? [
    { role: 'assistant', content: '', tool_calls: [{ function: { name: call.name, arguments: call.args } }] },
    { role: 'tool', tool_name: call.name, content },
  ] : [
    { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] },
    { role: 'tool', tool_call_id: id, content },
  ]
}
```

注意这里悄悄剥离了前一篇提到的内部字段 `result.editDigest`——它只给 Runtime 算停滞哈希用，不浪费模型的输入 Token。

## 二、KV Cache 友好架构：冷前缀不动、日志只追加、易变放尾部

工业级 Agent 一次任务要调 10–30 次大模型，**输入 Token 通常是输出 Token 的 50–100 倍**。决定成本和首字延迟（TTFT）上限的，不是省掉一两句提示词，而是 **KV Cache 前缀命中率**。

要让模型服务端的 Prefix Cache 稳定命中，消息配列必须严格遵守三条布局纪律：

1. **冷前缀绝对稳定（Cold Prefix）**：`systemPrompt` 与全量 `tools` Schema 放在最前面，**在整轮任务生命周期内保持逐字节一致**。绝不要在 System Prompt 头部塞入秒级变化的时间戳、随机 ID 或当前剩余步数。
2. **工具定义不随步增删（约束掩码思维）**：中途动态从 `tools` 数组里删掉某个工具定义，会导致从工具定义之后整段 KV Cache 全部失效。更优的做法是保持已冻结的 `enabledTools` Schema 稳定，靠外围 Runtime 权限拦截或状态机约束合法动作。
3. **只追加、滞后触发压缩（Append-only + Hysteresis）**：平时工具执行结果只往数组末尾追加，绝不回头篡改前几轮的旧消息；直到总输入真正撞上 90% 触发线，才一次性把前段压成稳定摘要并缓存在检查点 `run.compaction` 里，随后继续享受多轮连续命中。

*(在 `tiny-agent` 里，整轮 `systemPrompt`、`enabledTools` 和检索到的知识片段在任务入队 `submit()` 那一刻就已冻结在 `tiny_runs.context` 中，天然保证了单轮内冷前缀不会因后台修改配置而抖动。)*

## 三、精确 Token 预算公式：为什么“保留最近 N 轮”一定翻车？

一次 `read_file` 或报错栈可能长达几万字，一轮闲聊可能只有 15 个字——按“轮数”截断毫无确定性。必须把输入、输出与模板估算余量全部折算成精确 Token 硬预算：

```text title="精确 Token 预算与触发公式"
输入硬上限 B = 总窗口 W − 输出预留 O − 模板与估算余量 S
提前压缩触发点 = floor(B × 0.9)
```

`tiny-agent` 为不同体量的模型提供了三档标准预设（并自动取“任务配置”与“模型路由声明上限”的较小值）：

| 预算参数 | 8K 窗口 | 32K 窗口 | 128K 窗口 |
| :--- | ---: | ---: | ---: |
| 总窗口 `W` | 8,192 | 32,768 | 128,000 |
| 输出预留 `O`（`max_tokens`） | 2,048 | 4,096 | 16,384 |
| 模板与估算余量 `S` | 512 | 1,024 | 2,048 |
| 输入硬上限 `B = W − O − S` | 5,632 | 27,648 | 109,568 |
| **提前压缩触发点（90%）** | **5,068** | **24,883** | **98,611** |
| 近期原文保留目标（`keepRecentTokens`） | 3,072 | 12,000 | 20,000 |
| 摘要上限（`summaryTokens`） | 768 | 2,048 | 4,096 |

几个实战里最容易漏掉的细节：
- **工具 Schema 必须参与计费**：`cost()` 计算的是整包序列化 `{ messages, tools }` 的真实 Token 数（支持 `o200k_base`、`cl100k_base` 以及保守的 `utf8` 字节计数），绝不能只算消息正文；
- **为什么压缩目标（如 24K）远低于触发点（98.6K）？** 这就是经典的**滞回（Hysteresis）设计**：如果每次压到 98% 就停手，下一轮多说一句话又会立刻重算摘要、击穿 KV Cache；一次性压回工作集目标，就能换来接下来连续几十步免压缩的高缓存命中区间；
- **推理模型的 Thinking Token 必须算进 `O`**：如果模型把内部思维链计入输出配额，必须把推理预留一并放进 `outputReserve`。

## 四、四级确定性降载源码与 240 轮真实压测 Case

当 `prepareContext()` 发现当前组装结果越过 90% 触发点时，绝不会粗暴 `slice(-N)`，而是按**四级确定性降载**逐步瘦身：

1. **Tier 1 · 收窄可选参考与检索资料**：先给 `projectReferences` 和 RAG `sources` 设定上限，绝不让外围参考资料挤掉用户的当前指令；
2. **Tier 2 · 倒推近期原文 + 微压缩旧工具输出**：从最新记录倒推保留近期原文区；把较早且过大的**成功只读工具输出**替换成带原 `callId` 的紧凑占位符（完整原文仍躺在 OSS 快照里），而**错误报错、文件编辑与计划更新**优先保留原文；
3. **Tier 3 · 成对裁剪早期前缀并生成摘要**：若仍超限，把早期历史压入摘要——**问答严格按 `user + assistant` 成对切，工具严格按 `call + result` 成对切**，绝不截断参数 JSON，也绝不制造孤立 `tool` 消息；
4. **Tier 4 · 摘要锚定与不可逆保底**：
   - 本地确定性摘录 `synopsis()` 零外部依赖，且**永远从原始不可变历史重算，绝不对“摘要的摘要”做二次压缩**，防止目标漂移；
   - 开启模型摘要时发起一次**无工具、限时 30 秒**的结构化总结请求，超时或异常自动无缝回退到 `synopsis()`；
   - 摘要与覆盖游标存入 `run.compaction` 随快照持久化，换 Worker 接管也能直接复用；若连固定前缀 + 当前任务都超过 `B`，明确抛 `ContextOverflow` 停发。

看看 `src/core/context.ts` 里 `synopsis()` 是如何优先保住“原始目标”和“高价值错误/修改证据”的：

```ts title="src/core/context.ts · synopsis() 锚定初始目标与高优先级证据摘录"
function synopsis(history: Message[], turns: Turn[], budget: number, count: (s: string) => number) {
  const lines = [`Extracts only · ${history.length} earlier exchanges, ${turns.length} tool results. Verify before reuse.`]
  let remaining = budget - count(lines[0])
  const add = (s: string) => {
    const line = excerpt(s, Math.min(Math.ceil(budget / 4), remaining, 320), count) // 二分截断保留首尾 + [… omitted …]
    const cost = count('\n' + line)
    if (line && cost <= remaining) { lines.push(line); remaining -= cost }
  }
  if (history.length) add('Original goal: ' + history[0].task) // 铁律：永远锚定第一轮原始目标
  // 错误回执、edit_file、update_plan、run_shell 排在只读浏览前面
  for (const t of turns.slice().reverse().sort((a, b) => priority(b) - priority(a))) {
    if (remaining < 32) break
    add(`[${t.id}] ${t.call.name} (${t.result.status}): ${t.result.text}`)
  }
  return lines.join('\n')
}
```

### 真实压测 Case：240 轮中英混合长对话压缩报告

运行 `tiny-agent` 内置实验 `npm run experiment -- context` 构造 240 轮中英混合历史，PG `tiny_dispatches.context_report` 里落盘的真实编译报告如下：

```json title="真实数据 Case · tiny_dispatches.context_report（240 轮长对话压测实测值）"
{
  "tokenizer": "o200k_base",
  "window": 128000,
  "inputLimit": 109568,
  "trigger": 98611,
  "estimatedBefore": 103043,
  "estimatedAfter": 24531,
  "strategy": "compact",
  "keptHistory": 46,
  "droppedHistory": 194,
  "summaryTokens": 3863,
  "prunedToolOutputs": 12
}
```

从 **103,043 Tokens** 一次精准压回到 **24,531 Tokens**（保留最新 46 轮完整原文 + 3,863 Token 结构化摘要），同时省出了超过 **74,000 Tokens** 的自由增长缓冲带。

## 五、不把一切塞进对话：观察值外置、Skill 渐进披露与健康指标

真正成熟的上下文工程，除了“超了怎么压”，更关键的是**从源头别往窗口里乱塞垃圾**：

1. **大观察值外置与指针引用（Observation Externalization）**：对于超长日志或构建输出，先截断首尾摘要返回给模型，完整原文留存在沙箱临时文件或 OSS `context-<uuid>.json.gz`（第 04 篇的 `> 32 KiB` Claim Check），模型需要细查某几行时再按行号精准 `read_file`。
2. **Skill 渐进式披露（Progressive Disclosure）**：绝不在启动时把几十份几万字的领域手册全部塞进 System Prompt。只把轻量索引（技能名 + 一句话触发说明）放进系统说明，让模型真遇到对应场景时主动调用 `load_skill(name)` 按需拉取正文（第 07 篇会详解其信任边界）。
3. **盯紧 6 个线上上下文健康指标**：
   - `cache_hit_ratio`（Prefix Cache 命中率）
   - `context_utilization`（单步输入占硬上限 `B` 的比例）
   - `compaction_frequency`（每 10 步触发压缩的次数，过高说明触发点与目标间距过窄）
   - `tool_schema_tokens`（工具定义固定税，警惕工具膨胀）
   - `provider_vs_estimated_ratio`（服务端真实用量 vs 本地估算偏差，用于校准 `safetyMargin`）
   - `post_compaction_repeat_rate`（压缩后是否马上出现重复读旧文件——判断摘要丢没丢关键证据）

---

上下文编好了，下一步就是把它交给**模型网关**真正发出去。但线上模型服务远比本地 Demo 脆弱：主模型突然 `429` 限流、`503` 过载，或者建流吐到一半断网，甚至备用模型窗口从 128K 缩水到 8K——到底什么情况能切备用模型、什么情况必须立刻停下来报错？下一篇我们拆开 `src/llm/router.ts` 与 ADR 0005。

---
title: 05｜为什么结构化输出靠 JSON Schema + 受限解码，而不是 Prompt 催眠或 XML？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 05 篇：拆解 Structured Outputs 背后的 FSM Logit Masking 原理、为何比提示词催眠和失败重试靠谱百倍，剖析首次冷启动卡顿、Zod 转 JSON Schema 真实坑，以及为何字段顺序决定模型智商。
pubDate: 2026-12-30T12:05:00+08:00
category: 工程
tags: [Agent 生态, Structured Outputs, JSON Schema, Zod, 受限解码]
coverTheme: constrained-json
series: agent-ecosystem
seriesOrder: 5
seriesStage: 卷二 · 编码与约束
---

早期做 AI 应用时，大家的 Prompt 结尾几乎都写过同一句卑微的祈祷：

> “请严格只输出合法 JSON，**千万不要带 ` ```json ` 代码块，也不要在前后加任何解释废话！求你了！**”

结果一上线，总有 2% 的概率模型兴致一来，先客气一句 `"好的，以下是您要的 JSON："`，直接把你的 `JSON.parse()` 炸穿。

后来各家模型推出了 **Structured Outputs（`response_format: { type: 'json_schema' }`）**，大家用着真香，再也不报错了。但你可能一直默认以为“是模型变听话了”——其实完全不是。

今天我们拆开这个黑盒，回答三个很少人深思的问题：**为什么行业选了 JSON Schema + 受限解码（Constrained Decoding）？为什么复杂 Schema 第一次请求会诡异卡顿好几秒？为什么开了强约束后模型反而变笨了？**

## 一、选型对比：为什么是 JSON Schema + 受限解码，而不是其他方案？

让概率模型输出程序能吃的数据，工程上走过 4 个阶段：

| 方案 | 大白话原理 | 合法率 | 为什么赢 / 为什么被淘汰 |
| :--- | :--- | :--- | :--- |
| **纯 Prompt 催眠** | 靠吼和求饶让模型乖乖写 JSON | ~95%–98% | 放进 10 万次线上调用里，2% 失败就是每天 2000 次线上报错，没法当基础设施用。 |
| **出错后重试 / 正则修补** | `JSON.parse` 报错了把错误丢回去让模型重写 | ~99.5% | 每次重试都要多付一倍钱、延迟翻倍，遇到嵌套引号转义修补器照样炸。 |
| **XML 标签提取** | 让模型把结果包在 `<answer>...</answer>` 里 | 高，但无强类型 | 特别适合**包含大段代码/多行文本**的场景（不用疯狂转义双引号和换行），但缺乏字段类型、枚举和必填项校验。 |
| **JSON Schema + 受限解码（赢家）** | 推理引擎在每抽一个 Token 前，把违法的词概率直接打成 **`-∞`** | **100% 语法合法** | **物理级防呆**，再加上前后端 Zod / Pydantic 天生能一键转成 JSON Schema，生态摩擦力最低。 |

*(顺便一提：为什么选 JSON Schema 而不是 Protobuf 或 GraphQL？因为所有语言生态里，Zod、Pydantic、OpenAPI、MCP 全都能无痛输出 JSON Schema，它是跨语言描述数据结构的最大公约数。)*

## 二、底层真相：不是“听懂了”，而是采样前强行捂住违法的嘴

大白话讲，大模型每吐一个词，都会给词表里 10 万个候选词各打一个分（Logits）。

开启受限解码（如开源推理引擎里的 Outlines / xgrammar / llguidance）后，服务端会提前把你的 JSON Schema 编译成一张 **有限状态机（FSM / CFG）**。模型每准备抽下一个词时，状态机就站出来当安检员：

- 当前刚吐完 `{"approved": `，按 Schema 下一个位置**只能是 `true` 或 `false`**；
- 状态机瞬间把词表里其余 99,998 个词（包括 `"yes"`、`好的`、`` ```json ``）的打分全部强行改成 **`-∞`（概率严格归零）**；
- 哪怕模型心里 90% 想说人话，嘴巴里也只能从 `true` 和 `false` 里挑一个吐出来！

![JSON Schema 受限解码 Logit Masking 状态机与字段顺序影响示意图](/images/ecosystem/05-constrained-decoding-fsm.svg)

这就顺手解开了两个高频疑惑：

1. **为什么第一次发一个复杂 Schema 的请求，首字延迟（TTFT）会诡异暴涨 3–8 秒，第二次就恢复正常？**
   - 因为服务端第一次见到这个新 Schema 时，必须现把它编译成文法状态机并放进缓存！如果你每次请求都动态往 Schema 里拼随机字段或变动 `description`，就会**每次都触发冷启动重编译**，白白卡死用户。
2. **为什么开了严格模式，模型复杂判断的准确率反而下降了？（戴着脚镣降智）**
   - 大模型是**从左往右一边吐字一边思考**的。如果你的 Schema 把结论字段 `approved` 放在第一位、把解释 `reasoning` 放在第二位，状态机就逼着模型**一上来连草稿都没打，先瞎蒙一个 `true` 或 `false`**，然后后面被迫为自己蒙错的答案编理由圆场！

### 点一下体验：亲眼看 FSM 掩码抽词，以及把 `reasoning` 放前面有多关键

点击下方 Demo 的 **「采样下一个 Token」**，并切换顶部 **「`reasoning` 在前」** 与 **「`approved` 在前」**，直观感受状态机怎么强行封嘴，以及字段顺序怎么悄悄改写模型智商：

<div class="demo-mount" data-demo="constrained-fsm"></div>

## 三、开发实战最痛的两个暗坑：Schema 子集方言 & Zod 转换坑

你以为拿 Zod 写好类型、丢进 `zodToJsonSchema()` 就万事大吉了？生产里照样有两大暗坑等着你：

### 坑 1：各家 Strict Mode 只支持 JSON Schema 的一个“阉割子集”

把任意 JSON Schema 编译成高效 FSM 代价很高，所以各家 API 对 Strict Mode 都有苛刻限制——比如 OpenAI Strict Mode 要求：
- 每个对象都必须显式写 **`additionalProperties: false`**；
- **所有字段必须全部放进 `required`**（可选字段不能不写进 `required`，只能改成 `type: ["string", "null"]` 允许填 `null`！）；
- 很多校验关键字如 `minimum`、`maxLength`、`pattern`、`oneOf` 在不同厂商下要么直接报 400，要么干脆被静默忽略。

### 坑 2：Zod 转 JSON Schema 时悄悄丢失类型定义

很多 TypeScript 开发者直接拿 Zod 4 写 `z.record(z.string(), z.number())` 或复杂联合类型去转 JSON Schema。此前我在给 `vercel/ai` 提修复 PR（`#17888`）时就踩过一个极隐蔽的坑：**Zod 4 的 `record` 转换链路里如果没有精准映射值类型（`additionalProperties` / `propertyNames`），导出的 JSON Schema 会悄悄丢失值约束**，导致模型合法地吐出一堆乱七八糟的值，绕过你的类型防线！

下面这段伪代码总结了生产写 Structured Outputs Schema 的 4 条保命法则：

```ts title="schema/structured-output.pseudo.ts · 防降智、防 400 的 Schema 编写规范"
import { z } from 'zod'

// ✓ 法则①：把 reasoning / evidence 放在最前面，给模型留出“打草稿”的跑道
// ✓ 法则②：可选字段统一用 .nullable() 替代 .optional()，满足 Strict Mode 全员 required
// ✓ 法则③：保持 Schema 结构稳定，绝不往字段名里动态拼时间戳，避免反复触发 FSM 冷编译
export const ReviewDecisionSchema = z.object({
  evidence: z.array(z.string()).describe('列出支撑判断的原始依据'),
  reasoning: z.string().describe('先逐步推导结论，再填下面的布尔值'),
  approved: z.boolean().describe('最终审批结果'),
  rejectReason: z.string().nullable().describe('仅拒绝时填写，通过时填 null'),
})

// ✓ 法则④：永远不要 100% 盲信上游 Strict Mode！拿回结果后务必再过一遍 safeParse 校验业务语义
function parseSafely(rawJson: string) {
  const parsed = ReviewDecisionSchema.safeParse(JSON.parse(rawJson))
  if (!parsed.success) throw new Error('Schema 语义校验未通过: ' + parsed.error.message)
  return parsed.data
}
```

## 四、它的反面：什么时候绝不该强上 JSON Schema 受限解码？

1. **让模型生成大段源代码或 Markdown 长文**：硬塞进 JSON 字符串字段里，模型每写一行代码都要狂敲 `\"` 和 `\n` 转义，不仅浪费 Token、极易转义出错，还会明显拖垮代码生成质量。这类输出优先用**原生代码块、XML 标签或独立的工具参数**。
2. **深度开放式创意写作或发散头脑风暴**：过早戴上死板的字段脚镣会严重束缚表达。先让模型自由思考，实在需要入库时再由一个便宜快速的小模型做第二段结构化抽取（Two-Pass Extraction），往往既便宜又聪明。
3. **带原生 Thinking（推理模型）时**：如果模型本身就自带独立思考链（Thinking Tokens），就不用再在 JSON 里硬塞冗长的 `reasoning` 字段重复思考一遍了，省时间又省输出费。

---

格式吐准了，接下来解决 Agent 记忆和知识库最常被吐槽的痛点——**为什么你辛辛苦苦搭了一套向量数据库做 RAG，上线后连一个报错码都搜不到，甚至加一句 `WHERE` 过滤直接返回 `0` 条结果？**

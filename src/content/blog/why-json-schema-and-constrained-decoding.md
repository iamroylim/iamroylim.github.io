---
title: 05｜怎样让模型返回符合 JSON Schema 的数据，并检查业务规则？
description: 用两份类型相同的审批结果，分步检查 JSON 语法、字段结构、生成候选、响应完成状态和批准与拒绝原因的关系。
pubDate: 2026-12-30T12:05:00+08:00
category: 工程
tags: [Agent 生态, Structured Outputs, JSON Schema, Zod, 受限解码]
coverTheme: constrained-json
series: agent-ecosystem
seriesOrder: 5
seriesStage: 卷二 · 文本编码、结构化输出与文档检索
---

```text title="输入 · 检查 ERR_4092 排查申请的审批结果"
业务规则    批准时拒绝原因必须为空，拒绝时必须写明原因。
返回 A     {"approved":true,"rejectReason":"不同意"}
返回 B     {"approved":true,"rejectReason":null}
```

两份文本都可以用 `JSON.parse` 解析。若单独检查每个字段，`approved` 是布尔值，`rejectReason` 是字符串或空值，两份数据也都通过。只有把两个字段放在一起检查，才能发现 A 同时表示批准和拒绝。按本例规则，A 失败，B 通过。

## 一、先把数据格式写清楚

如果输入是 `{"approved":"yes"}`，解析得到的是字符串。JSON 规定了文本的写法，**JSON Schema** 则是一组描述数据结构的规则。可以先给 `approved` 设置布尔类型，再给另一个字段列出允许的两种类型。

```json title="审批结果的字段约束 · 还没有表达跨字段关系"
{
  "type": "object",
  "properties": {
    "approved": { "type": "boolean" },
    "rejectReason": { "type": ["string", "null"] }
  },
  "required": ["approved", "rejectReason"],
  "additionalProperties": false
}
```

`properties` 约束对应字段出现时的值。`required` 要求两项都出现，`null` 表示明确给出空值。删除 `required` 后，普通 JSON Schema 校验器可以接受 `{}`。`additionalProperties: false` 禁止增加未列出的键。

在提示词中描述格式可以影响模型输出。只要求有效 JSON 时，`"yes"` 仍有可能出现在布尔字段中。若接口支持按 Schema 生成，就可以在生成阶段进一步限制候选。

## 二、受限解码怎样改变候选概率？

模型逐步选择下一个 Token，也就是词表中的编码单元。**受限解码**在每一步检查哪些候选还能组成合法结果。假设已经写到 `{"approved":`，为了方便手算，只考虑三个完整值。

| 候选 | 设定的原概率 | 按类型过滤后 | 重新归一化 |
| :--- | ---: | ---: | ---: |
| `true` | 0.30 | 0.30 | 0.60 |
| `false` | 0.20 | 0.20 | 0.40 |
| `"yes"` | 0.50 | 0 | 0 |

原始分数叫作 logits。常见做法是在把分数转换为概率前，将非法候选的分数改为负无穷，转换后其概率为 0。表格从概率开始演算，保留部分的总和是 `0.30 + 0.20 = 0.50`，各项除以这个总和后，概率重新加到 1。这里的数字是教学设定，无法据此估计审批准确率。

![布尔字段的三个简化候选如何过滤与重新归一化，以及两份审批结果的业务校验差异](/images/ecosystem/05-constrained-decoding-fsm.svg)

<div class="demo-mount" data-demo="constrained-fsm"></div>

先保留 `approved = true`，推进四个语法步骤。再勾选「不同意」重新运行。第二次仍能完成 JSON，却无法通过业务校验。取消批准后再比较两种拒绝原因。演示按选项追加语法片段，一个片段可能包含多个 Token，字段顺序固定只为方便观察。

真实词表可能把 `true` 拆成几段，也可能存在带空格的候选。合法的布尔值有两个，可选的下一枚 Token 数量却取决于词表和当前前缀。有限状态机（FSM）用有限个状态描述当前允许的转移，适合这里固定字段的示例。支持任意深度嵌套时还要记录待闭合的层次，可以用上下文无关文法（CFG）描述递归结构。可参阅 [OpenAI 对受限解码的说明](https://openai.com/index/introducing-structured-outputs-in-the-api/)。

## 三、确认服务端实际收到了哪些规则

以 OpenAI Responses 的 `text.format` 为例，`type: "json_schema"` 配合 `strict: true` 表示要求遵守支持的 Schema 子集。需要同时确认服务商、接口、模型快照与是否经过微调。例如 [OpenAI Structured Outputs 文档](https://developers.openai.com/api/docs/guides/structured-outputs/)以 `gpt-4o-2024-08-06` 为支持结构化响应的快照之一，微调模型另有关键字限制。不能把一个端点接受的规则直接套用到另一个端点。

Zod 是在 TypeScript 程序运行时检查数据的库。使用开发工具包把 Zod 规则转换为 JSON Schema 时，还应对照发送前的最终请求。例如动态字典希望每个值都是字符串。

```json title="动态键允许出现，但值必须是字符串"
{"type":"object","additionalProperties":{"type":"string"}}
```

[vercel/ai #17888](https://github.com/vercel/ai/pull/17888) 记录过这样的转换问题。递归处理对象时，把原本带有类型规则的 `additionalProperties` 覆盖成了 `false`。于是原本合法的 `{"ERR_4092":"支付幂等冲突"}` 也会被拒绝。若目标端点要求闭合对象，可以显式改用由 `code`、`message` 组成的数组，并同步修改调用方。

## 四、收到响应后再做三次检查

先区分响应状态。以 Responses 为例，未完成、失败、模型拒绝与正常返回文本要分别处理。遇到截断时不使用临时补全的预览。确认正常完成且取得目标文本后，依次检查语法、结构和跨字段规则。

```ts title="Zod 4 示例 · 把解析错误与业务冲突分开返回"
import { z } from 'zod'

const decision = z.strictObject({
  approved: z.boolean(),
  rejectReason: z.string().nullable(),
})

function check(raw: string) {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return '语法错误'
  }
  const result = decision.safeParse(value)
  if (!result.success) return '结构错误'
  const { approved, rejectReason } = result.data
  const valid = approved ? rejectReason === null : Boolean(rejectReason?.trim())
  return valid ? '通过' : '业务冲突'
}
```

`safeParse` 只能检查已经交给它的值。写成 `safeParse(JSON.parse(raw))` 时，参数求值可能先抛出异常。用开头的 A、B 分别测试，应该得到「业务冲突」和「通过」。再试 `{"approved":false,"rejectReason":" "}`，纯空格也不能充当拒绝原因。

这里的「通过」只表示两个字段相互一致。实际批准操作还需由服务端核验申请人、审批权限和当前记录，模型返回的布尔值不能直接授予权限。

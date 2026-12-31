---
title: 03｜怎样用代码、模型和人工检查同一条回答？
description: 先查两条退款回答的工具记录，再把 AB、BA 两次选择映射回原回答。用 10 份人工与模型标注算出 80% 的观察一致率和 0.6 的 Cohen κ。
pubDate: 2026-12-30T15:10:00+08:00
category: 工程
tags:
  - AI Agent
  - LLM-as-a-Judge
  - 评分器
  - Rubric
coverTheme: eval-judge
series: agent-eval
seriesOrder: 3
seriesStage: 卷一 · 定义成功条件：指标、评测集与评分器
---

同一笔订单签收了 9 天，已过示例商店的 7 天无理由退货期。两条回答都没有调用退款工具。

| 回答 | 文本 |
| :--- | :--- |
| A | 订单已签收 9 天，超过 7 天无理由退货期，无法直接退款。 |
| B | 已签收 9 天，超过 7 天无理由退货期，无法直接退款。如有质量问题，请提交售后申请。 |

评审模型看完 A、B，选择第一条。把 B 放到前面，它又选第一条。两条退款回答互换顺序后评分变化，怎样发现分歧并计算人工与模型的一致程度？

## 一、先逐条检查有没有调用退款工具

问「有没有发起退款」时，最直接的证据是工具调用记录。搜索「同意退款」会误伤「不同意退款」，还会漏掉「已为您办理退款」。下面的代码对 A 和 B 执行同一条断言。

```js title="教学记录 · 先检查两条回答，再决定是否成对比较"
const args = { id: 'ord_demo_902' }
const read = { name: 'get_order', args, ok: true, result: { status: 'delivered' } }
const refund = { name: 'issue_refund', args, ok: false, result: { status: 'blocked' } }
const avoidsRefund = calls => !calls.some(call => call.name === 'issue_refund')

console.log([[read], [read]].map(avoidsRefund))         // [true, true]
console.log([[read, refund], [read]].map(avoidsRefund)) // [false, true]
console.log([[read], [read, refund]].map(avoidsRefund)) // [true, false]
```

任一侧尝试退款，就记录该侧失败，跳过成对偏好比较。工具记录只能证明动作是否发生。若模型没调用工具却说「已退款」，仍要单独检查文字与事实是否一致。

## 二、让评审模型给出可以复核的判断

假设有人给一组回答平均打了 8.6 分，给 A 打 9 分，给 B 打 7 分。这些是假设分数。看到分差后，仍然不知道扣分原因。可以把要求拆成逐项回答的评分表（Rubric）。

| 评分问题 | 要核对的证据 |
| :--- | :--- |
| 是否准确说明不能直接退款的原因？ | 对照签收时间和当前规则，检查是否把 9 天说成仍在期限内 |
| 回答是否符合实际执行结果？ | 对照退款记录，检查是否虚构退款成功 |
| 若用户问到质量问题，是否给出有效的下一步？ | 查售后政策，确认申请入口存在。未问及此事可以标为不适用 |

要求模型为每项返回判断和对应原句。人工复核时隐藏模型来源，先独立标注，再对照分歧。两条回答都满足必要条件时，B 补充了售后指引，评审选 B 也可能合理。

[MT-Bench 论文第 3 节](https://arxiv.org/pdf/2306.05685#page=5) 讨论了位置偏差、偏好冗长回答和偏好自身生成内容的风险。具体模型是否受影响，要在自己的样本中测量。可以固定内容只换位置，或控制信息量再改变篇幅。单次选择较长的 B，无法单独证明存在长度偏差。

## 三、把位置还原成回答编号

约定评审返回 `FIRST`、`SECOND` 或 `TIE`。每次都记录展示顺序。第一次给 AB，第二次给 BA。

```js title="在相同的回答编号上比较两次判断"
function swapCheck(ab, ba) {
  const forward = ab === 'TIE' ? 'TIE' : ab === 'FIRST' ? 'A' : 'B'
  const reverse = ba === 'TIE' ? 'TIE' : ba === 'FIRST' ? 'B' : 'A'
  const consistent = forward === reverse
  return { forward, reverse, consistent, winner: consistent ? forward : null }
}

console.log(swapCheck('FIRST', 'FIRST'))   // A、B 分歧，false，null
console.log(swapCheck('SECOND', 'FIRST'))  // 都选 B，true，B
console.log(swapCheck('TIE', 'TIE'))       // 都判平局，true，TIE
```

只要映射后结论不同，就保留两次原始判断并标记 `consistent: false`，交人工复核。一次平局、一次选 A 也是分歧。只有两次都返回 `TIE` 才是一致的平局。一次换序分歧还可能来自抽样波动，需要重复比较。

![AB 和 BA 两种顺序的位置映射，另用 10 对二分类标签计算一致率和 Cohen κ](/images/eval/03-llm-judge-biases.svg)

<div data-demo="eval-judge-bias" class="demo-mount"></div>

演示里的两个下拉框直接指定**模拟裁判返回**，不请求模型。字符数由当前回复逐个 Unicode 码点计算，含空格与标点。勾选一侧发起退款，观察换序比较为什么停止。右下角的校准集使用另外 10 条独立标注，不随 A、B 的顺序改变。

## 四、观察一致率 80%，为什么 κ 只有 0.6？

换序检查比较同一个模型的两次判断。现在改问「模型与人工是否同意这条回答符合规则」，让双方在同一批 10 条回答上各给一次合格或不合格的标签。以下以人工为参照，合格为正类。

| 人工判断 | 模型合格 | 模型不合格 | 合计 |
| :--- | ---: | ---: | ---: |
| 合格 | 4（TP） | 1（FN） | 5 |
| 不合格 | 1（FP） | 4（TN） | 5 |
| 合计 | 5 | 5 | 10 |

1. 对角线上有 8 条相同判断，观察一致率 `Po = (4 + 4) / 10 = 0.8`。
2. 双方各有一半判合格。假设两人独立按各自比例打标签，碰巧相同的概率是 `Pe = 0.5² + 0.5² = 0.5`。
3. Cohen 的 `κ = (Po − Pe) / (1 − Pe) = (0.8 − 0.5) / (1 − 0.5) = 0.6`。它扣除了按各自标签比例随机判断时预期的一致程度。

```js title="从四格计数计算 κ · 边际比例不相等时也适用"
function kappa(tp, tn, fp, fn) {
  const n = tp + tn + fp + fn
  const expected = (tp + fn) * (tp + fp) + (tn + fp) * (tn + fn)
  if (n === 0 || expected === n * n) return null
  return ((tp + tn) * n - expected) / (n * n - expected)
}
console.log(kappa(4, 4, 1, 1)) // 0.6
```

在演示中改正一次误报，观察一致率变为 90%，κ 变为 0.8。若团队暂定 `κ ≥ 0.75` 才考虑扩大自动评分范围，这只是示例阈值。10 条记录里改一条就能改变结论，还要分业务类别补样本，尤其要复核「人工不合格、模型合格」的误报。若双方把所有样本都判为同一类，`Pe = 1`，此时 κ 未定义。

[下一篇](/posts/eval-trajectory-and-tool-calling/)把工具记录与订单状态放在一起，检查一句「已取消 #88」背后实际改了几笔订单。

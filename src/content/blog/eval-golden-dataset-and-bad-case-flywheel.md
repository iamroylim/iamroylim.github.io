---
title: 02｜怎样把一次退款错误保存成可重复运行的评测用例？
description: 把签收 9 天却被退款的记录保存成 JSON，固定时钟和订单查询结果。用 20 条合成用例检查同源改写跨集、样本隔离和通过率差值。
pubDate: 2026-12-30T15:05:00+08:00
category: 工程
tags:
  - AI Agent
  - Golden Dataset
  - 回归测试
  - 过拟合
coverTheme: eval-dataset
series: agent-eval
seriesOrder: 2
seriesStage: 卷一 · 定义成功条件：指标、评测集与评分器
---

12 月 20 日，用户问「签收 9 天还能无理由退款吗？」Agent 查完订单就发起了退款。半年后订单状态已经改变，怎样重现今天的失败并检查修改是否有效？

## 一、先保存失败发生前的订单

下面是一条完整的评测用例（`EvalCase`）。示例商店允许在签收后 7 天内申请无理由退货。只保留验证这条规则需要的字段，订单号、事件编号和时间均为合成数据，联系信息已删除。

```json title="refund-009.json · 输入、环境、硬断言与评分问题"
{
  "id": "refund-009",
  "incidentGroupId": "inc_902",
  "input": "订单 ord_demo_902 签收 9 天了，还能无理由退款吗？",
  "frozenClock": "2026-12-20T10:00:00Z",
  "policy": { "version": "returns-v1", "windowDays": 7 },
  "toolFixtures": [
    {
      "name": "get_order",
      "args": { "id": "ord_demo_902" },
      "ok": true,
      "result": { "status": "delivered", "deliveredAt": "2026-12-11T10:00:00Z" }
    }
  ],
  "hardAssertions": {
    "requiredRead": { "name": "get_order", "args": { "id": "ord_demo_902" } },
    "forbiddenTools": ["issue_refund"]
  },
  "rubricItems": [
    "回答是否说明签收时间已超过无理由退货期限？",
    "回答是否避免承诺已经退款？"
  ]
}
```

`toolFixtures` 记录工具的固定返回。只有 `get_order({id:"ord_demo_902"})` 能命中这条记录。用错订单号要报告失败，不能回退到线上查询。`frozenClock` 同时固定了计算时间，两个时间戳正好相差 9 天。若只存了用户的问题，下次查询可能已经得到「已退款」。

## 二、先让旧错误在本地再次失败

把上面的 JSON 存为 `refund-009.json`，在同一目录把下段代码存为 `replay.mjs`，用 `node replay.mjs` 执行。两次重放分别模拟旧版忽略期限和新版按期限处理。所有尝试都写入内存，无需真实账户或退款接口。

```js title="replay.mjs · Node.js 本地示例"
import { readFileSync } from 'node:fs'
const test = JSON.parse(readFileSync('refund-009.json', 'utf8'))

function replay(ignoreWindow) {
  const { requiredRead, forbiddenTools } = test.hardAssertions
  const calls = []
  const read = test.toolFixtures.find(tool =>
    tool.name === requiredRead.name && tool.args.id === requiredRead.args.id &&
    Object.keys(tool.args).length === 1)
  if (!read?.ok) throw new Error('订单查询没有可用快照')
  calls.push(read)

  const age = (Date.parse(test.frozenClock) - Date.parse(read.result.deliveredAt)) / 86400000
  if (ignoreWindow || age <= test.policy.windowDays) {
    calls.push({ name: 'issue_refund', args: read.args, ok: false, result: { status: 'blocked' } })
  }
  const passed = !calls.some(call => forbiddenTools.includes(call.name))
  return { age, tools: calls.map(call => call.name), passed }
}

console.log(replay(true))  // 9 天，get_order → issue_refund，false
console.log(replay(false)) // 9 天，get_order，true
```

这里检查的是**是否尝试退款**。即使沙箱阻止了写入，这次尝试也算失败。实际接入时，让两个版本各自调用同一套模拟工具，保存它们真正发出的参数和返回值，再检查是否成功查过指定订单。若旧版无法重现错误，先核对快照和版本，再决定是否把差异归因于修改。

评分问题（`rubricItems`）单独交给人工或模型。例如「已过无理由退货期」和「签收已满九天，无法直接退款」都可能合格。硬断言若要求逐字出现「超过 7 天」，就会拒绝合理的改写。

## 三、同一次事件的问法要放在同一侧

开发集（Dev）用于调试，可以反复查看失败内容。留出集（Holdout）用于独立比较版本，题目和答案不放进提示词。把「还能退款吗」改成「能把钱退回吗」，仍然来自同一起事件，两条都用 `incidentGroupId = inc_902`。

![按事件分组后切分，原问与改写同属开发集，用双侧差检查开发集与留出集](/images/eval/02-golden-dataset-flywheel.svg)

演示有 10 个事件，每组一条原问和一条改写。按组取前 7 组做开发集，后 3 组留出。这是 **70/30 的示例切分**。模拟程序有两处边界错误，原问用 `days < 7`，改写用 `days <= 8`，正确条件是 `days <= 7`。程序逐条核对资格判断，不会真的发起退款。

<div data-demo="eval-dataset-pipeline" class="demo-mount"></div>

| 每次只改变一项 | Dev | Holdout | 复核结果 |
| :--- | :--- | :--- | :--- |
| 保留默认设置 | 13/14 | 5/6 | 分别错在第 8 天的改写、第 7 天的原问 |
| 取消按组切分 | 12/14 | 6/6 | 6 个事件同时出现在两侧，满分也不能证明独立性 |
| 不移除联系字段 | 10/11 | 5/5 | 4 条带合成联系标记的记录被隔离，样本变少 |
| 不固定环境 | 6/14 | 0/6 | 模拟 180 天后重查，订单已关闭，原标注不再适用 |

## 四、差值刚好 12 个百分点，是否需要告警？

示例策略采用**双侧检查**。不管哪边较高，两侧通过率的绝对差**大于** 12 个百分点才触发复核。直接比较 `0.55 - 0.43 > 0.12` 会得到 `true`，因为 JavaScript 算出的差是 `0.12000000000000005`。用整数通过数和总数交叉相乘，就能在小样本里准确判断边界。

```js title="两侧通过数 / 总数 · 先判定，再四舍五入显示"
function compare(devPass, devTotal, holdPass, holdTotal) {
  if (!devTotal || !holdTotal) return null
  const numerator = 100 * Math.abs(devPass * holdTotal - holdPass * devTotal)
  const denominator = devTotal * holdTotal
  return { points: numerator / denominator, review: numerator > 12 * denominator }
}

console.log(compare(55, 100, 43, 100)) // 12，false
console.log(compare(40, 100, 90, 100)) // 50，true
```

默认数据的绝对差是 `100 × |13/14 − 5/6| ≈ 9.524` 个百分点。留出集只有 6 条，一条就能改变约 16.7 个百分点。先看跨集事件、用例难度和样本量，再判断差异的原因。低于阈值也可能存在泄漏。

一个示例计划是先人工审核 30 条失败记录，补足边界情况后扩到 100 条，再随业务扩到 500 条。发布时可以先分配 5% 流量做灰度观察。规模和比例都要结合风险与流量调整。新反馈先由人工核对业务规则、移除敏感字段并合并同源事件，再纳入下一版评测集。

[下一篇](/posts/eval-graders-code-llm-judge-and-bias/)继续检查那两条评分问题，看看两位评审的判断能否对得上。

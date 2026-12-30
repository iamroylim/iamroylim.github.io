---
title: 01｜为什么传统单测和“人工聊两句”管不住 Agent？先看懂 Pass@k 与 Pass^k
description: 改一句 Prompt 拆东墙补西墙、本地聊五次觉得稳上线就翻车——用大白话拆解非确定性系统的验收难题、Pass@k 与 Pass^k 的数学分叉，以及工业级三层评测金字塔。
pubDate: 2026-12-30T15:00:00+08:00
category: 工程
tags:
  - AI Agent
  - Eval
  - Pass@k
  - 可靠性工程
coverTheme: eval-pyramid
series: agent-eval
seriesOrder: 1
seriesStage: 卷一 · 指标与评测金字塔
---

做过 Agent 开发的同学，十有八九经历过同一个魔幻循环：

周一产品说客服 Agent 语气太硬，你在 System Prompt 里加了两句“请用温暖、共情的口吻回复”。你顺手在页面里试聊了 3 个问题，感觉丝滑多了，自信发版。结果周二早上客诉炸了——因为加完这两句话，Agent 面对超出 7 天退货期的订单也开始“温暖共情”，顺手帮用户点了同意退款。

为什么写传统后端代码时，我们只要补一条 `expect(canRefund(days)).toBe(false)` 就能高枕无忧，到了 Agent 这里，**传统单元测试** 和 **人工上线前聊两句**（俗称 Vibe Eval）双双失灵？

## 一、先拆盲区：为什么单测和体感都救不了 Agent？

传统软件是确定性函数：`f(input) === expectedOutput`。输入一样，跑一万次结果一字不差。但生产级 Agent 同时踩中了三个让传统单测瘫痪的特性：

1. **输出空间是开放的**：同样帮用户查订单，回答“您的订单 #88 已在派送中”和“订单 #88 快递员正在派送”全是对的，你没法写 `assertEqual(output, "标准答案")`。
2. **模型天生带随机性**：即使把 `temperature` 调成 `0`，由于 GPU 浮点并行归约顺序、MoE 专家路由批处理差异以及厂商后台静默热更新，同一个 Prompt 跑 5 次依然可能走出不同工具分支。
3. **修改是全局耦合的**：代码里改函数 A 通常不会把无关模块 B 改坏；但 Prompt 和工具描述挤在同一个注意力窗口里，改一段话就像拨动蛛网的一根丝，整张网的权重分布都会轻微偏移。

至于“人工聊两句”为什么更危险？因为人类天然只记得自己刚修好的那 3 个 Case，根本没精力每次改 10 个字就把过去 3 个月踩过的 200 个坑全聊一遍。

| 验收方式 | 适合抓什么 | 为什么管不住生产 Agent |
| --- | --- | --- |
| 传统字符串单测 | JSON 格式、权限拦截、金额计算等硬逻辑 | 稍微换个措辞就误报红灯，没法评价语义与推理质量 |
| 人工上线前“聊两句” | 冷启动初期快速找感觉、摸清能力上限 | 样本太小且带确认偏误，根本抓不到隐蔽回归（拆东墙补西墙） |
| **系统化 Agent 评测（Eval）** | **量化改动前后的真实净收益、拦截回归、测稳定性** | 需要投入建设数据集与评分器，但它是规模化迭代的唯一底座 |

## 二、最容易看错的指标：Pass@k 与 Pass^k 差出一条命

很多团队做完第一版评测，兴冲冲汇报：“我们跑了 5 次，成功率高达 99%！”
停一下——你必须立刻追问一句：**你算的是 `Pass@5`，还是 `Pass^5`？**

这两个长得很像的指标，背后代表的是截然相反的产品场景：

- **`Pass@k`（至少蒙对 1 次）**：同一道题让 Agent 独立跑 `k` 次，只要有 **至少 1 次** 成功就算过。假设单次独立成功概率是 `p`，那么 `k` 次全失败的概率是 `(1 - p)^k`，所以：
  `Pass@k = 1 - (1 - p)^k`
- **`Pass^k`（连跑 `k` 次次次不能错）**：同一道题独立跑 `k` 次，必须 **全部 `k` 次都成功** 才算稳。这个指标最早在 `tau-bench` 评测基准里被明确提出来衡量生产 Agent 的一致性：
  `Pass^k = p^k`

算一笔触目惊心的账：假设你的 Agent 单次成功率 `p = 80%`（听起来已经不错了对吧？），连续跑 `k = 5` 次：

- **`Pass@5`** `= 1 - (0.2)^5 = 99.97%` —— 看起来像完美无缺的神仙系统；
- **`Pass^5`** `= (0.8)^5 = 32.77%` —— 连稳 5 次的概率还不到三分之一！

![Pass@k 与 Pass^k 的数学分叉及工业级三层评测金字塔](/images/eval/01-pass-k-vs-pass-pow-k.svg)

大白话讲清楚怎么选：
- **看 `Pass@k` 的场景**：代码补全、文案头脑风暴、深度调研草稿。只要机器能给出 3 个候选项，里面有 1 个靠谱的让人类挑出来就行，单次偶尔抽风无伤大雅。
- **看 `Pass^k` 的场景**：自动客服退款、财务对账、工单自动流转、运维自动止血。用户不在乎你“偶尔很聪明”，只要 5 次里抽风 1 次把人家正常订单退了，信任就彻底归零。

## 三、动手点一下：亲眼看 p = 80% 在 5 轮真实抽样里的波动

调一下单次成功率 `p` 和连跑次数 `k`，或者直接点 **下一步 →** 逐轮抽样 `Trial #1 .. #k`，看看同一套模型在“代码草稿（看 Pass@k）”与“自动退款（看 Pass^k）”两种场景下的生死差异。

<div data-demo="eval-pass-k"></div>

## 四、工业界怎么算：有限样本无偏估计的伪代码

在真实评测框架里，你并不知道上帝视角的真实概率 `p`，你手里只有“某道固定任务独立同分布（i.i.d.）地跑了 `n` 次，其中成功了 `c` 次”的观测数据。

为什么不能直接拿单题观测值 `c / n` 代入 `1 - (1 - p)^k`？HumanEval 论文（Chen et al., 2021 Appendix A）指出，直接用样本率做 plug-in 估计在 `k > 1` 时不仅方差高，还会产生系统性偏差（尤其是小样本下的向下偏差）。因此学术界和工程界统一采用 **无放回超几何无偏估计**，且 `τ-bench`（Yao et al., 2024）也同样给出了 `Pass^k` 对应的组合无偏估计，并在整个任务集上对每道题的无偏估计取平均：

```ts
function assertValidCounts(n: number, c: number, k: number): void {
  if (!Number.isInteger(n) || !Number.isInteger(c) || !Number.isInteger(k)) {
    throw new Error('n, c, k must be integers');
  }
  if (n < 1 || k < 1 || k > n || c < 0 || c > n) {
    throw new Error(`Invalid counts: require 0 <= c <= n and 1 <= k <= n (got n=${n}, c=${c}, k=${k})`);
  }
}

// 1) 单题 Pass@k 无偏估计（HumanEval）：1 - C(n - c, k) / C(n, k)
export function unbiasedPassAtK(n: number, c: number, k: number): number {
  assertValidCounts(n, c, k);
  if (n - c < k) return 1; // 失败次数比 k 还少，任抽 k 次必含至少 1 次成功
  let allFailProb = 1;
  for (let i = 0; i < k; i++) {
    allFailProb *= (n - c - i) / (n - i);
  }
  return 1 - allFailProb;
}

// 2) 单题 Pass^k 组合无偏估计（τ-bench）：C(c, k) / C(n, k)
//    前提：固定任务下 n 次试验独立同分布（i.i.d.）
export function unbiasedPassPowK(n: number, c: number, k: number): number {
  assertValidCounts(n, c, k);
  if (c < k) return 0;
  let allPassProb = 1;
  for (let i = 0; i < k; i++) {
    allPassProb *= (c - i) / (n - i);
  }
  return allPassProb;
}

// 3) 数据集级别汇总：对每道题的估计值取均值
export function datasetPassPowK(tasks: Array<{ n: number; c: number }>, k: number): number {
  if (tasks.length === 0) throw new Error('Dataset must not be empty');
  const sum = tasks.reduce((acc, t) => acc + unbiasedPassPowK(t.n, t.c, k), 0);
  return sum / tasks.length;
}
```

实战建议：不要每道题都跑 20 次把预算烧穿。常规回归集跑 `n = 1` 看整体大盘趋势即可，只对 **高危核心集**（如资金、权限、核心转化漏斗的 30~50 题）在发版前或夜间跑 `n = 5`，死盯 `Pass^3` 与 `Pass^5`。

## 五、搭出第一张蓝图：三层评测金字塔

确立指标后，最容易犯的第二个错是“一上来就全用最贵的大模型去跑端到端评测”，结果跑一次 40 分钟、账单 30 美元，两周后全组谁都不跑了。

能长期活下来的评测体系，一定是 **底宽顶窄的金字塔**：

1. **底层（代码确定性断言，占比最厚）**：测 JSON Schema、必填字段、金额四舍五入、敏感词拦截、租户权限隔离。成本 `$0`，跑完只要几百毫秒，**每次提交必跑**。
2. **中层（Mock 工具环境 + 轨迹与语义评测）**：冻结外部 API 和数据库返回值，验证 Agent 在多轮工具调用里的决策、RAG 忠实度与去偏后的 Rubric 得分。按 PR 冒烟集与夜间全量分层跑。
3. **顶层（端到端灰度 + 人工盲测校准）**：每周抽 50 条真实线上样本做盲审，既校验真实体验，也用来校准中层的自动化裁判有没有跑偏。

## 本篇小结

- 传统单测治不了开放输出与随机性，人工“聊两句”抓不住隐蔽回归；只有系统化 Eval 能告诉你一次改动到底是 **净进步** 还是 **拆东墙补西墙**。
- 面向人类挑选的辅助场景看 `Pass@k`；面向无人值守执行或高危业务动作的场景，必须盯紧 `Pass^k`。
- 先把底层 `$0` 的确定性断言铺厚，再逐层叠加中层自动评与顶层人工校准，评测体系才能跑得起、停不下。

下一篇我们解决最让人头疼的起步问题：**没有几千条标注数据，第一批真正管用的金标准评测集（Golden Dataset）到底怎么建？**

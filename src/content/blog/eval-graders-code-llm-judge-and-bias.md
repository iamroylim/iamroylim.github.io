---
title: 03｜三大评分器选型：代码断言、LLM-as-a-Judge 偏差拆雷与人工盲测校准
description: 为什么直接让大模型给回答打 1~10 分几乎必翻车？拆解位置偏差、长度偏差与自偏好偏差三大隐形雷区，给出确定性代码断言 + 二值 Rubric + 人工 Kappa 校准的生产组合拳。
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
seriesStage: 卷一 · 评分器与防偏差
---

有了评测集，下一步最自然的问题就是：**每跑完 200 条用例，谁来批改卷子？**

新人最常写的一段评测脚本长这样：“把用户问题和 Agent 回答丢给大模型，提示它：*请作为资深专家给这段回答打 1 到 10 分*。”

跑完一看，平均分 `8.6`——结果你把同一批答案换个模型再评，或者把 A 和 B 的顺序调个个儿，分数上下乱跳，甚至把一段 **废话连篇但结论完全错误** 的长回复评成 `9 分`，把一句 **精准干练** 的正确答案评成 `7 分`。

这不是大模型不行，而是你把不该交给裁判的活全扔给了它，还没拆掉 `LLM-as-a-Judge` 天生自带的三颗雷。

## 一、先排雷：LLM 当裁判为什么会“偏心”？

多篇公开评测研究（如 MT-Bench / Judging LLM-as-a-Judge 等）和一线工程实战反复验证，裸用大模型打分至少存在三种顽固的系统性偏差：

1. **位置偏差（Position Bias）**：做 A/B 对比评分时，很多模型会下意识偏爱排在前面（或后面）的候选回答。同一对回答，`(A, B)` 判 A 赢，换个顺序 `(B, A)` 居然变成 B 赢。
2. **长度偏差（Verbosity Bias）**：大模型偏爱“看起来像认真写的长文”。哪怕核心事实错了，只要堆上 `一、二、三` 分点、加上礼貌的起承转合，裁判往往给的分数比一针见血的短答案还高。
3. **自偏好偏差（Self-Preference Bias）**：用模型 X 生成答案，再让同一个模型 X（或同家族模型）当裁判，它会天然觉得自己熟悉的句式和逻辑更顺眼，对自家改动打出虚高分。

再加上 **1~10 分制本身就很模糊**（7 分和 8 分到底差在哪？连两个人类评审都说不清），裸打分最终只会沦为“自我安慰随机数”。

![LLM-as-a-Judge 三大系统偏差与三级漏斗评分流水线](/images/eval/03-llm-judge-biases.svg)

## 二、亲眼复现：在实验室里把“裸裁判”当场抓现行

在下面的交互实验室里，试着点 **“互换 A/B 顺序”** 或 **“给错答案灌 300 字官话”**，然后点 **下一步 →** 对比 **裸 1~10 分裁判** 和 **去偏三级流水线（硬断言 + 双向互换 + 二值 Rubric）** 的判决结果。

<div data-demo="eval-judge-bias"></div>

## 三、生产级解法：三级漏斗评分器

不要把所有评判都压在 LLM 裁判身上。工业级评测一定按 **“能用代码判绝不叫大模型，非得叫大模型绝不给模糊打分”** 的原则做成三级漏斗：

| 层级 | 评分器类型 | 负责判什么 | 成本与速度 | 核心原则 |
| --- | --- | --- | --- | --- |
| Tier 1 | **确定性代码断言** | JSON 结构、数值/日期核对、必调/禁调工具、敏感词、超时 | `$0` / 毫秒级 | **永远最先跑**，硬错一票否决，省下后续裁判 Token |
| Tier 2 | **去偏 LLM-as-a-Judge** | 事实覆盖、推理连贯、语气边界、拒绝是否得体 | 低 / 秒级 | **二值 Rubric 清单** + **先写理由再给结论** + **跨家族模型** |
| Tier 3 | **人工盲测校准** | 验证自动裁判是否和人类体感一致、修正 Rubric | 高 / 每周一次 | 不当日常苦力，只当 **校准尺**（算 Cohen's Kappa） |

写好 Tier 2 的 LLM 裁判 Prompt，有四条立竿见影的工程技巧：

1. **把 1~10 分拆成 3~5 条二值清单（Pass / Fail）**：别问“这篇客服回复打几分”，改成逐项问：“① 是否准确引用了 7 天退货门槛（true/false）？② 是否编造了上下文不存在的赔偿承诺（true/false）？③ 是否给出下一步可执行指引（true/false）？”二值判断能把裁判抖动压低一个数量级。
2. **强制先输出 `reasoning`，再输出 `pass`**：受限于自回归逐 Token 生成机制，如果 JSON Schema 把 `pass` 放第一位，裁判被迫先拍脑袋出结论再硬编理由；把 `reasoning` 放前面，模型先逐句核对证据再定夺，准确率明显提升。
3. **成对比较必须做位置互换（Swap Consistency）**：做两个版本的 A/B 对比时，同时跑 `(A, B)` 和 `(B, A)` 两次；两次都指认同一方获胜才记胜负，如果一换顺序就翻供，直接判 `TIE`（平局）并标记复核。
4. **选不同家族的模型当裁判**：被测 Agent 跑的是 A 家族模型，就优先选 B 家族的强推理模型当裁判，打破自偏好。

## 四、核心伪代码：双向互换裁判 + 人工校准 Kappa 计算

下面这段精简代码展示了生产里最常用的两个模块：成对防位置偏差裁判，以及用来体检裁判靠谱程度的 `Cohen's Kappa` 一致性指标（比单纯算“一致率”更严格，因为扣除了纯靠蒙对的偶然一致率）：

```ts
export type PairVerdict = 'A' | 'B' | 'TIE';

// 1) 防位置偏差的成对裁判：正反序各评一次，翻供即判 TIE
export async function debiasedPairwiseJudge(
  question: string,
  answerA: string,
  answerB: string,
  runRawJudge: (q: string, first: string, second: string) => Promise<'FIRST' | 'SECOND' | 'TIE'>
): Promise<{ verdict: PairVerdict; consistent: boolean }> {
  const [forward, backward] = await Promise.all([
    runRawJudge(question, answerA, answerB),
    runRawJudge(question, answerB, answerA),
  ]);

  const mapForward: PairVerdict = forward === 'FIRST' ? 'A' : forward === 'SECOND' ? 'B' : 'TIE';
  // 反序里 FIRST 实际对应 B，SECOND 实际对应 A
  const mapBackward: PairVerdict = backward === 'FIRST' ? 'B' : backward === 'SECOND' ? 'A' : 'TIE';

  if (mapForward === mapBackward) {
    return { verdict: mapForward, consistent: true };
  }
  return { verdict: 'TIE', consistent: false }; // 出现位置偏差，拒绝误判
}

// 2) 每周抽 50 条做人工盲测，用 Cohen's Kappa 检验自动裁判与人类的一致性
//    区分两件事：① 当 p_e === 1（如人机全判 true 或全判 false）时，κ 在数学上无定义（返回 null）；
//    ② 若人工标签本身是单类（如全 true）而裁判判出部分 false，κ 有定义（为 0），但样本缺乏反例，
//       业务门禁仍须拒绝放行并先补足正负双类样本。
export function cohensKappa(humanLabels: boolean[], judgeLabels: boolean[]) {
  const n = humanLabels.length;
  if (n === 0 || n !== judgeLabels.length) throw new Error('Length mismatch');

  let tp = 0, tn = 0, fp = 0, fn = 0;
  for (let i = 0; i < n; i++) {
    if (humanLabels[i] && judgeLabels[i]) tp++;
    else if (!humanLabels[i] && !judgeLabels[i]) tn++;
    else if (!humanLabels[i] && judgeLabels[i]) fp++;
    else fn++;
  }

  const observedAgreement = (tp + tn) / n;
  const hasBothHumanClasses = tp + fn > 0 && tn + fp > 0;
  const pHumanPos = (tp + fn) / n;
  const pJudgePos = (tp + fp) / n;
  const pe = pHumanPos * pJudgePos + (1 - pHumanPos) * (1 - pJudgePos); // 偶然一致率

  // 1) 数学无定义情形：分母 1 - p_e 为 0（对齐 scikit-learn 行为）
  if (Math.abs(1 - pe) < 1e-12) {
    return {
      kappa: null as number | null,
      observedAgreement: Number(observedAgreement.toFixed(3)),
      validForGate: false,
      reason: 'p_e = 1，Kappa 在数学上无定义，需补足正负双类样本后再校准',
    };
  }

  const rawKappa = (observedAgreement - pe) / (1 - pe);
  const kappa = Number(rawKappa.toFixed(3));

  // 2) 门禁策略校验：即使 κ 算得出数值，人工样本缺少正负双类也不允许放行门禁
  if (!hasBothHumanClasses) {
    return {
      kappa,
      observedAgreement: Number(observedAgreement.toFixed(3)),
      validForGate: false,
      reason: '人工校准集仅有单一类别（缺少正例或反例），即使 κ 可计算也不得用于门禁放行',
    };
  }

  return {
    kappa,
    observedAgreement: Number(observedAgreement.toFixed(3)),
    validForGate: rawKappa >= 0.75,
    reason: rawKappa >= 0.75 ? '一致率达标' : '低于 0.75，需拆细或修正裁判 Rubric',
  };
}
```

## 本篇小结

- 裸用大模型打 1~10 分会被 **位置偏差、长度偏差、自偏好偏差** 联手带偏，不能直接拿来做上线门禁。
- 生产一律采用 **三级漏斗**：Tier 1 代码硬断言先筛一轮，Tier 2 跨家族 LLM 裁判按二值 Rubric 且先推理后打分（成对对比做顺序互换），Tier 3 每周少量人工盲测算 `Cohen's Kappa` 校准裁判。
- 一旦发现裁判和人工的 Kappa 低于 `0.75`，别急着换更贵的裁判模型——八成是你的 Rubric 写得太含糊，先把评判细则拆清再测。

卷一到这里，我们立好了指标、建好了数据集、配齐了防偏评分器。从下一篇（卷二）开始，我们钻进 Agent 评测最容易漏检的三个深水区——首先是 **轨迹评测：为什么最后一句答对了，依然可能已经在线上酿成大祸？**

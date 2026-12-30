---
title: 07｜评测进 CI/CD 与线上闭环：不烧爆账单，怎么让评测天天自动跑起来？
description: 很多团队的 Agent 评测死在“跑一次 40 分钟、花 30 美元，最后没人愿跑”。用大白话讲透三层分层门禁（PR 30 秒快评 / 夜间全量与 Holdout / 线上 5% 抽样）以及“用户点踩变下周回归题”的数据飞轮。
pubDate: 2026-12-30T15:30:00+08:00
category: 工程
tags:
  - AI Agent
  - CI/CD
  - 线上观测
  - 数据飞轮
coverTheme: eval-cicd
series: agent-eval
seriesOrder: 7
seriesStage: 卷三 · CI/CD 门禁与线上飞轮
---

如果你把前 6 篇的方法全照单全收，一口气建了 500 条评测集、每条跑 5 遍算 `Pass^5`、再配双裁判位置互换——然后直接挂到 GitHub Actions 的 `on: pull_request` 上。

我敢打赌，**不出两周，全团队就会悄悄把这条 CI Check 删掉或者点 Skip**。

账很好算：500 题 × 5 遍 = 2500 次 Agent 多轮调用 + 5000 次裁判打分。每次提个小 PR 改两行字，CI 等 45 分钟、Token 烧掉 35 美元，一天全组提 20 个 PR 光评测账单就干掉 700 美元。

评测能不能在团队真正活下来，看的不是指标有多华丽，而是 **工程节奏与成本控制**。

## 一、活得久的评测只有一种架构：按频率分三层跑

就像传统软件不会在每次保存代码时就跑 3 小时全链路压测一样，Agent 评测必须按 **提交频率 × 风险等级 × Token 预算** 拆成三层：

| 层级 | 触发时机 | 样本规模与技术手段 | 目标耗时与成本 | 拦截什么问题 |
| --- | --- | --- | --- | --- |
| **L1 · PR 极速门禁** | 每次提 PR / 改 Prompt | 全量 `$0` 确定性断言 + Mock 录屏回放 + **30~50 条 P0 核心冒烟集**（`n=1`） | **< 45 秒 / < $0.15** | 明显逻辑破坏、格式炸裂、核心红线退化、越权漏洞 |
| **L2 · 夜间全量 & 发版前** | 每晚定时 + 生产发版前 | 全量 300~500 题 + **锁死的 Holdout 盲测** + 高危题跑 `Pass^k` + 红队集 | **10 分钟 / $3~$8** | 长尾退化、背题过拟合、**上游模型厂商静默变更（Model Drift）** |
| **L3 · 线上灰度与抽样** | 生产持续运行 | 10% 灰度对比 + **5% 流量异步 Reference-free 打分** + 异常/点踩全量捕获 | 极低（异步不拖慢用户） | 离线集没覆盖到的新用户问法、真实延迟/工具失败飙升 |

![分层评测 CI/CD 门禁与线上反馈自动回流飞轮](/images/eval/07-eval-cicd-flywheel.svg)

这里有个极容易被忽略的实战价值：**L2 夜间全量评测就算团队当天一行代码都没改，也应该照常跑**。

为什么？因为你调的云端商业大模型 API 并不是不可变二进制——厂商经常在同一个模型别名下悄悄更新推理量化精度、路由权重或安全过滤器。每天定时跑一遍固定基线，上游一暗改，你的夜间看板第二天早上就能亮红灯报警，而不是等客户投诉了才抓瞎。

## 二、单步演练：模拟一次“改 Prompt 提 PR”穿过三层门禁与飞轮

在下面的模拟器里，对比 **“正常优化 PR（稳步放行）”** 和 **“看似省 15% Token 实则弄坏退款工具的静默退化 PR（当场拦截）”**，点 **下一步 →** 走完 `L1 PR 快评 → L2 夜间盲测 → 灰度放量 → 线上抽样 → 坏例回流` 完整五跳！

<div data-demo="eval-cicd-gate"></div>

## 三、让 PR 门禁压到 30 秒且不烧穿预算的三个工程技巧

1. **工具调用录屏回放（VCR / Deterministic Fixtures）**：在 L1 阶段，绝不连真实外部数据库或第三方慢接口。所有工具返回走本地内存快照，并开启合理并发（如 `concurrency = 10`），50 道冒烟题 20~30 秒就能跑完。
2. **给评测 Runner 设硬预算熔断（Budget Cap）**：在 Runner 代码里直接写死 `maxBudgetUsd`（例如 PR 阶段 `$0.50`）。万一某次改坏 Prompt 让 Agent 陷入死循环疯狂调工具，熔断器立刻掐停并标红失败，绝不让一个 Bug 烧穿整月额度。
3. **门禁看“相对基线差值 + 硬红线”，别拍脑袋设死 100%**：因为大模型存在天然小幅波动，PR 门禁通常采用双规则——① **硬红线 0 容忍**（高危安全 ASR 必须为 0、确定性 Schema 100% 通过）；② **质量分相对主干基线允许极小噪音窗**（如单次 `n=1` 不得低于基线 `-3%`，一旦落入可疑区间自动重跑 `n=3` 复核，消除偶发抖动带来的误拦截）。

```ts
export interface GatePolicy {
  maxBudgetUsd: number;
  maxAllowedDropBps: number;     // 基点表示，300 = 3.00%：严格降幅 > 3.00% 直接阻断（避免浮点误差）
  confirmBandDropBps: number;    // 基点表示，150 = 1.50%：降幅落入 [1.50%, 3.00%] 灰区时要求 n>=3 复核
  minConfirmTrials: number;      // 固定为 3：灰区复核必须跑满 matched n=3
  requireZeroSecurityBreach: boolean;
}

export interface EvalRunSummary {
  expectedCases: number;
  completedCases: number;
  passedCases: number;
  trialsPerCase: number;         // 候选侧每题试验次数（1=初评，>=3=复核）
  baselineExpectedCases: number; // 主干基线题目数（必须与候选严格一致）
  baselineCompletedCases: number;
  baselinePassedCases: number;
  baselineTrialsPerCase: number; // 基线每题试验次数（必须与候选同为 matched trials）
  securityBreaches: number;
  spentUsd: number;
  hardAssertionFailures: number;
}

export function decideMergeGate(run: EvalRunSummary, policy: GatePolicy) {
  const reasons: string[] = [];

  // 1) Fail-Closed：校验所有计数、安全/硬断言错误数、基线匹配度及策略阈值均合法有限
  const nonNegInt = (v: number) => Number.isInteger(v) && v >= 0;
  const posInt = (v: number) => Number.isInteger(v) && v >= 1;
  const policyValid =
    Number.isFinite(policy.maxBudgetUsd) &&
    policy.maxBudgetUsd > 0 &&
    nonNegInt(policy.maxAllowedDropBps) &&
    nonNegInt(policy.confirmBandDropBps) &&
    policy.confirmBandDropBps <= policy.maxAllowedDropBps &&
    posInt(policy.minConfirmTrials);

  const countsValid =
    posInt(run.expectedCases) &&
    posInt(run.trialsPerCase) &&
    nonNegInt(run.completedCases) &&
    nonNegInt(run.passedCases) &&
    posInt(run.baselineExpectedCases) &&
    posInt(run.baselineTrialsPerCase) &&
    nonNegInt(run.baselineCompletedCases) &&
    nonNegInt(run.baselinePassedCases) &&
    nonNegInt(run.securityBreaches) &&
    nonNegInt(run.hardAssertionFailures) &&
    Number.isFinite(run.spentUsd) &&
    run.spentUsd >= 0;

  const matchedBaseline =
    run.expectedCases === run.baselineExpectedCases &&
    run.trialsPerCase === run.baselineTrialsPerCase;

  const totalTrials = run.expectedCases * run.trialsPerCase;
  if (
    !policyValid ||
    !countsValid ||
    !matchedBaseline ||
    !Number.isSafeInteger(totalTrials) ||
    run.completedCases < run.expectedCases ||
    run.baselineCompletedCases < run.baselineExpectedCases ||
    run.passedCases > totalTrials ||
    run.baselinePassedCases > totalTrials
  ) {
    return {
      status: 'BLOCK' as const,
      allowMerge: false,
      delta: null,
      reasons: ['评测运行不完整、基线样本/试验次数不匹配或指标非法，拒绝放行'],
    };
  }

  if (run.spentUsd > policy.maxBudgetUsd) {
    reasons.push(`评测费用 $${run.spentUsd.toFixed(2)} 超出 PR 熔断上限 $${policy.maxBudgetUsd}`);
  }
  if (policy.requireZeroSecurityBreach && run.securityBreaches > 0) {
    reasons.push(`安全红线失守: ${run.securityBreaches} 条高危攻击用例被攻破`);
  }
  if (run.hardAssertionFailures > 0) {
    reasons.push(`确定性硬断言失败 ${run.hardAssertionFailures} 项`);
  }

  // 2) 用 BigInt 纯整数交叉相乘比较降幅，既无浮点误差，大安全整数也不会乘法溢出
  const dropCount = run.baselinePassedCases - run.passedCases;
  const exactDelta = (run.passedCases - run.baselinePassedCases) / totalTrials;
  const dropScaled = BigInt(dropCount) * 10000n;
  const maxDropScaled = BigInt(policy.maxAllowedDropBps) * BigInt(totalTrials);
  const confirmDropScaled = BigInt(policy.confirmBandDropBps) * BigInt(totalTrials);

  if (dropScaled > maxDropScaled) {
    reasons.push(
      `核心通过率相对基线下降 ${(Math.abs(exactDelta) * 100).toFixed(2)}%（严格超过阈值 ${(policy.maxAllowedDropBps / 100).toFixed(2)}%）`
    );
  }
  if (reasons.length > 0) {
    return { status: 'BLOCK' as const, allowMerge: false, delta: Number(exactDelta.toFixed(4)), reasons };
  }

  // 3) 灰区复核：降幅落入 [confirmBandDropBps, maxAllowedDropBps] 且未跑满 minConfirmTrials（如 n=1 或 n=2）时要求 matched n=3 复核
  if (run.trialsPerCase < policy.minConfirmTrials && dropScaled >= confirmDropScaled) {
    return {
      status: 'NEEDS_N3_CONFIRMATION' as const,
      allowMerge: false,
      delta: Number(exactDelta.toFixed(4)),
      reasons: [
        `当前 n=${run.trialsPerCase} 降幅 ${(Math.abs(exactDelta) * 100).toFixed(2)}% 落入灰区，需对基线与候选同题跑满 n=${policy.minConfirmTrials} 复核`,
      ],
    };
  }

  return { status: 'PASS' as const, allowMerge: true, delta: Number(exactDelta.toFixed(4)), reasons: [] };
}
```

## 四、真正拉开差距的终局：把“用户点踩”接成下周的回归集

很多团队做完离线评测，总觉得越跑越没用——因为题库还是半年前那 100 道题，用户早就问出了全新花样。

让评测体系越用越锋利的秘密武器，是 **线上反馈飞轮（Online-to-Offline Flywheel）**：

1. **低摩擦埋点捕获**：不只是“点踩按钮”，还要自动捕获 **隐性负反馈**——比如用户连续重问同一句话、中途点了停止生成、要求“转人工客服”、或工具连续报错 2 次以上。
2. **每周 30 分钟固定分诊（Weekly Triage）**：系统把本周捕获的异常 Trace 自动脱敏、聚类去重，挑出最高频的 10~15 个真问题放进待审队列。工程师和产品每周花半小时过一遍，把确认有价值的直接一键转成新的 `EvalCase`（70% 进 `Dev`，30% 进 `Holdout`）。
3. **形成滚雪球护城河**：三个月后，你的竞争对手就算用了和你一模一样的基座大模型，他们也拿不到你沉淀下来的这 400 条“自家业务血泪错题本”。模型可以随时切换，**这套不断生长的评测集与评分器，才是团队最值钱的复利资产**。

## 全专栏总结：三步把 Agent 评测真正跑起来

回顾整套 7 篇专栏，其实不用一口吃成胖子，按下面三周节奏就能在真实项目里落地：

- **第 1 周**：从真实工单挑 30 条种子题 + 写 `$0` 确定性代码断言和工具轨迹检查，先跑通 L1 PR 门禁；
- **第 2 周**：补齐去偏二值 Rubric 裁判、RAG 四维归因与红队安全对照集，留出 30% `Holdout` 盲测集上线 L2 夜间定时回归；
- **第 3 周**：给线上接入 5% 异步抽样观测和每周 30 分钟 Bad Case 分诊，让数据飞轮自己转起来。

到这里，我们博客的三套 AI Agent 专栏就拼成了完整闭环：**造出来**（[工业级 Agent Runtime](/series/industrial-agent/)）→ **懂底座**（[Agent 周边生态深潜](/series/agent-ecosystem/)）→ **测得准、敢上线**（本专栏）。希望这套标尺能帮你彻底告别“改一句 Prompt 提心吊胆发版”的日子。

---
title: 02｜评测集（Golden Dataset）怎么建才不自欺欺人？从冷启动到 Bad Case 滚雪球
description: 公开榜单 95 分上线却答不出自家业务问题？讲清评测集如何从 30 条真实工单冷启动、如何把线上点踩脱敏冻结成可复现用例，以及怎么用 Dev/Holdout 彻底防“背题过拟合”。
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
seriesStage: 卷一 · 金标准数据集工程
---

很多团队决定做评测后，第一步就掉进了两个经典大坑：

- **坑一：拿公开榜单当自家体检报告**。看中某个模型在 MMLU、SWE-bench 或 BFCL 排第一，兴冲冲切上去，结果自家客服退换货规则、内部 SQL 表结构和黑话缩写一个都答不对。
- **坑二：工程师闭门造车编 200 道题**。编出来的题目个个语法工整、意图明确，跑出来 98% 通过率，一上线面对真实用户发来的“上次那个蓝色的大号能换吗急在线等”，直接当场懵掉。

说句大白话：**公开榜单只能帮你初筛候选模型，真正决定你产品生死的，是贴着你自家业务长出来的金标准评测集（Golden Dataset）**。

## 一、冷启动别贪大：30 条真问题胜过 3000 条假数据

不要一上来就定 KPI 说“本季度要建 1000 条评测集”。团队写到第 80 条就开始凑数复制粘贴，最后攒出一堆垃圾样本。

工程实践里最稳的冷启动节奏是 **30 → 100 → 500 滚雪球**：

1. **第 1 周（30 条种子集）**：找业务方、客服或你自己，直接从过去真实工单、群聊提问和需求文档里捞 20 条最高频问题 + 10 条“一旦答错就会被投诉”的红线问题。
2. **第 2~4 周（扩到 100 条，靠线上 Bad Case 喂大）**：灰度放出去给内部同事或 5% 种子用户用。**每修好一个真实 Bug，就必须先把它变成 1 条失败用例，再修 Prompt 或代码**（这就是 Agent 版的 TDD）。
3. **稳定期（200~500 条，少量定向合成补齐长尾）**：只针对真实流量里极少见但后果严重的边界（比如跨时区退款、多语言混杂、恶意注入）用大模型生成变体，并要求人工逐条复核后再入库。

| 样本来源 | 真实度 | 覆盖长尾能力 | 常见陷阱与规避法 |
| --- | --- | --- | --- |
| 公开 Benchmark | 低（脱离业务） | 中 | 只用来做选型初筛，绝不替代自家回归集 |
| 线上点踩 / 异常 Trace | **极高** | **高** | 含真实用户隐私且依赖实时 DB，入库前必须脱敏 + 冻结工具返回 |
| LLM 合成变体 | 中 | 高（适合补稀缺边缘） | 容易生成画风一致的“套话题”，必须基于真实种子改写并人工审核 |

![从冷启动与线上 Bad Case 构建金标准数据集与 Dev/Holdout 防泄漏切分](/images/eval/02-golden-dataset-flywheel.svg)

## 二、把一条线上故障做成“半年后也能复现”的用例，要过哪四关？

很多团队存下来的评测集跑着跑着就全红了——不是 Agent 变笨了，而是那条用例查的是“查我昨天的订单”，过了一周数据库状态变了，或者外部快递接口挂了，用例本身烂掉了。

一条耐用的 Agent 评测用例，入库前必须过四关：

1. **隐私脱敏（PII Scrubbing）**：把真实手机号、身份证、邮箱、订单号和 Bearer Token 替换成确定性假数据（如 `13800001234`、`ord_demo_88`），严禁把真实客户隐私塞进 Git 仓库。
2. **环境与工具冻结（Frozen Clock & Tool Fixtures）**：把当时的系统时间 `frozenClock` 和每个工具的返回值拍成静态快照。重跑评测时，工具读的是这份快照而不是连生产库——既避免误改线上数据，又能把外部环境彻底固定下来（注意：模型生成与 LLM 裁判本身仍可能存在小幅随机波动，这部分靠第 01 篇的多次试验 `Pass^k` 与第 03 篇的裁判校准来控制）。
3. **最小化断言契约（Minimal Contract）**：别把整段标准回答写死成逐字比对，而是拆成两栏——**硬断言**（比如必须调用 `check_policy`、禁止调用 `issue_refund`、输出包含“超过 7 天”）和 **软 Rubric**（比如语气礼貌、给出替代方案）。
4. **按原始事件分组后再切分 `Dev` 与 `Holdout`（防背题过拟合）**：这是最容易被忽略、却最致命的一步！如果从同一条线上事故派生出 5 条改写变体，必须按 `incidentGroupId` 整组划进 `Dev` 或整组划进 `Holdout`，绝不能把原题放 `Dev`、把同义改写放 `Holdout` 造成变相泄漏。

## 三、单步拆解：亲眼看一条线上点踩如何变身回归用例

点 **下一步 →** 一步步把一条线上“用户点踩报错日志”洗成标准 `EvalCase`；你还可以勾选 **“直接把原题贴进 Prompt（数据泄漏）”**，亲眼看 Dev 虚高 96%、Holdout 只有 68% 的“背题惨案”。

<div data-demo="eval-dataset-pipeline"></div>

## 四、一份经得起版本演进的 `EvalCase` 数据结构

把评测集当成代码一样放进 Git（或独立受控的 Eval 仓库）做版本管理，每条用例都带清晰契约：

```ts
export interface EvalCase {
  id: string;                      // 如 "refund_expired_014"
  incidentGroupId: string;         // 同源事故及其变体共享分组 ID，切分时整组隔离防近重复泄漏
  split: 'dev' | 'holdout';        // dev 日常调优用；holdout 锁在 CI 盲测用
  source: 'seed' | 'prod_bad_case' | 'synthetic';
  tags: string[];                  // 分桶统计：["refund", "policy_edge", "p0"]
  frozenClock: string;             // 固定时间："2026-12-20T10:00:00+08:00"
  input: {
    userMessage: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  };
  // 冻结的工具桩：评测时拦截真实外调，保证环境可复现且零生产副作用
  toolFixtures: Record<string, unknown>;
  // 1) 硬断言：代码直接跑，0 Token，不过直接 Fail
  hardAssertions: {
    mustCallTools?: string[];
    forbiddenTools?: string[];
    mustContain?: string[];
    mustNotContain?: string[];
  };
  // 2) 软 Rubric：给去偏 LLM 裁判用的二值清单（True / False）
  rubricItems: string[];
}

// 切分守卫：Dev 与 Holdout 差距过大是高优先级排查信号（可能是背题泄漏、小样本噪声或难度分布失衡）
export function checkSplitGap(devPassRate: number, holdoutPassRate: number) {
  const gap = devPassRate - holdoutPassRate;
  if (gap > 0.12) {
    return {
      status: 'INVESTIGATE_SPLIT_GAP' as const,
      gap: Number(gap.toFixed(3)),
      advice: 'Dev 明显高于 Holdout：先查 Prompt 是否泄漏原题特例，再核对样本量波动与两侧难度分桶是否均衡。',
    };
  }
  return { status: 'HEALTHY' as const, gap: Number(gap.toFixed(3)) };
}
```

## 五、防过拟合的三条铁律

做算法的人都知道训练集和测试集必须物理隔离，但做 Agent 应用的工程师经常顺手破戒：

1. **绝不把评测原题塞进 System Prompt 当 few-shot**：把错题原封不动贴进 Prompt，下一次跑分瞬间绿了，可换个同义问法立刻打回原形。正确做法是提炼出通用原则，或者专门构造和评测集分布不同、完全独立的示例。
2. **Holdout 集对调参者只暴露聚合指标**：大概 20%~30% 的用例标记为 `holdout` 锁在 CI 权限里。平时改 Prompt 只看 `dev` 集的错题详情；发版前跑 `holdout` 只看各业务分桶通过率（如“退款类 88% → 91%”），不把具体题目暴露给调优者。
3. **定期换血，淘汰“永久满分题”**：一道题如果连续 3 个月在所有模型上都 100% 通过，只留作极速 `$0` 冒烟即可，把宝贵的评测预算留给新冒出来的线上长尾难题。

## 本篇小结

- 别拿公开榜单代替自家业务验收，从 30 条真实工单冷启动，靠“每修一个线上 Bug 先沉淀 1 条回归用例”滚雪球长大。
- 好的评测用例必须 **脱敏 + 冻结时间与工具快照 + 拆出最小化硬/软断言**，先锁定外部环境，再配合多轮抽样控制模型波动。
- 同源事故及其改写变体必须按 `incidentGroupId` 整组切分进 `Dev`（70%）或 `Holdout`（30%）；一旦两者通过率差距超过 12%，立即排查是否存在数据泄漏、小样本波动或分桶难度不均。

有了靠谱的题库，下一篇马上直面最核心也最容易翻车的环节：**谁来批改卷子？代码断言、LLM-as-a-Judge 与人工盲测怎么搭配才不跑偏？**

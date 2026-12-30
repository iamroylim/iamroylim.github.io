---
title: 05｜RAG 与记忆检索专项评测：把“没搜到”和“搜到但答错”彻底拆开
description: 知识库 Agent 一答错就猛改 Prompt 或盲目换更贵的模型？用大白话拆解 RAG 四大核心指标（Context Recall / Precision / Faithfulness / Answer Relevance），教你一眼定位锅在检索层还是生成层。
pubDate: 2026-12-30T15:20:00+08:00
category: 工程
tags:
  - AI Agent
  - RAG
  - 幻觉归因
  - 检索评测
coverTheme: eval-rag
series: agent-eval
seriesOrder: 5
seriesStage: 卷二 · RAG 与检索归因
---

做知识库问答或长期记忆 Agent 时，最常见的一幕内耗是这样的：

用户问：“VIP 会员跨境退货的运费谁出？”
Agent 回：“VIP 会员所有退货均免运费。”
实际上公司规则白纸黑字写着：“普通国内退货免运费，跨境退货由买家承担清关与寄回运费。”

于是工程师立刻冲去改 System Prompt，加上大号感叹号：`请务必严格遵守知识库！绝不要胡说八道！` 改完再测，照样答错；一咬牙换成贵 5 倍的旗舰模型，还是答错。

为什么？等有人终于翻开检索日志一看才恍然大悟——**向量库召回的 Top-5 片段里，根本就没有“跨境退货”那一段**，只召回了 5 段讲“VIP 国内退货免运费”的旧文档！材料压根没送到模型眼前，你把 Prompt 写出花来、把模型换到天上去，都救不回来。

## 一、RAG 评测的第一铁律：先拆层，再打分

一条 RAG 或长期记忆链路，本质上是两段接力跑：**① 检索层（把对的资料找出来并排在前面）** → **② 生成层（老老实实根据资料回答，别脑补也别跑题）**。

如果只打一个笼统的端到端“答案对不对”，检索烂了和模型胡编会糊成一团。业界成熟框架（如 RAGAS / TruLens）把诊断拆成 **四维矩阵**：

| 所属层级 | 指标名称 | 大白话含义 | 是否需要标准答案 | 偏低时该修哪一层 |
| --- | --- | --- | --- | --- |
| **检索层** | **Context Recall**（上下文召回率） | 标准答案依赖的关键事实，在召回的 Top-K 片段里出现了多少？ | 需要（离线评测） | 切块太大/切碎了、Embedding 漏关键词、没上混合检索（BM25 + 向量）、缺 Query 改写 |
| **检索层** | **Context Precision**（上下文精确度） | 真正有用的片段是不是排在第 1、2 位，还是被一堆无关噪音挤在角落？ | 有参考版需要标准答案；无参考版（Ragas `Context Utilization`）用回答估算 | 上 Cross-Encoder Reranker、补租户/版本元数据过滤、调低冗余 Top-K |
| **生成层** | **Faithfulness**（忠实度 / 抗幻觉） | 回答里拆出来的每一条事实断言，能不能都在召回上下文里找到依据？ | **无需标准答案**（可跑在线抽样） | 强制带 `[doc_id]` 内联引用、无依据必须拒答、换更遵从指令的模型 |
| **生成层** | **Answer Relevance**（回答相关性） | 回答就算句句有出处，有没有答非所问或漏掉用户真正的追问？ | **无需标准答案**（可跑在线抽样） | 优化回答结构要求、把复合长问题拆成子查询逐个作答 |

![RAG 评测四维诊断矩阵：把检索层故障与生成层幻觉彻底拆开](/images/eval/05-rag-diagnosis-matrix.svg)

注意表格里非常实用的一列：**是否需要标准答案（Reference-free）**。
- 离线回归集里你有标准答案和标注好的证据文档，四个指标全跑，最准；
- 到了线上真实流量，你不可能提前给每个用户问题写标准答案——但 **Faithfulness（忠实度）** 和 **Answer Relevance（相关性）** 只看 `(Query, Retrieved Contexts, Answer)` 三元组就能异步抽样算出来，天生适合做线上幻觉报警！

## 二、动手诊断：4 种真实 RAG 故障，单步看指标怎么指认真凶

在下面的诊断台里，切换 **① 检索漏召回**、**② 噪音分片污染**、**③ 搜到了但模型脑补**、**④ 忠实但答非所问** 四种典型故障，点 **下一步 →** 观察数据从 Query 经过召回分片、生成回复到四维指标和精准处方的完整定位过程。

<div data-demo="eval-rag-triad"></div>

## 三、核心算法怎么落地？检索排序与忠实度计算伪代码

很多人以为 RAG 指标都很神秘，其实核心数学非常直观：

1. **检索层 `Context Precision`（Ragas 约定下的排名平均精度 AP@K）**：注意区分两个版本——离线评测用参考答案判定每个分片是否相关的 **Reference-based Context Precision**（Ragas `LLMContextPrecisionWithReference`），线上无标准答案时则用生成回复反推分片利用率的 **Context Utilization**（`LLMContextPrecisionWithoutReference`）。公式里分母是 Top-K 中实际相关的分片总数（全为 0 时记为 `0`），把 2 条有用文档排在第 1、2 位（`AP = 1.0`）和挤在第 4、5 位（`AP = 0.325`）对大模型注意力的影响天差地别（Lost in the Middle 效应）。
2. **生成层 `Faithfulness`（原子断言拆解 + 蕴含核验）**：Faithfulness **不依赖标准答案**，而是分两步核验回答与召回上下文：① 把回答拆成若干条独立的原子陈述；② 逐条核验召回上下文能否直接推出这条陈述（`true/false`），最后算 `supported / total`。**两处各自的 `N/A` 边界别混淆**：
   - `Context Recall` 依赖标准参考事实，若该题参考事实为空（`0` 条），返回 `null`（`N/A`）；
   - `Faithfulness` 若因回答为空或纯拒答导致抽取出 `0` 条原子断言，返回 `null`（`N/A`）并单独统计 **覆盖率（Coverage）**——绝不能默认返回 `1.0`，否则空回答会直接把线上忠实度监控刷成虚假满分！
3. **归因对照验证**：发现低分后，先用“注入金标准上下文重跑”或“单独加 Rerank 重排对照”做一次控制变量回放，确认修检索就能解决，再下结论归因到单一层级。

```ts
// 1) Ragas 约定：Context Precision @ K（分母为 Top-K 内实际相关分片总数）
export function contextPrecisionAtK(relevanceFlags: boolean[]): number {
  let relevantSoFar = 0;
  let precisionSum = 0;

  for (let i = 0; i < relevanceFlags.length; i++) {
    if (relevanceFlags[i]) {
      relevantSoFar++;
      precisionSum += relevantSoFar / (i + 1); // 排得越靠前，权重越大
    }
  }
  return relevantSoFar === 0 ? 0 : Number((precisionSum / relevantSoFar).toFixed(3));
}

// 2) 检索召回率 Context Recall（无参考事实时返回 null / N/A，不虚报 1.0）
export function contextRecall(requiredFacts: string[], coveredFlags: boolean[]): number | null {
  if (requiredFacts.length !== coveredFlags.length) throw new Error('Length mismatch');
  if (requiredFacts.length === 0) return null; // N/A：无参考事实，不可计入均分
  const hit = coveredFlags.filter(Boolean).length;
  return Number((hit / requiredFacts.length).toFixed(3));
}

// 3) 生成忠实度 Faithfulness（Ragas 风格）：原子断言拆解 -> 蕴含核验
//    抽不出断言（空回答/纯拒答）时返回 score: null，并由监控面板单独统计 coverage 覆盖率
export async function computeFaithfulness(
  answer: string,
  retrievedChunks: string[],
  extractClaims: (ans: string) => Promise<string[]>,
  checkEntailment: (claim: string, chunks: string[]) => Promise<boolean>
) {
  const claims = await extractClaims(answer);
  if (claims.length === 0) {
    return { score: null as number | null, evaluated: false, supported: 0, total: 0, unsupportedClaims: [] as string[] };
  }

  const verdicts = await Promise.all(
    claims.map(async (claim) => ({ claim, ok: await checkEntailment(claim, retrievedChunks) }))
  );
  const unsupportedClaims = verdicts.filter((v) => !v.ok).map((v) => v.claim);
  const supported = verdicts.length - unsupportedClaims.length;

  return {
    score: Number((supported / verdicts.length).toFixed(3)),
    evaluated: true,
    supported,
    total: verdicts.length,
    unsupportedClaims,
  };
}
```

## 四、长期记忆 Agent 还要额外测什么？

如果你的 Agent 除了静态知识库，还带有跨会话长期记忆（比如记住用户的偏好、历史约束或上次撤回的决策），除了上面四维指标，评测集里一定要多加两类专门的记忆考题：

1. **时效更新题（Memory Update / Supersede）**：第 1 轮用户说“我住在上海”，第 5 轮说“我搬去深圳了”，第 10 轮问推荐附近门店——如果向量库同时召回两条旧新记忆且没带时间戳权重，Agent 极易精神分裂。
2. **遗忘与撤回题（Forget / Tombstone）**：用户要求删除某条敏感记录后，验证后续检索不会再把已删记忆复活带进上下文。

## 本篇小结

- RAG 出错时，**先看 Context Recall，再看 Faithfulness**：如果材料压根没召回，死磕 Prompt 和换旗舰模型都是白费功夫。
- 检索层盯 `Context Recall`（漏没漏找）和 `Context Precision`（排没排前面）；生成层盯 `Faithfulness`（有没有脑补）和 `Answer Relevance`（有没有跑题）。
- `Faithfulness` 与 `Answer Relevance` 不依赖人工预写标准答案，可以直接做成线上 5% 异步抽样的幻觉监控告警。

查完工具轨迹与知识检索，下一篇进入最容易让人一失足成千古恨的红线地带：**对抗评测与红队测试——怎么把防提示词注入、防越权与防泄密做成自动化 CI 门禁？**

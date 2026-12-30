---
title: 06｜为什么生产检索必须做 Hybrid Search，而不是纯向量库或 1M 长上下文？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 06 篇：讲透纯向量检索的语义盲区、1M 长上下文的隐形代价、pgvector 加 WHERE 过滤变 0 条的 HNSW 灾难，以及 BM25 + 向量 + RRF 融合与量化省内存的实战伪代码。
pubDate: 2026-12-30T12:10:00+08:00
category: 工程
tags: [Agent 生态, RAG, Hybrid Search, pgvector, HNSW, RRF]
coverTheme: hybrid-search
series: agent-ecosystem
seriesOrder: 6
seriesStage: 卷二 · 编码与约束
---

很多团队做 RAG 或 Agent 长期记忆的第一版，架构都长得一模一样：把文档每 500 字切一块，调一下 Embedding 接口，塞进向量库，查询时按余弦相似度捞 Top-5 塞给大模型。

演示当天老板觉得挺惊艳，可一到真实业务里，吐槽马上炸锅：
- 运维同事问 **“报错 `ERR_4092` 怎么排查？”**，纯向量库给你召回了 5 篇讲 `HTTP 409` 和 `ERR_4001` 的文档，唯独把写着 `ERR_4092` 的那篇排在了第 18 名！
- 后端给 `pgvector` 查询加上了一句最普通的 **`WHERE tenant_id = 42`** 做多租户隔离，结果明明库里有 200 篇文档，接口却诡异地返回了 **`0` 条结果**！

还有人会问：“现在模型都支持 100 万（1M）长上下文了，我干脆别做检索，把文档全塞进 Prompt 不香吗？”

这篇文章用大白话把 **纯向量、纯关键词、1M 长上下文、混合检索（Hybrid Search）** 四条路线摊开对比，再让你亲手点一个 Demo 复现上面的翻车现场。

## 一、先做一次清醒对比：为什么最后生产都收口到 Hybrid Search？

| 检索方案 | 擅长什么 | 致命盲区 | 真实生产结论 |
| :--- | :--- | :--- | :--- |
| **纯向量检索（Dense Vector）** | 懂同义词与口语（“防扣两次钱” ≈ “支付幂等”） | **对精确符号极度迟钝**：错误码 `ERR_4092`、人名、型号、版本号、函数名、否定词（“不要用 X”）经常捞错 | 单独用一定会丢精确事实，**不能单挑大梁** |
| **纯关键词检索（BM25 / ES）** | 精确字面狙击，毫秒级极快、极便宜 | 词没对上就变瞎子（用户问“重复扣款”，文档只写了“幂等键”，直接召回为空） | 适合代码/日志精确查，单独用不懂语义 |
| **把知识全塞进 1M 长上下文** | 零索引维护，几百页以内跨段落综合推理极强 | ① 每次提问几百 K 输入，延迟动辄 10–30 秒且账单爆炸；② 数据超百万条根本塞不下；③ 无关噪音越多，模型越容易“大海捞针漏看中间”（Lost in the Middle） | **适合几份文档的临时精读**，替代不了百万级知识库检索 |
| **Hybrid Search（BM25 + 向量 + RRF）★** | 两路互补：关键词抓精确标识符，向量抓口语语义 | 多维护一条倒排索引（其实 PostgreSQL 原生自带 `tsvector` + `pgvector`，一份库就能全搞定） | **生产检索的事实默认答案** |

![混合检索 BM25 加 HNSW 向量与 RRF 融合及 pgvector 后过滤空召回对比图](/images/ecosystem/06-hybrid-search-rrf.svg)

## 二、为什么两路分数不能直接相加？RRF 倒数排名融合的妙处

既然要同时跑 BM25 和向量检索，新手最容易顺手写：`finalScore = 0.5 * bm25Score + 0.5 * cosineScore`。

**这行代码藏着一个巨大的数学坑**：BM25 的打分是无上限的（可能是 `14.8`，也可能是 `32.5`），而余弦相似度永远卡在 `0` 到 `1` 之间。你把 `14.8` 和 `0.89` 直接硬加，向量那一票几乎被淹没成零头！就算做归一化，不同查询的分布也会剧烈漂移。

工业界最稳、最省心的标准答案叫 **RRF（Reciprocal Rank Fusion，倒数排名融合）**：**干脆不管原始分数是多少，只看每篇文档在两路榜单里分别排第几名！**

公式简单到中学生一眼看懂：

```text title="RRF 核心公式（k 通常取经验常数 60）"
RRF(doc) = 1 / (60 + rank_bm25) + 1 / (60 + rank_vector)
```

举个大白话例子：如果一篇文档在 BM25 排第 1、向量排第 4，另一篇只在向量排第 1、BM25 根本没上榜，算一下 RRF，**两路都靠前的那篇立刻稳稳胜出**；哪怕只有一路排第 1（比如精确命中 `ERR_4092`），也照样能拿到极高票数冲进前列，完全不需要手工调魔术权重！

### 点一下试试：亲测 BM25 + 向量融合，再一键复现 `pgvector` 加 `WHERE` 变 0 条

你可以在下面切换 3 条真实查询（特别是第 3 个 **「加 WHERE 租户过滤」**，试试开关 **`hnsw.iterative_scan`**），亲眼看看数据是怎么被滤成空的，以及怎么瞬间救回来：

<div class="demo-mount" data-demo="hybrid-rrf"></div>

## 三、最隐蔽的数据库地雷：为什么 HNSW 加了 `WHERE` 会返回 `0` 条？

这可能是用 `pgvector` / 向量库做多租户 Agent 踩过最冤的坑。你写了最正常不过的一句 SQL：

```sql title="sql/hnsw-post-filter-trap.sql · 看似正常却会在生产返回 0 条的查询"
-- 危险：默认 HNSW 是“先在全库搜近邻，再按 WHERE 筛”
SELECT id, content FROM knowledge_chunks
 WHERE tenant_id = 42 AND revoked_at IS NULL
 ORDER BY embedding <=> $1
 LIMIT 5;
```

幕后发生了什么？HNSW 索引为了快，默认只顺着向量图往外扫 **`ef_search`（默认 40）个全库最相似的邻居**，然后才拿 `WHERE tenant_id = 42` 过筛子。如果你们库里有几个大客户占了 98% 的数据，捞出来的这 40 条全是大客户的文档——筛子一晃，**全军覆没，直接给你返回 0 条**！

解决办法特别干脆（`pgvector 0.8+` 原生支持）：

```sql title="sql/pgvector-hybrid-rrf.sql · 开启迭代扫描 + 单条 SQL 完成 PG 全文检索 (FTS) 与向量 RRF 融合"
BEGIN;
-- 关键开关：strict_order 保证严格距离序给 ROW_NUMBER() 排名（受 hnsw.max_scan_tuples 等上限约束；极稀疏小租户仍建议配合分区表或部分索引）
SET LOCAL hnsw.iterative_scan = strict_order;

WITH vec_top AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> $1) AS r_vec
  FROM knowledge_chunks
  WHERE tenant_id = $2 AND revoked_at IS NULL
  ORDER BY embedding <=> $1 LIMIT 40
),
-- 注：PG 原生 ts_rank_cd 属于覆盖密度全文检索 (FTS)；如需严格 BM25 可换用 pg_search 或 Elasticsearch
fts_top AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(fts, websearch_to_tsquery($3)) DESC) AS r_fts
  FROM knowledge_chunks
  WHERE tenant_id = $2 AND revoked_at IS NULL
    AND fts @@ websearch_to_tsquery($3)
  ORDER BY ts_rank_cd(fts, websearch_to_tsquery($3)) DESC LIMIT 40
)
SELECT COALESCE(v.id, f.id) AS id,
       COALESCE(1.0 / (60 + v.r_vec), 0) + COALESCE(1.0 / (60 + f.r_fts), 0) AS rrf_score
FROM vec_top v FULL OUTER JOIN fts_top f ON v.id = f.id
ORDER BY rrf_score DESC
LIMIT 10;
COMMIT;
```

一条 SQL、零额外组件，PostgreSQL 直接同时搞定租户隔离、撤回过滤、混合双路召回和 RRF 融合（还可以顺手把专栏一第 07 篇 [记忆、技能与安全防线](/posts/agent-memory-skills-and-trust-boundary/) 里的 `approved` 和 `revoked_at IS NULL` 过滤严丝合缝嵌进来）。

## 四、进阶避坑：什么时候才该上 Reranker？以及向量库的内存瘦身术

1. **Reranker（精排模型）不是必选项，而是按延迟买单的放大镜**：
   - Embedding 把问题和文档各自单独压成向量，互相没见过面；Cross-Encoder Reranker 则是把“问题 + 候选段落”拼在一起逐字比对打分，精度高一大截，但要额外多花 **150–400ms**。
   - 经验法则：先用 Hybrid RRF 快速捞出 Top-20，**只在对准确率极度敏感的知识问答 / 客服 / 法律场景**才对这 20 条跑一遍 Rerank 挑 Top-5。
2. **内存瘦身与模型迁移地狱**：
   - 100 万条 `1536` 维 `float32` 向量光裸数据就占 **6GB** 内存，建上 HNSW 图直接翻倍到 12GB+。换用 **`halfvec`（半精度 `float16`）** 几乎无损直接砍半内存；配合 **Matryoshka（套娃向量）** 截到 512 维或 **二值量化（Binary Quantization）** 甚至能把内存压低 8–32 倍。
   - **一定要在表里记录 `embedding_model_version`！** 向量空间在不同模型之间完全鸡同鸭讲，哪天想升级 Embedding 模型，如果不做双列灰度重算，直接切模型等于把整个旧库废掉。

## 五、它的反面：什么时候不要搞 Hybrid Search 向量库？

1. **代码仓库搜索（Coding Agent 找代码）**：实践里给 Coding Agent 一个 **`ripgrep (rg)` + 符号跳转（LSP）+ 文件树**，几乎吊打把源码切片塞进向量库——代码讲究精确调用链和完整文件上下文，切片向量化反而把函数上下文切碎了。
2. **文档总量只有十几篇、总计不到 3 万 Token**：直接按需加载整篇文件（或用 Prefix Cache 缓存整份手册），既省掉一套索引同步基建，准确率还比切片 RAG 更高。

---

至此，**卷二《编码、约束与检索底座》** 全部 3 篇收官。下一卷 **卷三《生态互操作与环境感知》**，我们走出模型内部，去看看 Agent 是怎么“长出手和眼”的——第一篇先拆当下最火也最容易用错的协议：**MCP 到底怎么跑通的，为什么一句 `console.log` 能把它打崩，以及什么时候直接给 Agent 一个 CLI 反而吊打 MCP？**

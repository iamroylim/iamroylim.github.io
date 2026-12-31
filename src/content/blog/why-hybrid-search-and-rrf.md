---
title: 06｜怎样合并关键词和向量检索结果，并按租户过滤？
description: 用四篇文档手算 ERR_4092 的两路排名，再用 pgvector 1.0.0 对照顺序扫描、HNSW 过滤与迭代扫描的结果。
pubDate: 2026-12-30T12:10:00+08:00
category: 工程
tags: [Agent 生态, RAG, Hybrid Search, pgvector, HNSW, RRF]
coverTheme: hybrid-search
series: agent-ecosystem
seriesOrder: 6
seriesStage: 卷二 · 文本编码、结构化输出与文档检索
---

输入 `ERR_4092 怎么解决？`。先在下面四篇公开教学文档中查找，租户编号暂时只用于标记文档归属。

| 文档 | 租户 | 标题 | 关键词名次 | 向量名次 |
| :--- | ---: | :--- | ---: | ---: |
| A | 42 | ERR_4092 支付幂等冲突 | 1 | 3 |
| B | 42 | 防止重复扣款 | — | 2 |
| C | 99 | 按钮防抖 | — | 4 |
| D | 99 | HTTP 409 说明 | — | 1 |

按错误码检索得到 `[A]`，按语义检索得到 `[D,B,A,C]`。如果只拿第二份列表的前两篇，模型看到的是 HTTP 409 和重复扣款，缺少解释 `ERR_4092` 的文档。合并两份排名得到 **`[A,D,B,C]`**。这里的两份原始排名是预设数据，合并结果可以手算。

## 一、为什么会出现两份排名？

先取回相关文档，再把内容交给模型生成回答，这个过程叫检索增强生成（RAG）。在同一次查询中结合不同的检索方式，就是混合检索。

- **关键词检索。** 从问题中提取 `ERR_4092`。倒排索引按词记录包含它的文档。BM25 是一种关键词打分方法，考虑词在文档里出现的次数、在整个文档集里的稀有程度和文档长度。分数没有通用的固定范围。
- **向量检索。** 用嵌入模型把问题和文档分别转换成一组数字，这组数字叫嵌入向量（Embedding）。余弦相似度用两个非零向量的夹角比较方向，范围为 `[-1,1]`，越大表示方向越接近。余弦距离等于 1 减去相似度，所以按距离升序取结果。

例如查询向量为 `[1,0]`，文档向量为 `[1,0]` 时相似度为 1，文档向量为 `[0,1]` 时相似度为 0。真实模型给错误码怎样的向量，取决于模型和输入，不能由这四行排名推断。

## 二、手算倒数排名融合

BM25 分数和余弦相似度的量纲不同。倒数排名融合（RRF）只看名次。这里把常数 `k` 设为 60，第一名的贡献是 `1/(60+1)`，第二名是 `1/(60+2)`，未入榜的贡献为 0。

| 文档 | 关键词贡献 | 向量贡献 | 总分，保留四位小数 |
| :--- | :--- | :--- | ---: |
| A | 1/61 | 1/63 | 0.0323 |
| D | 0 | 1/61 | 0.0164 |
| B | 0 | 1/62 | 0.0161 |
| C | 0 | 1/64 | 0.0156 |

用未舍入的总分降序排列，同分按文档编号升序。两路都排第三的文档也能得到 `2/63`，高于只在一路排第一的 `1/61`。如果 A 在向量检索阶段就被截去，它只剩关键词贡献，会与 D 同分。候选数会直接影响最终排名。

![两份排名合并为 RRF 分数，以及 pgvector 1.0.0 中租户过滤后继续扫描候选的过程](/images/ecosystem/06-hybrid-search-rrf.svg)

<div class="demo-mount" data-demo="hybrid-rrf"></div>

切到「租户过滤」会换一组预设候选，向量顺序变为 `[D,C,B,A]`，只允许访问租户 42。取消迭代扫描，模拟只找到 D 和 C 的情形，两篇都被过滤。重新开启后继续找到 B 和 A。只选 BM25 时没有向量扫描，所以不显示这个开关。

## 三、把过滤条件写到两路查询里

PostgreSQL 可以用 [pgvector](https://github.com/pgvector/pgvector) 扩展保存向量。下例假设 `docs` 表的 `id` 全局唯一，`embedding` 为文档向量，`search_vector` 为按相同语言配置生成的全文检索字段。应用把三个参数分别绑定为查询向量 `$1`、从已验证身份取得的租户编号 `$2`、提取出的错误码 `$3`。

这里用 PostgreSQL 内置的 [`ts_rank_cd` 覆盖密度排序](https://www.postgresql.org/docs/current/textsearch-controls.html#TEXTSEARCH-RANKING) 生成关键词排名。它会考虑匹配词的位置与距离，算法与演示里的 BM25 不同。两者都能向 RRF 提供名次。

```sql title="每路先取最多 20 条有权访问的文档，再合并名次"
WITH nearest AS (
  SELECT id, embedding <=> $1 AS distance
  FROM docs
  WHERE tenant_id = $2 AND approved = true AND revoked_at IS NULL
  ORDER BY embedding <=> $1
  LIMIT 20
), v AS (
  SELECT id, row_number() OVER (ORDER BY distance, id) AS pos
  FROM nearest
), matches AS (
  SELECT id, ts_rank_cd(search_vector, plainto_tsquery('english', $3)) AS score
  FROM docs
  WHERE tenant_id = $2 AND approved = true AND revoked_at IS NULL
    AND search_vector @@ plainto_tsquery('english', $3)
  ORDER BY score DESC, id
  LIMIT 20
), k AS (
  SELECT id, row_number() OVER (ORDER BY score DESC, id) AS pos
  FROM matches
)
SELECT id,
       coalesce(1.0 / (60 + v.pos), 0) +
       coalesce(1.0 / (60 + k.pos), 0) AS rrf
FROM v FULL OUTER JOIN k USING (id)
ORDER BY rrf DESC, id
LIMIT 2;
```

逐段核对查询。

1. `<=>` 返回余弦距离，放在 `ORDER BY` 中。`WHERE` 需要真假条件，不能把距离表达式直接接在 `AND` 后面。`LIMIT 2` 只限制最多返回两行。
2. `plainto_tsquery` 把字符串变成查询词，`@@` 判断全文字段是否匹配。在本例的英文配置下，单独查询 `ERR_4092` 能匹配 A，直接输入「报错 ERR_4092 怎么解决？」却可能因其他词未匹配而丢掉 A。中文内容要验证分词配置，精确编号也可以单独建字段。
3. `row_number()` 按指定顺序从 1 编号。`FULL OUTER JOIN` 保留任意一路出现的文档，`coalesce` 给缺失名次对应的贡献填 0。
4. 两路都包含租户、已批准与未撤回条件。这里借用[记忆、项目 Skill 与工具权限](/posts/agent-memory-skills-and-trust-boundary/)的审批语义，表结构是独立示例。最终交给模型的正文也只能来自允许访问的记录。

## 四、为什么数据库有匹配行，索引却可能返回空结果？

HNSW 是一种把相邻向量连接成分层图的近似检索索引。使用它时，数据库可能先从索引取得候选，再检查租户条件。`hnsw.ef_search` 控制搜索时动态候选列表的大小，设为 40 并不表示固定读取全库最相近的 40 行。

[pgvector 1.0.0 更新记录](https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md)说明，HNSW 默认启用迭代扫描。候选过滤后数量不足时，索引可以继续查找，仍受扫描数量与内存等限制。先用 `EXPLAIN` 查看查询计划。四行小表可能直接顺序扫描（`Seq Scan`），此时切换 HNSW 参数并不能说明索引的行为。

下面用独立的临时表复现。前 63 行属于租户 99，后 7 行属于租户 42，编号越大，向量与 `[1,0]` 的距离越大。需要已安装 pgvector 扩展的 PostgreSQL 环境。

```sql title="只在当前事务内偏向索引扫描，对照 off 和 strict_order"
BEGIN;
CREATE TEMP TABLE sample_docs (id int, tenant_id int, embedding vector(2));
INSERT INTO sample_docs
SELECT i, CASE WHEN i < 64 THEN 99 ELSE 42 END, ARRAY[1,i/100.0]::vector
FROM generate_series(1,70) AS i;
CREATE INDEX sample_hnsw ON sample_docs USING hnsw (embedding vector_cosine_ops);
ANALYZE sample_docs;
SET LOCAL enable_seqscan = off;
SET LOCAL hnsw.ef_search = 40;
SET LOCAL hnsw.iterative_scan = 'off';
EXPLAIN SELECT id FROM sample_docs WHERE tenant_id = 42
ORDER BY embedding <=> '[1,0]' LIMIT 2;
SELECT id FROM sample_docs WHERE tenant_id = 42
ORDER BY embedding <=> '[1,0]' LIMIT 2;

SET LOCAL hnsw.iterative_scan = 'strict_order';
SELECT id FROM sample_docs WHERE tenant_id = 42
ORDER BY embedding <=> '[1,0]' LIMIT 2;
ROLLBACK;
```

在内存版 PostgreSQL 环境 PGlite 与 pgvector 1.0.0 中，计划显示 `Index Scan using sample_hnsw`。显式关闭迭代扫描时得到 `[]`，切到 `strict_order` 后得到 `[64,65]`。`SET LOCAL` 只影响当前事务，回滚后临时表和局部设置一并撤销。实际结果还与数据分布和索引计划有关。

如果过滤后经常不足两条，先比较精确查询与近似查询，再决定调整扫描上限、建立部分索引或按租户分区。评估存储时，100 万条、每条 1,536 个四字节浮点数，单是向量数据就有 `1,000,000 × 1,536 × 4 = 6.144 GB`，还要实测表、索引和其他字段的额外空间。

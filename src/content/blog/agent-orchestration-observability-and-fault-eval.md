---
title: 09｜多 Agent 协作、七维排障与 20 项故障实验：怎么证明系统真的扛造？
description: 「从零搭建工业级 Agent Runtime」收官篇：用“项目经理 + 只读实习生”拆透多 Agent 编排与父子上下文隔离，用“网购下单”讲透 SAVEPOINT 观测隔离，现场演示 30 秒七维排障流程，并手把手带你跑通拔网线、杀进程等 20 项自动化故障注入验收。
pubDate: 2026-12-30T01:01:00+08:00
category: 工程
tags: [tiny-agent, 多 Agent 编排, 可观测性, 故障注入, Eval]
coverTheme: orchestration
series: industrial-agent
seriesOrder: 9
seriesStage: 卷三 · 编排与验证
---

> **30 秒人话导读**
> 走到第 09 篇收官，前面八篇已经把一个“单枪匹马”的 Agent Runtime 搭得滴水不漏。最后还有三个决定它能不能真正上生产的终极问题：
> 1. **什么时候该派多个“子 Agent”同时干活？** 怎么防止它们互相吵架烧光 Token，或者趁你不注意乱改文件？
> 2. **线上出 Bug 了怎么查？** 当用户抱怨“第 4 步卡了 6 秒还答偏了”，怎么不用翻几万行日志、30 秒内精准揪出真凶？
> 3. **怎么证明前面吹的架构承诺不是画大饼？** 上线前怎么自己主动拔网线、杀进程、造 503，拿出硬核实证？
>
> 这一篇我们把 `tiny-agent` 的多 Agent 编排（[docs/orchestration.md](https://github.com/iamroylim/tiny-agent/blob/main/docs/orchestration.md)）、七维排障面板与 20 项故障注入实验一次讲透。

![多 Agent 只读并发编排、七维可观测透视与 20 项故障注入验收闭环](/images/series/09-orchestration-observability-eval.svg)

## 一、多 Agent 协作：别搞“AI 群聊”，用「项目经理 + 只读实习生」才稳

很多新手刚接触多 Agent（Multi-Agent），最容易被炫酷的概念带偏——上来就建 5 个角色（产品经理、架构师、前端、后端、测试）拉进一个群里自由讨论。

结果一跑就翻车：5 个 AI 在群里互相客套“您说得很有道理，我再补充三点”，Token 像坐火箭一样烧，上下文越来越乱，最后谁改坏了哪行代码根本扯不清。

**什么时候才真的需要多 Agent？** 记住一句很实在的判断标准：**只有当任务能拆成几件「互不依赖的查证工作」需要并行翻资料或跑测试时，才派子 Agent；普通三两步的小活，一个 Agent 自己干完最快也最省钱。**

所以 `tiny-agent` 选了业界最克制、也最经得起生产考验的 **Orchestrator-Workers（项目经理 + 只读实习生）** 模式：
- **唯一的“项目经理”（父 Agent）**：负责列计划、派活、汇总结论，并且**只有它拥有“申请改文件”的资格**；
- **临时“只读实习生”（子 Agent）**：每人只领一个小问题，拿着**纯只读权限**并行去翻代码或跑验证，交完报告立刻解散。

### 完整走一遍：父 Agent 修 `sum.js` 时，父和子各自看到了什么？

#### 第 1 步：项目经理先写一张带版本号的待办清单（`update_plan`）

开工前，父 Agent 调用 `update_plan` 把步骤记成结构化清单——每轮从 `revision = 0` 开始，最多 12 条，**同一时刻只允许 1 条处于 `in_progress`**（防三心二意同时开 8 个坑）。即使后面长对话触发上下文压缩，Runtime 也会随时从检查点里把最新清单 `currentTeamPlan(run.turns)` 拎出来置顶喂给父模型，让它绝不跑偏：

```json title="真实工具载荷 · update_plan（乐观锁 revision + 单一 in_progress 约束）"
{
  "revision": 0,
  "items": [
    { "id": "baseline", "title": "并行核查 sum.js 实现与正负数边界用例", "status": "in_progress" },
    { "id": "fix", "title": "提交修复提案并等待人工审批", "status": "pending" },
    { "id": "verify", "title": "运行回归测试并输出结论", "status": "pending" }
  ]
}
```

#### 第 2 步：一次派出 2 位只读实习生并行查证（`delegate_agents`）

接下来父 Agent 调用 `delegate_agents`，把“看源码”和“跑边界测试”拆成两个互不干扰的子任务同时派出去：

```json title="真实工具载荷 · delegate_agents（并发上限、步数预算与工具子集声明）"
{
  "concurrency": 2,
  "tasks": [
    { "id": "read", "task": "读取 example/sum.js 并指出实现与求和预期的差异", "tools": ["read_file"] },
    { "id": "cases", "task": "用 check_js 验证 sum(2, 3) === 5 与 sum(-2, 3) === 1", "tools": ["check_js"], "maxSteps": 4 }
  ]
}
```

很多人最好奇：**这两个子 Agent 启动后，眼里到底看到了什么？会不会失控？** 看引擎层焊死的 **4 条铁笼护栏**：

1. **上下文干净隔离（极省 Token）**：实习生 #1 只看得到自己的 1 句话任务和 `read_file` 工具，**看不到父会话前面聊了 50 轮的废话，也看不到实习生 #2 的聊天记录**；
2. **权限严格做「只读交集」**：子 Agent 能用的工具是 `父任务启用工具 ∩ 子任务申请工具 ∩ {list_files, read_file, load_skill, check_js}` 的交集——**永远拿不到 `edit_file`、`run_shell`，更不许自己再调 `delegate_agents` 招“孙子 Agent”无限套娃**；
3. **硬配额与级联急停**：每批最多 4 个子任务、默认同时跑 2 个；每人最多走 1–6 步（默认 4 步）、单人限时 20 秒、整批封顶 60 秒；只要用户在页面点“取消”，所有子请求毫秒级全部掐断；
4. **精炼交卷**：每个子 Agent 跑完后，只把不超过 **1500 字**的精炼结论按原顺序打包回给父 Agent，格式一眼看懂：

```json title="delegate_agents 真实返回给父 Agent 的汇总回执"
{
  "children": [
    { "id": "read",  "status": "completed", "steps": 2, "answer": "example/sum.js 第 1 行把 a + b 误写成了 a - b。" },
    { "id": "cases", "status": "completed", "steps": 2, "answer": "sum(2, 3) 返回 -1（预期 5）；sum(-2, 3) 返回 -5（预期 1）。" }
  ]
}
```

#### 第 3 步：用「网购下单」听懂 `SAVEPOINT` 观测隔离

子 Agent 干完活，会产生一整棵树状耗时监控记录（`teamSpans`：父工具耗时 → 子 Agent #1 耗时 → 它的模型和工具耗时）。注意：子 Agent 绝不自己偷偷连数据库，而是把监控记录打包交给父 Worker，在父任务提交检查点的同一个 PG 事务里一起落库。

这时候新手很容易问：**“万一某条监控日志字段格式出了点毛病、插库报错了，会不会连累主任务这一步也一起回滚白干了？”**

拿**网购下单**类比一下就懂了：你已经扣款成功、订单也生成了，结果系统最后顺手写一条“用户点击统计日志”时报错了——**难道要把你这笔成功的订单一起取消退货吗？当然不能！**

PostgreSQL 的 **`SAVEPOINT`（事务内小存档点）** 就是干这个的：`tiny-agent` 把它统一封装在 `src/observability/trace.ts` 的 `span()` 函数里（让模型、工具、审查、检索和子团队**全部监控记录自动享受保护**）——写监控前先打个小存档点，真写炸了只撤回监控这一小步并记一条 `observation_missing`，**主任务状态稳稳提交不受半点牵连**：

```ts title="src/observability/trace.ts · span() 用 SAVEPOINT 把“写监控”和“改业务状态”彻底隔离"
export async function span(tx: PoolClient, trace: string, s: Observation) {
  await tx.query('SAVEPOINT tiny_observation')          // 先在事务里打一个小存档点
  try {
    await tx.query(
      'INSERT INTO tiny_spans(trace_id,id,parent,kind,name,status,started_at,ms,input,output,tokens) VALUES ($1,...,$11)',
      [trace, s.id, s.parent, s.kind, s.name, s.status, new Date(s.start), Math.round(s.ms), json(s.input), json(s.output), s.tokens]
    )
  } catch {
    await tx.query('ROLLBACK TO SAVEPOINT tiny_observation') // 写监控炸了只撤回这一小步，绝不回滚主业务！
    await tx.query("INSERT INTO tiny_events(run_id,kind,detail) SELECT id,'observation_missing','可选观测写入失败' FROM tiny_runs WHERE id=$1", [trace])
  } finally {
    await tx.query('RELEASE SAVEPOINT tiny_observation')
  }
}
```

## 二、实战演练：线上出 Bug 了，怎么用 7 个透视面板 30 秒顺藤摸瓜？

没有好用的观测工具，排查 Agent Bug 就像闭着眼睛抓黑猫——你根本不知道是模型变傻了、上下文被裁坏了、主模型限流切备用了、还是 Worker 死机换人了。

`tiny-agent` 内置了一套 **七维运行透视面板（`/#flow/<run-id>`）**，把一次任务的 7 层内部状态全部摊平摆在你面前：

| 切面视图 | 底层看哪张表/组件 | 一眼帮你查什么？ |
| :--- | :--- | :--- |
| **1. Message 视图** | `tiny_events` + `tiny:delta` / `tiny:thinking` | 用户提问、模型思考流、工具提案、审批记录与最终回答的完整时间线 |
| **2. Window（上下文）视图** | `context_report` + `context_payload/key` | 每一步发给模型的真实 JSON、裁剪前后 Token 数、缓存命中率与思考 Token |
| **3. PG（数据库）视图** | `tiny_runs` / `tiny_dispatches` | 任务状态、幂等键、每步模型切换记录 `routes[]`（429/503 一眼可见） |
| **4. Worker 视图** | `tiny_attempts` + `tiny_runs` | 哪台 Worker 拿着锁、房卡 `epoch` 换了几次、租约剩几秒 |
| **5. Sandbox（沙箱）视图** | `tiny_attempts.sandbox_id` | 有没有拉起隔间、是 L0–L3 哪一级、是否已经正常关闭归还 |
| **6. Redis 视图** | `tiny:live:<runId>` Stream | 最近 5 分钟的门铃信号、TTL 剩余时间、Pub/Sub 订阅是否在线 |
| **7. OSS 视图** | `tiny_objects` + 解压 `.json.gz` | 这一步真实的原始 `turns[]`、`pending` 与代码快照内容 |

### 现场演示：用户投诉“第 4 步卡了 6 秒，好像还忘了我第一轮说的要求！”

有了这 7 个视图，排障根本不用瞎猜，**30 秒走完 4 步破案**：

1. **先点开第 4 步的 Window 视图**：看 `context_report` 和真正发给模型的 `messages[]`——如果看到 `"strategy": "summary"` 且 `Original goal` 稳稳排在摘要第 1 行，就能立刻排除“系统忘传用户首轮目标”，定位是模型理解偏差还是提示词问题；
2. **再点开 PG 视图看 `tiny_dispatches.routes`**：一眼发现 `routes[0]` 主模型返回了 `HTTP 429`（耗 218ms），网关切去 `routes[1]` 备用模型耗了 `5.8s`——**6 秒卡顿的真凶瞬间破案**！
3. **扫一眼 Worker & Sandbox 视图**：确认 `epoch` 没跳变（不是半路 Worker 崩溃等 15 秒租约过期），且 `sandbox_closed_at` 有值（没有僵尸隔间泄漏）；
4. **想复现某个诡异步骤？开启单步时间旅行调试（`debug: 'step'`）**：在 `/#debug/<run-id>` 里，任务每跑完 1 步就会自动暂停，像你在 VS Code 里打断点一样，让你慢慢翻完这一步的 OSS 快照和上下文，再手动点“走下一步”！

## 三、别只靠嘴吹：自己拔网线、杀进程，用 20 项故障实验拿硬证据

很多技术方案在 PPT 里写着“高可用、防脑裂、支持 Redis 断连无损降级”，结果上线第一天真断一次网就全线崩溃。

什么叫 **故障注入（Fault Injection）**？说白了就一句话：**上线前不等老天爷搞事，咱们自己写脚本故意拔网线、杀进程、造 503，亲眼验证系统是不是真的按设计扛住了！**

`tiny-agent` 仓库里内置了 **177 项自动化测试**、**Promptfoo 质量考卷**（改了提示词或换了模型，不再靠“我聊两句感觉挺好”，而是拿固定用例批量跑准确率、防注入率和成本回归），以及 **20 项一键可复现的故障注入实验**。

挑 **3 个最有画面感的实验**，看看它们是怎么亲手“搞破坏”验收的：

| 实验名称 | 脚本怎么故意搞破坏？ | 预期系统怎么扛住？ | 看到什么就算验收过关？ |
| :--- | :--- | :--- | :--- |
| **`zombie-worker`**<br/>（僵尸写回拦截） | 故意让 Worker A 的房卡租约到期，让 Worker B 接管并升成 `epoch = 2`；然后让“假死复活”的 A 拿着旧房卡 `epoch = 1` 强行把旧结果写回数据库 | 数据库的 `WHERE epoch = $2` 原子栅栏当场拒绝 A 的写入，抛出 `LostLease` | 最终只落盘了 B 的新结果，A 的迟到写回 0 污染 |
| **`redis-off`**<br/>（直接拔掉 Redis） | 在多进程集群里压根不启动 Redis（模拟 Redis 彻底宕机），照常跑完整套“提交任务 → 人工审批 → 取消任务”流程 | 所有写入照常走 PG，Worker 和 Control 靠 1–1.5 秒兜底轮询照常抢单、推状态 | 全流程无报错收敛，任务一个不丢、正文一字不差 |
| **`routing`**<br/>（主模型 503 跨窗降级） | 用本地假接口让 `128K` 主模型故意返回 `HTTP 503`，迫使网关切到 `8K` 备用模型 | 网关立刻按 8K 窗口与新分词器重新编译裁剪上下文，切备用一次成功 | `tiny_dispatches` 里清晰记录 `attempt 1 (503) → attempt 2 (200)`，总逻辑步数只扣 1 步 |

在本地终端里，零云账号、零付费 Key 就能亲手跑穿这 20 项实验：

```bash title="本地一键复现核心分布式不变式与故障注入实验"
# 查看全部 20 项实验清单
npm run experiment

# 核心运行时与分布式边界验收
npm run experiment -- zombie-worker   # 租约过期后，验证 epoch 栅栏拒绝僵尸 Worker 写回
npm run experiment -- handoff         # 验证审批暂停、Worker 退出与新 Worker 跨机断点接力
npm run experiment -- object-failure  # 验证 OSS 写入失败时，PG 指针原子完好不被污染
npm run experiment -- routing         # 验证主模型 503 自动切备用路由 + 128K→8K 跨窗口重算
npm run experiment -- context         # 验证 240 轮中英混合长对话四级确定性降载（103K→24.5K）
npm run experiment -- loop            # 验证同参重复、SHA-256 停滞防误报与 maxSteps 硬止损

# 集群级故障转移与 Redis 彻底断连无损降级验收
npm run cloud -- redis-off            # 关闭 Redis 后提交/审批/取消全流程仍靠 PG 兜底收敛
npm run cloud:check                   # 完整多进程集群自检（Control + 多 Worker + PG + Redis + SeaweedFS）
```

---

## 全系列终章回顾：工业级 Agent Runtime 的九块拼图

回望整套 **《从零搭建工业级 Agent Runtime》** 9 篇专栏，从第 01 篇问出“为什么 Agent 不能只是一个 `while` 循环”，到今天用 20 项故障实验亲手把每条防线打穿，整座系统背后其实始终只贯彻了一句人话哲学——**把所有不确定性关在大模型笼子里，把所有确定性交给成熟的数据库、对象存储与工程护栏**：

1. **宏观与连接（01–02）**：计算节点全部无状态、零直连 RPC；PostgreSQL 当唯一真相源和原子抢单锁，Redis 只当“加急门铃”和双通道打字机，SSE 靠 `Last-Event-ID` 断网无缝补齐；
2. **核心五大模块（03–07）**：
   - `runLoop` 靠 4 个编号、3 个存档点、零占用人工审批和 3 道死循环刹车稳住每一步；
   - PG × OSS 像 Git 一样管理多轮会话、不可变快照和无损撤销；
   - 上下文编译器守住 KV Cache 冷前缀、滞回预算和四级降载；
   - 模型网关守住 `429/503` 切换红绿灯、冷却熔断、防 SSRF、三段式超时与五层思考块闭环；
   - 记忆与技能层守住人工审批、防复活墓碑、渐进式披露和防提示词注入双铁门；
3. **演进与验收（08–09）**：代码隔离按需从 L0 演进到可休眠 MicroVM，200MB 大文件走“快递寄存柜”资产指针零拷贝；多 Agent 走“项目经理 + 只读实习生”与 `SAVEPOINT` 观测隔离，最后把每一句设计承诺都交给七维面板和 20 项故障实验拿真证据验收。

本系列所有源码（177 项自动化测试 + 20 项故障实验）、ADR 架构决策文档以及零外部依赖的一键本地体验环境（`npm run lab`）全部开源在 [github.com/iamroylim/tiny-agent](https://github.com/iamroylim/tiny-agent)。如果你正在从零学习或搭建自己的 Agent 系统，欢迎拉下来跑一遍实验，有任何卡壳或不同想法随时来仓库提 Issue 交流。

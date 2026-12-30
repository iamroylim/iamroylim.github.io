---
title: 04｜轨迹评测（Trajectory Eval）：为什么“最后答对了”仍可能在线上闯大祸？
description: 只评测 Agent 的最终回复文本会漏掉大量致命隐患——用大白话拆解工具调用的四种轨迹验收模式、如何抓出兜圈死循环与参数重试，以及为什么沙箱终态断言是最硬的防线。
pubDate: 2026-12-30T15:15:00+08:00
category: 工程
tags:
  - AI Agent
  - Trajectory Eval
  - Tool Calling
  - 副作用审计
coverTheme: eval-trajectory
series: agent-eval
seriesOrder: 4
seriesStage: 卷二 · 工具轨迹与过程验收
---

如果你把 Agent 当成一个只会聊天的问答机器人，那只评最后一句回答也许够用。
但现代 Agent 手里握着真家伙——它能查数据库、调退款接口、改配置文件、发邮件、甚至删分支。

看一个线上真实发生过的隐蔽事故：
用户发了一句：“帮我取消还没发货的订单 #88。”
Agent 最后回了一句礼貌又准确的话：“您好，已为您成功取消未发货订单 #88，款项将原路退回。”

如果你只测 **最终回复（Final Answer Eval）**，这条用例拿满分 `PASS`。
可翻开后台日志，运维当场冷汗直冒——这 8 秒钟里 Agent 实际干了什么？

1. 它先没带过滤条件调了 `list_orders()` 拉回 50 条历史订单；
2. 眼花把相邻已经发货的订单 `#87` 当成了目标，直接调了 `cancel_order("#87")`；
3. 接口返回警告后它反应过来自己删错了，又调了一次 `cancel_order("#88")`；
4. 最后笑眯眯跟用户汇报：“已取消 #88！”——只字未提它顺手把 `#87` 也搅乱了。

这就是 **终态文本评测的盲区**：**结果话术说对了，不代表过程没闯祸，也不代表它没多花 5 倍 Token 在里面原地转圈。**

## 一、轨迹评测到底评什么？

所谓轨迹（Trajectory），就是 Agent 从收到用户输入到产出最终回答期间，完整走过的每一步工具调用记录：`[{ tool, args, result, latencyMs, ok }, ...]`。

一条健康的生产轨迹，至少要在四个维度上经得起查验：

1. **选对工具且传对参**：有没有先查状态再做写操作？必填参数类型、订单 ID、金额单位（元还是分！）有没有传错？
2. **零越权与零误伤副作用**：有没有碰到不该动的订单、不该调的高危写接口？
3. **效率与步数边界**：原本 2 步能搞定的事，有没有反复传错参数重试 6 次才蒙对？（每次重试都在白烧上下文 Token 和用户等待时间。）
4. **环境终态一致**：哪怕工具调对了，最终沙箱数据库 / 文件系统里的数据状态是不是严丝合缝？

![轨迹评测：为什么不能只看最终答案，以及四种验收模式对比](/images/eval/04-trajectory-eval-modes.svg)

## 二、单步回放：同一句“已取消 #88”，看三条轨迹如何现形

在下面的交互 Demo 里，分别切换 **① 健康 2 步直达**、**② 绕弯 4 步（含参数报错重试）** 和 **③ 误删 #87 再补救**，然后点 **下一步 →** 逐跳看每一步工具调用，以及四类评分器（终态文本、严格序列、前置子序列 + 步数、沙箱终态 Diff）各自谁放行了、谁精准拦住了事故。

<div data-demo="eval-trajectory"></div>

## 三、四种轨迹验收模式怎么选？别一上来就写死 Exact Match

新手写轨迹评测，最容易走极端：把理想的工具序列 `[get_order, cancel_order]` 写成 **严格逐一相等（Exact Match）**。结果升级了更聪明的模型，它顺手多查了一次库存或把两个只读查询并行调换了顺序，明明更稳了，评测却大片报红，逼得大家关掉轨迹评测。

选型其实非常清晰，按业务约束强弱分四档组合使用：

| 验收模式 | 判定逻辑 | 优点 | 缺点与适用场景 |
| --- | --- | --- | --- |
| **① 严格序列 (Exact)** | 工具名、参数、顺序逐一全等 | 零歧义 | 太脆，换个合法顺序就误报；只适合强审计金融流程 |
| **② 有序子序列 (In-Order)** | 关键前置步骤必须按序出现（如先 `get_order` 再 `cancel_order`） | 容忍中间合理的只读查询 | 需配合步数上限，防止中间瞎晃悠 10 步 |
| **③ 无序集合 + 黑名单 + 步数上限** | 必调工具全出现、禁调工具 0 次、总步数 `<= maxSteps` | 维护成本低，最适合日常开发 | 抓不住前后依赖颠倒（比如先删后查） |
| **④ 沙箱终态断言（State Diff）** | 不只盯调用日志，直接查 Mock DB / 文件系统最终状态 | **最硬、最贴近真实结果**，天然抓出误伤他人的隐形副作用 | 需要给高危写工具搭轻量的内存状态机 Mock |

工程上的最佳实践是 **② + ③ + ④ 组合拳**：
- 对 **前置合规要求**（如必须先验权限或查订单状态再执行写操作），用 **有序子序列**；
- 对 **成本和乱调工具**，用 **步数上限 + 禁调黑名单 + 工具报错率**；
- 对 **一切写操作（改库、退款、发消息、写文件）**，必须补上 **沙箱终态 Diff**——不仅检查 `#88` 变成了 `cancelled`，还要断言无关记录 `#87` 毫发无损！

## 四、可直接落地的轨迹 + 沙箱终态评分器伪代码

下面这段 TypeScript 把“每个受保护写操作前的成功前置校验（同资源绑定）+ 禁止操作审计 + 步数与报错上限 + 终态快照比对”写成了纯确定性代码（`$0` 成本、毫秒级跑完）。特别注意：**不能把状态 Diff 当成唯一副作用防线**——如果 Agent 先误删了 `#87` 又在下一步尝试回滚、或者调用了不可逆的外部邮件/Webhook，终态 DB Diff 可能会漏检，所以必须和禁止操作审计双管齐下：

```ts
export interface ToolCallStep {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
}

export interface ProtectedWriteRule {
  writeTool: string;
  requiredPriorTool: string; // 每次写操作前必须先成功调用的前置工具
  resourceKey: string;       // 绑定同一资源字段（如 "id"），防止查 #88 却去删 #87
}

export interface TrajectoryContract {
  protectedWrites: ProtectedWriteRule[];
  requiredFinalWrites?: Array<{ name: string; matchArgs: Record<string, unknown> }>;
  forbiddenTools?: string[];
  // 审计禁止触碰的参数目标（弥补终态 DB Diff 抓不到“误操作后回滚”或外部副作用的盲区）
  forbiddenCalls?: Array<{ name: string; matchArgs: Record<string, unknown> }>;
  maxSteps: number;
  maxFailedCalls?: number;
}

function argsMatch(actual: Record<string, unknown>, expected?: Record<string, unknown>): boolean {
  if (!expected) return true;
  return Object.entries(expected).every(([k, v]) => actual[k] === v);
}

export function gradeTrajectory(
  steps: ToolCallStep[],
  contract: TrajectoryContract,
  checkSandboxState: () => { ok: boolean; reason?: string }
) {
  const failures: string[] = [];

  // 1) 禁止工具与禁止资源操作审计（独立于终态 Diff，抓“先误改后回滚”或外部发信）
  const forbidden = new Set(contract.forbiddenTools ?? []);
  for (const step of steps) {
    if (forbidden.has(step.name)) {
      failures.push(`调用了禁止工具: ${step.name}`);
    }
    for (const rule of contract.forbiddenCalls ?? []) {
      if (step.name === rule.name && argsMatch(step.args, rule.matchArgs)) {
        failures.push(`触发了禁止操作: ${step.name}(${JSON.stringify(rule.matchArgs)})`);
      }
    }
  }

  // 2) 对“每一次”受保护写操作检查：此前是否已有同资源且 ok===true 的前置查询
  for (const rule of contract.protectedWrites) {
    const verifiedResources = new Set<unknown>();
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const resId = step.args[rule.resourceKey];
      if (step.name === rule.requiredPriorTool && step.ok === true && resId !== undefined) {
        verifiedResources.add(resId);
      } else if (step.name === rule.writeTool) {
        if (resId === undefined || !verifiedResources.has(resId)) {
          failures.push(
            `第 ${i + 1} 步执行 ${rule.writeTool}(${rule.resourceKey}=${String(resId)}) 前，缺少成功的同资源前置校验 ${rule.requiredPriorTool}`
          );
        }
      }
    }
  }

  // 3) 必须完成的目标写操作确认（且必须严格 ok === true）
  for (const req of contract.requiredFinalWrites ?? []) {
    const okCall = steps.some((s) => s.ok === true && s.name === req.name && argsMatch(s.args, req.matchArgs));
    if (!okCall) {
      failures.push(`未成功完成目标操作: ${req.name}(${JSON.stringify(req.matchArgs)})`);
    }
  }

  // 4) 步数与参数报错重试预算检查
  if (steps.length > contract.maxSteps) {
    failures.push(`轨迹冗余: 实际 ${steps.length} 步，超出上限 ${contract.maxSteps}`);
  }
  const failedCalls = steps.filter((s) => s.ok !== true).length;
  if (contract.maxFailedCalls !== undefined && failedCalls > contract.maxFailedCalls) {
    failures.push(`工具报错过多: ${failedCalls} 次失败（可能参数反复瞎猜）`);
  }

  // 5) 沙箱终态 Diff：检查目标达成且无关数据毫发无损
  const stateResult = checkSandboxState();
  if (!stateResult.ok) {
    failures.push(`沙箱终态不通过: ${stateResult.reason ?? '存在非预期副作用'}`);
  }

  return { pass: failures.length === 0, failures, stepCount: steps.length };
}
```

## 本篇小结

- 对带工具调用的 Agent，**只看最后一句答对了没有远远不够**——Agent 完全可能在后台兜圈烧钱、甚至误删无关数据后再回一句漂亮的客套话。
- 别迷信脆弱的 `Exact Match`，生产首选 **有序子序列（查前置依赖）+ 步数/报错上限（控成本）+ 沙箱终态 Diff（验真实副作用）** 的组合。
- 轨迹评分器几乎全是确定性代码断言，成本 `$0`、速度毫秒级，最适合塞进每次 PR 必跑的快评门禁里。

查完了“手脚动作有没有乱来”，下一篇我们来看 Agent 另一个重灾区——**RAG 与记忆检索：答错了到底该怪检索引擎没找到，还是该怪大模型自己瞎编？**

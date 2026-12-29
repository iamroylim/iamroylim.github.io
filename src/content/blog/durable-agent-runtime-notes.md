---
title: 可持久化 Agent Runtime 的三个工程边界
description: 从控制面与执行面解耦、不可变检查点到分层沙箱，拆解长程 AI Agent 在生产环境里真正容易出问题的环节。
pubDate: 2026-12-21
category: Agent
tags: [AI Agent, Runtime, TypeScript]
coverTheme: notes
featured: false
---

很多 Agent 原型在本地跑通只需要几十行代码：一个 `while` 循环、几条工具定义、一次模型调用。但一旦任务从十秒钟拉长到几十分钟，甚至需要在进程重启、网络抖动或人工审批后继续推进，玩具循环就会迅速暴露出三个结构性边界。

## 1. 控制面与执行面解耦

如果把「决策循环」「工具执行」和「状态持久化」全揉在同一个进程里，任何一次容器回收或 OOM 都会让整条执行链路丢失上下文。

更稳妥的做法是把职责切开：

- **控制面（Control Plane）**：维护对话状态机、租约（Lease）与纪元栅栏（Epoch Fencing），保证同一时刻只有一个有效 Worker 能提交状态推进；
- **执行面（Worker）**：无状态拉取任务，在隔离环境里执行模型调用与工具命令，把结果以结构化事件回写。

```ts
export interface RunCheckpoint {
  readonly runId: string;
  readonly epoch: number;
  readonly step: number;
  readonly cursor: string;
  readonly createdAt: string;
}

export function canCommit(activeEpoch: number, candidate: RunCheckpoint): boolean {
  return candidate.epoch === activeEpoch;
}
```

这样即便旧 Worker 假死后又恢复网络，也会因为 `epoch` 过期被安全拒写，不会污染已经由新 Worker 接管的状态。

## 2. 先核验外部副作用，再续跑对话

很多人以为「断点续跑」就是把消息列表存成 JSON 再读回来。其实真正的难点在**工具调用已经发出、但在回包前进程崩溃**的临界窗口。

恢复时的第一件事不应该是盲目重试上一步，而是区分操作是否幂等：

| 操作类型 | 崩溃后的恢复策略 | 典型例子 |
| --- | --- | --- |
| 纯只读查询 | 直接重跑即可 | 读文件、查数据库、检索文档 |
| 带幂等键写入 | 携带同一 `idempotencyKey` 重试 | 创建任务、上传内容寻址对象 |
| 不可逆外部副作用 | 先查远端真实状态，再决定继续或人工介入 | 发消息、发布包、扣费 |

## 3. 上下文预算要确定性，不要靠运气截断

当工具输出动辄几万字符时，靠「快超长了再一把总结」通常会导致关键错误行被压缩掉，模型开始反复尝试已经失败过的命令。

把大输出先落盘为只读产物、在上下文里只保留结构化摘要和可按行读取的指针，往往比单纯增大上下文窗口更稳定，也更容易维持 Prompt Prefix 的缓存命中率。

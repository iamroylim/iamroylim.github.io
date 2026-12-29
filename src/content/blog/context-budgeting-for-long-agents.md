---
title: 长程 Agent 的上下文预算与 KV 缓存命中率
description: 为什么同样长度的对话推理成本会相差数倍？拆解稳定前缀、只追加事件流与观测产物外置三个工程习惯。
pubDate: 2026-12-28
category: 工程
tags: [Context Engineering, AI Agent, 性能优化]
coverTheme: context
---

在多轮工具调用的 Agent 场景里，单次任务的输入 Token 往往远大于输出 Token。真正拉开延迟与成本差距的，往往不是换了哪个更便宜的模型，而是 **KV Cache 的前缀命中率**。

只要前几千个 Token 在相邻两轮之间被改动了一个字符，整段 Prompt 前缀的缓存就会失效，模型不得不从头重新 Prefill。

## 1. 保持系统前缀稳定，不要把动态时间戳塞进开头

很多系统习惯在 System Prompt 第一行写入 `Current time: 2026-12-28 17:42:08`。这看似无害，却会让每一秒发起的新轮次都彻底击穿前缀缓存。

更合理的做法是把上下文明确分成「冷前缀」与「热尾部」：

| 区域 | 变化频率 | 适合放的内容 |
| --- | --- | --- |
| 稳定前缀（Cacheable Prefix） | 整个任务周期不变 | 系统指令、固定工具 Schema、仓库长期规范 |
| 只追加事件流（Append-only Log） | 仅向尾部追加 | 历史对话、工具调用与精简后的观测摘要 |
| 动态状态尾部（Volatile Tail） | 每轮按需更新 | 当前时间、剩余预算、最新任务清单 |

## 2. 工具集合用约束掩码，而不是频繁增删定义

当工具数量上升到几十个时，如果在每一轮都动态增删 `tools` 数组里的定义，同样会导致前端 Token 序列抖动、缓存失效。

保持工具定义列表在单次 Run 内稳定，把权限边界和阶段限制放到调用前拦截层或解码约束中，可以同时兼顾安全性与缓存稳定性。

## 3. 把大体积工具输出变成可按需读取的指针

构建日志、完整网页源码或长表查询结果一旦原样塞进对话历史，不仅会稀释模型注意力，还会让后续每一轮都为这些噪音反复付费。

```ts
export interface ExternalizedObservation {
  readonly kind: 'artifact_ref';
  readonly path: string;
  readonly byteLength: number;
  readonly preview: string;
}
```

先落盘保存完整原文，再把**文件路径 + 体积 + 关键首尾摘要**写进上下文；只有模型确实需要追查某一段细节时，再按行号精准读取。

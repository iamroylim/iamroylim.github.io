---
title: 08｜MCP、AG-UI、A2A、ACP：为什么生态分裂出四套协议，而不是大一统？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 08 篇：用房子里的水管、电线、网线和煤气管做大白话类比，拆解 MCP、AG-UI、A2A、ACP 四条连接边的信任边界与状态周期，附端到端 4 协议协同交互 Demo 与防过度设计指南。
pubDate: 2026-12-30T12:20:00+08:00
category: 工程
tags: [Agent 生态, MCP, AG-UI, A2A, ACP, 协议架构]
coverTheme: protocol-layers
series: agent-ecosystem
seriesOrder: 8
seriesStage: 卷三 · 生态与感知
---

最近打开技术社区，做 Agent 的开发者普遍有一种“协议焦虑”：前脚刚把 **MCP** 弄明白，后脚又蹦出来 **A2A（Agent2Agent）**、**AG-UI（Agent-User Interaction）**，打开编辑器又看到 **ACP（Agent Client Protocol）**。

很多人第一反应是吐槽：“这帮巨头是不是又在各自造轮子？就不能合并成一个‘大一统 Agent 协议’吗？”

真把它们摊开到系统拓扑图上，你会发现**它们根本不是互相打架的竞争品，而是各管房子里一根完全不同的管子——就像自来水管、电线、网线和煤气管，各自承压、方向和安全边界全不一样，硬拧成一根管子必出事故！**

## 一、一张图看清四条边：谁连着谁，各自解决什么痛点？

一个完整的工业级 Agent 站在系统正中央，对外其实有 **4 条性质完全不同的连接边**：

![MCP、AG-UI、A2A、ACP 四套 Agent 互操作协议分层边界地图](/images/ecosystem/08-four-protocols-map.svg)

我们用一张对比表把 4 套协议的“不可替代性”直接摊开：

| 协议 | 连接的是哪两边 | 大白话比喻 | 通信特点与状态周期 | 为什么不能拿隔壁协议硬替？ |
| :--- | :--- | :--- | :--- | :--- |
| **MCP** | Agent ◄──► **工具 / 数据库 / SaaS** | 插在电脑上的 USB-C 外设 | **确定性、短平快**：给结构化入参，拿确定结果（`stdio` / Streamable HTTP） | 工具自己不思考、不跟人多轮聊，也不该背负前端 UI 渲染或跨组织长任务协商。 |
| **AG-UI**（及 Vercel Data Stream） | Agent ◄──► **Web / App 前端界面** | 汽车的仪表盘与方向盘 | **面向人类体验的实时流**：打字机、思考折叠、进度条、前端共享状态与人工审批按钮（SSE） | 浏览器需要亚秒级视觉反馈与人类点“同意/拒绝”，这是给 UI 消费的协议，跟后端调数据库完全两码事。 |
| **A2A** | 主 Agent ◄──► **跨组织/外部黑盒 Agent** | 给外包专业律师发委托函 | **跨信任域、异步长任务**：先拉 `/.well-known/agent-card.json`（Agent Card）发现能力与服务端点，再向卡内声明的接口发任务，绝不暴露对方内部 Prompt | 如果把另一个独立 Agent 硬塞进 MCP Tool，不仅超时撑不住，对方也没法在半途反过来向你追问缺的资料。 |
| **ACP** | **代码编辑器（IDE）** ◄──► Coding Agent | 编程界的 LSP 升级版 | **深度绑定本地工作区**：共享光标、未保存缓冲区、文件 Diff 预览、内置终端（JSON-RPC） | 编辑器需要像当年用 LSP 解耦语言插件一样，让 Zed / JetBrains / VS Code 任意接入 Claude / Gemini / Codex 等编程 Agent。 |

## 二、点一下试试：一条真实需求跑完 4 套协议

假设你在 IDE 里对编程 Agent 说：“帮我把支付回调的并发 Bug 修了，先查一下本地 `orders` 表结构，顺便让合作方的风控合规 Agent 审一下改法，最后弹出 Diff 等我确认。”

点一下 **「运行一次端到端协同」**，看这 4 条边是怎么按顺序接力、各司其职的：

<div class="demo-mount" data-demo="protocol-router"></div>

## 三、深度追问：为什么“把另一个 Agent 伪装成 MCP 工具”常常会翻车？

这是架构评审里争论最多的问题：“我已经有 MCP 了，干嘛还要 A2A？直接把法务 Agent 封装成一个 `ask_legal_agent` 的 MCP 工具不就行了？”

短平快的小场景确实能这么凑合，但一旦进入**跨团队、长耗时、多轮追问**的协作，这种硬塞立刻露出三处破绽：

1. **交互模型不同**：MCP 默认是“主叫发一枪，工具立刻回结果”；而外部专家 Agent 经常干到一半发现信息不够，需要把任务切到 `input-required` 状态反问你一句“请问业务面向欧盟还是国内？”——A2A 原生为多轮任务状态机（`submitted → working → input-required → completed`）建模。
2. **黑盒信任边界不同**：MCP 工具通常把底层数据结构赤裸裸暴露给调用方；A2A 面对的是另一家公司或另一个部门的自治系统，对方只通过公开的 **Agent Card** 声明“我能接什么活、收什么格式、怎么鉴权”，内部用了什么模型、什么 Prompt、什么私有库完全隔离。
3. **耗时与推拉机制不同**：A2A 原生支持异步长任务推送（Webhook / SSE 订阅）和多媒体产物（Artifacts），不怕一个合规审查跑 5 分钟把同步工具调用拖超时。

```json title="a2a/agent-card.pseudo.json · GET /.well-known/agent-card.json 发现能力与服务端点 (A2A v0.3.0)"
{
  "protocolVersion": "0.3.0",
  "name": "ComplianceReviewAgent",
  "description": "面向外部合作方的支付改动风控与合规审查 Agent",
  "version": "1.0.0",
  "url": "https://risk.partner.io/a2a",
  "capabilities": { "streaming": true, "pushNotifications": true },
  "defaultInputModes": ["text/plain", "application/json"],
  "defaultOutputModes": ["application/json"],
  "skills": [
    {
      "id": "payment-compliance-check",
      "name": "支付改动合规审查",
      "description": "审查支付回调改动是否符合风控与合规要求",
      "tags": ["payment", "compliance", "risk"]
    }
  ]
}
```

*(调用端先 `GET /.well-known/agent-card.json` 读出这张名片，再把 `message/send` RPC 发往名片里声明的服务端点 `https://risk.partner.io/a2a`，绝不把任务直接发向发现地址本身。)*

## 四、给实战团队的“防过度协议化”冷静清单

协议懂了之后，最忌讳的就是**为了显得架构高大上，把 4 套协议全往一个小项目里硬塞**。记住下面 4 条极简落地准则：

```ts title="architecture/protocol-decision.pseudo.ts · 别过度设计：什么时候才值得引入对应协议？"
function pickProtocol(edge: EdgeNeed): string {
  // 1. 同一套代码库里的父子 Agent（如主 Agent 派发只读调研子 Agent）
  //    → 直接写普通函数调用或内部队列！千万别给自家进程内调用硬上 A2A！
  if (edge.isSameCodebaseSubagent) return 'In-Process Function / Internal Queue'

  // 2. 只有自家一个 Web 前端，不打算让第三方 UI 生态接入
  //    → 轻量 SSE 事件流（或 Vercel AI SDK Data Stream）够用就行，不必大动干戈套 AG-UI
  if (edge.isSingleOwnFrontend) return 'Typed SSE Event Stream'

  // 3. 需要开放给外部 IDE / 桌面客户端挂接自家工具
  if (edge.isExternalToolConsumer) return 'MCP (Streamable HTTP / stdio)'

  // 4. 跨公司、跨团队、不同技术栈的独立黑盒 Agent 异步协作
  if (edge.isCrossOrgAutonomousAgent) return 'A2A (Agent Card + Async Task)'

  return 'Keep It Simple (Plain HTTP + JSON)'
}
```

一句话总结：**协议的本质是“解耦不同开发团队和生态产品的协作成本”。如果连接的两端都是你自己一个人写的，最薄的 TypeScript 接口 + 清晰 SSE 永远比强套标准规范快十倍；只有当你要跨生态、跨团队、跨产品复用时，MCP / AG-UI / A2A / ACP 的复利才会真正爆发出来。**

---

说完协议分层，下一篇我们来看 Agent 的另一双“眼睛和手”——**当 Agent 需要帮你打开浏览器点网页、填表单、操作桌面软件时，为什么现代方案全都首选 CDP + 无障碍树（Accessibility Tree），而不是直接把整页 HTML 塞给模型，或者全靠截一张图让视觉模型猜 `(x, y)` 坐标？**

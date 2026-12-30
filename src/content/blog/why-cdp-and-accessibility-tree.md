---
title: 09｜为什么操控网页和桌面优先走 CDP + 无障碍树，而不是纯截图点击或裸 DOM？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 09 篇：用可交互网页弹窗 Demo 与对比图，拆解裸 HTML DOM 噪音爆炸、纯截图 VLM 坐标漂移、以及 CDP + Accessibility Tree 如何用 2% 的 Token 实现抗排版漂移的精准点击。
pubDate: 2026-12-30T12:25:00+08:00
category: 工程
tags: [Agent 生态, CDP, Accessibility Tree, Playwright, Browser Agent]
coverTheme: cdp-axtree
series: agent-ecosystem
seriesOrder: 9
seriesStage: 卷三 · 生态与感知
---

想让 Agent 帮你操作一个没有开放 API 的网页后台或桌面软件（比如自动查报表、填报销单、走一遍端到端回归测试），你第一反应大概率会想出两种最直观的做法：

1. **方案一（抓 HTML）**：把网页源码 `document.documentElement.outerHTML` 捞出来丢给大模型，让它写个 CSS 选择器去点；
2. **方案二（看截图）**：截一张屏幕图丢给多模态视觉模型，让它看图说出“提交按钮在 `(612, 428)`”，然后模拟鼠标移过去点一下。

两个主意听着都很合理，但只要你真拿去跑现代 Web 应用，很快就会发现：**抓 HTML 动辄几万 Token 还找瞎眼，看截图点按钮则又贵、又慢、还动不动因为页面弹了条广告把坐标点歪！**

今天几乎所有靠谱的浏览器和桌面 Agent（如 Playwright MCP、Browser Use、本地 CUA 驱动框架）底层都不约而同选了第三条路：**CDP（Chrome DevTools Protocol）+ 无障碍树（Accessibility Tree）为主，视觉截图仅作兜底**。为什么偏偏是这个听起来有点冷门的“无障碍树”赢了？

## 一、大白话对比：看同一个网页，3 种路线信噪比差 100 倍

**无障碍树（Accessibility Tree，简称 AXTree）** 原本是浏览器和操作系统（macOS / Windows）专门为视障人士的“读屏软件”准备的一棵精简树。

你想想盲人朋友听网页时需要什么？**他们根本不需要知道外层套了 18 层 `<div class="flex p-4 mt-2">`、不需要知道装饰性的 SVG 路径，也不需要知道被 `display: none` 藏起来的广告代码！** 他们只需要知道页面上真正能读、能点、能输入的东西：
- 这是一个标题：“结算确认”
- 这是一个输入框：“收件邮箱”
- 这是一个按钮：“提交订单”

**结果歪打正着——视障读屏软件最需要的“极简高信噪比语义树”，恰好也是大模型操控界面最梦寐以求的输入！**

![浏览器与桌面 Agent 定位方案对比：裸 HTML DOM、纯截图点击与 CDP 无障碍树](/images/ecosystem/09-cdp-axtree-vs-vision.svg)

| 定位路线 | 单页 Token 消耗 | 抗排版变动能力 | 执行速度与焦点干扰 | 适用边界 |
| :--- | :--- | :--- | :--- | :--- |
| **裸 HTML DOM** | **爆炸**（~10,000–40,000 tok） | 差（动态 CSS 类名 `css-1x9a` 每次构建都变） | 快，但遇 Shadow DOM / 隐藏元素易误判 | 几乎已被淘汰，只适合极简静态页面抓取 |
| **纯截图 + 视觉模型坐标** | 偏贵（高清图 ~1,000–2,000 tok） | **脆弱**（弹窗、缩放、DPI 换台电脑坐标全偏） | 慢（每步多一次图像编码），且常需切前台抢鼠标焦点 | **最强兜底**：Canvas / WebGL / 游戏 / 扫描件 PDF / 无语义自绘控件 |
| **CDP + 无障碍树（主力赢家）★** | **极省**（~200–600 tok，省 98%！） | **极强**（按节点引用 `ref=e14` 直达元素，不怕布局下移） | **极快**，且可通过 CDP 后台直连不抢用户前台焦点 | **90% 的常规 Web / 原生桌面表单、后台与列表操作** |

## 二、点一下试试：页面突然弹出公告横幅，看坐标点击怎么翻车

下面这个交互 Demo 模拟了一个极常见的线上场景：网页刚加载完，顶部突然异步插进来一条“系统维护公告横幅”，把底下的 **「提交订单」** 按钮往下挤了 38 像素。

试着切换顶部的 **「CDP + 无障碍树」** 和 **「纯截图坐标 (x,y)」**，分别点运行，亲眼看看红点是怎么点歪到空白行上的：

<div class="demo-mount" data-demo="gui-locate"></div>

## 三、顺便拆解：为什么现代工具选了 CDP（Playwright），而不是老牌 Selenium？

很多测试出身的工程师会问：“以前自动化测试不是都用 Selenium WebDriver 吗，为什么做 Agent 清一色用 Playwright 或直接连 CDP？”

核心差距在**通信总线**上：
- **Selenium（传统 WebDriver）走的是“一问一答 HTTP”**：你发一条“找按钮”，它回你结果；浏览器自己悄悄爆了个 JS 报错、发了个失败的 XHR 接口、或者弹了个新 Tab，Selenium 根本不知道，只能靠你傻傻地 `sleep(3)` 和轮询。
- **CDP（Chrome DevTools Protocol）直接通过 WebSocket 插进浏览器内核的调试总线**：
  1. **原生直取无障碍树**：一条 `Accessibility.getFullAXTree` 直接拿到内核算好的完整语义树（穿透大部分 Shadow DOM 和隐藏态计算）；
  2. **双向实时事件流**：网络请求、Console 报错、弹窗 Dialog 发生瞬间主动推送给 Agent，不用盲等；
  3. **后台静默操作**：通过 CDP 派发点击和输入事件，**甚至不需要抢夺你电脑当前的真实鼠标和窗口焦点**，你可以一边自己写代码，一边让 Agent 在后台 Tab 里稳稳跑完流程！

## 四、落地伪代码：如何用“短 Ref 快照”让大模型零出错点控件

千万不要让大模型直接去拼脆弱的 XPath（比如 `//div[3]/section[2]/button[1]`）。生产级 Browser Agent 的标准套路叫 **Snapshot-Bound Ref（快照绑定短引用）**：

```ts title="browser/axtree-snapshot.pseudo.ts · 把内核无障碍树压成 8 行带短 Ref 的极简文本"
// 1. 通过 CDP 拉取内核无障碍树，过滤掉纯装饰节点，只留可交互/有语义控件
async function takeCompactSnapshot(cdp) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  const refMap = new Map<string, number>() // "e14" → 浏览器内核真实的 backendDOMNodeId
  const lines: string[] = []
  let seq = 1

  for (const node of nodes) {
    if (node.ignored || !isInteractiveOrHeading(node.role?.value)) continue
    const ref = `e${seq++}`
    refMap.set(ref, node.backendDOMNodeId)
    lines.push(`[${ref}] ${node.role.value} "${node.name?.value ?? ''}"`)
  }
  return { textForLlm: lines.join('\n'), refMap }
}

// 2. 大模型只需要回复 click(ref="e14")，后端按快照映射直接用 CDP 精准点击！
async function clickByRef(cdp, refMap, ref: string) {
  const backendNodeId = refMap.get(ref)
  if (!backendNodeId) throw new Error('快照已过期，请先重新拉取最新无障碍树')
  const { object } = await cdp.send('DOM.resolveNode', { backendNodeId })
  await cdp.send('Runtime.callFunctionOn', {
    objectId: object.objectId,
    functionDeclaration: 'function() { this.scrollIntoView(); this.click(); }',
  })
}
```

这套“先拍快照拿 `e14` → 用 `e14` 动作 → 动作完重新拍新快照验证”的闭环，把大模型每一步的决策难度降到了最低，而且**一旦页面刷新变了，旧 `ref` 立刻失效报错，绝不会误点到别的危险按钮上**。

## 五、它的反面：什么时候必须把视觉模型（VLM）请出来兜底？

无障碍树不是万能的，遇到下面 3 类界面，老老实实采用 **“AXTree 为主 + 视觉截图兜底”** 的混合架构：

1. **纯画布自绘界面（Canvas / WebGL / Figma / 在线表格画布 / 游戏）**：在无障碍树眼里，整个 1440×900 的画布往往就只有一个空荡荡的 `<canvas>` 节点，里面画了什么按钮全看不见，此时必须靠截图 + VLM 识别。
2. **视觉排版验收与设计走查**：无障碍树只告诉你“按钮文字是对的、可点的”，但它不知道文字是不是跟背景撞色看不清、图片是不是被裁歪了——做 UI 视觉验收必须看真实截图。
3. **安全与合规硬边界（CAPTCHA / 人机校验 / 鉴权弹窗）**：遇到验证码、人机挑战或登录二次验证时，**绝不要试图写绕过脚本或硬猜验证码**，正确工程设计是立刻触发暂停（HITL），交由人类用户在真实界面上亲自完成，再把控制权交回给 Agent。

---

至此，**卷三《生态互操作与环境感知》** 圆满收官。最后一卷 **卷四《OS 执行、外部集成与生产护航》**，我们把 Agent 真正放进操作系统进程树、企业 IM 群和线上真实流量里——先从 Coding Agent 每天都要跑的 Shell 命令开始：**为什么直接 `child_process.exec` 会卡死输出、超时杀不死孙进程，而裸 Docker 根本不算安全沙箱？**

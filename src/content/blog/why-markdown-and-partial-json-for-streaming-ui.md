---
title: 02｜为什么大模型默认吐 Markdown + 增量 JSON，前端流式渲染又为什么老闪屏？
description: 「为什么是它：AI Agent 周边生态技术深潜」第 02 篇：先讲透大模型为何选中 Markdown 与增量 JSON 而不是 HTML/XML，再用两套可交互运行 Demo、原理图与精简伪代码，拆解流式 Markdown 块级冻结、未闭合语法补全与 Partial JSON 括号栈解析。
pubDate: 2026-12-30T11:40:00+08:00
category: 工程
tags: [Agent 生态, Markdown, Partial JSON, 前端渲染, 流式交互]
coverTheme: stream-ui
series: agent-ecosystem
seriesOrder: 2
seriesStage: 卷一 · 通信与呈现
---

SSE 通道打通之后，前端同学往往觉得大功告成了：把收到的文字拼进一个 `text` 状态，丢给 `<ReactMarkdown>{text}</ReactMarkdown>`，再加一行 `scrollToBottom()`，下班！

结果上线没两天，用户反馈接踵而来：
- “AI 写一份长方案写到第 2000 字时，我电脑风扇起飞，页面卡成 PPT！”
- “文字一边吐一边疯狂闪烁，一会儿蹦出两个 `**` 星号，一会儿整段表格突然变形跳一下。”
- “我往上翻想看第一段，页面每 50 毫秒就把我强行拽回最底下，根本没法看！”
- “Agent 调工具返回一段 JSON 卡片，我只能干等 8 秒全吐完才敢 `JSON.parse()`，中间一直白屏转圈。”

要治好这四个毛病，先得想明白一个被大家默认跳过的前提：**为什么全世界的 LLM 输出格式不约而同选了 Markdown + 增量 JSON，而不是更规范的 HTML、XML 或富文本协议？**

## 一、为什么是 Markdown，而不是 HTML / XML / 富文本？

站在大模型和前端两边一起算一笔账，就会发现 Markdown 几乎是为流式 LLM “量身定做”的格式：

| 输出格式 | Token 账单开销 | 吐到一半能不能看？（流式容错） | 前端安全性 | 为什么赢 / 为什么输 |
| :--- | :--- | :--- | :--- | :--- |
| **Markdown** | **极省**（`## ` 只要 1 个 Token） | **极强**：就算少个符号，人眼照样能读懂 | 经 AST 转安全标签，天然可控 | **人机通吃 + 语料最多 + 最省 Token**，毫无悬念的文本赢家 |
| **原始 HTML** | 昂贵（`<h2 class="...">...</h2>` 成对标签） | 差：少一个 `</div>` 或 `</table>` 整页布局崩塌 | **极高 XSS 风险**（模型吐个 `<script>` 或 `onerror` 就中招） | 既费钱又危险，除了专门的代码预览沙盒绝不能直接渲染 |
| **XML 标签** | 偏贵（开闭标签重复写两次名） | 中等（容易识别块边界，但人眼阅读体验差） | 可控 | 适合藏在后端做内部思维/工具分隔符，不适合直接给人类看 |
| **富文本 JSON (Slate/ProseMirror)** | 极贵（满屏括号、引号、键名） | 极差：吐到一半标准解析器直接炸 | 高 | 适合复杂协同编辑器，让大模型直接手写嵌套 JSON 富文本纯属折磨模型 |

但 Markdown 有一个当初设计时根本没想过的问题：**它原本是给“写完一整篇再编译成网页”设计的，从来没想过会被人“一个字一个字地边写边渲染”！**

同样，当 Agent 既要跟人聊天，又要往屏幕上吐结构化卡片（比如代码 Diff、行程卡片、表格筛选结果）时，行业选择了 **流式 JSON（Tool Arguments / Structured Output）**——省去写专用 DSL 的成本，直接复用前后端通用的数据结构；代价则是**标准 `JSON.parse()` 遇到少一个括号的半截字符串会当场报错**。

接下来我们把这两块硬骨头分别拆开，用两个能直接点着玩的 Demo 讲透解法。

## 二、流式 Markdown 为什么卡成 PPT？块级“塑封”冻结原理

先算一笔吓人的账。假设 AI 回答了 2000 个字，每收到 2 个字触发一次渲染（共 1000 次）：
- 如果每次都把从第 1 个字到当前字**整篇丢进 Markdown 解析器和代码高亮器**，总解析字符数是 `2 + 4 + 6 + ... + 2000`，差不多要硬算 **100 万字符**！
- 里面只要夹着两段 80 行的代码块，每次重跑 Shiki / Highlight.js 语法高亮，主线程直接被吃满，复杂度从 `O(N)` 退化成惨烈的 **`O(N²)`**。

解决思路其实特别大白话：**把整篇文章按“空行和代码围栏”切成一块一块的积木；前面已经写完封口的积木，直接“塑封”冻死缓存起来（0ms 跳过），每一帧只重新计算正在冒字的最后一块！**

![流式 Markdown 渲染性能对比：全量重算 O(N^2) 闪屏 vs 块级冻结与未闭合语法自动补全](/images/ecosystem/02-markdown-block-freeze.svg)

同时，针对最后这一块里经常出现的“半截语法”（比如刚吐出 `**核心原`，闭合的 `**` 还没到），我们在丢给渲染器前加一个极轻量的 **临时缝合器**：如果发现星号或代码围栏成单数，就先在尾巴上临时帮它贴一对闭合符——等真正的闭合符到达时，画面丝滑衔接，完全不会先露星号再突然变粗闪一下！

### 点一下对比：暴力全量重算 vs 块级“塑封”冻结

你可以在下面切换顶部两种策略，然后点 **「自动流式演示」** 或 **「单步 +1」**，重点盯住右上角的 **累计重算字符量** 和右侧 **半截 `**` 到底闪不闪**：

<div class="demo-mount" data-demo="markdown-freeze"></div>

### 落地伪代码：切块冻结 + 尾块临时缝合

把上面这套逻辑翻译成核心伪代码，其实加起来也就三十多行，而且任何前端框架（React / Vue / Solid）都能直接套用：

```ts title="ui/markdown-blocks.pseudo.ts · 按段落与代码围栏切块，冻结前面 N-1 块"
function splitMarkdownBlocks(fullText: string): string[] {
  const lines = fullText.split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let inCodeFence = false // 关键：代码块内部的空行绝不能把代码块腰斩！

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inCodeFence = !inCodeFence
    }
    // 只有在代码块外面遇到空行，才算上一块“封口”
    if (!inCodeFence && line.trim() === '' && current.length > 0) {
      blocks.push(current.join('\n'))
      current = []
    } else {
      current.push(line)
    }
  }
  if (current.length > 0) blocks.push(current.join('\n'))
  return blocks
}

// 渲染伪代码：前面 blocks[0..n-2] 用 memo(text) 塑封冻死，只有最后一块实时更新
// blocks.map((block, i) =>
//   i < blocks.length - 1
//     ? <FrozenMarkdownBlock key={i} content={block} />           // 内容不变 = 0ms 跳过
//     : <ActiveTailBlock key={i} content={healTailSyntax(block)} /> // 仅重算这一块
// )
```

再配一个只作用于“最后一块”的临时语法缝合器，专门治星号乱飞和代码块半截跳动：

```ts title="ui/heal-tail-syntax.pseudo.ts · 给未闭合的半截 Markdown 临时贴上封口"
function healTailSyntax(tail: string): string {
  let out = tail

  // 1. 正在吐代码块（``` 出现奇数次）：先帮它补上底部 ```，避免后面内容全歪掉
  const fenceCount = (out.match(/^```/gm) ?? []).length
  if (fenceCount % 2 === 1) {
    return out + '\n```' // 代码块内部不要去动星号或反引号！
  }

  // 2. 行内代码 ` 出现奇数次：补一个反引号
  const tickCount = (out.match(/`/g) ?? []).length
  if (tickCount % 2 === 1) out += '`'

  // 3. 加粗 ** 出现奇数次：补一对 **，防止页面先露裸星号再突然闪成粗体
  const boldCount = (out.match(/\*\*/g) ?? []).length
  if (boldCount % 2 === 1) out += '**'

  // 4. 半截链接 "[点我看文档](https://ex"：先把未闭合 URL 隐去，只展示文字不乱跳
  out = out.replace(/\[([^\]]+)\]\([^)]*$/, '$1')

  return out
}
```

另外顺手加一句工程经验：**别每来 1 个 Token 就 `setState` 一次**。如果上游模型每秒吐 80 个字，而人眼显示器刷新率只有 60Hz（每 16.6ms 一帧），把 Token 先收进内存字符串，用 `requestAnimationFrame` 每帧最多刷一次 UI，CPU 立刻就能降下一大截。

## 三、JSON 只吐了一半，前端怎么实时画卡片？—— Partial JSON 括号栈

搞定了文字流，再看另一个每天都在遇到的场景：Agent 正在调用工具或输出结构化卡片，比如正在往外吐：

```json title="大模型第 1.2 秒时吐出的半截工具参数"
{"title":"修复超时Bug","files":[{"path":"src/sse.ts","action":"edit
```

如果你直接 `JSON.parse()`，JavaScript 会立刻甩你一脸 `SyntaxError: Unterminated string`。可如果你傻等 8 秒全吐完才画卡片，用户看着一片空白还以为页面卡死了。

**Partial JSON（增量 JSON 解析器）的秘密其实特别朴素，核心就是一个“括号栈”**：
1. 从头扫一遍收到的半截字符串，记住两件事：**现在是不是正卡在引号字符串里面（`inString`）**，以及**依次打开了哪些还没关上的括号（`openStack`）**；
2. 把尾巴上那些不合法的残渣扫掉（比如字符串末尾孤零零的一个反斜杠 `\`、对象结尾多出来的尾逗号 `,`、或者有 Key 没 Value 的悬空冒号 `:`）；
3. 先把没关上的引号补上，再把 `openStack` 里的括号**按相反顺序全部弹出来补在末尾**——瞬间变成 100% 合法的 JSON，交给原生 `JSON.parse()` 立刻就能驱动前端组件亮起来！

![Partial JSON 增量解析状态机原理图：一边吐半截 JSON 一边压栈补全闭合括号](/images/ecosystem/02-partial-json-state.svg)

### 亲手试一下：随便删改半截 JSON，看括号栈怎么救活它

下面这个输入框是**活的**。你可以点顶部的 4 个刁钻截断用例，也可以直接把鼠标点进框里**随便删几个字符**，看左边括号栈怎么推算出补全后缀、右边怎么把原生报错的残串救成合法对象：

<div class="demo-mount" data-demo="partial-json"></div>

### 落地伪代码：25 行看懂括号栈修复核心

```ts title="ui/partial-json.pseudo.ts · 增量 JSON 括号栈修复器核心逻辑"
function parsePartialJson(raw: string): unknown | null {
  let s = raw.trim()
  if (!s) return null

  const stack: string[] = []
  let inString = false
  let escaped = false

  for (const ch of s) {
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if ((ch === '}' || ch === ']') && stack.at(-1) === ch) stack.pop()
  }

  if (inString && escaped) s = s.slice(0, -1) // 剥掉末尾孤立反斜杠 \
  if (inString) s += '"'                      // 先关字符串引号
  s = s.replace(/,\s*$/, '')                  // 去掉 JSON 严禁的尾逗号
  if (/:\s*$/.test(s)) s += 'null'            // 悬空冒号先补 null 占位
  else if (stack.at(-1) === '}' && /[{,]\s*"(?:\\.|[^"\\])*"\s*$/.test(s)) s += ': null' // 悬空键（含转义引号）补 : null

  const repaired = s + stack.reverse().join('') // 反向弹栈关掉所有门！
  try { return JSON.parse(repaired) } catch { return null }
}
```

*(实际生产项目里，可以直接引入成熟的增量解析库如 `partial-json` / `best-effort-json-parser` 或 Vercel AI SDK 内置的 `parsePartialJson`，但只有亲手看过这 25 行括号栈原理，遇到嵌套转义或自定义卡片骨架屏闪烁时，你才知道问题出在哪一行。)*

## 四、最后一个必踩细节：为什么“自动滚到底部”总把用户气疯？

几乎所有 AI 聊天界面都有一个经典反人类 Bug：**AI 正在长篇大论往下吐字，用户想往上滚回去核对第一段代码，结果刚滚上去半秒，新来一个 Token 又把滚动条强行扯回最底端！**

根因是前端在 `onToken` 里无脑写了 `container.scrollTop = container.scrollHeight`。

正确做法叫 **“吸底状态机（Sticky Auto-Scroll）”**：只有当用户原本就停在底部附近（比如距离底部 ≤ 48px）时，才跟着新字往下滚；一旦检测到用户主动往上滚离了底部，立刻松手把控制权还给用户，并亮起一颗“↓ 回到底部”小按钮：

```ts title="ui/sticky-scroll.pseudo.ts · 绝不抢用户控制权的吸底滚动"
let stickToBottom = true

// 1. 监听用户自己的滚动意图：离底部超过 48px 就立刻解锁，不再强拽
container.addEventListener('scroll', () => {
  const distanceFromBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight
  stickToBottom = distanceFromBottom <= 48
})

// 2. 只有处于“吸底状态”时，新字到达才顺滑跟到底部
function onNewTokenRendered() {
  if (stickToBottom) {
    container.scrollTop = container.scrollHeight
  }
}
```

## 五、它的反面：什么时候不要硬上流式 Markdown / 增量 JSON？

1. **强事务、高风险操作预览（比如转账金额、删库 SQL、合同条款）**：绝不要把还没吐完的半截 JSON 提前展示给用户点确认——万一价格刚吐到 `"price": 10`（后面还有两个 `0`），提前亮起确认按钮就是生产事故。这类高敏字段必须等完整闭合校验通过后再解锁按钮。
2. **极其复杂的交互式可视化 / 完整网页预览**：不要试图用 Markdown 扩展语法硬塞复杂表单或图表，直接让模型输出结构化指令，交由独立组件或 `iframe` 沙盒渲染。
3. **非流式的后台离线报告**：如果本来就是离线生成完再展示，老老实实一次解析完静态缓存即可，没必要引入切块和尾块缝合复杂度。

---

浏览器里的传输和渲染都已经丝滑了。下一篇我们把目光转向后端最常被“轻信”的一层：**为什么全行业都号称“OpenAI Compatible”，你真切过去跑 Agent 时却处处报 400、丢账单、甚至让推理模型当场降智？**

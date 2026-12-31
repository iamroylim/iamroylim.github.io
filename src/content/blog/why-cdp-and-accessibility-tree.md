---
title: 09｜公告让按钮下移后，怎样确认点中的还是同一笔订单？
description: 用真实按钮对比旧坐标、DOM 查询和带版本的节点引用。读取 CDP 无障碍树，检查节点身份、遮挡与提交结果。
pubDate: 2026-12-30T12:25:00+08:00
category: 工程
tags: [Agent 生态, CDP, Accessibility Tree, Playwright, Browser Agent]
coverTheme: cdp-axtree
series: agent-ecosystem
seriesOrder: 9
seriesStage: '卷三 · 工具接入、多方协议与浏览器定位'
---

```html title="操作前的订单页面"
<section data-order="42">
  <button type="button">提交订单</button>
  <output>待提交</output>
</section>
```

浏览器把页面元素组织成文档对象模型（DOM）。在 DOM 中找到这个按钮，读取它相对于浏览器可见区域（视口）的矩形，便能算出中心点。

```js title="先保存一次坐标，再插入公告"
const order = document.querySelector('[data-order="42"]')
const button = order.querySelector('button')
function center(node) {
  const r = node.getBoundingClientRect()
  return [r.left + r.width / 2, r.top + r.height / 2]
}
const saved = center(button)
const banner = document.createElement('div')
banner.textContent = '今晚维护'
banner.style.height = '38px'
order.prepend(banner)
console.log(saved, center(button), document.elementFromPoint(...saved))
```

假设容器按普通块级布局排列、没有额外间距，按钮中心原本在 `(90, 82)`，现在就在 `(90, 120)`。两次相差 38 个 CSS 像素，也就是浏览器布局使用的长度单位。`elementFromPoint` 返回指定点最上层可接收指针事件的元素。只有实际检查它，才知道旧位置上现在是什么。

## 一、保留原坐标，改变页面

<div class="demo-mount" data-demo="gui-locate"></div>

1. 保持「原坐标」，点击「测试点击」。然后勾选「显示公告」再试一次。公告高 30 像素，布局间距 8 像素，右侧显示浏览器测出的差值。
2. 切到「DOM 查询」。程序重新查找按钮，读取新矩形，在当前中心点检查遮挡。勾选「禁用按钮」，观察命中与提交的区别。
3. 切到「模拟节点引用」，按「重建按钮」。文字没有变化，旧引用却已失效。重新记录位置和引用后才能继续。

这里把原始坐标保存在练习区域内，测试时换算到当前视口，滚动整篇文章不会改写记录。红点不接收指针事件。**只有按钮的点击监听器运行，订单状态才会改变。** 每次更换条件都会重置练习订单。

![按钮中心从 y=82 移到 y=120，旧坐标与当前节点分别做命中测试](/images/ecosystem/09-cdp-axtree-vs-vision.svg)

## 二、浏览器还可以返回哪些信息

Chrome DevTools Protocol（CDP）是 Chromium 浏览器提供的调试协议。调试客户端能用它查询 DOM、截取页面图像，也能读取无障碍树（Accessibility Tree，简称 AX 树）。浏览器根据原生元素、标签和无障碍属性计算节点的角色、名称与状态，供辅助技术使用。

```json title="调试客户端 → Chromium"
{"id":12,"method":"Accessibility.getFullAXTree"}
```

```json title="响应中一个 AX 节点的字段节选"
{
  "nodeId": "73",
  "ignored": false,
  "role": { "type": "role", "value": "button" },
  "name": { "type": "computedString", "value": "提交订单" },
  "backendDOMNodeId": 314
}
```

`nodeId` 对应 AX 节点，`backendDOMNodeId` 是可选的浏览器内部 DOM 标识。查看 [CDP 节点定义](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Accessibility.pdl) 时注意 `optional`。一个有名称的节点未必有可操作的 DOM 对象。把它展示给用户和允许点击它是两件事。

页面脚本不能直接读取这个调试连接。上面的演示用真实 DOM 对象模拟引用关系，位置、命中对象和点击事件都由浏览器计算。

## 三、怎样防止旧编号指向新元素

假设应用在第 7 次快照中给目标编号 `e14`。快照是某次观察得到的节点集合。应用可以为每次观察保存一份新表，只接受属于当前页面、框架和快照的引用。

```ts title="单个页面框架内的简化映射 · 每次采集后替换 current"
type Ref = { backendDOMNodeId: number; role: string; name: string }
let current = { snapshotId: 0, refs: new Map<string, Ref>() }

function refresh(nodes: AXNode[]) {
  const refs = new Map<string, Ref>()
  for (const node of nodes) {
    const id = node.backendDOMNodeId
    if (node.ignored || id == null || node.role?.value !== 'button') continue
    refs.set('e' + (refs.size + 1), {
      backendDOMNodeId: id, role: 'button', name: String(node.name?.value ?? '')
    })
  }
  current = { snapshotId: current.snapshotId + 1, refs }
}

function resolve(snapshotId: number, ref: string) {
  if (snapshotId !== current.snapshotId) throw Error('快照已更新')
  const entry = current.refs.get(ref)
  if (!entry) throw Error('未知节点')
  return entry
}
```

`AXNode` 取自协议类型。页面导航或框架被替换时也要使旧表失效。快照版本相同只能证明查的是同一张表。操作前仍要用 `DOM.resolveNode` 解析目标，确认对象还连接在原文档中，再核对角色、名称和订单号。若相同名称匹配多个按钮，先缩小到订单 42 的区域。无法确认时重新观察，停止这次点击。

## 四、怎样确认操作成功

在普通网页测试里，[Playwright 的定位器](https://playwright.dev/docs/actionability)可以按角色与名称查找元素，并等待它可见、稳定、能接收事件且已启用。下面假设业务页面已经实现提交处理逻辑。

```ts title="Playwright Test · 对同一订单检查操作前后状态"
const order = page.locator('[data-order="42"]')
const submit = order.getByRole('button', { name: '提交订单', exact: true })
await expect(submit).toHaveCount(1)
await expect(order.locator('output')).toHaveText('待提交')
await submit.click()
await expect(order.locator('output')).toHaveText('已提交')
```

页内 `HTMLElement.click()` 产生的点击事件 [`isTrusted` 为 false](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted)，也不会自行完成指针命中检查。涉及悬停、拖动或遮挡时，应使用浏览器输入接口。真实交易还应查询订单记录，结果不明确时避免重复提交。

Playwright 是自动化库。Selenium 也可以通过 [WebDriver BiDi](https://www.selenium.dev/documentation/webdriver/bidi/) 订阅浏览器事件。若目标是画布中的图形，截图配合当前坐标可能更有用，需处理滚动、缩放和图像像素换算。若目标属于原生桌面应用，则应检查操作系统的无障碍接口。

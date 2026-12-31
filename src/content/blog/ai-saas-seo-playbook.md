---
title: 一个 AI 工具页面怎样被 Google 发现、抓取和收录？
description: 同一款视频工具有英文页、西班牙文页和带推广参数的链接。用这三个网址检查 Google 读到了什么，再按着陆页核对搜索点击、注册和付款。
pubDate: 2026-12-28
category: 增长
tags: [SEO, 出海增长, Technical SEO, AI Search]
coverTheme: seo
---

把 `https://example.com/tools/video/` 发给同事，他能打开页面、上传截图、生成演示视频。你在 Google 搜索 `AI demo video maker`，却找不到它。是 Google 还没来过，还是已经读过页面，选了另一个网址？

先把这次搜索引擎优化（SEO）要检查的对象列清楚。下面用 `example.com` 做教学示例。

| 网址 | 访客看到什么 | 希望 Google 怎样处理 |
| --- | --- | --- |
| `/tools/video/` | 英文工具页 | 作为英文版收录 |
| `/es/tools/video/` | 西班牙文工具页 | 作为西语版单独收录 |
| `/tools/video/?utm_source=partner` | 同一份英文内容 | 由不带推广参数的英文网址代表 |

先看搜索的人要完成什么。搜 `AI demo video maker` 的人可能想直接试用工具。这个页面就应该说清楚能上传什么、输出什么，并提供可用的入口。选题时有时会看到 [DR（Domain Rating，域名评分）](https://ahrefs.com/seo/glossary/domain-rating)，它是 Ahrefs 根据外部链接给整个域名的评分，无法告诉你某个具体页面有没有被 Google 收录。

![一个工具页面从发布到注册统计。以 AI demo video maker 为例，依次检查网址、标题正文、收录状态、页面访问和注册事件。](/images/seo-flywheel.svg)

## 第一步，Google 从哪儿知道这个网址

工具目录页可以直接链接到英文版。读者点得进去，Google 的抓取程序 Googlebot 也可以从 `href` 里提取地址。

```html
<a href="/tools/video/">AI Demo Video Maker</a>
```

再把英文和西语页面放进站点地图 `sitemap.xml`。其中每个 `<loc>` 写的是完整网址。

```xml
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/tools/video/</loc></url>
  <url><loc>https://example.com/es/tools/video/</loc></url>
</urlset>
```

[站内链接](https://developers.google.com/search/docs/crawling-indexing/links-crawlable)和[站点地图](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview)都可以帮助 Google 发现网址。漏写一条 `<loc>`，Google 仍可能从目录页找到它。反过来，写进地图也不保证 Google 会来抓取或收录。推广参数只用来标记来源，这里不为每个来源再列一个网址。

## 第二步，抓取程序能拿到什么

抓取是向服务器请求页面。先看网站根目录的 `robots.txt`，它告诉遵守规则的爬虫哪些路径允许访问。下面的示例允许抓取工具目录。

```text title="https://example.com/robots.txt"
User-agent: *
Allow: /tools/
```

假设 Googlebot 随后访问英文页，下面是简化的请求和响应。

```http
GET /tools/video/ HTTP/1.1
Host: example.com

HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
```

`200 OK` 表明这次请求成功。还要打开响应正文，确认返回的是工具页面。登录提示、空页面甚至错误提示也可能返回 `200`。

如果手误写成 `Disallow: /tools/`，Googlebot 就读不到该页 HTML 里的 `noindex`（要求搜索引擎不要收录页面的指令）。其他网站如果仍有链接指向它，**网址本身仍可能出现在搜索结果里**。[Google 对 robots.txt 的说明](https://developers.google.com/search/docs/crawling-indexing/robots/intro)解释了这个区别。

不同目的对应不同处理方式。

- 页面保留给访客，但希望从搜索结果移除，允许抓取，并在 `<head>` 里放入 [`<meta name="robots" content="noindex">`](https://developers.google.com/search/docs/crawling-indexing/block-indexing)，等待 Google 再次读取。
- 页面永久迁移到新地址，让旧地址返回 `301` 或 `308`，指向对应的新页面。
- 页面已永久删除且没有替代内容，让旧地址返回 `404` 或 `410`。

## 第三步，页面渲染后有没有正文

渲染指把 HTML、样式和 JavaScript 组合成可读的页面。先看英文版返回的原始 HTML，再和脚本执行后的内容比较。

```html
<head>
  <title>AI Demo Video Maker</title>
  <meta name="description" content="Turn screenshots into a demo video.">
</head>
<body>
  <h1>AI Demo Video Maker</h1>
  <p>Turn screenshots into a demo video.</p>
  <div id="editor"></div>
  <script src="/editor.js"></script>
</body>
```

这里即使脚本还没执行，标题和用途也能读到。`editor.js` 再把上传控件放进 `#editor`。如果最初只有一个空容器，正文也要等脚本下载、执行和接口返回。一旦其中的请求失败，[Google 渲染页面](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)时可能读不到工具说明。

想让最初返回的 HTML 就带正文，可以用 **SSR（服务端渲染）**，由服务器在收到请求时生成 HTML。也可以用 **SSG（静态站点生成）**，在构建阶段提前生成文件。这里工具说明很少改动，适合静态生成，交互编辑器仍由浏览器加载。

页面配置里常说的 **TDK** 指 Title、Description、Keywords，即标题、描述和关键词。标题和描述要能准确概括当前工具。Google 可能根据页面内容生成不同的[结果标题](https://developers.google.com/search/docs/appearance/title-link)，显示长度也取决于设备。Google 网页搜索[不使用关键词元标签](https://developers.google.com/search/docs/crawling-indexing/special-tags)来排名。

还可以用 **JSON-LD（用 JSON 表达关联数据的格式）** 标注这是一款网页应用。下面的名称与读者看到的标题一致。

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebApplication",
  "name": "AI Demo Video Maker",
  "url": "https://example.com/tools/video/"
}
</script>
```

这份[结构化数据](https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data)帮助机器理解页面。能否获得特定的搜索结果样式，还要看 Google 对该类型的支持和字段要求。

## 第四步，Google 收录了哪个网址

同一份英文内容有两个网址。`canonical` 是站长给重复或高度相似页面指定的**首选网址**。英文页和带推广参数的版本都写下面这行。

```html
<link rel="canonical" href="https://example.com/tools/video/">
```

西语页的正文已经翻译，应该把自己的 `canonical` 指向 `https://example.com/es/tools/video/`。两个语言版本再分别加上同一组链接。`hreflang` 标明每个地址对应的语言，`x-default` 是可选的未匹配语言入口，这里选英文版，也可以选语言选择页。

```html
<link rel="alternate" hreflang="en" href="https://example.com/tools/video/">
<link rel="alternate" hreflang="es" href="https://example.com/es/tools/video/">
<link rel="alternate" hreflang="x-default" href="https://example.com/tools/video/">
```

这样每个版本都列出了自身和另一个语言版本。Google 会参考[规范网址信号](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)和[语言版本声明](https://developers.google.com/search/docs/specialty/international/localized-versions)，实际选择的规范网址可能与声明不同。

打开 Google 的站长工具 Search Console，使用[网址检查](https://support.google.com/webmasters/answer/9012289)分别检查三个完整网址。先读已编入索引的版本，再用实时测试检查当前页面。实时测试成功只能说明现在可以访问，无法证明刚发布的内容已经进入索引。

| 检查结果示例 | 下一步 |
| --- | --- |
| 英文页已发现，尚未抓取 | 确认站内链接有效，核对抓取规则和服务器访问日志 |
| 英文页已抓取，尚未编入索引 | 查看 Google 读到的正文、索引指令和相似页面 |
| 参数页未单独收录，Google 选了 `/tools/video/` | 符合预期，继续检查英文页本身 |
| 英文页已编入索引，Google 选了 `/tools/video/` | 收录检查通过，再看具体查询带来的曝光 |

![Google 发现、抓取、渲染和收录 /tools/video/ 的示例。禁止抓取会使爬虫读不到 noindex，误把规范网址写成首页会发出错误信号。](/images/seo-index-pipeline.svg)

## 访客打开页面后，上传按钮好用吗

如果用户已经进入英文页，却很少开始制作视频，可以先在手机上试一次上传，再看 [Core Web Vitals（核心网页体验指标）](https://web.dev/articles/vitals)。**CrUX（Chrome 用户体验报告）** 汇总符合条件的 Chrome 用户的真实访问数据。样本足够时，按移动端和桌面端分别看第 75 百分位，也就是把观测值从小到大排列后，约四分之三落在该值以内。

| 指标 | 良好范围 | 这个页面可以查什么 |
| --- | --- | --- |
| LCP（最大内容绘制），可视区内最大内容元素出现所需的时间 | ≤ 2.5 秒 | 首屏视频封面是否下载过慢 |
| CLS（累积布局偏移），衡量意外布局移动的无单位分数 | ≤ 0.1 | 封面加载后是否把上传按钮挤走 |
| INP（交互到下次绘制），衡量页面回应交互的延迟 | ≤ 200 毫秒 | 点击上传后是否迟迟没有视觉反馈 |

如果工具页没有足够的真实样本，先确认报告给的是单页数据还是整个站点来源的数据。后者无法单独回答这个上传按钮有多慢。

## 搜索曝光、访问和注册怎样对照

下面是**教学示例，所有数字均为虚构**。统计期为 12 月 1 日至 7 日。前两列数字来自 Search Console，按 Google 网页搜索中的页面统计。后三列来自站内记录，只统计在这段时间内从 Google 自然搜索进入、以该页为首个页面的会话，以及这些会话在期内完成的注册和付款。

| 着陆页 | 搜索曝光（次） | 搜索点击（次） | 访问会话（次） | 新注册（人） | 已付款订单（笔） |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/tools/video/` | 8,000 | 320 | 290 | 29 | 4 |
| `/es/tools/video/` | 2,000 | 60 | 54 | 3 | 1 |

一次会话是站内统计系统归在一起的一组访问行为。多次点击可能属于同一次会话，访客也可能在统计脚本加载前离开。Google 也说明了[搜索点击和站内会话的统计差异](https://developers.google.com/search/docs/monitor-debug/google-analytics-search-console)。所以不能用 `320 − 290` 断言有 30 位用户流失。

这里把 `page_view` 记作浏览，用首个页面确定着陆页。注册成功后记录 `signup_completed`，按账号去重。付款确认后记录 `order_paid`，按订单号去重。一次点击上传按钮的 `cta_click` 无法替代后两项。带 `utm_source=partner` 的推广访问单列，直接访问和来源未知也单列，不能仅凭路径相同就归入自然搜索。

英文页这周每 100 次自然搜索会话带来 10 位新注册用户（`29 ÷ 290 × 100`）。西语页只有 3 人注册，可以先检查西语上传和注册流程，再扩大观察期。要判断投入是否划算，还需核对同一归因规则下的实际收款、退款，以及内容制作和开发成本。单看 4 笔订单算不出收益。

更多页面检查清单和模板见 [seo-playbook](https://github.com/iamroylim/seo-playbook)。

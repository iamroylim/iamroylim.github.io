---
title: 用 Astro 与 GitHub Pages 搭建极简个人博客
description: 从零成本托管、纯 Markdown 写作流，到在 GitHub Pages 上自由编写自定义 CSS 样式与轻量 JavaScript 交互。
pubDate: 2026-12-27
category: 随笔
tags: [Astro, GitHub Pages, 博客]
coverTheme: system
featured: false
---

写技术博客最容易半途而废的原因，往往不是没东西写，而是维护成本太高：服务器续费、数据库升级、后台编辑器迁移，或者为了发一篇笔记折腾半天部署环境。

把博客收敛成 **GitHub 仓库 + 静态站点构建（Astro）+ GitHub Pages 免费托管**，可以把整条链路压到最简：每一篇文章就是一个普通的 Markdown 文件，推送到 `main` 分支后，GitHub Actions 会在一分钟内自动完成类型检查、构建并上线。

## 为什么选择 GitHub Pages？

在免费方案里，`username.github.io` 最大的优势是**零外部依赖、零续费焦虑、完全掌控产物**：

| 维度 | GitHub Pages (`iamroylim.github.io`) | 传统动态博客 |
| --- | --- | --- |
| 域名与托管成本 | 完全免费（后续也可随时绑定自定义域名） | 需要服务器或托管费用 |
| 内容存储 | 纯文本 Markdown 留在 Git 仓库，自带完整历史 | 耦合在数据库或第三方平台 |
| 样式与脚本自由度 | 100% 自由编写任意 HTML / CSS / JS | 受主题或后台安全策略限制 |
| 发布流程 | `git push` 或 GitHub 网页直接提交即自动上线 | 手动部署或登录后台 |

## GitHub Pages 可以自由自定义样式和写 JS 吗？

完全可以。GitHub Pages 本质上是一个静态资源 CDN，**只要能在浏览器里运行的 HTML、CSS、JavaScript、SVG 或交互组件，都可以直接放上去运行**，没有任何主题或脚本限制。

这个博客里已经内置了几处轻量前端脚本（源码位于 `src/scripts/blog.ts`）：

- 首页按分类即时筛选文章，并同步更新地址栏的 `?category=` 参数，刷新或分享链接都不会丢失筛选状态；
- 文章页顶部的阅读进度条与桌面端左侧目录的滚动高亮；
- 代码块一键复制、章节 `#` 锚点复制与文章链接复制。

如果你想给博客调整配色或字体，只需修改 `src/styles/blog.css` 顶部的 CSS 变量：

```css
:root {
  --bg-main: #f8f8f7;
  --text-primary: #1a1a1a;
  --accent-blue: #0081f2;
}
```

## 日常如何发布一篇新文章？

直接在仓库的 `src/content/blog/` 目录下新建一个 `.md` 文件即可（本地提交或在 GitHub 网页端直接点 **Add file → Create new file** 都可以）：

```markdown
---
title: 我的新文章标题
description: 一两句话概括文章核心内容，会展示在首页摘要与分享卡片里。
pubDate: 2026-12-30
category: 工程
tags: [TypeScript, 笔记]
# 可选：自定义封面图片（放到 public/images/ 下）
# cover: /images/demo.webp
# 或者选择内置极简封面主题：agent | context | growth | system | notes
coverTheme: notes
---

正文从这里开始，支持标准 Markdown、表格、引用与语法高亮代码块。
```

> 写完提交后，等待 GitHub Actions 跑完绿色对勾，新文章、分类标签和 RSS 订阅源就会全部自动更新。

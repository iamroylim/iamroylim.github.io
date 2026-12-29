# Roy Lim 博客 (`iamroylim.github.io`)

基于 [Astro](https://astro.build/) 构建并托管在 **GitHub Pages** 的极简静态博客，支持纯 Markdown 写作、分类即时筛选、桌面端目录滚动高亮、代码块高亮与一键复制、RSS 与 Sitemap，并可 100% 自由定制 CSS 与客户端 JavaScript。

在线地址：[https://iamroylim.github.io](https://iamroylim.github.io)

## 写一篇新文章

在 [`src/content/blog/`](./src/content/blog/) 目录下新建一个 `.md` 文件（本地编辑或直接在 GitHub 网页端创建均可），推送到 `main` 分支后 GitHub Actions 会自动构建并发布。

Frontmatter 模板：

```markdown
---
title: 文章标题
description: 一两句文章摘要（显示在首页头条与 SEO/分享卡片中）
pubDate: 2026-12-30
category: 工程
tags: [TypeScript, AI]
# 可选：自定义 16:9 封面图（放入 public/images/ 后写 /images/xxx.webp）
# cover: /images/my-cover.webp
# 可选：无图片时使用的内置极简 SVG 封面主题：agent | context | growth | system | notes
coverTheme: notes
# 可选：设为 true 置顶为首页大图推荐文章
featured: false
# 可选：设为 true 作为草稿，不会发布到线上
draft: false
---

这里写正文内容……
```

## 自定义样式与脚本

- **全局站点信息与导航**：编辑 [`src/config/site.ts`](./src/config/site.ts)
- **自定义颜色、字体与排版样式**：编辑 [`src/styles/blog.css`](./src/styles/blog.css)
- **添加自定义前端交互 JS**：编辑 [`src/scripts/blog.ts`](./src/scripts/blog.ts)，或直接在页面/组件中编写 `<script>`

## 本地开发与校验

```bash
pnpm install
pnpm dev      # 启动本地开发预览 http://localhost:4321
pnpm check    # 运行 Astro + TypeScript 类型检查
pnpm build    # 构建静态产物至 dist/
pnpm preview  # 本地预览构建后的静态站点
```

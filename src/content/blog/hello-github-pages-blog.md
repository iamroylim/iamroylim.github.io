---
title: 这个博客怎样把一篇 Markdown 文章发布到 GitHub Pages？
description: 从一份 hello.md 追到 /posts/hello/，逐步检查文章字段、静态页面、RSS 和 GitHub Actions 的部署结果。
pubDate: 2026-12-27
category: 随笔
tags: [Astro, GitHub Pages, 博客]
coverTheme: system
featured: false
---

假设我在博客仓库里新建了 `src/content/blog/hello.md`。打开网站时，浏览器请求的是 `/posts/hello/`。文件名里的 `.md` 去了哪里？如果本地能读到文章，线上却返回 `404`，应该从哪一步查起？

这个博客用 Astro 在构建时把文章生成 HTML，GitHub Pages 托管构建好的文件。下面用虚构的 `hello.md` 跟着仓库里的代码走一遍。

## 文章先变成一条内容记录

```markdown title="src/content/blog/hello.md"
---
title: 你好，博客
description: 记录我在这里发布的第一篇笔记。
pubDate: 2026-12-27
category: 随笔
tags: [Astro, 写作]
coverTheme: notes
draft: false
---

## 今天写了什么

这是一篇用来检查发布流程的短文。
```

开头两行 `---` 之间的内容叫 frontmatter，存放标题、日期等文章信息。第二行分隔符之后才是正文。

[`src/content.config.ts`](https://github.com/iamroylim/iamroylim.github.io/blob/main/src/content.config.ts) 定义了名为 `blog` 的内容集合。`glob` 按 `**/*.{md,mdx}` 匹配目录及子目录中的 Markdown 和 MDX 文件。MDX 还允许在正文中使用组件。这里的文件进入集合后，标识 `post.id` 是 `hello`。

集合用一组字段规则（schema）检查文章信息。`title` 和 `description` 必须是字符串，`pubDate` 必须能转成日期。删掉 `title`，加载集合时就会报错。省略 `category` 和 `tags` 则会得到默认分类「工程」和空标签列表。

还有三个容易影响预览结果的设置。

- **草稿**。`src/lib/posts.ts` 中的 `getPublishedPosts()` 用 `!data.draft` 筛选文章，再按 `pubDate` 倒序排列。`draft` 默认是 `false`。暂时不想发布就写 `draft: true`，只把日期改到未来仍会发布。
- **摘要**。首页优先选第一篇标记了 `featured: true` 的已发布文章，否则选排序后的第一篇。只有首页精选卡片显示 `description`，普通列表卡片不显示。首页可以按分类筛选，目前没有独立的标签页。
- **封面**。`CoverArt.astro` 支持 31 种主题。例子里选了 `notes`。也可以把图片放在 `public/images/` 下，填写 `cover: /images/hello.webp` 和图片说明 `coverAlt`。提供图片时组件优先使用图片。

## 文件名怎样变成网址

文章页共用 [`src/pages/posts/[slug].astro`](https://github.com/iamroylim/iamroylim.github.io/blob/main/src/pages/posts/%5Bslug%5D.astro) 这一个模板。`[slug]` 表示网址中待填的一段。构建时，`getStaticPaths()` 列出需要生成的路径。只保留与本例有关的代码，可以读成下面这样。

```ts
export async function getStaticPaths() {
  const posts = await getPublishedPosts();
  return posts.map((post) => ({
    params: { slug: post.id },
    props: { post },
  }));
}
```

`params` 决定地址，所以 `hello` 对应 `/posts/hello/`。`props` 把这条文章记录交给模板，实际代码还会传入专栏信息和相关文章。

```astro
---
const { post } = Astro.props;
const { Content, headings } = await render(post);
---

<h1>{post.data.title}</h1>
<Content />
```

`render(post)` 把正文转换成可渲染的 `Content`，同时给出标题列表 `headings`。模板从中取二、三级标题生成目录。例子里的「你好，博客」来自文章信息，「今天写了什么」来自正文。

一次成功构建后，可以从三个地方查找同一篇文章。

| 产物 | 谁生成它 | 可以查什么 |
| --- | --- | --- |
| `dist/posts/hello/index.html` | 文章页模板 | 标题和正文是否出现 |
| `dist/rss.xml` | `src/pages/rss.xml.ts` | RSS 订阅条目是否含有 `/posts/hello/` |
| `dist/sitemap-index.xml` 及其引用的站点地图 | `astro.config.mjs` 中的 `sitemap()` 插件 | 在子文件如 `sitemap-0.xml` 中查找完整网址 |

RSS 是供阅读器订阅的更新列表，站点地图给搜索引擎列出可发现的网址。RSS 和文章页都调用 `getPublishedPosts()`。如果设成了草稿，这两处都会跳过它，也不会有对应的文章路由供站点地图收录。

## 在本地先检查一次

仓库的 `package.json` 指定了 pnpm 11.8.0。准备好 Node.js 24 和对应的 pnpm，在仓库根目录运行与发布任务相同的命令。

```sh
pnpm install --frozen-lockfile
pnpm check && pnpm build
```

第一条按锁文件安装依赖，如果依赖声明和锁文件不一致就停止安装。第二条先执行 `astro check`，成功后才运行 `astro build`。检查或构建失败时，旧的 `dist/` 可能还在，要先看这次命令的结果。

构建成功后运行 `pnpm preview`，在终端给出的本地地址后加上 `/posts/hello/`。如果页面缺少正文，先看生成的 HTML。如果整个文件都没有生成，先检查文件目录、`draft` 和生成路径时使用的 `post.id`。

## GitHub 如何把这批文件发布出去

[`.github/workflows/deploy.yml`](https://github.com/iamroylim/iamroylim.github.io/blob/main/.github/workflows/deploy.yml) 有两个触发方式。推送到 `main` 会自动运行，也可以在 GitHub Actions 页面手动触发 `workflow_dispatch`。只推送到其他分支不会触发这里的自动发布。

工作流分成两个任务，每个任务有自己的运行环境。

1. **`build` 生成并上传文件。** 它检出仓库，准备 pnpm 和 Node.js 24，安装依赖，执行前面的检查与构建。最后，`actions/upload-pages-artifact@v3` 把 `./dist` 打包上传，供下一个任务读取。这一步成功只说明发布文件已经备好。
2. **`deploy` 发布这份产物。** `needs: build` 要求上一步成功。`actions/deploy-pages@v4` 使用上传的产物创建 Pages 部署，并把 `page_url` 输出给 `github-pages` 环境作为访问地址。

工作流声明了三项权限。`contents: read` 允许读取仓库，`pages: write` 允许创建 Pages 部署，`id-token: write` 允许任务向 GitHub 请求身份令牌。[OpenID Connect（OIDC）](https://github.com/actions/deploy-pages#oidc) 在这里用于证明这次部署来自哪个工作流和分支，Pages 据此核实部署来源。

回到开头的 `404`。本地已经有 `dist/posts/hello/index.html` 时，我会在 Actions 里找到**包含这篇文章的那次提交**，先看 `build` 有没有成功上传 `dist/`，再看 `deploy` 是否成功，最后从这次部署给出的站点地址打开 `/posts/hello/`。这三处能分别确认文章是否生成、是否交给 Pages、读者是否真的能访问。

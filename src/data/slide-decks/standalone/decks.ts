import type { SlideDeck } from '../types';

type Slide = SlideDeck['slides'][number];

function lines(...rows: (string | [text: string, tag: string, gloss: string])[]): Slide['lines'] {
  return rows.map((row) => typeof row === 'string'
    ? { num: null, text: row }
    : { num: null, text: row[0], highlight: true, tag: row[1], gloss: row[2] });
}

export const standaloneDecks: Record<string, SlideDeck> = {
  'ai-saas-seo-playbook': {
    id: 'seo-video',
    label: '网址检查',
    sourceKind: 'example',
    sourceBadge: 'SEO 流程示例',
    title: '跟着 `/tools/video/` 看 Google 读到了什么',
    modeNote: '用 `example.com` 演示。请求、渲染结果和收录状态均为教学示例。',
    slides: [
      {
        tab: '发现网址',
        title: '从站点地图和目录链接得到同一个地址',
        file: 'sitemap.xml 与工具目录页节选',
        lines: lines(
          '<url>',
          ['  <loc>https://example.com/tools/video/</loc>', '地图', '列出完整网址'],
          '</url>',
          '<a href="/tools/video/">AI Demo Video Maker</a>',
        ),
        states: [{
          layer: 'Google 发现的网址', kind: 'persisted', badge: '示例',
          entries: [
            { key: '英文页', from: '未知', value: '/tools/video/', changed: true },
            { key: '收录状态', value: '尚未检查' },
          ],
        }],
        explain: '站点地图列出了英文页。目录里的相对链接按本站域名补全后，也指向这个网址。知道网址后，Google 还要决定是否抓取它。',
        ifRemoved: '删掉地图中的这一项，Google 仍可能顺着目录页的 `href` 找到英文页。',
        sourceUrl: 'https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview',
        sourceLabel: '站点地图说明 ↗',
      },
      {
        tab: '抓取页面',
        title: '先读抓取规则，再请求英文页',
        file: 'robots.txt 与 HTTP 节选',
        lines: lines(
          'User-agent: *',
          'Allow: /tools/',
          ['GET /tools/video/ HTTP/1.1', '请求', '读取工具页内容'],
          'Host: example.com',
          'HTTP/1.1 200 OK',
          'Content-Type: text/html; charset=utf-8',
        ),
        states: [{
          layer: 'Googlebot', kind: 'http', badge: '本次抓取',
          entries: [
            { key: '请求', from: '待抓取', value: '200 OK', changed: true },
            { key: '响应正文', from: '未读取', value: 'HTML', changed: true },
          ],
        }],
        explain: '这里允许抓取 `/tools/`。收到 `200 OK` 后还要核对内容，有些网站的登录提示也会返回 200。',
        ifRemoved: '如果改用 `Disallow: /tools/` 阻止这次请求，爬虫就读不到页面里的 `noindex`。其他网站有链接指向它时，网址本身仍可能被收录。',
        sourceUrl: 'https://developers.google.com/search/docs/crawling-indexing/block-indexing',
        sourceLabel: 'noindex 说明 ↗',
      },
      {
        tab: '渲染正文',
        title: '对照收到的 HTML 和脚本执行后的内容',
        file: '英文页 HTML 节选',
        lines: lines(
          '<title>AI Demo Video Maker</title>',
          '<h1>AI Demo Video Maker</h1>',
          ['<p>Turn screenshots into a demo video.</p>', '正文', '无需等待脚本即可读取'],
          '<div id="editor"></div>',
          '<script src="/editor.js"></script>',
          '<script type="application/ld+json">',
          '{"@context":"https://schema.org","@type":"WebApplication",',
          ' "name":"AI Demo Video Maker","url":"https://example.com/tools/video/"}',
          '</script>',
        ),
        states: [{
          layer: '渲染后的页面', kind: 'memory', badge: '脚本执行前后',
          entries: [
            { key: '#editor', from: '空容器', value: '上传控件', changed: true },
            { key: '用途说明', value: '初始 HTML 已包含' },
            { key: 'JSON-LD', value: 'WebApplication' },
          ],
        }],
        explain: 'JavaScript 在编辑区加入上传控件。JSON-LD 是用 JSON 表达结构化信息的格式，这里标明页面介绍的是网页应用。',
        ifRemoved: '如果把用途说明也搬到脚本里，脚本加载失败时，渲染结果就缺少「把截图做成演示视频」这条信息。',
        sourceUrl: 'https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics',
        sourceLabel: 'Google 渲染说明 ↗',
      },
      {
        tab: '核对收录',
        title: '对照站长声明与 Google 选定的规范网址',
        file: '英文页和推广页的 head 节选',
        lines: lines(
          ['<link rel="canonical" href="https://example.com/tools/video/">', '首选', '推广页也指向英文原址'],
          '<link rel="alternate" hreflang="en" href="https://example.com/tools/video/">',
          '<link rel="alternate" hreflang="es" href="https://example.com/es/tools/video/">',
          '<link rel="alternate" hreflang="x-default" href="https://example.com/tools/video/">',
        ),
        states: [{
          layer: 'Search Console 网址检查', kind: 'persisted', badge: '示例结果',
          entries: [
            { key: '英文页', from: '待核对', value: '已编入索引', changed: true },
            { key: 'Google 选择', from: '未知', value: '/tools/video/', changed: true },
            { key: '?utm_source=partner', value: '未单独收录' },
            { key: '西语页首选', value: '/es/tools/video/' },
          ],
        }],
        explain: '`canonical` 表达首选网址，`hreflang` 对应各语言版本，`x-default` 供语言未匹配时使用。西语页列出同组语言链接，并把首选网址改为自己。实际结果以网址检查为准。',
        ifRemoved: '缺少首选声明时，Google 仍可自行选择代表网址。若误写成首页，就给出了与工具页内容不符的信号。',
        sourceUrl: 'https://support.google.com/webmasters/answer/9012289',
        sourceLabel: '网址检查说明 ↗',
      },
    ],
  },
  'event-contracts-and-privacy-attribution': {
    id: 'signup-contract',
    label: '注册与来源',
    sourceKind: 'example',
    sourceBadge: '契约与跳转示例',
    title: '注册成功后，报表能读到套餐吗？',
    modeNote: '前三步使用 `event-contracts` 离线检查样本。最后一步单独检查 `auto-redirect` 的跳转和点击记录。',
    slides: [
      {
        tab: '定义事件',
        title: '用一条正常注册记录检查 `plan`',
        file: 'examples/tracking-plan.json 与单条事件',
        lines: lines(
          '{"version": "1.0.0", "events": {',
          '  "signup_completed": {',
          '    "additionalProperties": false,',
          '    "properties": {',
          ['      "plan": {"type":"string","required":true,', '必填', '检查每条注册事件'],
          '        "enum":["free","pro"],"privacy":"non_personal"},',
          '      "experiment_ids": {"type":"array","privacy":"pseudonymous"}',
          '    }',
          '  }',
          '}}',
          '{"event":"signup_completed","properties":{"plan":"pro"}}',
        ),
        omitNote: '最后一行单独放在 events.jsonl，前面是契约文件。',
        states: [{
          layer: '正常样本', kind: 'memory', badge: '离线校验',
          entries: [
            { key: 'properties.plan', from: '待读取', value: 'pro', changed: true },
            { key: '退出码', from: '未运行', value: '0', changed: true },
          ],
        }],
        explain: '`required` 要求每条记录都带套餐，`enum` 列出允许的值。`pro` 在清单里，省略可选的实验编号也能通过。',
        ifRemoved: '去掉 `plan` 的必填要求后，空的 `properties` 也可能通过，报表就缺少分组依据。',
        sourceUrl: 'https://github.com/iamroylim/event-contracts/blob/main/examples/tracking-plan.json',
        sourceLabel: '示例契约 ↗',
      },
      {
        tab: '改字段名',
        title: '把 `plan` 改成 `plan_name`，再运行校验',
        file: 'examples/events.jsonl 与终端命令',
        lines: lines(
          '{"event":"signup_completed","properties":{"plan_name":"pro"}}',
          ['event-contracts validate --plan examples/tracking-plan.json --events examples/events.jsonl --format jsonl', '校验', '每个非空行是一条事件'],
        ),
        states: [{
          layer: '同一份契约', kind: 'signal', badge: '命令行报告',
          entries: [
            { key: 'plan', from: 'pro', value: '缺失', changed: true, tone: 'danger' },
            { key: 'plan_name', from: '无', value: '未声明', changed: true, tone: 'danger' },
            { key: '退出码', from: '0', value: '1', changed: true, tone: 'danger' },
          ],
        }],
        explain: '`0` 表示通过，`1` 表示契约检查发现问题，`2` 表示参数、文件、编码或 JSON 解析出错。让持续集成在非零退出码时停止发布。',
        ifRemoved: '跳过校验，或只校验旧样本，接收接口即使返回 200，按 `plan` 分组的报表仍会漏掉这次套餐选择。',
        sourceUrl: 'https://github.com/iamroylim/event-contracts#install-and-run',
        sourceLabel: '命令和退出码 ↗',
      },
      {
        tab: '检查隐私',
        title: '恢复 `plan`，再加一个未声明的 `email`',
        file: '两条独立测试样本',
        lines: lines(
          ['{"event":"signup_completed","properties":{"plan":"pro","email":"demo@example.com"}}', '拒绝', 'email 不在属性清单里'],
          '{"event":"signup_completed","properties":{"plan":"pro","experiment_ids":["demo@example.com"]}}',
        ),
        states: [{
          layer: '分别校验', kind: 'memory', badge: '与正常样本对照',
          entries: [
            { key: '新增 email', from: '通过', value: '拒绝', changed: true, tone: 'danger' },
            { key: '数组里的字符串', value: '可能通过', tone: 'clear' },
          ],
        }],
        explain: '工具检查字段名和隐私分类。它能识别名为 `email` 的字段，却不会在任意字符串中查找邮箱。固定的邮箱哈希也可能用于关联用户。',
        ifRemoved: '删掉额外的 `email` 属性后，第一条恢复正常。第二条还需要业务测试，限制数组里只能出现已知实验编号。',
        sourceUrl: 'https://github.com/iamroylim/event-contracts#tracking-plan',
        sourceLabel: '隐私检查范围 ↗',
      },
      {
        tab: '检查跳转',
        title: '对照 `307` 的目标网址和可选点击记录',
        file: 'auto-redirect · GET 与响应节选',
        lines: lines(
          'GET /launch?plan=free&utm_source=partner HTTP/1.1',
          'HTTP/1.1 307 Temporary Redirect',
          ['Location: https://example.com/product?plan=pro&utm_medium=redirect&utm_campaign=product-launch&utm_source=partner', '转发', '目标固定套餐，访客指定来源'],
        ),
        states: [
          {
            layer: '目标网址', kind: 'http', badge: '参数合并',
            entries: [
              { key: 'plan', from: '访客传 free', value: '固定 pro', changed: true },
              { key: 'utm_source', from: 'shortlink', value: 'partner', changed: true },
            ],
          },
          {
            layer: '点击分析', kind: 'persisted', badge: 'CLICKS 可选',
            entries: [
              { key: '默认', value: '关闭，不写记录' },
              { key: '启用后', value: 'launch、example.com、307、时间戳' },
            ],
          },
        ],
        explain: '浏览器按 `Location` 请求目标页。访客没传的媒介和活动名沿用默认值。即使启用分析，应用写入的点击记录中也没有查询串和注册结果。',
        ifRemoved: '缺少 `Location`，浏览器无法从这份 307 响应得知下一站。关闭点击分析则不会改变跳转网址。',
        sourceUrl: 'https://github.com/iamroylim/auto-redirect#how-it-works',
        sourceLabel: '短链合并规则 ↗',
      },
    ],
  },
  'hello-github-pages-blog': {
    id: 'blog-build',
    label: '文章发布',
    sourceKind: 'example',
    sourceBadge: '本博客构建流程',
    title: '从 `hello.md` 到 `/posts/hello/`',
    modeNote: '`hello.md` 是示例文章。前两步看 Astro 怎样处理文件，后两步看 GitHub Actions 怎样运行同一构建并发布。',
    slides: [
      {
        tab: '读取文件',
        title: '内容集合检查文章开头的字段',
        file: 'src/content/blog/hello.md',
        lines: lines(
          '---',
          ['title: 你好，博客', '必填', '内容配置要求字符串'],
          'description: 记录我在这里发布的第一篇笔记。',
          'pubDate: 2026-12-27',
          'coverTheme: notes',
          'draft: false',
          '---',
          '## 今天写了什么',
        ),
        states: [{
          layer: 'src/content.config.ts', kind: 'memory', badge: 'blog 集合',
          entries: [
            { key: '文件标识', from: 'hello.md', value: 'hello', changed: true },
            { key: 'pubDate', from: '日期文本', value: 'Date 对象', changed: true },
            { key: 'draft', value: 'false' },
          ],
        }],
        explain: '`glob` 匹配 `.md` 和 `.mdx`，字段规则检查标题、摘要和日期。`getPublishedPosts()` 会排除草稿，未来的发布日期本身不会阻止发布。',
        ifRemoved: '删掉 `title` 后，字段校验会报告缺少标题，构建无法正常生成这篇文章。',
        sourceUrl: 'https://github.com/iamroylim/iamroylim.github.io/blob/main/src/content.config.ts',
        sourceLabel: '内容配置 ↗',
      },
      {
        tab: '生成页面',
        title: '用 `post.id` 确定路径，用 `render(post)` 生成正文',
        file: 'src/pages/posts/[slug].astro · 简化',
        lines: lines(
          'export async function getStaticPaths() {',
          '  const posts = await getPublishedPosts();',
          '  return posts.map((post) => ({',
          ['    params: { slug: post.id },', '路径', '这里的 slug 是 hello'],
          '    props: { post },',
          '  }));',
          '}',
          'const { post } = Astro.props;',
          'const { Content, headings } = await render(post);',
        ),
        states: [{
          layer: '构建输出', kind: 'persisted', badge: 'dist/',
          entries: [
            { key: '文章', from: 'hello', value: 'dist/posts/hello/index.html', changed: true },
            { key: 'RSS', from: '无此条目', value: 'rss.xml 新增文章链接', changed: true },
            { key: 'Sitemap', value: '子地图列出 /posts/hello/' },
          ],
        }],
        explain: '模板用 `Content` 显示正文，用 `headings` 生成目录。RSS 路由读取已发布文章，站点地图插件列出生成的页面网址。',
        ifRemoved: '缺少动态路径参数 `slug`，Astro 无法为这条记录生成正确的文章路径。RSS 有条目也不能替代文章 HTML。',
        sourceUrl: 'https://github.com/iamroylim/iamroylim.github.io/blob/main/src/pages/posts/%5Bslug%5D.astro',
        sourceLabel: '文章路由 ↗',
      },
      {
        tab: '运行构建',
        title: 'GitHub Actions 在 `build` 任务中生成站点',
        file: 'deploy.yml · build 命令',
        lines: lines(
          'pnpm install --frozen-lockfile',
          ['pnpm check && pnpm build', '检查', '前一个命令成功才开始构建'],
        ),
        states: [{
          layer: 'build 任务', kind: 'persisted', badge: '成功路径',
          entries: [
            { key: '环境', from: '新运行器', value: 'Node.js 24、pnpm 11.8.0', changed: true },
            { key: '检查', from: '待运行', value: '通过', changed: true },
            { key: '产物', from: '无', value: './dist/', changed: true },
          ],
        }],
        explain: '推送到 `main` 或手动触发 `workflow_dispatch` 后，工作流检出仓库、准备环境并按锁文件安装依赖。前两步的文章处理就在这次构建中完成。',
        ifRemoved: '跳过这条命令，就没有本次生成的 `dist/` 可供上传。若 `pnpm check` 失败，后面的构建也不会执行。',
        sourceUrl: 'https://github.com/iamroylim/iamroylim.github.io/blob/main/.github/workflows/deploy.yml',
        sourceLabel: '工作流 ↗',
      },
      {
        tab: '部署产物',
        title: '上传 `dist/`，再由 `deploy` 任务发布',
        file: 'deploy.yml · 两个任务的步骤节选',
        lines: lines(
          'jobs:',
          '  build:',
          '    steps:',
          ['      - uses: actions/upload-pages-artifact@v3', '上传', 'build 任务的最后一步'],
          '        with:',
          '          path: ./dist',
          '  deploy:',
          '    needs: build',
          '    steps:',
          '      - uses: actions/deploy-pages@v4',
        ),
        omitNote: '分别节选 build 的步骤和 deploy 的配置，省去运行环境等字段。',
        states: [{
          layer: 'GitHub Pages', kind: 'persisted', badge: '部署成功时',
          entries: [
            { key: '交接', from: '运行器上的 dist/', value: 'Pages 产物', changed: true },
            { key: 'deploy', from: '等待 build', value: '发布成功', changed: true },
            { key: 'page_url', value: 'https://iamroylim.github.io/' },
          ],
        }],
        explain: '`pages: write` 允许创建部署，`id-token: write` 允许请求 OpenID Connect（OIDC）身份令牌。GitHub 签发令牌，Pages 用它核实工作流来源。部署成功后再打开 `/posts/hello/`。',
        ifRemoved: '另一个任务无法直接读取构建运行器上的目录。省掉上传步骤，部署任务就找不到这次构建的 Pages 产物。',
        sourceUrl: 'https://github.com/actions/deploy-pages#oidc',
        sourceLabel: '部署身份验证 ↗',
      },
    ],
  },
};

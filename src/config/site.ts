export const SITE = {
  title: 'Roy Lim',
  blogTitle: '博客',
  tagline: '关于 AI Agent、增长工程与系统构建的长期笔记。',
  description: 'Roy Lim 的个人博客——记录 AI Agent 架构、上下文工程、用户增长基础设施与开发实践。',
  author: 'Roy Lim',
  handle: 'iamroylim',
  url: 'https://iamroylim.github.io',
  githubUrl: 'https://github.com/iamroylim',
  repoUrl: 'https://github.com/iamroylim/iamroylim.github.io',
  lang: 'zh-CN',
} as const;

export const NAV_LINKS = [
  { label: '博客', href: '/' },
  { label: '专栏', href: '/series/' },
  { label: '关于', href: '/about/' },
  { label: 'RSS', href: '/rss.xml' },
] as const;

export interface SeriesConfig {
  id: string;
  title: string;
  shortTitle: string;
  badgeLabel: string;
  statusLabel: string;
  totalPlanned: number;
  subtitle: string;
  description: string;
  flowLine: string;
  repoUrl?: string;
  repoLabel?: string;
  diagram: string;
  diagramAlt: string;
  diagramCaption: string;
  phases: Array<{
    id: string;
    label: string;
    title: string;
    summary: string;
    orders: number[];
  }>;
}

export const SERIES_MAP: Record<string, SeriesConfig> = {
  'industrial-agent': {
    id: 'industrial-agent',
    title: '从零搭建工业级 Agent Runtime',
    shortTitle: '工业级 Agent Runtime 系列',
    badgeLabel: 'Runtime',
    statusLabel: '已完结',
    totalPlanned: 9,
    subtitle: '用一次 sum.js 修复看懂任务提交、审批、恢复与验证',
    description:
      '浏览器提交修复请求后，谁改文件？等待审批时，Worker 可以退出吗？跟着 tiny-agent@cfd04bc 的 TypeScript 和 SQL，从一次 POST /runs 读到最终答案，再看上下文、模型调用、记忆与沙箱如何影响执行。',
    flowLine:
      '任务执行 → 跨进程通信 → 审批恢复 → 检查点与会话 → 上下文预算 → 模型路由 → 记忆与权限 → 沙箱隔离 → 编排与验证',
    repoUrl: 'https://github.com/iamroylim/tiny-agent/tree/cfd04bc0cc1f4be0e529c23249027e76d45e0421',
    repoLabel: 'iamroylim/tiny-agent',
    diagram: '/images/tiny-agent-architecture.svg',
    diagramAlt: '浏览器、API Server、Worker 与 PostgreSQL、对象存储和 Redis 的读写关系',
    diagramCaption:
      'API Server 接收请求，Worker 执行工具。数据库记录任务和事件，对象存储保存检查点，Redis 可选。',
    phases: [
      {
        id: 'macro',
        label: '卷一 · 宏观执行路径与跨进程通信',
        title: '先看全局执行顺序与跨进程通信',
        summary: '先跟踪一次修复从提交到完成，再断开 Redis 或浏览器连接，检查哪些进度能够恢复。',
        orders: [1, 2],
      },
      {
        id: 'micro',
        label: '卷二 · 五大核心模块微观拆解',
        title: '跟踪每一步保存的状态和模型收到的输入',
        summary: '从一次文件编辑开始，查看审批与续跑、会话版本、上下文预算、模型切换，以及记忆与工具权限。',
        orders: [3, 4, 5, 6, 7],
      },
      {
        id: 'evolution',
        label: '卷三 · 生产演进与工程验证',
        title: '检查工具隔离、子任务执行和故障恢复',
        summary: '查看工具进程如何读写文件，再沿子任务的调用记录和验证结果定位失败原因。',
        orders: [8, 9],
      },
    ],
  },
  'agent-ecosystem': {
    id: 'agent-ecosystem',
    title: '为什么是它：AI Agent 周边生态技术深潜',
    shortTitle: 'Agent 周边生态深潜',
    badgeLabel: '生态底座',
    statusLabel: '已完结',
    totalPlanned: 12,
    subtitle: '把大家天天用、却没人细想的 Agent 周边技术拎出来：为什么最后赢下的是它，而不是隔壁方案？',
    description:
      '做 Agent 时我们每天都在开 stream: true、塞 Markdown、切 baseURL、配 JSON Schema、挂 MCP、连 pgvector、起 Docker。本专栏用大白话、原理图、精简伪代码和可点击运行的交互 Demo，逐个拆开这些习以为常的黑盒，讲透“为什么是它不是别的技术”以及上线必踩的隐形坑。',
    flowLine:
      'SSE 与流式对比 → Markdown/增量 JSON → OpenAI 伪兼容 → BPE/缓存 → 受限解码 → 混合检索 → MCP/协议栈 → GUI/PTY/Webhook/网关',
    diagram: '/images/ecosystem/00-agent-ecosystem-map.svg',
    diagramAlt: 'AI Agent 周边生态四层 12 项核心技术全景对比图',
    diagramCaption:
      '专栏地图：从网络传输与前端渲染，到编码约束、互操作协议，再到 OS 执行与线上网关——每一层都追问“为什么选它”。',
    phases: [
      {
        id: 'wire-ui',
        label: '卷一 · 通信、呈现与模型接口',
        title: '数据怎么从模型稳稳流到屏幕',
        summary: '拆透 SSE 与 5 种流式替代方案的优劣、前端 Markdown 与半截 JSON 的流式渲染技巧，以及“OpenAI Compatible”的伪兼容裂缝。',
        orders: [1, 2, 3],
      },
      {
        id: 'encoding-retrieval',
        label: '卷二 · 编码、约束与检索底座',
        title: '模型怎么精确读懂世界并吐准格式',
        summary: '看清 BPE 分词与精确前缀缓存的隐形账单、JSON Schema 受限解码的底层状态机，以及为什么生产检索离不开混合召回。',
        orders: [4, 5, 6],
      },
      {
        id: 'interop-perception',
        label: '卷三 · 生态互操作与环境感知',
        title: 'Agent 怎么长出手和眼',
        summary: '厘清 MCP 与 CLI/OpenAPI 的边界，看懂 MCP/AG-UI/A2A/ACP 为何分成四套协议，以及浏览器/桌面操控为何首选 CDP 与无障碍树。',
        orders: [7, 8, 9],
      },
      {
        id: 'execution-ops',
        label: '卷四 · OS 执行、外部集成与生产护航',
        title: '把 Agent 放进真实系统与线上流量',
        summary: '深挖 PTY 缓冲卡死、进程组僵尸与容器隔离真相，拆解 IM Webhook 3 秒红线与幂等，以及 AI 网关的 TPM 限流与 OTel 观测。',
        orders: [10, 11, 12],
      },
    ],
  },
  'agent-eval': {
    id: 'agent-eval',
    title: 'AI Agent 评测与迭代工程：怎么证明你的 Agent 真的变聪明了？',
    shortTitle: 'Agent 评测与迭代工程',
    badgeLabel: '评测工程',
    statusLabel: '已完结',
    totalPlanned: 7,
    subtitle: '从 Pass@k 到线上回流飞轮：别再靠“感觉还行”发版，把 Agent 质量做成可量化、可回归的工程闭环',
    description:
      '改一句 Prompt 好了东墙塌了西墙、换个模型不知道是变聪明了还是变贵了、线上出了事故却没法在 CI 里复现？本专栏用大白话、原理图、精简伪代码和可单步运行的交互 Demo，从 Pass@k vs Pass^k、金标准数据集、评分器防偏差、工具轨迹验收、RAG 归因、红队安全到分层 CI/CD 门禁，系统拆解工业级 Agent 评测工程。',
    flowLine:
      'Pass@k vs Pass^k → 金标准数据集 → 评分器防偏差 → 轨迹验收 → RAG 归因 → 红队安全 → 分层 CI/CD 与线上飞轮',
    diagram: '/images/eval/00-agent-eval-map.svg',
    diagramAlt: 'AI Agent 评测与迭代工程三卷 7 篇闭环全景图',
    diagramCaption:
      '专栏地图：先立标尺（指标/数据集/评分器），再查深水区（轨迹/RAG/安全），最后接进 CI/CD 与线上坏例飞轮。',
    phases: [
      {
        id: 'eval-foundation',
        label: '卷一 · 建立标尺：指标、数据集与评分器',
        title: '先把“到底有没有变好”量化清楚',
        summary: '破除靠体感调优的幻觉：看清 Pass@k 与 Pass^k 的本质差别，学会从冷启动与线上 Bad Case 建回归集，并拆解 LLM-as-a-Judge 常见偏差。',
        orders: [1, 2, 3],
      },
      {
        id: 'eval-deep',
        label: '卷二 · 深水验收：轨迹、RAG 与红队安全',
        title: '不只看最后一句答对没，查清过程与边界',
        summary: '用轨迹评测抓出瞎调工具与越权副作用，把 RAG 的检索漏召回与生成幻觉彻底拆开，并把提示词注入做成自动化安全红线。',
        orders: [4, 5, 6],
      },
      {
        id: 'eval-loop',
        label: '卷三 · 工程闭环：CI/CD 门禁与线上飞轮',
        title: '不烧爆账单，让评测每天自动跑起来',
        summary: '用 PR 极速门禁 + 夜间全量回归 + Holdout 隔离 + 线上点踩自动回流，把评测从一次性 PPT 变成团队日常肌肉记忆。',
        orders: [7],
      },
    ],
  },
};

export const SERIES_LIST: SeriesConfig[] = Object.values(SERIES_MAP);

export interface ProjectItem {
  name: string;
  href: string;
  summary: string;
  stack: string;
  postHref?: string;
  postLabel?: string;
}

export const PROJECTS: ProjectItem[] = [
  {
    name: 'tiny-agent',
    href: 'https://github.com/iamroylim/tiny-agent',
    summary: '控制面与执行面解耦的持久化 Agent Runtime。',
    stack: 'TypeScript',
    postHref: '/series/industrial-agent/',
    postLabel: '专栏',
  },
  {
    name: 'event-contracts',
    href: 'https://github.com/iamroylim/event-contracts',
    summary: '上线前拦截埋点 Schema 漂移与隐私泄漏。',
    stack: 'Python',
    postHref: '/posts/event-contracts-and-privacy-attribution/',
    postLabel: '笔记',
  },
  {
    name: 'growth-skills',
    href: 'https://github.com/iamroylim/growth-skills',
    summary: '面向增长工程的可测试 Agent Skills。',
    stack: 'Skills',
  },
  {
    name: 'auto-redirect',
    href: 'https://github.com/iamroylim/auto-redirect',
    summary: '边缘短链与隐私最小化点击归因。',
    stack: 'Workers',
  },
  {
    name: 'seo-playbook',
    href: 'https://github.com/iamroylim/seo-playbook',
    summary: '面向 AI 与 SaaS 产品的技术 SEO 手册。',
    stack: 'Handbook',
    postHref: '/posts/ai-saas-seo-playbook/',
    postLabel: '文章',
  },
  {
    name: 'vercel/ai #17888',
    href: 'https://github.com/vercel/ai/pull/17888',
    summary: 'Vercel AI SDK Zod 4 record Schema 修复。',
    stack: 'PR',
  },
];

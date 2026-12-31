export const SITE = {
  title: 'Roy Lim',
  blogTitle: '博客',
  tagline: '记录 AI Agent 怎样执行任务、怎样评测，以及网站如何统计访问与注册。',
  description: 'Roy Lim 的个人博客——记录 AI Agent 怎样执行任务、连接工具与做评测，以及网站如何配置收录与统计访问注册。',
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
    shortTitle: 'Agent Runtime',
    badgeLabel: 'Runtime',
    statusLabel: '已完结',
    totalPlanned: 10,
    subtitle: '用一次 sum.js 修复看懂任务提交、审批、恢复与验证',
    description:
      '浏览器提交修复请求后，谁改文件？等待审批时，Worker 可以退出吗？跟着 tiny-agent@cfd04bc 的 TypeScript 和 SQL，从 00 前言的数据结构地图出发，沿一次 POST /runs 读到最终答案，再看上下文、模型调用、记忆与沙箱如何影响执行。',
    flowLine:
      '数据结构与变量词典 → 任务执行 → 跨进程通信 → 审批恢复 → 检查点与会话 → 上下文预算 → 模型路由 → 记忆与权限 → 沙箱隔离 → 编排与验证',
    repoUrl: 'https://github.com/iamroylim/tiny-agent/tree/cfd04bc0cc1f4be0e529c23249027e76d45e0421',
    repoLabel: 'iamroylim/tiny-agent',
    diagram: '/images/tiny-agent-architecture.svg',
    diagramAlt: '浏览器、API Server、Worker 与 PostgreSQL、对象存储和 Redis 的读写关系',
    diagramCaption:
      'API Server 接收请求，Worker 执行工具。数据库记录任务和事件，对象存储保存检查点，Redis 可选。',
    phases: [
      {
        id: 'preface',
        label: '卷零 · 读前总览',
        title: '先认清数据结构、存储位置与高频变量名',
        summary: '进入源码细节前，用一张四层存储地图、交互对照面板和变量词典，对齐 Worker 内存、PostgreSQL、对象存储与 Redis。',
        orders: [0],
      },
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
    title: 'Agent 的模型接口、数据处理与工具执行',
    shortTitle: '接口与工具执行',
    badgeLabel: '接口与执行',
    statusLabel: '已完结',
    totalPlanned: 12,
    subtitle: '从一次查询错误码与修改文件的请求出发，跟踪模型收到什么、浏览器显示什么，以及程序如何执行工具。',
    description:
      '发送一次请求后，HTTP 响应怎样分块流回浏览器？前端怎样在内容未收完时更新页面？文本怎样转成 Token、JSON 怎样约束格式、关键词与向量怎样合并检索，以及程序如何通过 MCP、浏览器接口、终端进程与 Webhook 完成一次操作？本专栏用真实报文、最小代码和可步进演示逐层拆开每一步的输入和输出。',
    flowLine:
      'HTTP 流式响应 → 页面渲染 → 模型接口 → Token 与缓存 → 结构化输出 → 混合检索 → MCP 与协议 → 浏览器与进程执行 → Webhook 与用量控制',
    diagram: '/images/ecosystem/00-agent-ecosystem-map.svg',
    diagramAlt: 'Agent 模型接口、数据处理、协议连接与程序执行 12 项机制总览图',
    diagramCaption:
      '按数据流向组织的 12 篇内容：从 HTTP 流式响应与页面展示，到编码检索与协议连接，再到进程执行、外部事件与用量观测。',
    phases: [
      {
        id: 'wire-ui',
        label: '卷一 · HTTP 流式响应、页面渲染与模型接口',
        title: '接收响应、更新页面并解析工具调用',
        summary: '查看 SSE 字节流怎样分帧与取消、未闭合 Markdown/JSON 怎样预览，以及 Chat Completions 与 Responses 怎样返回并行工具参数。',
        orders: [1, 2, 3],
      },
      {
        id: 'encoding-retrieval',
        label: '卷二 · 文本编码、结构化输出与文档检索',
        title: '转换 Token、约束输出并合并检索结果',
        summary: '查看文本怎样通过 BPE 变成 Token 与影响前缀缓存、JSON Schema 与受限解码如何约束结构，以及关键词和向量检索如何按租户过滤并合并排名。',
        orders: [4, 5, 6],
      },
      {
        id: 'interop-perception',
        label: '卷三 · 工具接入、多方协议与浏览器定位',
        title: '连接外部工具、其他 Agent 与页面元素',
        summary: '对照 MCP 与命令行调用的数据流，区分 MCP、AG-UI、A2A、ACP 各自的通信双方，以及页面布局变化时如何通过无障碍树稳定定位元素。',
        orders: [7, 8, 9],
      },
      {
        id: 'execution-ops',
        label: '卷四 · 命令执行、平台事件与用量观测',
        title: '管理子进程、处理重试并统计耗时与额度',
        summary: '查看子进程输出缓冲、进程组终止与文件访问限制，处理飞书与 Slack 事件验签与重复投递，以及按 Token 限流、流式超时与 OpenTelemetry 追踪。',
        orders: [10, 11, 12],
      },
    ],
  },
  'agent-eval': {
    id: 'agent-eval',
    title: 'AI Agent 评测：如何判断一次修改有没有改善结果',
    shortTitle: 'Agent 评测工程',
    badgeLabel: '评测工程',
    statusLabel: '已完结',
    totalPlanned: 7,
    subtitle: '同一个签收 9 天的订单运行 5 次，4 次拒退、1 次误退——怎样记录错误、计算成功率并决定能否发布？',
    description:
      '修改提示词或模型后，怎样判断新版本比旧版本更可靠？本专栏从具体订单与知识库用例出发，用可复算的公式、结构化代码和步进演示，依次讲清多次运行成功率、回归数据集分组、代码与模型评分校验、工具轨迹核对、检索与生成拆分诊断、权限与注入测试，以及 GitHub Actions 中的发布门禁。',
    flowLine:
      '多次运行成功率 → 评测用例与分组 → 评分器与一致性 → 工具调用轨迹 → 检索与生成诊断 → 权限与注入测试 → CI 发布检查',
    diagram: '/images/eval/00-agent-eval-map.svg',
    diagramAlt: 'AI Agent 评测五步数据流程：准备用例、重复运行、逐次评分、核对过程与发布判定',
    diagramCaption:
      '按一次评测运行的顺序组织：先准备固定用例与运行统计，再检查评分一致性、工具轨迹、检索与安全，最后接入发布检查。',
    phases: [
      {
        id: 'eval-foundation',
        label: '卷一 · 定义成功条件：指标、评测集与评分器',
        title: '用固定输入和可复算指标衡量变化',
        summary: '区分至少成功一次与全部成功，把线上错误转为带固定返回值的开发集与留出集用例，并用换序复核与 Cohen κ 检查评分一致性。',
        orders: [1, 2, 3],
      },
      {
        id: 'eval-deep',
        label: '卷二 · 检查运行过程：轨迹、检索与权限测试',
        title: '分别核对工具调用、知识召回和权限边界',
        summary: '检查 Agent 是否只修改了目标订单、拆开检索排名与回答忠实度，并验证外发指令与越权查询拦截以及正常请求误拒率。',
        orders: [4, 5, 6],
      },
      {
        id: 'eval-loop',
        label: '卷三 · 发布前后重复验证：CI 检查与线上回归',
        title: '按退出码阻断回归并审核补充新用例',
        summary: '在 GitHub Actions 中对照基线与候选结果决定合并、复核或阻断，发布后核对灰度指标，经人工脱敏确认后再合入回归集。',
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
    summary: '提交任务、执行工具并保存可恢复进度的 Agent Runtime。',
    stack: 'TypeScript',
    postHref: '/series/industrial-agent/',
    postLabel: '专栏',
  },
  {
    name: 'event-contracts',
    href: 'https://github.com/iamroylim/event-contracts',
    summary: '离线检查埋点事件名、字段类型和隐私分类的校验工具。',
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
    summary: '基于 Cloudflare Workers 的短链跳转与可选基础点击记录。',
    stack: 'Workers',
  },
  {
    name: 'seo-playbook',
    href: 'https://github.com/iamroylim/seo-playbook',
    summary: '面向 AI 与 SaaS 产品的技术 SEO 检查清单与手册。',
    stack: 'Handbook',
    postHref: '/posts/ai-saas-seo-playbook/',
    postLabel: '文章',
  },
  {
    name: 'vercel/ai #17888',
    href: 'https://github.com/vercel/ai/pull/17888',
    summary: '修复 Vercel AI SDK 转换 Zod 4 record Schema 时覆盖 additionalProperties 的问题。',
    stack: 'PR',
  },
];

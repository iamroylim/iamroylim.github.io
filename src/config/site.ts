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
  subtitle: string;
  description: string;
  repoUrl: string;
  repoLabel: string;
  diagram: string;
  diagramAlt: string;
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
    subtitle: '以开源项目 tiny-agent 为蓝本：从宏观拓扑到核心模块与跨模块连接协议',
    description:
      '不写 50 行玩具 while 循环。本系列先立宏观拓扑与跨模块连接协议，再逐层深入运行内核、Git 式状态存储、上下文工程、模型网关、记忆与防注入，最后讨论沙箱/多模态演进与多 Agent 编排和故障注入验收。',
    repoUrl: 'https://github.com/iamroylim/tiny-agent',
    repoLabel: 'iamroylim/tiny-agent',
    diagram: '/images/tiny-agent-architecture.svg',
    diagramAlt: 'Tiny Agent 控制面、状态枢纽与执行面宏观解耦架构图',
    phases: [
      {
        id: 'macro',
        label: '卷一 · 宏观架构与跨模块连接',
        title: '先看全景与模块间的动脉',
        summary: '建立全局架构地图，并把 Control ↔ PG ↔ Redis ↔ OSS ↔ Worker ↔ 浏览器之间的实时通信和真实数据流彻底看透。',
        orders: [1, 2],
      },
      {
        id: 'micro',
        label: '卷二 · 五大核心模块微观拆解',
        title: '钻进每个子系统的状态机与工程边界',
        summary: '逐篇拆解运行内核、Git 式多轮存储、上下文工程、模型网关降级路由以及可撤回长期记忆与防提示词注入。',
        orders: [3, 4, 5, 6, 7],
      },
      {
        id: 'evolution',
        label: '卷三 · 生产演进与工程验证',
        title: '走向重型多模态平台与可复现验收闭环',
        summary: '从轻量沙箱演进到可休眠 MicroVM 与零拷贝资产指针，再用多 Agent 编排、七维透视和 20 项故障注入实验证明系统可靠。',
        orders: [8, 9],
      },
    ],
  },
};

export interface ProjectItem {
  name: string;
  href: string;
  summary: string;
  stack: string;
  highlight?: string;
  postHref?: string;
  postLabel?: string;
  featured?: boolean;
}

export const FOCUS_AREAS = [
  {
    index: '01',
    title: '生产级 AI Agent 架构',
    summary:
      '把概率性的模型推理收束到确定的分布式运行时：控制面/执行面解耦、租约与 epoch 防脑裂、KV Cache 友好的上下文预算，以及面向真实副作用的审批与沙箱隔离。',
  },
  {
    index: '02',
    title: '增长基础设施与数据可信度',
    summary:
      '增长的复利来自获客、归因、度量与实验四环咬合。从边缘短链与隐私最小化归因，到 CI 拦截埋点 Schema 漂移与技术 SEO 工程化，让每次业务决策都建立在干净数据之上。',
  },
  {
    index: '03',
    title: '系统不变式与工程杠杆',
    summary:
      '好的架构应当让缺陷在上线前暴露。通过可复现的故障注入实验、确定性评测矩阵与可复用工具链，把隐性工程经验沉淀为团队可验证、可继承的系统资产。',
  },
] as const;

export const TECH_STACK = [
  'TypeScript',
  'Go',
  'Python',
  'PostgreSQL',
  'Redis',
  'S3 / OSS',
  'Cloudflare Workers',
  'Firecracker / Sandbox',
  'Astro',
] as const;

export const PROJECTS: ProjectItem[] = [
  {
    name: 'tiny-agent',
    href: 'https://github.com/iamroylim/tiny-agent',
    summary:
      '以生产不变式为目标打造的 TypeScript Agent Runtime：控制面与执行面零直连解耦、PostgreSQL 租约与 epoch 防脑裂、OSS 不可变快照、四级确定性上下文裁剪及分层沙箱。',
    stack: 'TypeScript · MIT',
    highlight: '163 项测试 · 20 项故障注入实验',
    postHref: '/series/',
    postLabel: '配套 9 篇专栏 →',
    featured: true,
  },
  {
    name: 'event-contracts',
    href: 'https://github.com/iamroylim/event-contracts',
    summary: '离线埋点契约校验 CLI 与类型化 API，将 Schema 漂移与隐私字段泄漏拦截在上线前的 CI 阶段。',
    stack: 'Python',
    highlight: 'v0.1.0 · 56 项测试',
    postHref: '/posts/event-contracts-and-privacy-attribution/',
    postLabel: '相关笔记 →',
  },
  {
    name: 'growth-skills',
    href: 'https://github.com/iamroylim/growth-skills',
    summary: '把增长工程沉淀为可安装、可测试的 Agent Skills：覆盖 SEO 审计、趋势发现、度量契约与隐私安全归因链接。',
    stack: 'Agent Skills',
    highlight: 'v0.2.0 · 47 项测试',
  },
  {
    name: 'auto-redirect',
    href: 'https://github.com/iamroylim/auto-redirect',
    summary: '部署在 Cloudflare Workers 边缘节点的配置驱动短链与隐私最小化点击归因系统，具备确定性参数优先级。',
    stack: 'Cloudflare Workers',
    highlight: 'v0.1.0 · 28 项测试',
  },
  {
    name: 'seo-playbook',
    href: 'https://github.com/iamroylim/seo-playbook',
    summary: '面向 AI 工具、SaaS 与多产品矩阵站点的技术 SEO 工程手册，体系化拆解索引架构、语义簇与实验归因。',
    stack: 'Handbook',
    postHref: '/posts/ai-saas-seo-playbook/',
    postLabel: '实战拆解 →',
  },
  {
    name: 'vercel/ai #17888',
    href: 'https://github.com/vercel/ai/pull/17888',
    summary: '向 Vercel AI SDK 贡献修复 PR，解决 Zod 4 record 转 JSON Schema 时丢失值类型约束导致的静默拒绝缺陷。',
    stack: 'Open Source PR',
    highlight: 'Vercel AI SDK',
  },
  {
    name: 'sparrow',
    href: 'https://github.com/iamroylim/sparrow',
    summary: '渐进式 Agent Runtime 演进原型，记录从最小可执行循环一步步拆出生产状态机与持久化边界的架构路径。',
    stack: 'TypeScript',
    highlight: '架构演进原型',
  },
];

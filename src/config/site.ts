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

export const PROJECTS = [
  {
    name: 'tiny-agent',
    href: 'https://github.com/iamroylim/tiny-agent',
    summary: '轻量、可持久化且可观测的 TypeScript Agent Runtime：控制面/执行面解耦、检查点与分层沙箱。',
    stack: 'TypeScript',
  },
  {
    name: 'event-contracts',
    href: 'https://github.com/iamroylim/event-contracts',
    summary: '离线 Python CLI 与类型化 API，在上线前捕获埋点 Schema 漂移与隐私字段泄漏。',
    stack: 'Python',
  },
  {
    name: 'growth-skills',
    href: 'https://github.com/iamroylim/growth-skills',
    summary: '面向增长工程的可安装、可测试 Agent Skills：SEO 审计、趋势发现、度量契约与隐私安全归因链接。',
    stack: 'Agent Skills',
  },
  {
    name: 'auto-redirect',
    href: 'https://github.com/iamroylim/auto-redirect',
    summary: '运行在 Cloudflare Workers 上的配置驱动短链与最小化隐私点击归因系统。',
    stack: 'Cloudflare Workers',
  },
  {
    name: 'seo-playbook',
    href: 'https://github.com/iamroylim/seo-playbook',
    summary: '面向 AI 工具、SaaS 与多产品矩阵站点的实用技术 SEO 手册。',
    stack: 'Handbook',
  },
] as const;

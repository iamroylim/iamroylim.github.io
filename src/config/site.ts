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
  { label: '关于', href: '/about/' },
  { label: 'RSS', href: '/rss.xml' },
] as const;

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

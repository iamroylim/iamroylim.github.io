import type { SeriesGuide } from '../types';

export const industrialAgentGuide: SeriesGuide = {
  primer: {
    ariaLabel: '读源码前先认清这 4 组词',
    kicker: '读懂这次 sum.js 修复需要的 4 组概念',
    items: [
      {
        title: '1. 任务 · `runs`',
        desc: '每次提交都会得到一个任务 ID。API Server 把状态写进数据库的 `runs` 表，Worker 从表中选出可执行的任务。带同一个幂等键重试相同请求，仍会得到原 ID。',
      },
      {
        title: '2. 执行进度 · `LoopState`',
        desc: '等待编辑审批时，`stepsUsed` 已是 4，`toolHistory` 只有 3 条记录。第 4 次调用还在 `pendingToolCall` 里，文件仍是原来的减法。',
      },
      {
        title: '3. 执行权 · 租约',
        desc: '每次认领，数据库里的 `lease_version` 加 1。`lease_expires_at` 记录本次执行权的到期时间。默认有效期 15 秒，Worker 每 5 秒尝试续租。',
      },
      {
        title: '4. 检查点 · 进度通知',
        desc: '检查点把循环状态和文件一起保存，数据库用 `checkpoint_path` 记录路径。可选的 Redis 加快跨进程通知。浏览器通过 SSE 长连接接收进度，断线后可补读数据库事件。',
      },
    ],
  },
  macroStrip: {
    ariaLabel: '一条任务的 5 步最小执行链',
    kicker: '一次请求的 5 个阶段 · 点击查看对应章节',
    note: '进度由浏览器长连接通知，最终结果随时可从数据库与快照读取',
    nodes: [
      {
        step: '01',
        title: '提交任务',
        tag: 'api/server.ts:205',
        desc: '浏览器发请求，服务端写库并返回任务 ID',
        href: '/posts/tiny-agent-architecture/',
      },
      {
        step: '02',
        title: '通知 Worker',
        tag: 'infra/event-bus.ts:194',
        desc: '先在进程内唤醒，Redis 可用时再广播任务 ID',
        href: '/posts/agent-realtime-sse-and-redis-bellringer/',
      },
      {
        step: '03',
        title: 'Worker 认领任务',
        tag: 'infra/db.ts:183',
        desc: '锁定一条可执行任务，租约版本加 1',
        href: '/posts/agent-realtime-sse-and-redis-bellringer/',
      },
      {
        step: '04',
        title: '决策、执行与审批',
        tag: 'core/runtime.ts',
        desc: '保存工具提案，等待审批时释放执行名额',
        href: '/posts/durable-agent-runtime-notes/',
      },
      {
        step: '05',
        title: '保存结果与会话版本',
        tag: 'worker/worker.ts:564',
        desc: '写入答案和验证结果，满足条件时推进会话版本',
        href: '/posts/agent-git-session-and-snapshot-storage/',
      },
    ],
  },
  deckAriaLabel: '宏观源码单步导览',
  diagramFoldSummary: '查看 API、Worker 与各类存储之间的数据流',
  chapterChipsLabel: '精读源码',
  chapterDeckBadge: '含源码讲解',
  lab: {
    anchorLabel: '本地运行练习 ↓',
    kicker: '边读源码边实跑 · 需 Node.js 24+',
    title: '在本地打开控制台对照真实数据',
    desc: '首次安装依赖需要联网。练习使用内嵌数据库 PGlite、本地目录和固定的 mock 脚本，**无需单独安装 PostgreSQL、Redis 或配置模型密钥**。',
    code: `git clone https://github.com/iamroylim/tiny-agent
cd tiny-agent && git checkout cfd04bc
npm ci --ignore-scripts
TINY_MODEL=mock npm run dev`,
    checkKicker: '启动后按顺序核对这 4 个现象',
    checks: [
      '打开 `http://127.0.0.1:4317/#demo`，保留默认配置，选择「连续运行」，点击「运行练习」。',
      '等到第 4 步 `edit_file`，此时前三个工具已执行，审批前的文件仍是 `a - b`。',
      '点击「批准本次」，查看第二次认领。接口的 `leaseVersion` 从 1 变为 2，编辑沿用第 4 步。',
      '核对 `stepsUsed = 6`、`toolHistory.length = 5` 和回答 `Verified both cases.`。',
    ],
  },
};

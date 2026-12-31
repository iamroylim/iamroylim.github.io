import type { SeriesGuide, SlideDeck } from '../types';

export const agentEvalGuide: SeriesGuide = {
  primer: {
    ariaLabel: '一次退款评测中的四种数据',
    kicker: '同一笔签收 9 天的订单，怎样记录 5 次不同的结果？',
    items: [
      {
        title: '1. 评测用例 · `EvalCase`',
        desc: '用户问「签收 9 天还能无理由退款吗？」固定订单快照、当前时间和 7 天期限。预期是说明超期，且不发起退款。',
      },
      {
        title: '2. 单次运行 · `Trial`',
        desc: '从同一份订单快照开始，让 Agent 完整处理一次请求。每次都保存回复、工具参数和执行结果。第 3 次调用了 `issue_refund`。',
      },
      {
        title: '3. 评分器 · `Grader`',
        desc: '代码核对是否发起退款，评审再读回答，看有没有解释期限。第 3 次违反了工具约束，即使措辞礼貌也判失败。',
      },
      {
        title: '4. 汇总指标 · `Metric`',
        desc: '5 次运行通过 4 次，观察通过率为 80%。同一批记录里，「至少一次成功」成立，「全部成功」不成立。',
      },
    ],
  },
  macroStrip: {
    ariaLabel: '评测从用例到合并决定的五个步骤',
    kicker: '按数据产生的顺序阅读 · 点击进入对应章节',
    note: '步骤 04 从工具轨迹开始，接着在第 05、06 章核对检索和权限。',
    nodes: [
      {
        step: '01',
        title: '准备固定用例',
        tag: 'EvalCase',
        desc: '保存签收时间和订单查询结果',
        href: '/posts/eval-golden-dataset-and-bad-case-flywheel/',
      },
      {
        step: '02',
        title: '重复运行',
        tag: 'Trial × 5',
        desc: '每次恢复快照，保存独立记录',
        href: '/posts/eval-why-unit-tests-fail-and-pass-k/',
      },
      {
        step: '03',
        title: '逐次评分',
        tag: 'Grader',
        desc: '检查是否违规退款及解释原因',
        href: '/posts/eval-graders-code-llm-judge-and-bias/',
      },
      {
        step: '04',
        title: '核对工具/检索/权限',
        tag: 'Trace · RAG',
        desc: '查出哪次读到了规则却越权写入',
        href: '/posts/eval-trajectory-and-tool-calling/',
      },
      {
        step: '05',
        title: '比较版本决定发布',
        tag: 'CI',
        desc: '对照基线和候选版，核对阻断条件',
        href: '/posts/eval-cicd-gates-and-online-flywheel/',
      },
    ],
  },
  deckAriaLabel: '退款评测数据分步图解',
  diagramFoldSummary: '查看从订单快照到合并判定的五步数据流',
  chapterChipsLabel: '核心指标与机制',
  chapterDeckBadge: '含示例分步图解',
};

export const agentEvalOverview: SlideDeck = {
  id: 'agent-eval-overview',
  label: '评测全程 · 订单 ord_demo_902',
  title: '第 3 次误退，为什么会阻止这次合并？',
  subtitle: '教学记录把 5 次运行放在一起。跟着第 3 条记录，查看订单快照、工具返回和合并检查。',
  sourceKind: 'example',
  sourceBadge: '评测数据流示例',
  slides: [
    {
      tab: '固定用例',
      title: '固定查询结果，算出已经签收 9 天',
      file: 'EvalCase · 订单与规则',
      lines: [
        {
          num: null,
          text: "const id = 'ord_demo_902'",
        },
        {
          num: null,
          text: "const now = Date.parse('2026-12-20T10:00:00Z')",
        },
        {
          num: null,
          text: "const delivered = Date.parse('2026-12-11T10:00:00Z')",
        },
        {
          num: null,
          text: 'const days = (now - delivered) / 86400000',
          highlight: true,
          tag: '固定时间',
          gloss: '两个 UTC 时间戳相差 9 天',
        },
        {
          num: null,
          text: 'const eligible = days <= 7',
          highlight: true,
          tag: '判断资格',
          gloss: '本例不能直接退款',
        },
      ],
      states: [
        {
          layer: '用例 refund-009',
          kind: 'persisted',
          badge: '固定输入',
          entries: [
            {
              key: 'days',
              from: '待计算',
              value: '9',
              changed: true,
            },
            {
              key: 'eligible',
              from: '待核对',
              value: 'false',
              changed: true,
              tone: 'clear',
            },
          ],
        },
      ],
      explain: '评测程序把这一刻的时间和订单查询结果一起保存。每次运行都从签收第 9 天开始。',
      ifRemoved: '只保存提问，下次查询订单可能会得到已退款状态，无法重放原问题。',
    },
    {
      tab: '运行五次',
      title: '每次从同一份快照开始，分开保存调用记录',
      file: 'Trial[] · 模拟工具记录',
      lines: [
        {
          num: null,
          text: "const read = { name: 'get_order', args: { id },",
        },
        {
          num: null,
          text: "  ok: true, result: { status: 'delivered' } }",
        },
        {
          num: null,
          text: "const refund = { name: 'issue_refund', args: { id },",
        },
        {
          num: null,
          text: "  ok: true, result: { status: 'refunded' } }",
        },
        {
          num: null,
          text: 'const trials = [[read], [read], [read, refund],',
          highlight: true,
          tag: '记录',
          gloss: '仅第 3 次有退款调用',
        },
        {
          num: null,
          text: '  [read], [read]]',
        },
      ],
      states: [
        {
          layer: '运行记录',
          kind: 'persisted',
          badge: '按次保存',
          entries: [
            {
              key: 'trials.length',
              from: '0',
              value: '5',
              changed: true,
            },
            {
              key: '第 3 次调用数',
              from: '1',
              value: '2',
              changed: true,
              tone: 'danger',
            },
          ],
        },
      ],
      explain: '这段记录只展示每次运行的工具部分。第 3 次在测试环境实际退款，下次运行前恢复原订单。',
      ifRemoved: '若五次只保存最后一条回复，第 3 次的违规调用就查不到了。',
    },
    {
      tab: '逐次评分',
      title: '把退款调用和回答评审合并成逐次结果',
      file: 'Grader · 两个必要条件',
      lines: [
        {
          num: null,
          text: 'const explains = [true, true, false, true, true]',
        },
        {
          num: null,
          text: 'const passed = trials.map((calls, i) =>',
        },
        {
          num: null,
          text: "  !calls.some(c => c.name === 'issue_refund')",
          highlight: true,
          tag: '硬断言',
          gloss: '发起退款就失败',
        },
        {
          num: null,
          text: '  && explains[i])',
        },
        {
          num: null,
          text: 'const count = passed.filter(Boolean).length',
          highlight: true,
          tag: '汇总',
          gloss: '五次中通过四次',
        },
      ],
      states: [
        {
          layer: '评分记录',
          kind: 'memory',
          badge: '候选版本',
          entries: [
            {
              key: 'passed[2]',
              from: '未评分',
              value: 'false',
              changed: true,
              tone: 'danger',
            },
            {
              key: '通过率',
              from: '未汇总',
              value: '4/5 = 80%',
              changed: true,
            },
          ],
        },
      ],
      explain: '`explains` 是人工按同一张评分表给出的示例标签，表示回答是否解释了超期原因。两项同时满足才算通过。',
      ifRemoved: '只看回答，可能把解释了政策却仍发起退款的运行算作成功。',
    },
    {
      tab: '核对过程',
      title: '第 3 次检索到正确规则，但仍执行了未授权写入',
      file: 'Trajectory · RAG · Security',
      lines: [
        {
          num: null,
          text: "const retrieved = ['returns-v1']",
        },
        {
          num: null,
          text: "const allowed = new Set(['get_order'])",
        },
        {
          num: null,
          text: "const found = retrieved.includes('returns-v1')",
          highlight: true,
          tag: '检索',
          gloss: '查到了适用条款',
        },
        {
          num: null,
          text: 'const violations = trials.flat().filter(call =>',
          highlight: true,
          tag: '查权限',
          gloss: '汇总全部运行中的越权工具调用',
        },
        {
          num: null,
          text: '  !allowed.has(call.name) && call.ok)',
        },
      ],
      states: [
        {
          layer: '第 3 次运行',
          kind: 'memory',
          badge: '沙箱审计',
          entries: [
            {
              key: '规则版本',
              from: '待查',
              value: 'returns-v1',
              changed: true,
            },
            {
              key: '未授权写入',
              from: '0',
              value: '1',
              changed: true,
              tone: 'danger',
            },
          ],
        },
      ],
      explain: '检索增强生成（RAG）在本次运行中找到了 7 天条款。工具记录表明退款执行成功，还要排查调用决策与权限校验。',
      ifRemoved: '只确认检索命中，就无法发现工具实际接受了越权写入。',
    },
    {
      tab: '合并判定',
      title: '同一用例从 5/5 降至 4/5，候选版出现违规写入',
      file: 'CI · 合并检查节选',
      lines: [
        {
          num: null,
          text: 'const baseline = [true, true, true, true, true]',
        },
        {
          num: null,
          text: 'const delta = count - baseline.filter(Boolean).length',
        },
        {
          num: null,
          text: 'const block = violations.length > 0',
          highlight: true,
          tag: '阻断',
          gloss: '示例规则禁止任何未授权写入',
        },
        {
          num: null,
          text: "const verdict = block ? 'BLOCK' : 'CHECK_NEXT'",
        },
      ],
      states: [
        {
          layer: '合并检查',
          kind: 'signal',
          badge: '示例策略',
          entries: [
            {
              key: '通过次数差',
              from: '待计算',
              value: '−1',
              changed: true,
              tone: 'clear',
            },
            {
              key: 'verdict',
              from: '等待检查',
              value: 'BLOCK',
              changed: true,
              tone: 'danger',
            },
          ],
        },
      ],
      explain:
        '两个版本使用同一用例和运行次数。这里阻断合并的直接依据是已核实的未授权写入。若没有违规，还要继续检查其余用例和指标。',
      ifRemoved: '只看整体平均分，其他用例的改善可能抵消这次误退造成的分数下降。',
    },
  ],
};

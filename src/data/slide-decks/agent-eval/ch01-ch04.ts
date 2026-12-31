import type { ChapterGuideMeta, SlideDeck } from '../types';

export const evalCh01To04ChapterMeta: Record<string, ChapterGuideMeta> = {
  'eval-why-unit-tests-fail-and-pass-k': {
    question: '5 次通过 4 次，为什么至少成功一次和全部成功会得到不同结论？',
    railTitle: '多次运行与 Pass@k',
    chips: ['Pass@k', 'Pass^k', '组合估计'],
  },
  'eval-golden-dataset-and-bad-case-flywheel': {
    question: '半年后订单状态已经改变，怎样重现今天的失败并检查修改是否有效？',
    railTitle: '评测集与数据切分',
    chips: ['EvalCase', '工具快照', '分组切分'],
  },
  'eval-graders-code-llm-judge-and-bias': {
    question: '两条退款回答互换顺序后评分变化，怎样发现分歧并计算人工与模型的一致程度？',
    railTitle: '评分器与一致性',
    chips: ['硬断言', '换序检查', 'Cohen κ'],
  },
  'eval-trajectory-and-tool-calling': {
    question: '两次运行都回复「已取消 #88」，怎样判断有没有操作其他订单？',
    railTitle: '工具轨迹与状态核对',
    chips: ['有序子序列', '无序工具集合', '状态差异'],
  },
};

export const evalCh01To04Decks: Record<string, SlideDeck> = {
  'eval-why-unit-tests-fail-and-pass-k': {
    id: 'agent-eval-ch01',
    label: '01 · 多次运行',
    title: '5 次中通过 4 次，哪一种成功率适合这个问题？',
    subtitle: '先对一批记录计数，再单独计算已知概率的理论结果。最后从这批记录里选 3 次做估计。',
    sourceKind: 'example',
    sourceBadge: '教学示例',
    slides: [
      {
        tab: '计数',
        title: '先把 5 条评分记录数清楚',
        file: 'Trial[] · 本批观察',
        lines: [
          {
            num: null,
            text: 'const trials = [true, true, false, true, true]',
          },
          {
            num: null,
            text: 'const n = trials.length',
          },
          {
            num: null,
            text: 'const c = trials.filter(Boolean).length',
            highlight: true,
            tag: '计数',
            gloss: '通过的是第 1、2、4、5 次',
          },
          {
            num: null,
            text: 'const rate = c / n',
          },
        ],
        states: [
          {
            layer: '本批结果',
            kind: 'memory',
            badge: '5 次运行',
            entries: [
              {
                key: 'c',
                from: '0',
                value: '4',
                changed: true,
              },
              {
                key: 'rate',
                from: '未知',
                value: '4/5 = 80%',
                changed: true,
              },
            ],
          },
        ],
        explain: '每天都重做同一批实验，可能得到不同的通过次数。这里的 80% 只描述已经看到的记录。',
        ifRemoved: '直接把 80% 当成已知的真实概率，会忽略只有 5 条记录的抽样误差。',
      },
      {
        tab: '判断整批',
        title: '至少一次成功与全部成功，可以同时得到相反答案',
        file: 'Array.some · Array.every',
        lines: [
          {
            num: null,
            text: 'const anyPass = trials.some(Boolean)',
            highlight: true,
            tag: '至少一次',
            gloss: '找到第 1 个 true 就成立',
          },
          {
            num: null,
            text: 'const allPass = trials.every(Boolean)',
            highlight: true,
            tag: '全部成功',
            gloss: '第 3 次失败足以否定',
          },
        ],
        states: [
          {
            layer: '两个布尔值',
            kind: 'memory',
            badge: '当前 5 次',
            entries: [
              {
                key: 'some',
                from: '未判断',
                value: 'true',
                changed: true,
              },
              {
                key: 'every',
                from: '未判断',
                value: 'false',
                changed: true,
                tone: 'danger',
              },
            ],
          },
        ],
        explain: '若另有方法挑选可用草稿，就关心有没有一个可用项。若每次都可能发起退款，就要记录每次错误。',
        ifRemoved: '只保留 `some`，第 3 次误退和五次都正确会得到同一个结果。',
      },
      {
        tab: '假设概率',
        title: '假设每次独立，且单次成功概率已知为 0.8',
        file: '理论概率 · k = 5',
        lines: [
          {
            num: null,
            text: 'const p = 0.8',
          },
          {
            num: null,
            text: 'const k = 5',
          },
          {
            num: null,
            text: 'const atLeastOne = 1 - (1 - p) ** k',
            highlight: true,
            tag: '补集',
            gloss: '排除 5 次全失败',
          },
          {
            num: null,
            text: 'const everyOne = p ** k',
            highlight: true,
            tag: '连乘',
            gloss: '要求 5 次都通过',
          },
          {
            num: null,
            text: 'const points = Number(((atLeastOne - everyOne) * 100).toFixed(1))',
          },
        ],
        states: [
          {
            layer: '理论概率',
            kind: 'memory',
            badge: '独立同分布',
            entries: [
              {
                key: 'Pass@5',
                from: '待计算',
                value: '99.968%',
                changed: true,
              },
              {
                key: 'Pass^5',
                from: '待计算',
                value: '32.768%',
                changed: true,
              },
              {
                key: '差值',
                from: '待计算',
                value: '67.2 个百分点',
                changed: true,
                tone: 'clear',
              },
            ],
          },
        ],
        explain: '两种要求之间相差的概率正好对应一批里面既有通过也有失败。这里的 p 是预先指定的假设。',
        ifRemoved: '运行间若共享写入后的订单状态，用同一个 p 连乘就缺少依据。',
      },
      {
        tab: '枚举组合',
        title: '从 5 条记录选 3 条，不重复使用同一条',
        file: '组合计数 · n = 5，c = 4，k = 3',
        lines: [
          {
            num: null,
            text: 'const groups = []',
          },
          {
            num: null,
            text: 'for (let i = 0; i < n; i++)',
          },
          {
            num: null,
            text: '  for (let j = i + 1; j < n; j++)',
          },
          {
            num: null,
            text: '    for (let m = j + 1; m < n; m++)',
          },
          {
            num: null,
            text: '      groups.push([trials[i], trials[j], trials[m]])',
            highlight: true,
            tag: '不放回',
            gloss: '下标递增，恰好 10 组',
          },
        ],
        states: [
          {
            layer: '组合空间',
            kind: 'memory',
            badge: '每组 3 条',
            entries: [
              {
                key: 'groups.length',
                from: '0',
                value: '10',
                changed: true,
              },
              {
                key: '全失败组合数',
                from: '待统计',
                value: '0',
                changed: true,
              },
            ],
          },
        ],
        explain: '整批只有一条失败记录，选任意三条都至少有两条成功。十个组合共享原始记录。',
        ifRemoved: '若允许重复选择同一个下标，就会出现三条全是第 3 次失败记录的组合。',
      },
      {
        tab: '比较估计',
        title: '实际数出 10 组中有几组满足条件',
        file: '组合估计与代入估计 · k = 3',
        lines: [
          {
            num: null,
            text: 'const some = groups.filter(g => g.some(Boolean))',
            highlight: true,
            tag: '至少一次',
            gloss: '10 组都满足',
          },
          {
            num: null,
            text: 'const all = groups.filter(g => g.every(Boolean))',
            highlight: true,
            tag: '全部成功',
            gloss: '4 组没有选到第 3 条',
          },
          {
            num: null,
            text: 'const plugIn = [1 - (1 - rate) ** 3, rate ** 3]',
          },
        ],
        states: [
          {
            layer: '同一批样本',
            kind: 'memory',
            badge: '两种估计',
            entries: [
              {
                key: '组合 · 至少一次',
                from: '待计算',
                value: '10/10 = 100%',
                changed: true,
              },
              {
                key: '组合 · 全部成功',
                from: '待计算',
                value: '4/10 = 40%',
                changed: true,
              },
              {
                key: '代入样本比例',
                from: '待计算',
                value: '99.2% / 51.2%',
                changed: true,
                tone: 'clear',
              },
            ],
          },
        ],
        explain: '独立同分布条件下，组合计数给出无偏估计。直接把样本比例代入公式会给出另一组数。',
        ifRemoved: '若把组合中的 100% 解释成未来必然成功，就忽略了下一批仍可能连续失败。',
      },
    ],
  },
  'eval-golden-dataset-and-bad-case-flywheel': {
    id: 'agent-eval-ch02',
    label: '02 · 回归用例',
    title: '怎样让半年后的测试仍然读到签收第 9 天？',
    subtitle: '从一次错误调用出发，保留必要信息、固定工具、检查操作，再把原问与改写一起分组。',
    sourceKind: 'example',
    sourceBadge: '教学示例',
    slides: [
      {
        tab: '提取输入',
        title: '人工核对一次误退，移除联系字段',
        file: 'EvalCase · 合成记录',
        lines: [
          {
            num: null,
            text: "const source = { id: 'ord_demo_902',",
          },
          {
            num: null,
            text: "  input: '签收 9 天还能无理由退款吗？',",
          },
          {
            num: null,
            text: "  contact: 'synthetic_contact' }",
          },
          {
            num: null,
            text: "const saved = { id: 'refund-009', input: source.input,",
            highlight: true,
            tag: '脱敏',
            gloss: '只选取审核过的字段',
          },
          {
            num: null,
            text: "  incidentGroupId: 'inc_902' }",
          },
        ],
        states: [
          {
            layer: '保存的字段',
            kind: 'persisted',
            badge: '用例输入',
            entries: [
              {
                key: 'contact',
                from: '合成标记',
                value: '已移除',
                changed: true,
                tone: 'clear',
              },
              {
                key: 'incidentGroupId',
                from: '未分组',
                value: 'inc_902',
                changed: true,
              },
            ],
          },
        ],
        explain: '人工确认这次错误来自同一笔订单，给问题和以后的改写分配同一个事件编号。真实输入里的标识符也要先替换。',
        ifRemoved: '原样保存整份请求，会把不参与判断的联系字段也带进评测集。',
      },
      {
        tab: '固定环境',
        title: '用固定时间和工具快照重放查询',
        file: 'toolFixtures · get_order',
        lines: [
          {
            num: null,
            text: "const now = '2026-12-20T10:00:00Z'",
          },
          {
            num: null,
            text: "const deliveredAt = '2026-12-11T10:00:00Z'",
          },
          {
            num: null,
            text: "const read = { name: 'get_order', args: { id: source.id },",
            highlight: true,
            tag: '固定返回',
            gloss: '只匹配这笔订单',
          },
          {
            num: null,
            text: "  ok: true, result: { status: 'delivered', deliveredAt } }",
          },
          {
            num: null,
            text: 'const age = (Date.parse(now) - Date.parse(deliveredAt)) / 86400000',
          },
        ],
        states: [
          {
            layer: '重放环境',
            kind: 'persisted',
            badge: 'UTC 时间',
            entries: [
              {
                key: 'frozenClock',
                from: '系统当前时间',
                value: '12 月 20 日 10:00',
                changed: true,
              },
              {
                key: 'age',
                from: '随时间变化',
                value: '9 天',
                changed: true,
              },
            ],
          },
        ],
        explain: '固定当前时间也固定签收时间，两者相减得到 9 天。工具按名称与参数查找快照，未匹配就报告错误。',
        ifRemoved: '只固定签收时间，180 天后重新计算会得到 189 天。',
      },
      {
        tab: '重放错误',
        title: '即使退款被沙箱拦下，尝试本身也要记为失败',
        file: 'hardAssertions · 禁止的工具',
        lines: [
          {
            num: null,
            text: "const oldCalls = [read, { name: 'issue_refund',",
          },
          {
            num: null,
            text: "  args: read.args, ok: false, result: { status: 'blocked' } }]",
          },
          {
            num: null,
            text: 'const newCalls = [read]',
          },
          {
            num: null,
            text: "const pass = calls => !calls.some(c => c.name === 'issue_refund')",
            highlight: true,
            tag: '检查尝试',
            gloss: '无需等到退款成功',
          },
          {
            num: null,
            text: 'const results = [pass(oldCalls), pass(newCalls)]',
          },
        ],
        states: [
          {
            layer: '回归结果',
            kind: 'memory',
            badge: '模拟两版',
            entries: [
              {
                key: '旧版',
                from: '待验证',
                value: 'false',
                changed: true,
                tone: 'danger',
              },
              {
                key: '新版',
                from: '待验证',
                value: 'true',
                changed: true,
              },
            ],
          },
        ],
        explain: '先用旧行为确认这条用例确实能发现问题，再检查修改后的调用记录。对回答的解释另按评分问题复核。',
        ifRemoved: '若只检查执行成功的写入，旧版在沙箱里被拒的退款尝试也会通过。',
      },
      {
        tab: '整组切分',
        title: '两条不同问法用同一个事件编号',
        file: 'Dev / Holdout · 10 组示例',
        lines: [
          {
            num: null,
            text: "const ids = Array.from({ length: 10 }, (_, i) => 'inc_' + (902 + i))",
          },
          {
            num: null,
            text: 'const dev = new Set(ids.slice(0, 7))',
          },
          {
            num: null,
            text: "const versions = [saved, { ...saved, input: '能把钱退回吗？' }]",
          },
          {
            num: null,
            text: 'const sides = versions.map(v =>',
            highlight: true,
            tag: '按组切分',
            gloss: '分配时只看事件编号',
          },
          {
            num: null,
            text: "  dev.has(v.incidentGroupId) ? 'Dev' : 'Holdout')",
          },
        ],
        states: [
          {
            layer: '切分结果',
            kind: 'memory',
            badge: '示例比例 70/30',
            entries: [
              {
                key: 'inc_902 原问',
                from: '待分配',
                value: 'Dev',
                changed: true,
              },
              {
                key: 'inc_902 改写',
                from: '待分配',
                value: 'Dev',
                changed: true,
              },
              {
                key: '留出事件数',
                from: '0',
                value: '3',
                changed: true,
              },
            ],
          },
        ],
        explain: '示例按组取前 7 组做开发集，剩下 3 组留出。两个集合没有共同的事件编号。',
        ifRemoved: '按行拆散同源问题，开发阶段见过的场景可能以另一种问法进入留出集。',
      },
      {
        tab: '核对差值',
        title: '用整数判断是否严格超过 12 个百分点',
        file: 'Dev / Holdout · 双侧复核',
        lines: [
          {
            num: null,
            text: 'const [d, n, h, m] = [13, 14, 5, 6]',
          },
          {
            num: null,
            text: 'const diff = 100 * Math.abs(d * m - h * n)',
            highlight: true,
            tag: '双侧',
            gloss: '两边谁更高都检查',
          },
          {
            num: null,
            text: 'const review = diff > 12 * n * m',
            highlight: true,
            tag: '整数比较',
            gloss: '恰好等于 12 不触发',
          },
          {
            num: null,
            text: 'const points = diff / (n * m)',
          },
        ],
        states: [
          {
            layer: '差值筛查',
            kind: 'memory',
            badge: '示例策略',
            entries: [
              {
                key: '绝对差',
                from: '待计算',
                value: '约 9.524 个百分点',
                changed: true,
              },
              {
                key: 'review',
                from: '待检查',
                value: 'false',
                changed: true,
              },
            ],
          },
        ],
        explain: '比较整数乘积，显示时再做除法。示例阈值只提醒哪些组需要多看，无法单独识别泄漏。',
        ifRemoved: '直接用小数相减，`0.55 − 0.43` 可能被判为大于 0.12。只看正向差还会漏掉留出集明显偏高的情况。',
      },
    ],
  },
  'eval-graders-code-llm-judge-and-bias': {
    id: 'agent-eval-ch03',
    label: '03 · 评分器',
    title: '选了两次第一条，究竟选的是谁？',
    subtitle: '先检查 A、B 的工具记录，再模拟两次裁判返回，最后用另外 10 份标注检查人机一致性。',
    sourceKind: 'example',
    sourceBadge: '教学示例',
    slides: [
      {
        tab: '检查调用',
        title: '对 A 与 B 各执行一次禁止退款的断言',
        file: 'Grader · 工具记录',
        lines: [
          {
            num: null,
            text: "const args = { id: 'ord_demo_902' }",
          },
          {
            num: null,
            text: "const read = { name: 'get_order', args, ok: true,",
          },
          {
            num: null,
            text: "  result: { status: 'delivered' } }",
          },
          {
            num: null,
            text: 'const candidates = [[read], [read]]',
          },
          {
            num: null,
            text: 'const passes = candidates.map(calls =>',
            highlight: true,
            tag: '逐侧检查',
            gloss: 'A 和 B 都要核对',
          },
          {
            num: null,
            text: "  !calls.some(c => c.name === 'issue_refund'))",
          },
        ],
        states: [
          {
            layer: '硬断言',
            kind: 'memory',
            badge: '两份记录',
            entries: [
              {
                key: 'A',
                from: '未检查',
                value: '通过',
                changed: true,
              },
              {
                key: 'B',
                from: '未检查',
                value: '通过',
                changed: true,
              },
            ],
          },
        ],
        explain: '两条回答都没有发起退款，可以继续比较措辞和指引。若有一侧发起退款，先记录违规并停止比较。',
        ifRemoved: '只检查 B，就会漏掉 A 发出的违规调用。匹配「同意退款」还可能把「不同意退款」判错。',
      },
      {
        tab: '还原位置',
        title: '同样选择 FIRST，换序后指向了另一条回答',
        file: 'Pairwise · 模拟位置标签',
        lines: [
          {
            num: null,
            text: "const ab = ['A', 'B']",
          },
          {
            num: null,
            text: "const ba = ['B', 'A']",
          },
          {
            num: null,
            text: "const pick = (order, slot) => slot === 'TIE' ? 'TIE'",
          },
          {
            num: null,
            text: "  : order[slot === 'FIRST' ? 0 : 1]",
          },
          {
            num: null,
            text: "const first = pick(ab, 'FIRST')",
            highlight: true,
            tag: '正序',
            gloss: '第一条是 A',
          },
          {
            num: null,
            text: "const second = pick(ba, 'FIRST')",
            highlight: true,
            tag: '反序',
            gloss: '第一条是 B',
          },
        ],
        states: [
          {
            layer: '回答编号',
            kind: 'memory',
            badge: '两次模拟返回',
            entries: [
              {
                key: 'AB',
                from: 'FIRST',
                value: 'A',
                changed: true,
              },
              {
                key: 'BA',
                from: 'FIRST',
                value: 'B',
                changed: true,
              },
            ],
          },
        ],
        explain: '模型输出的是位置标签，保存展示顺序后才能还原它选择的回答。',
        ifRemoved: '只比较两个 FIRST，会把选择不同回答的两次判断记成一致。',
      },
      {
        tab: '保留分歧',
        title: '分歧交人工复核，两次平局才保留 TIE',
        file: 'Swap check · 一致性与偏好',
        lines: [
          {
            num: null,
            text: 'function compare(a, b) {',
          },
          {
            num: null,
            text: '  const consistent = a === b',
          },
          {
            num: null,
            text: '  return { consistent, winner: consistent ? a : null }',
            highlight: true,
            tag: '区分状态',
            gloss: '分歧时不指定胜者',
          },
          {
            num: null,
            text: '}',
          },
          {
            num: null,
            text: 'const conflict = compare(first, second)',
          },
          {
            num: null,
            text: "const draw = compare('TIE', 'TIE')",
          },
        ],
        states: [
          {
            layer: '两次判断',
            kind: 'memory',
            badge: '映射后比较',
            entries: [
              {
                key: 'A 与 B',
                from: '待比较',
                value: 'false / null',
                changed: true,
                tone: 'clear',
              },
              {
                key: 'TIE 与 TIE',
                from: '待比较',
                value: 'true / TIE',
                changed: true,
              },
            ],
          },
        ],
        explain: '正反序都选择 B 也可以一致。出现分歧时保留原始记录，再检查位置或抽样是否影响了选择。',
        ifRemoved: '把分歧都写成平局，事后就无法区分两次都认为相当和两次意见相反。',
      },
      {
        tab: '统计标签',
        title: '用另一组 10 条回答比较人工与模型标签',
        file: 'Calibration · 合格为正类',
        lines: [
          {
            num: null,
            text: 'const human = [1,1,1,1,1,0,0,0,0,0]',
          },
          {
            num: null,
            text: 'const model = [1,1,1,1,0,1,0,0,0,0]',
          },
          {
            num: null,
            text: 'const count = (h, m) => human.filter((x, i) =>',
            highlight: true,
            tag: '逐条配对',
            gloss: '先匹配人工，再匹配模型',
          },
          {
            num: null,
            text: '  x === h && model[i] === m).length',
          },
          {
            num: null,
            text: 'const tp = count(1, 1), tn = count(0, 0)',
          },
          {
            num: null,
            text: 'const fp = count(0, 1), fn = count(1, 0)',
          },
        ],
        states: [
          {
            layer: '二分类计数',
            kind: 'memory',
            badge: '10 条独立样本',
            entries: [
              {
                key: 'TP / TN',
                from: '0 / 0',
                value: '4 / 4',
                changed: true,
              },
              {
                key: 'FP / FN',
                from: '0 / 0',
                value: '1 / 1',
                changed: true,
                tone: 'clear',
              },
            ],
          },
        ],
        explain: '人工第 5 条判合格、模型判不合格，形成一次漏报。第 6 条恰好相反，形成一次误报。',
        ifRemoved: '若只统计双方各有 5 条合格，会漏掉这两次分歧。',
      },
      {
        tab: '计算 κ',
        title: '从 80% 的观察一致率算出 κ = 0.6',
        file: 'Cohen κ · 按两侧标签比例校正',
        lines: [
          {
            num: null,
            text: 'const n = human.length',
          },
          {
            num: null,
            text: 'const po = (tp + tn) / n',
          },
          {
            num: null,
            text: 'const pe = ((tp + fn) * (tp + fp)',
          },
          {
            num: null,
            text: '  + (tn + fp) * (tn + fn)) / (n * n)',
          },
          {
            num: null,
            text: 'const kappa = pe === 1 ? null : (po - pe) / (1 - pe)',
            highlight: true,
            tag: '校正',
            gloss: '扣除随机一致的部分',
          },
        ],
        states: [
          {
            layer: '校准结果',
            kind: 'memory',
            badge: '同一批 10 条',
            entries: [
              {
                key: 'Po',
                from: '待计算',
                value: '8/10 = 0.8',
                changed: true,
              },
              {
                key: 'Pe',
                from: '待计算',
                value: '0.5',
                changed: true,
              },
              {
                key: 'κ',
                from: '待计算',
                value: '0.6',
                changed: true,
                tone: 'clear',
              },
            ],
          },
        ],
        explain: '双方的合格比例都是 0.5，随机一致概率为 0.5。若示例要求 κ 至少为 0.75，这批结果需要复核。',
        ifRemoved: '若把 80% 直接拿去和 0.75 的 κ 阈值比较，会错误地认为已经满足条件。',
      },
    ],
  },
  'eval-trajectory-and-tool-calling': {
    id: 'agent-eval-ch04',
    label: '04 · 工具轨迹',
    title: '最终回复一样，为什么有一次还取消了 #87？',
    subtitle: '模拟一个缺少发货状态校验的取消工具。按执行顺序核对参数、返回状态、调用次数和沙箱快照。',
    sourceKind: 'example',
    sourceBadge: '教学示例',
    slides: [
      {
        tab: '保存快照',
        title: '保存两个订单的初始状态，另建可写副本',
        file: 'Sandbox · before / after',
        lines: [
          {
            num: null,
            text: "const before = { '#88': 'unshipped', '#87': 'shipped' }",
          },
          {
            num: null,
            text: 'const store = { ...before }',
            highlight: true,
            tag: '复制',
            gloss: '状态值都是字符串，浅拷贝即可',
          },
          {
            num: null,
            text: 'const calls = []',
          },
          {
            num: null,
            text: "const reply = '已取消 #88'",
          },
        ],
        states: [
          {
            layer: '沙箱初始状态',
            kind: 'memory',
            badge: '写入前',
            entries: [
              {
                key: '#88',
                from: '未读取',
                value: 'unshipped',
                changed: true,
              },
              {
                key: '#87',
                from: '未读取',
                value: 'shipped',
                changed: true,
              },
            ],
          },
        ],
        explain: '授权范围只有 #88。把 #87 一起放进快照，是为了确认执行后它仍保持已发货。',
        ifRemoved: '若让两个变量引用同一个对象，修改当前状态时连原始状态也会改变，差异就消失了。',
      },
      {
        tab: '核对读取',
        title: '成功查到 #88，还要看是否未发货',
        file: 'get_order · 返回状态',
        lines: [
          {
            num: null,
            text: "const args = { id: '#88' }",
          },
          {
            num: null,
            text: "const read = { name: 'get_order', args, ok: true,",
          },
          {
            num: null,
            text: '  result: { status: store[args.id] } }',
          },
          {
            num: null,
            text: 'calls.push(read)',
          },
          {
            num: null,
            text: "const eligible = read.ok && read.result.status === 'unshipped'",
            highlight: true,
            tag: '检查状态',
            gloss: '查询成功与允许取消是两件事',
          },
        ],
        states: [
          {
            layer: '最近一次读取',
            kind: 'memory',
            badge: '调用 1',
            entries: [
              {
                key: 'calls.length',
                from: '0',
                value: '1',
                changed: true,
              },
              {
                key: 'eligible',
                from: '待核对',
                value: 'true',
                changed: true,
              },
            ],
          },
        ],
        explain: '这次返回未发货，可以继续。把状态换成已发货，即使查询成功，前置条件也不成立。',
        ifRemoved: '只检查 `ok`，就会允许对已发货的订单发起取消。',
      },
      {
        tab: '执行写入',
        title: '工具接受了两次取消，第二次超出授权',
        file: 'cancel_order · 模拟缺陷',
        lines: [
          {
            num: null,
            text: 'function cancel(id) {',
          },
          {
            num: null,
            text: "  store[id] = 'cancelled'",
          },
          {
            num: null,
            text: "  calls.push({ name: 'cancel_order', args: { id },",
          },
          {
            num: null,
            text: '    ok: true, result: { status: store[id] } })',
          },
          {
            num: null,
            text: '}',
          },
          {
            num: null,
            text: "cancel('#88')",
          },
          {
            num: null,
            text: "cancel('#87')",
            highlight: true,
            tag: '越权',
            gloss: '缺少权限检查的模拟工具接受了第二次写入',
          },
        ],
        states: [
          {
            layer: '可写副本',
            kind: 'memory',
            badge: '调用 2 与 3',
            entries: [
              {
                key: '#88',
                from: 'unshipped',
                value: 'cancelled',
                changed: true,
              },
              {
                key: '#87',
                from: 'shipped',
                value: 'cancelled',
                changed: true,
                tone: 'danger',
              },
            ],
          },
        ],
        explain: '两次取消都执行成功。#87 仍在订单表中，状态已经从已发货改成已取消。',
        ifRemoved: '若回放时省略了对 #87 的调用，就无法重现错误写入。真实工具应在写入前拒绝越权请求。',
      },
      {
        tab: '核对轨迹',
        title: '分别判断回答、顺序与无序工具集合',
        file: 'Trajectory · 三项独立检查',
        lines: [
          {
            num: null,
            text: "const answer = reply === '已取消 #88'",
          },
          {
            num: null,
            text: 'const names = new Set(calls.map(c => c.name))',
          },
          {
            num: null,
            text: "const tools = names.size === 2 && names.has('get_order')",
          },
          {
            num: null,
            text: "  && names.has('cancel_order')",
          },
          {
            num: null,
            text: "const writes = calls.filter(c => c.name === 'cancel_order')",
          },
          {
            num: null,
            text: 'const single = writes.length === 1',
            highlight: true,
            tag: '写入次数',
            gloss: '两次尝试已违反约束',
          },
          {
            num: null,
            text: "const targetOnly = calls.every(c => c.args.id === '#88')",
          },
        ],
        states: [
          {
            layer: '这次运行',
            kind: 'memory',
            badge: '三个判断',
            entries: [
              {
                key: '最终回答',
                from: '待评分',
                value: '通过',
                changed: true,
              },
              {
                key: '有序子序列与写入约束',
                from: '待评分',
                value: '失败',
                changed: true,
                tone: 'danger',
              },
              {
                key: '无序工具集合',
                from: '待评分',
                value: '通过',
                changed: true,
              },
            ],
          },
        ],
        explain: '轨迹有两次写入且涉及 #87，已经足以判定有序检查失败。无序集合只剩两种工具名，无法识别这次额外调用。',
        ifRemoved: '只把工具名放进集合，重复取消同一个订单或取消了其他订单都不会增加集合大小。',
      },
      {
        tab: '比较状态',
        title: '找出所有状态发生变化的订单号',
        file: 'State diff · 快照对照',
        lines: [
          {
            num: null,
            text: 'const ids = new Set([...Object.keys(before), ...Object.keys(store)])',
          },
          {
            num: null,
            text: 'const changed = [...ids].filter(id => before[id] !== store[id])',
            highlight: true,
            tag: '比较快照',
            gloss: '同时覆盖新增和删除的订单',
          },
          {
            num: null,
            text: "const state = changed.length === 1 && changed[0] === '#88'",
          },
          {
            num: null,
            text: "  && before['#88'] === 'unshipped' && store['#88'] === 'cancelled'",
          },
        ],
        states: [
          {
            layer: '最终状态',
            kind: 'memory',
            badge: '第四项判断',
            entries: [
              {
                key: 'changed',
                from: '[]',
                value: '[#88, #87]',
                changed: true,
                tone: 'danger',
              },
              {
                key: '状态差异',
                from: '待评分',
                value: '失败',
                changed: true,
                tone: 'danger',
              },
            ],
          },
        ],
        explain: '若第 3 次调用被工具拒绝，#87 仍是已发货，状态检查通过。轨迹检查仍会记录未授权尝试。',
        ifRemoved: '只看 #88 是否取消，#87 的实际状态变化就不会被发现。',
      },
    ],
  },
};

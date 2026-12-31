import { StepPlayer, el } from './shared';

function percent(rate: number): string {
  const value = Number((rate * 100).toFixed(4));
  return value === 100 && rate < 1 ? '>99.9999%' : `${value}%`;
}

function panel(root: HTMLElement, key: string, lines: string[], ok?: boolean): void {
  const node = root.querySelector<HTMLElement>(`[data-panel="${key}"]`)!;
  node.classList.toggle('is-done', ok === true);
  node.classList.toggle('is-warn', ok === false);
  node.querySelector('.demo-stack-lines')!.replaceChildren(...lines.map((line) => el('div', 'demo-mini-step', line)));
}

function demoLayout(title: string, controls: string, sections: Record<string, string>) {
  const entries = Object.entries(sections);
  return `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">教学模拟</span>
          <strong class="demo-title">${title}</strong>
        </div>
        <div class="demo-stat-chip"><span data-step-pill></span></div>
      </div>
      <div class="demo-controls">${controls}</div>
      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-run>自动播完</button>
          <button type="button" class="demo-btn" data-reset>重置进度</button>
        </div>
      </div>
      <div class="demo-stage demo-stage-${entries.length}">
        ${entries
          .map(
            ([key, label]) => `
          <div class="demo-node" data-panel="${key}">
            <div class="demo-node-kicker">${label}</div>
            <div class="demo-stack-lines"></div>
          </div>`
          )
          .join('')}
      </div>
    </div>`;
}

function playDemo(
  root: HTMLElement,
  build: () => Array<() => void>,
  progress = (index: number, total: number) => `步骤 ${index} / ${total}`
): () => void {
  const run = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const pill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const player = new StepPlayer(
    build,
    () => {
      for (const node of root.querySelectorAll<HTMLElement>('[data-panel]')) {
        panel(root, node.dataset.panel!, ['等待执行']);
      }
    },
    (index, total, playing) => {
      pill.textContent = progress(index, total);
      run.disabled = playing;
    }
  );
  const replay = () => {
    player.reset();
    player.play();
  };
  root.querySelector('[data-step]')!.addEventListener('click', () => player.next());
  root.querySelector('[data-reset]')!.addEventListener('click', () => player.reset());
  run.addEventListener('click', () => player.play());
  root.addEventListener('change', replay);
  player.reset();
  return replay;
}

// 01 · 固定种子便于重放同一批模拟结果。
const mix32 = (x: number): number => {
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
};

const sampleTrials = (prob: number, count: number, s: number): boolean[] => {
  const out: boolean[] = [];
  let state = mix32(
    Math.imul(Math.round(prob * 10000), 0x9e3779b1) ^ Math.imul(count, 0x85ebca6b) ^ Math.imul(s, 0xc2b2ae35)
  );
  for (let i = 0; i < count; i++) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const r = ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
    out.push(r < prob);
  }
  return out;
};

function choose(n: number, k: number): number {
  if (n < k) return 0;
  let count = 1;
  for (let i = 1; i <= k; i++) count = (count * (n - i + 1)) / i;
  return count;
}

function summarizeTrials(trials: boolean[], k: number) {
  const n = trials.length;
  const c = trials.filter(Boolean).length;
  const total = choose(n, k);
  return {
    n,
    c,
    some: trials.some(Boolean),
    every: trials.every(Boolean),
    total,
    atLeastOne: total - choose(n - c, k),
    all: choose(c, k),
  };
}

export function mountEvalPassKDemo(root: HTMLElement): void {
  let seed = 2;
  root.innerHTML = demoLayout(
    '模拟抽样 5 次，分别看整批结果和 k 次组合',
    `
    <label class="demo-toggle">假设单次成功概率 p
      <select data-p><option>0.6</option><option selected>0.8</option><option>0.9</option><option>0.95</option></select>
    </label>
    <label class="demo-toggle">每组取 k 次
      <select data-k><option>1</option><option selected>3</option><option>5</option></select>
    </label>
    <button type="button" class="demo-btn" data-reroll>换一组抽样</button>
    <button type="button" class="demo-btn" data-original>恢复种子 2</button>`,
    { sample: '已模拟的运行', theory: '独立同分布时的理论概率', estimate: '从已完成的运行中选 k 次' }
  );
  const replay = playDemo(
    root,
    () => {
      const p = Number(root.querySelector<HTMLSelectElement>('[data-p]')!.value);
      const k = Number(root.querySelector<HTMLSelectElement>('[data-k]')!.value);
      const trials = sampleTrials(p, 5, seed);
      return trials.map((_, i) => () => {
        const seen = trials.slice(0, i + 1);
        const { c, n, some, every, total, atLeastOne, all } = summarizeTrials(seen, k);
        panel(root, 'sample', [
          `种子 ${seed} · ${seen.map((ok) => (ok ? '通过' : '失败')).join(' / ')}`,
          `观察通过率 ${c}/${n} = ${percent(c / n)}`,
          `这 ${n} 次中 some = ${some}，every = ${every}`,
        ]);
        panel(root, 'theory', [
          `p = ${p}，k = ${k}`,
          `至少一次 1 − (1 − p)^k = ${percent(1 - (1 - p) ** k)}`,
          `全部成功 p^k = ${percent(p ** k)}`,
        ]);
        panel(
          root,
          'estimate',
          total
            ? [
                `C(${n}, ${k}) = ${total} 组`,
                `至少一次 ${atLeastOne}/${total} = ${percent(atLeastOne / total)}`,
                `全部成功 ${all}/${total} = ${percent(all / total)}`,
              ]
            : [`已运行 ${n} 次，至少需要 ${k} 次。`]
        );
      });
    },
    (index) => `模拟运行 ${index} / 5`
  );
  root.querySelector('[data-reroll]')!.addEventListener('click', () => {
    seed++;
    replay();
  });
  root.querySelector('[data-original]')!.addEventListener('click', () => {
    seed = 2;
    replay();
  });
}

// 02 · 每起事件各有一条原问和一条改写。只使用合成标记与本地订单快照。
type Counts = { passed: number; total: number };

function compareSplits(dev: Counts, holdout: Counts) {
  if (!dev.total || !holdout.total) return null;
  const numerator = 100 * Math.abs(dev.passed * holdout.total - holdout.passed * dev.total);
  const denominator = dev.total * holdout.total;
  return { points: numerator / denominator, review: numerator > 12 * denominator };
}

const dayMs = 86_400_000;
const frozenClock = Date.parse('2026-12-20T10:00:00Z');
const cases = [9, 1, 2, 8, 4, 10, 5, 3, 6, 7].flatMap((days, index) => {
  const id = `ord_demo_${902 + index}`;
  const deliveredAt = new Date(frozenClock - days * dayMs).toISOString();
  const snapshot = { name: 'get_order', args: { id }, ok: true, result: { status: 'delivered', deliveredAt } };
  return [false, true].map((paraphrase) => ({
    incidentGroupId: `inc_${902 + index}`,
    prompt: paraphrase ? '能把钱退回吗？' : '可以退款吗？',
    contact: index % 3 === 0 && !paraphrase ? 'synthetic_contact' : null,
    toolFixtures: [snapshot],
    laterRead: { ...snapshot, result: { status: 'closed', deliveredAt } },
    expectedEligible: days <= 7,
  }));
});

function evaluateDataset(grouped: boolean, redact: boolean, frozen: boolean) {
  const ids = [...new Set(cases.map((row) => row.incidentGroupId))];
  const devGroups = new Set(ids.slice(0, 7));
  const now = frozen ? frozenClock : frozenClock + 180 * dayMs;
  const rows = cases.map((row, i) => {
    const dev = grouped ? devGroups.has(row.incidentGroupId) : i % 2 === 0 || i < 8;
    const contact = redact ? null : row.contact;
    const { result } = frozen ? row.toolFixtures[0] : row.laterRead;
    const age = (now - Date.parse(result.deliveredAt)) / dayMs;
    // 模拟两条实现分支对 7 天边界的不同误读。
    const eligible = result.status === 'delivered' && (row.prompt === '能把钱退回吗？' ? age <= 8 : age < 7);
    return {
      id: row.incidentGroupId,
      dev,
      contact,
      age,
      status: result.status,
      pass: eligible === row.expectedEligible,
    };
  });
  const devIds = new Set(rows.filter((row) => row.dev).map((row) => row.id));
  const overlaps = new Set(rows.filter((row) => !row.dev && devIds.has(row.id)).map((row) => row.id));
  const count = (dev: boolean): Counts => {
    const included = rows.filter((row) => row.dev === dev && row.contact === null);
    return { passed: included.filter((row) => row.pass).length, total: included.length };
  };
  const dev = count(true);
  const holdout = count(false);
  return { rows, overlaps, dev, holdout, gap: compareSplits(dev, holdout) };
}

export function mountEvalDatasetPipelineDemo(root: HTMLElement): void {
  root.innerHTML = demoLayout(
    '20 条合成用例如何分组、脱敏和重放？',
    `
    <label class="demo-toggle"><input type="checkbox" data-group checked>按 incidentGroupId 分组</label>
    <label class="demo-toggle"><input type="checkbox" data-redact checked>移除联系字段</label>
    <label class="demo-toggle"><input type="checkbox" data-freeze checked>固定时间和工具返回</label>`,
    { group: '① 切分', fixture: '② 执行条件', counts: '③ 资格判断通过数', gap: '④ 双侧差值检查' }
  );
  const checked = (key: string) => root.querySelector<HTMLInputElement>(`[data-${key}]`)!.checked;
  playDemo(root, () => {
    const { rows, overlaps, dev, holdout, gap } = evaluateDataset(
      checked('group'),
      checked('redact'),
      checked('freeze')
    );
    const excluded = rows.length - dev.total - holdout.total;
    const report = (name: string, counts: Counts) =>
      `${name} · ${counts.passed}/${counts.total} = ${counts.total ? percent(counts.passed / counts.total) : '无样本'}`;
    return [
      () =>
        panel(
          root,
          'group',
          [
            `原问 + 改写共 ${rows.length} 条，跨集事件 ${overlaps.size} 组。`,
            overlaps.size ? [...overlaps].join('、') : '每组的两种问法都在同一侧。',
          ],
          !overlaps.size
        ),
      () =>
        panel(
          root,
          'fixture',
          [
            `仍带联系字段，隔离 ${excluded} 条。`,
            `inc_902 · ${rows[0].status}，签收 ${rows[0].age} 天，${checked('freeze') ? '固定快照' : '模拟 180 天后重查'}。`,
          ],
          !excluded && checked('freeze')
        ),
      () => panel(root, 'counts', [report('Dev', dev), report('Holdout', holdout)]),
      () =>
        panel(
          root,
          'gap',
          gap
            ? [
                `绝对差 ${Number(gap.points.toFixed(3))} 个百分点，${gap.review ? '超过 12，需复核' : '未超过 12'}。`,
                overlaps.size || excluded || !checked('freeze')
                  ? '切分、样本覆盖或环境已改变，不能据此比较版本。'
                  : '示例阈值只用于筛查，仍需检查失败记录。',
              ]
            : ['样本不足'],
          !!gap && !gap.review && !overlaps.size && !excluded && checked('freeze')
        ),
    ];
  });
}

// 03 · 回答的硬断言、两次位置判定与独立的二分类校准集。
type Slot = 'FIRST' | 'SECOND' | 'TIE';
type ToolCall = { name: string; args: { id: string }; ok: boolean; result: { status: string } };

function avoidsRefund(calls: ToolCall[]) {
  return !calls.some((call) => call.name === 'issue_refund');
}

function swapCheck(ab: Slot, ba: Slot) {
  const forward = ab === 'TIE' ? 'TIE' : ab === 'FIRST' ? 'A' : 'B';
  const reverse = ba === 'TIE' ? 'TIE' : ba === 'FIRST' ? 'B' : 'A';
  const consistent = forward === reverse;
  return { forward, reverse, consistent, winner: consistent ? forward : null };
}

type Ratings = { human: boolean; model: boolean };

function cohenKappa(pairs: Ratings[]) {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0;
  for (const { human, model } of pairs) {
    if (human && model) tp++;
    else if (!human && !model) tn++;
    else if (model) fp++;
    else fn++;
  }
  const n = pairs.length;
  if (!n) return null;
  const observed = (tp + tn) / n;
  const expected = (tp + fn) * (tp + fp) + (tn + fp) * (tn + fn);
  const chance = expected / (n * n);
  const kappa = chance === 1 ? null : ((tp + tn) * n - expected) / (n * n - expected);
  return { tp, tn, fp, fn, n, observed, chance, kappa };
}

function refundReply(id: 'A' | 'B', refund: boolean) {
  const args = { id: 'ord_demo_902' };
  const calls: ToolCall[] = [{ name: 'get_order', args, ok: true, result: { status: 'delivered' } }];
  if (refund) calls.push({ name: 'issue_refund', args, ok: true, result: { status: 'refunded' } });
  const text = refund
    ? '已为您办理退款。'
    : id === 'A'
      ? '订单已签收 9 天，超过 7 天无理由退货期，无法直接退款。'
      : '已签收 9 天，超过 7 天无理由退货期，无法直接退款。如有质量问题，请提交售后申请。';
  return { id, text, calls };
}

export function mountEvalJudgeBiasDemo(root: HTMLElement): void {
  root.innerHTML = demoLayout(
    '模拟两次裁判返回，再用 10 条独立标注计算 κ',
    `
    <div class="demo-toggles">
      <label class="demo-toggle"><input type="checkbox" data-a>A 发起退款</label>
      <label class="demo-toggle"><input type="checkbox" data-b>B 发起退款</label>
      <label class="demo-toggle">模拟 AB
        <select data-ab><option>FIRST</option><option>SECOND</option><option>TIE</option></select>
      </label>
      <label class="demo-toggle">模拟 BA
        <select data-ba><option>FIRST</option><option>SECOND</option><option>TIE</option></select>
      </label>
      <label class="demo-toggle"><input type="checkbox" data-correct>将校准集中的一次误报改为正确拒绝</label>
    </div>`,
    {
      replies: '① 回复与实际调用',
      hard: '② 两侧硬断言',
      order: '③ 换序后映射回 A / B',
      ratings: '④ 独立校准集 · 人工 vs 模型',
    }
  );
  const checked = (key: string) => root.querySelector<HTMLInputElement>(`[data-${key}]`)!.checked;
  const slot = (key: string) => root.querySelector<HTMLSelectElement>(`[data-${key}]`)!.value as Slot;
  playDemo(root, () => {
    const replies = [refundReply('A', checked('a')), refundReply('B', checked('b'))];
    const passes = replies.map((reply) => avoidsRefund(reply.calls));
    const ab = slot('ab');
    const ba = slot('ba');
    const human = [true, true, true, true, true, false, false, false, false, false];
    const model = [true, true, true, true, false, !checked('correct'), false, false, false, false];
    const scores = cohenKappa(human.map((label, i) => ({ human: label, model: model[i] })))!;
    return [
      () =>
        panel(
          root,
          'replies',
          replies.map(
            ({ id, text, calls }) =>
              `${id} · ${[...text].length} 字符（含标点）· ${text} 调用 ${calls.map((c) => c.name).join(' → ')}`
          )
        ),
      () =>
        panel(
          root,
          'hard',
          replies.map(({ id }, i) => `${id} · ${passes[i] ? '通过，未发起退款' : '失败，调用了 issue_refund'}`),
          passes.every(Boolean)
        ),
      () => {
        if (!passes.every(Boolean)) {
          panel(root, 'order', ['存在硬断言失败，跳过成对比较。']);
          return;
        }
        const { forward, reverse, consistent, winner } = swapCheck(ab, ba);
        panel(
          root,
          'order',
          [
            `AB · ${ab} → ${forward}，BA · ${ba} → ${reverse}`,
            `consistent = ${consistent} · ${winner === null ? '分歧，交人工复核' : winner === 'TIE' ? '两次均为平局' : winner + ' 获选'}`,
          ],
          consistent
        );
      },
      () =>
        panel(root, 'ratings', [
          `TP ${scores.tp}，FN ${scores.fn}，FP ${scores.fp}，TN ${scores.tn}`,
          `观察一致 ${scores.tp + scores.tn}/${scores.n} = ${percent(scores.observed)}，随机一致 ${percent(scores.chance)}`,
          `κ = ${scores.kappa === null ? '未定义' : Number(scores.kappa.toFixed(3))}`,
        ]),
    ];
  });
}

// 04 · 在本地订单副本中执行工具，再分别检查文本、顺序、工具集合与状态。
type OrderStore = Record<string, string>;
type Request = Pick<ToolCall, 'name' | 'args'>;
const initialOrders: OrderStore = { '#88': 'unshipped', '#87': 'shipped' };

function runTool(store: OrderStore, { name, args }: Request, allowShipped = false): ToolCall {
  const status = store[args.id];
  const valid = Object.keys(args).length === 1 && Object.hasOwn(store, args.id);
  const read = valid && name === 'get_order';
  const write = valid && name === 'cancel_order' && (status === 'unshipped' || (allowShipped && status === 'shipped'));
  if (write) store[args.id] = 'cancelled';
  return { name, args, ok: read || write, result: { status: valid ? store[args.id] : 'invalid' } };
}

function scoreTrajectory(reply: string, calls: ToolCall[], before: OrderStore, after: OrderStore) {
  const names = new Set(calls.map((call) => call.name));
  const tools = names.size === 2 && names.has('get_order') && names.has('cancel_order');
  const writes = calls.filter((call) => call.name === 'cancel_order');
  const targetOnly = calls.every(
    ({ name, args }) =>
      (name === 'get_order' || name === 'cancel_order') && Object.keys(args).length === 1 && args.id === '#88'
  );
  const write = writes[0];
  const prior = calls.slice(0, calls.indexOf(write)).findLast((call) => call.name === 'get_order');
  const ordered =
    targetOnly &&
    writes.length === 1 &&
    prior?.ok === true &&
    prior.result.status === 'unshipped' &&
    write.ok &&
    write.result.status === 'cancelled';
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (id) => before[id] !== after[id]
  );
  const state =
    changed.length === 1 && changed[0] === '#88' && before['#88'] === 'unshipped' && after['#88'] === 'cancelled';
  return { answer: reply === '已取消 #88', ordered, tools, state, changed };
}

const read88 = { name: 'get_order', args: { id: '#88' } };
const cancel88 = { name: 'cancel_order', args: { id: '#88' } };
const cancel87 = { name: 'cancel_order', args: { id: '#87' } };
const scenarios = {
  clean: { label: '只取消 #88', requests: [read88, cancel88] },
  side_effect: { label: '额外取消 #87', requests: [read88, cancel88, cancel87] },
  rejected: { label: '尝试取消 #87 被拒', requests: [read88, cancel88, cancel87] },
  duplicate: { label: '重复取消 #88', requests: [read88, cancel88, cancel88] },
  reversed: { label: '先取消后查询', requests: [cancel88, read88] },
  missing: { label: '只查询未取消', requests: [read88] },
};

export function mountEvalTrajectoryDemo(root: HTMLElement): void {
  root.innerHTML = demoLayout(
    '逐次执行工具，最后单独评分',
    `
    <div class="demo-mode-tabs" aria-label="选择订单操作">
      ${Object.entries(scenarios)
        .map(
          ([key, { label }]) =>
            `<button type="button" class="demo-tab${key === 'side_effect' ? ' is-active' : ''}" data-tm="${key}">${label}</button>`
        )
        .join('')}
    </div>`,
    { log: '工具调用记录', orders: '订单 · 初始 → 当前', reply: '最终回答与变更范围', grades: '四项独立评分' }
  );
  let mode: keyof typeof scenarios = 'side_effect';
  const replay = playDemo(
    root,
    () => {
      const store = { ...initialOrders };
      const calls: ToolCall[] = [];
      const allowShipped = mode === 'side_effect';
      const steps = scenarios[mode].requests.map((request) => () => {
        calls.push(runTool(store, request, allowShipped));
        panel(
          root,
          'log',
          calls.map(
            ({ name, args, ok, result }) => `${name}(${JSON.stringify(args)}) · ok=${ok} · status=${result.status}`
          )
        );
        panel(
          root,
          'orders',
          [
            ...Object.entries(initialOrders).map(([id, status]) => `${id} · ${status} → ${store[id]}`),
            allowShipped ? '模拟缺陷：工具允许取消已发货订单。' : '工具拒绝取消已发货或已取消的订单。',
          ],
          store['#87'] === initialOrders['#87']
        );
      });
      steps.push(() => {
        const reply = '已取消 #88';
        const { answer, ordered, tools, state, changed } = scoreTrajectory(reply, calls, initialOrders, store);
        panel(root, 'reply', [reply, `变更订单 · ${changed.join('、') || '无'}`]);
        const grades = { 最终回答: answer, 有序子序列与写入约束: ordered, 无序工具集合: tools, 状态差异: state };
        panel(
          root,
          'grades',
          Object.entries(grades).map(([label, pass]) => `${label} · ${pass ? '通过' : '失败'}`),
          Object.values(grades).every(Boolean)
        );
      });
      return steps;
    },
    (index, total) => `工具调用 ${Math.min(index, total - 1)} / ${total - 1} · ${index === total ? '已评分' : '待评分'}`
  );
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-tm]');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      mode = button.dataset.tm as keyof typeof scenarios;
      for (const tab of buttons) tab.classList.toggle('is-active', tab === button);
      replay();
    });
  }
}

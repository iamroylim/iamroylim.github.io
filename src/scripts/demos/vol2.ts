import { StepPlayer, el, escapeHtml } from './shared';

/* ============================================================================
 * Demo 04: Prefix-cache cost model
 * ========================================================================== */
export function mountBpeCacheDemo(root: HTMLElement): void {
  let timeAtTop = true;
  let prettyJson = true;

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">模拟用量</span>
          <strong class="demo-title">三轮输入中，时间的位置怎样影响累计费用？</strong>
        </div>
      </div>

      <div class="demo-caption-note">词表核对 · strawberry<br>cl100k_base → str / aw / berry → [496,675,15717]<br>o200k_base → st / raw / berry → [302,1618,19772]</div>
      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-run>▶ 自动播完 3 轮</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip"><span data-step-pill>TURN 0 / 3</span></div>
        <div class="demo-toggles">
          <label class="demo-toggle">
            <input type="checkbox" data-time-top checked />
            <span>把变化的时间放在开头（取消后放在当轮末尾）</span>
          </label>
          <label class="demo-toggle">
            <input type="checkbox" data-pretty checked />
            <span>使用缩进 JSON（每轮新增 1,600，紧凑模式为 1,150）</span>
          </label>
        </div>
      </div>

      <div class="demo-stage demo-stage-3">
        <div class="demo-node" data-n="prefix">
          <div class="demo-node-kicker">A · 输入组成</div>
          <div class="demo-node-title" data-prefix-state>待发请求</div>
          <div class="demo-stack-lines" data-blocks></div>
        </div>
        <div class="demo-node" data-n="cache">
          <div class="demo-node-kicker">B · 本轮命中率</div>
          <div class="demo-node-title" data-hit-rate>0%</div>
          <div class="demo-node-meta" data-hit-meta>静态前缀 8,000 Tokens</div>
        </div>
        <div class="demo-node" data-n="cost">
          <div class="demo-node-kicker">C · 累计等效输入费用</div>
          <div class="demo-node-title" data-cost>—</div>
          <div class="demo-node-meta" data-cost-meta>模拟命中单价为普通输入的 0.1 倍</div>
        </div>
      </div>

      <div class="demo-log-wrap">
        <div class="demo-log-head">
          <span>每轮用量明细</span>
          <span class="demo-log-tip">模拟命中单价为普通输入的 0.1 倍，不含输出费用</span>
        </div>
        <ol class="demo-log" data-log aria-live="polite"></ol>
      </div>
    </div>
  `;

  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const runBtn = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const stepPill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const timeTopCheck = root.querySelector<HTMLInputElement>('[data-time-top]')!;
  const prettyCheck = root.querySelector<HTMLInputElement>('[data-pretty]')!;
  const nPrefix = root.querySelector<HTMLElement>('[data-n="prefix"]')!;
  const nCache = root.querySelector<HTMLElement>('[data-n="cache"]')!;
  const nCost = root.querySelector<HTMLElement>('[data-n="cost"]')!;
  const prefixState = root.querySelector<HTMLElement>('[data-prefix-state]')!;
  const blocksEl = root.querySelector<HTMLElement>('[data-blocks]')!;
  const hitRateEl = root.querySelector<HTMLElement>('[data-hit-rate]')!;
  const hitMetaEl = root.querySelector<HTMLElement>('[data-hit-meta]')!;
  const costEl = root.querySelector<HTMLElement>('[data-cost]')!;
  const costMetaEl = root.querySelector<HTMLElement>('[data-cost-meta]')!;
  const logEl = root.querySelector<HTMLOListElement>('[data-log]')!;

  const log = (round: string, badge: string, msg: string, tone: 'info' | 'ok' | 'warn' = 'info') => {
    const li = el('li', `demo-log-item is-${tone}`);
    li.innerHTML = `<span class="demo-log-ts">${escapeHtml(round)}</span><span class="demo-log-badge">${escapeHtml(badge)}</span><span class="demo-log-msg">${escapeHtml(msg)}</span>`;
    logEl.appendChild(li);
    logEl.scrollTop = logEl.scrollHeight;
  };

  const resetVisuals = () => {
    for (const node of [nPrefix, nCache, nCost]) node.classList.remove('is-active', 'is-done');
    prefixState.textContent = '固定输入 8,000 Token';
    blocksEl.replaceChildren();
    hitRateEl.textContent = costEl.textContent = '—';
    hitMetaEl.textContent = prettyJson ? '每轮新增 1,600 Token' : '每轮新增 1,150 Token';
    costMetaEl.textContent = '按输入总量与命中量计算';
    logEl.replaceChildren();
  };

  const player = new StepPlayer(() => {
    const added = prettyJson ? 1600 : 1150;
    let total = 0;
    let cost = 0;
    return [1, 2, 3].map(round => () => {
      const history = (round - 1) * added;
      const input = 8000 + history + added;
      const cached = round === 1 || timeAtTop ? 0 : 8000 + history;
      const fullPrice = input - cached;
      const units = fullPrice + cached * 0.1;
      total += input;
      cost += units;
      const hit = (100 * cached / input).toFixed(2);
      const saving = (100 * (total - cost) / total).toFixed(2);
      const blockClass = cached ? 'demo-mini-ok' : 'demo-mini-step';
      const position = timeAtTop ? '开头' : '末尾';
      prefixState.textContent = `第 ${round} 轮 · 时间在${position}`;
      blocksEl.replaceChildren(
        el('div', blockClass, '固定说明 2,800 + 工具定义 5,200'),
        el('div', blockClass, `工具历史 ${round - 1} 组，共 ${history}`),
        el('div', 'demo-mini-step', `本轮新增 ${added}（含时间）`),
      );
      hitRateEl.textContent = `${hit}%`;
      hitMetaEl.textContent = `命中 ${cached} / ${input} Token`;
      costEl.textContent = `${cost.toLocaleString('en-US')} 等效 Token`;
      costMetaEl.textContent = `与全价 ${total.toLocaleString('en-US')} 相比，累计减少 ${saving}%`;
      for (const node of [nPrefix, nCache, nCost]) node.classList.toggle('is-done', cached > 0);
      log(`第 ${round} 轮`, `命中 ${hit}%`, `本轮 ${fullPrice} + ${cached} × 0.1 = ${units}，累计 ${cost}。`, cached ? 'ok' : 'info');
    });
  }, resetVisuals, (idx, total, playing) => {
    stepPill.textContent = `轮次 ${idx} / ${total}`;
    runBtn.disabled = playing;
  }, 650);
  stepBtn.addEventListener('click', () => player.next());
  runBtn.addEventListener('click', () => player.play());
  resetBtn.addEventListener('click', () => player.reset());
  timeTopCheck.addEventListener('change', () => {
    timeAtTop = timeTopCheck.checked;
    player.reset();
  });
  prettyCheck.addEventListener('change', () => {
    prettyJson = prettyCheck.checked;
    player.reset();
  });

  player.reset();
}

export function mountConstrainedFsmDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">简化候选集</span>
          <strong class="demo-title">过滤候选、重新归一化，再检查两个字段是否一致</strong>
        </div>
      </div>
      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-next>推进一个语法步骤</button>
          <button type="button" class="demo-btn" data-reset>重置</button>
        </div>
        <label class="demo-toggle"><input type="checkbox" checked data-approved>选择 approved = true</label>
        <label class="demo-toggle"><input type="checkbox" data-reason>选择拒绝原因「不同意」</label>
      </div>
      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">候选值 · 设定概率 → 过滤后概率</div>
          <div class="demo-stack-lines" data-cands></div>
          <div class="demo-caption-note" data-rule></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">当前文本 · 每步追加一个语法片段</div>
          <pre class="demo-code-out" data-out></pre>
          <div class="demo-caption-note" data-verdict></div>
        </div>
      </div>
    </div>
  `;
  const approved = root.querySelector<HTMLInputElement>('[data-approved]')!;
  const reason = root.querySelector<HTMLInputElement>('[data-reason]')!;
  const next = root.querySelector<HTMLButtonElement>('[data-next]')!;
  const verdict = root.querySelector<HTMLElement>('[data-verdict]')!;
  const rule = root.querySelector<HTMLElement>('[data-rule]')!;
  const list = root.querySelector<HTMLElement>('[data-cands]')!;
  const out = root.querySelector<HTMLElement>('[data-out]')!;
  let index = 0;

  const render = () => {
    const pieces = [String(approved.checked), ',"rejectReason":', reason.checked ? '"不同意"' : 'null', '}'];
    const raw = '{"approved":' + pieces.slice(0, index).join('');
    out.textContent = raw;
    list.replaceChildren();
    next.disabled = index === pieces.length;
    if (next.disabled) {
      const result = JSON.parse(raw);
      const consistent = result.approved ? result.rejectReason === null
        : typeof result.rejectReason === 'string' && result.rejectReason.trim().length > 0;
      rule.textContent = '两个字段都匹配结构要求。批准时原因必须为空，拒绝时必须填写原因。';
      list.append(el('div', consistent ? 'demo-mini-ok' : 'demo-mini-code', consistent ? '业务校验通过' : '业务校验失败'));
      verdict.textContent = '第 4 步追加 }，已解析完整对象。切换选项可重新比较。';
      return;
    }

    const options = [
      [[true, 30], [false, 20], ['yes', 50]],
      [[',"rejectReason":', 70], ['}', 30]],
      [[null, 50], ['不同意', 30], [false, 20]],
      [['}', 80], [',', 20]],
    ] as const;
    const candidates = options[index].map(([value, weight]) => {
      const scalar = index === 0 || index === 2;
      const text = scalar ? JSON.stringify(value) : String(value);
      const allowed = index === 0 ? typeof value === 'boolean'
        : index === 2 ? value === null || typeof value === 'string' : text === pieces[index];
      return { text, weight, allowed };
    });
    const sum = candidates.reduce((n, c) => n + (c.allowed ? c.weight : 0), 0);
    for (const c of candidates) {
      const prob = c.allowed ? 100 * c.weight / sum : 0;
      list.append(el('div', c.allowed ? 'demo-mini-ok' : 'demo-mini-code',
        `${c.text} · ${c.weight}% → ${prob}%（${c.allowed ? '保留' : '屏蔽'}）`));
    }
    rule.textContent = `保留的候选共占 ${sum}%，用各自的原概率除以这个比例。按选项演示，不做随机采样。`;
    verdict.textContent = `${index ? '上一步追加 ' + pieces[index - 1] + '。' : ''}第 ${index + 1} / 4 步将追加 ${pieces[index]}`;
  };
  const reset = () => { index = 0; render(); };
  next.addEventListener('click', () => { index++; render(); });
  root.querySelector('[data-reset]')!.addEventListener('click', reset);
  approved.addEventListener('change', reset);
  reason.addEventListener('change', reset);
  reset();
}

export function mountHybridRrfDemo(root: HTMLElement): void {
  type QueryKey = 'errcode' | 'semantic' | 'tenant';
  type ModeKey = 'hybrid' | 'vector' | 'bm25';
  let qKey: QueryKey = 'errcode';
  let mode: ModeKey = 'hybrid';
  let iterativeScan = true;

  const docs = [
    { id: 'doc-A', title: 'ERR_4092 支付幂等冲突', tenant: 42 },
    { id: 'doc-B', title: '防止重复扣款', tenant: 42 },
    { id: 'doc-C', title: '按钮防抖', tenant: 99 },
    { id: 'doc-D', title: 'HTTP 409 说明', tenant: 99 },
  ];

  const rankings: Record<QueryKey, { query: string; vec: string[]; bm25: string[] }> = {
    errcode: {
      query: 'ERR_4092 怎么解决？',
      vec: ['doc-D', 'doc-B', 'doc-A', 'doc-C'],
      bm25: ['doc-A'],
    },
    semantic: {
      query: '怎么避免网络抖动导致扣两次钱？',
      vec: ['doc-B', 'doc-A', 'doc-D', 'doc-C'],
      bm25: ['doc-C', 'doc-B'],
    },
    tenant: {
      query: 'SELECT id FROM docs WHERE tenant_id=42 ORDER BY embedding <=> $1 LIMIT 2',
      vec: ['doc-D', 'doc-C', 'doc-B', 'doc-A'],
      bm25: ['doc-A', 'doc-B'],
    },
  };

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">预设排名与模拟分数</span>
          <strong class="demo-title">合并两份排名，再比较租户过滤前后的数量</strong>
        </div>
        <div class="demo-mode-tabs" role="group" aria-label="示例查询" data-qtabs>
          <button type="button" class="demo-tab is-active" data-q="errcode">搜错误码 ERR_4092</button>
          <button type="button" class="demo-tab" data-q="semantic">查询重复扣款</button>
          <button type="button" class="demo-tab" data-q="tenant">加 WHERE 租户过滤</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-mode-tabs" role="group" aria-label="检索方式" data-mtabs>
          <button type="button" class="demo-tab is-active" data-m="hybrid">混合检索（RRF）</button>
          <button type="button" class="demo-tab" data-m="vector">仅向量 (HNSW)</button>
          <button type="button" class="demo-tab" data-m="bm25">仅关键词 (BM25)</button>
        </div>
        <label class="demo-toggle" data-iter-wrap hidden>
          <input type="checkbox" data-iter checked />
          <span>启用 HNSW 迭代扫描（pgvector 1.0.0 默认开启）</span>
        </label>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label" data-qlabel>当前查询</div>
          <div class="demo-stack-lines" data-results></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">打分与排名解释</div>
          <div class="demo-caption-note" data-explain></div>
          <div class="demo-kv-list" data-formula></div>
        </div>
      </div>
    </div>
  `;

  const qBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-q]'));
  const mBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-m]'));
  const iterWrap = root.querySelector<HTMLElement>('[data-iter-wrap]')!;
  const iterCheck = root.querySelector<HTMLInputElement>('[data-iter]')!;
  const qLabel = root.querySelector<HTMLElement>('[data-qlabel]')!;
  const resultsEl = root.querySelector<HTMLElement>('[data-results]')!;
  const explainEl = root.querySelector<HTMLElement>('[data-explain]')!;
  const formulaEl = root.querySelector<HTMLElement>('[data-formula]')!;

  const render = () => {
    const cfg = rankings[qKey];
    iterWrap.hidden = qKey !== 'tenant' || mode === 'bm25';
    qLabel.textContent =
      qKey === 'tenant'
        ? mode === 'bm25'
          ? '关键词查询 · WHERE tenant_id=42'
          : mode === 'hybrid'
            ? '混合查询 · 向量子查询 (WHERE tenant_id=42) + 关键词子查询 (FULL OUTER JOIN)'
            : cfg.query
        : cfg.query;

    // Two candidates are a fixture size, independent of the database ef_search setting.
    const isTenant = qKey === 'tenant';
    const rawVecPool = isTenant && !iterativeScan ? cfg.vec.slice(0, 2) : cfg.vec;
    const vecPool = isTenant
      ? rawVecPool.filter((id) => docs.find((d) => d.id === id)?.tenant === 42)
      : rawVecPool;
    const bm25Pool = isTenant
      ? cfg.bm25.filter((id) => docs.find((d) => d.id === id)?.tenant === 42)
      : cfg.bm25;

    let scored: Array<{ id: string; score: number; detail: string }> = [];

    if (mode === 'vector') {
      scored = vecPool.map(id => ({
        id,
        score: Number((0.91 - cfg.vec.indexOf(id) * 0.08).toFixed(2)),
        detail: `cosine=${(0.91 - cfg.vec.indexOf(id) * 0.08).toFixed(2)}`,
      }));
    } else if (mode === 'bm25') {
      scored = bm25Pool.map((id, i) => ({
        id,
        score: Number((15.2 - i * 6.4).toFixed(1)),
        detail: `BM25=${(15.2 - i * 6.4).toFixed(1)}`,
      }));
    } else {
      const ids = new Set([...vecPool, ...bm25Pool]);
      scored = Array.from(ids)
        .map((id) => {
          const rV = vecPool.indexOf(id);
          const rB = bm25Pool.indexOf(id);
          const sV = rV >= 0 ? 1 / (60 + rV + 1) : 0;
          const sB = rB >= 0 ? 1 / (60 + rB + 1) : 0;
          return {
            id,
            score: sV + sB,
            detail: `vec#${rV >= 0 ? rV + 1 : '-'} + bm25#${rB >= 0 ? rB + 1 : '-'} → RRF=${(sV + sB).toFixed(4)}`,
          };
        })
        .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    }

    resultsEl.replaceChildren();
    if (!scored.length) resultsEl.append(el('div', 'demo-mini-code', '当前条件下返回 0 条文档。'));
    for (const [idx, item] of scored.entries()) {
      const doc = docs.find(d => d.id === item.id)!;
      resultsEl.append(el('div', idx ? 'demo-mini-step' : 'demo-mini-ok',
        `#${idx + 1} ${doc.id} · 租户 ${doc.tenant} · ${doc.title}（${item.detail}）`));
    }

    const explanation: string[] = [];
    if (isTenant && mode !== 'bm25') {
      explanation.push(`模拟 ${iterativeScan ? 'strict_order' : '显式 off'}，向量候选 ${rawVecPool.length} 条，租户过滤后 ${vecPool.length} 条。`);
      explanation.push('pgvector 1.0.0 默认启用 HNSW 迭代扫描。关闭后模拟旧版行为，开启时继续查找仍受扫描量和内存限制。');
    }
    if (mode !== 'vector') explanation.push(`关键词候选 ${bm25Pool.length} 条。`);
    if (scored.length) explanation.push(`当前第 1 名是 ${scored[0].id}（${scored[0].detail}）。`);
    explainEl.textContent = explanation.join('');
    formulaEl.replaceChildren(el('div', 'demo-mini-step', mode === 'hybrid'
      ? '每路贡献 1/(60 + 名次)，缺席记 0。按总分降序，同分按文档编号升序。'
      : '按预设排名展示模拟分数，未连接真实检索服务。'));
  };

  for (const b of qBtns) {
    b.addEventListener('click', () => {
      qKey = (b.dataset.q as QueryKey) ?? 'errcode';
      for (const x of qBtns) x.classList.toggle('is-active', x === b);
      if (qKey === 'tenant') {
        mode = 'vector';
        iterativeScan = true;
        iterCheck.checked = true;
        for (const x of mBtns) x.classList.toggle('is-active', x.dataset.m === 'vector');
      }
      render();
    });
  }

  for (const b of mBtns) {
    b.addEventListener('click', () => {
      mode = (b.dataset.m as ModeKey) ?? 'hybrid';
      for (const x of mBtns) x.classList.toggle('is-active', x === b);
      render();
    });
  }

  iterCheck.addEventListener('change', () => {
    iterativeScan = iterCheck.checked;
    render();
  });

  render();
}

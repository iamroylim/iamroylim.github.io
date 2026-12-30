import { StepPlayer, el, escapeHtml } from './shared';

/* ============================================================================
 * Demo 04: BPE Token Tax & Exact Prefix KV Cache Simulator
 * ========================================================================== */
export function mountBpeCacheDemo(root: HTMLElement): void {
  let timeAtTop = true;
  let prettyJson = true;

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">亲眼看：一行时间戳如何把 90% 的前缀缓存命中率干成 0</strong>
        </div>
      </div>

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
            <span>把动态时间塞进 System 头部（踩坑写法）</span>
          </label>
          <label class="demo-toggle">
            <input type="checkbox" data-pretty checked />
            <span>工具返回美化缩进 JSON (null, 2)</span>
          </label>
        </div>
      </div>

      <div class="demo-stage demo-stage-3">
        <div class="demo-node" data-n="prefix">
          <div class="demo-node-kicker">A · GPU 前缀块匹配</div>
          <div class="demo-node-title" data-prefix-state>待发请求</div>
          <div class="demo-stack-lines" data-blocks></div>
        </div>
        <div class="demo-node" data-n="cache">
          <div class="demo-node-kicker">B · 缓存命中率</div>
          <div class="demo-node-title" data-hit-rate>0%</div>
          <div class="demo-node-meta" data-hit-meta>静态前缀 8,000 Tokens</div>
        </div>
        <div class="demo-node" data-n="cost">
          <div class="demo-node-kicker">C · 3 轮累计输入账单</div>
          <div class="demo-node-title" data-cost>—</div>
          <div class="demo-node-meta" data-cost-meta>缓存命中按 1 折计费</div>
        </div>
      </div>

      <div class="demo-log-wrap">
        <div class="demo-log-head">
          <span>每轮缓存扫描日志</span>
          <span class="demo-log-tip">把“动态时间塞进头部”取消勾选再跑一次，看账单瞬间掉 70%+</span>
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

  const renderBlocks = (round: number, useTimeAtTop: boolean, usePretty: boolean) => {
    const hit = round > 1 && !useTimeAtTop;
    const toolTokens = usePretty ? 1600 : 1150;
    const items = useTimeAtTop
      ? [
          { label: `System (含 12:30:0${round} 变了!)`, ok: false },
          { label: `Tools 定义 (5,200 tok)`, ok: false },
          { label: `工具 JSON (${toolTokens} tok)`, ok: false },
        ]
      : [
          { label: `System (纯静态 2,800 tok)`, ok: hit },
          { label: `Tools 固定排序 (5,200 tok)`, ok: hit },
          { label: `历史 + 工具 (${toolTokens} tok)`, ok: hit },
          { label: `尾部新消息 + 时间 12:30:0${round}`, ok: false },
        ];
    blocksEl.innerHTML = '';
    for (const item of items) {
      blocksEl.appendChild(
        el(
          'div',
          item.ok ? 'demo-mini-ok' : round === 1 ? 'demo-mini-step' : 'demo-mini-code',
          `${item.ok ? '✓ HIT · ' : round === 1 ? '● 写入 · ' : '✕ MISS · '}${item.label}`
        )
      );
    }
  };

  const resetVisuals = () => {
    for (const n of [nPrefix, nCache, nCost]) n.classList.remove('is-active', 'is-warn', 'is-done');
    prefixState.textContent = '待发请求';
    blocksEl.innerHTML = '<div class="demo-placeholder">点「下一步 →」逐轮推进，或点「自动播完」…</div>';
    hitRateEl.textContent = '—';
    hitMetaEl.textContent = prettyJson ? '含缩进空白多花 ~28% Token' : '紧凑 JSON 已省 ~28% Token';
    costEl.textContent = '—';
    costMetaEl.textContent = '缓存命中按 1 折计费';
    logEl.innerHTML = '';
  };

  const player = new StepPlayer(
    () => {
      const snapTimeAtTop = timeAtTop;
      const snapPretty = prettyJson;
      const baseTokens = 8000;
      const turnToolTokens = snapPretty ? 1600 : 1150;
      let totalBillUnits = 0;

      return [1, 2, 3].map((round) => () => {
        renderBlocks(round, snapTimeAtTop, snapPretty);
        const totalIn = baseTokens + round * turnToolTokens;
        const cached = round === 1 || snapTimeAtTop ? 0 : baseTokens + (round - 1) * turnToolTokens;
        const uncached = totalIn - cached;
        const hitPct = Math.round((cached / totalIn) * 100);
        totalBillUnits += uncached + cached * 0.1;

        prefixState.textContent =
          round === 1
            ? '第 1 轮：冷启动写入 KV'
            : snapTimeAtTop
              ? `第 ${round} 轮：首字节变动，全盘失效！`
              : `第 ${round} 轮：前缀纹丝不动，直接复用 ✓`;
        hitRateEl.textContent = `${hitPct}%`;
        hitMetaEl.textContent = `命中 ${cached.toLocaleString()} / ${totalIn.toLocaleString()} tok`;
        costEl.textContent = `${Math.round(totalBillUnits).toLocaleString()} 等效 tok`;
        costMetaEl.textContent = snapPretty
          ? '美化缩进 JSON 每轮多烧 450 空白 Token'
          : '紧凑 JSON + 高命中省下大笔账单';

        for (const n of [nPrefix, nCache, nCost]) n.classList.remove('is-active', 'is-warn', 'is-done');
        if (round === 1) {
          nPrefix.classList.add('is-active');
          log(`Turn #1`, 'Cold', `首轮输入 ${totalIn} tok，GPU 计算并缓存前缀 KV 矩阵。`, 'info');
        } else if (snapTimeAtTop) {
          nPrefix.classList.add('is-warn');
          nCache.classList.add('is-warn');
          nCost.classList.add('is-warn');
          log(`Turn #${round}`, 'MISS 0%', `因为第 1 行时间戳变了 1 秒，后面 ${totalIn} tok 全部连坐作废，全额重算！`, 'warn');
        } else {
          nPrefix.classList.add('is-done');
          nCache.classList.add('is-done');
          nCost.classList.add('is-done');
          log(`Turn #${round}`, `HIT ${hitPct}%`, `直接复用 ${cached} tok 缓存，只需新算末尾 ${uncached} tok，首字提速且费用暴降！`, 'ok');
        }
      });
    },
    resetVisuals,
    (idx, total, playing) => {
      stepPill.textContent = `TURN ${idx} / ${total}`;
      runBtn.disabled = playing;
    },
    620
  );

  stepBtn.addEventListener('click', () => player.next());
  runBtn.addEventListener('click', () => player.play());
  resetBtn.addEventListener('click', () => player.reset());
  timeTopCheck.addEventListener('change', () => {
    timeAtTop = timeTopCheck.checked;
    player.reset();
    player.play();
  });
  prettyCheck.addEventListener('change', () => {
    prettyJson = prettyCheck.checked;
    player.reset();
    player.play();
  });

  player.play();
}

/* ============================================================================
 * Demo 05: Constrained Decoding FSM Logit Masking & Field Ordering
 * ========================================================================== */
export function mountConstrainedFsmDemo(root: HTMLElement): void {
  let order: 'reasoning-first' | 'decision-first' = 'reasoning-first';
  let step = 0;

  const flows = {
    'reasoning-first': [
      {
        soFar: '{',
        rule: 'Schema 要求第 1 个键必须是 "reasoning"',
        candidates: [
          { tok: '"reasoning":', prob: '42%', ok: true },
          { tok: '"approved":', prob: '35%', ok: false },
          { tok: '好的，分析如下', prob: '23%', ok: false },
        ],
        picked: '"reasoning":',
      },
      {
        soFar: '{"reasoning":',
        rule: '进入自由字符串区域：模型可以充分演算推理草稿',
        candidates: [
          { tok: '"核对3条退款规则均满足，金额未超限"', prob: '78%', ok: true },
          { tok: 'true', prob: '12%', ok: false },
          { tok: '123', prob: '10%', ok: false },
        ],
        picked: '"核对3条退款规则均满足，金额未超限", "approved":',
      },
      {
        soFar: '{"reasoning":"核对3条退款规则均满足，金额未超限", "approved":',
        rule: '此时 FSM 只放行布尔值 true / false，其余全部 -∞',
        candidates: [
          { tok: 'true', prob: '89% (基于前面分析稳准)', ok: true },
          { tok: 'false', prob: '6%', ok: true },
          { tok: '"yes"', prob: '5% → 掩码为 -∞', ok: false },
        ],
        picked: 'true}',
      },
    ],
    'decision-first': [
      {
        soFar: '{',
        rule: 'Schema 逼模型第 1 个键就先拍板 "approved"',
        candidates: [
          { tok: '"approved":', prob: '55%', ok: true },
          { tok: '"reasoning":', prob: '30%', ok: false },
          { tok: '先算一下...', prob: '15%', ok: false },
        ],
        picked: '"approved":',
      },
      {
        soFar: '{"approved":',
        rule: '还没机会算草稿，FSM 只允许立刻吐 true / false！',
        candidates: [
          { tok: 'false', prob: '54% (凭直觉猜错!)', ok: true },
          { tok: 'true', prob: '31%', ok: true },
          { tok: '"我先算算"', prob: '15% → 掩码为 -∞', ok: false },
        ],
        picked: 'false, "reasoning":',
      },
      {
        soFar: '{"approved":false, "reasoning":',
        rule: '结论已写死 false，后面被迫强行编理由自圆其说',
        candidates: [
          { tok: '"虽然满足条件，但保守起见建议拒绝"', prob: '71%', ok: true },
          { tok: 'null', prob: '29%', ok: false },
        ],
        picked: '"虽然满足条件，但保守起见建议拒绝"}',
      },
    ],
  };

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">围观 FSM 掩码器抽词，以及为何 reasoning 放前面智商更高</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-ord="reasoning-first">✓ reasoning 在前</button>
          <button type="button" class="demo-tab" data-ord="decision-first">✕ approved 在前（先猜后圆）</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-next>▶ 采样下一个 Token</button>
          <button type="button" class="demo-btn" data-reset>↺ 重头开始</button>
        </div>
        <span class="demo-log-tip" data-rule></span>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">① 词表 Top 候选词（红框被 FSM 掩码成 -∞ 禁止吐出）</div>
          <div class="demo-stack-lines" data-cands></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">② 已吐出的 100% 合法 JSON 片段</div>
          <pre class="demo-code-out" data-out></pre>
          <div class="demo-caption-note" data-verdict></div>
        </div>
      </div>
    </div>
  `;

  const ordBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-ord]'));
  const nextBtn = root.querySelector<HTMLButtonElement>('[data-next]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const ruleEl = root.querySelector<HTMLElement>('[data-rule]')!;
  const candsEl = root.querySelector<HTMLElement>('[data-cands]')!;
  const outEl = root.querySelector<HTMLElement>('[data-out]')!;
  const verdictEl = root.querySelector<HTMLElement>('[data-verdict]')!;

  const render = () => {
    const list = flows[order];
    const idx = Math.min(step, list.length - 1);
    const cur = list[idx];
    ruleEl.textContent = `步骤 ${idx + 1}/${list.length}：${cur.rule}`;
    candsEl.innerHTML = '';
    for (const c of cur.candidates) {
      candsEl.appendChild(
        el(
          'div',
          c.ok ? 'demo-mini-ok' : 'demo-mini-code',
          `${c.ok ? '✓ 放行' : '✕ 封嘴 (-∞)'}  ${c.tok}   (${c.prob})`
        )
      );
    }
    const done = step >= list.length;
    const text = done ? cur.soFar + cur.picked : cur.soFar;
    outEl.textContent = text;
    verdictEl.textContent = done
      ? order === 'reasoning-first'
        ? '✓ 既 100% 合法 JSON，又因为先写了草稿得出正确答案 approved: true！'
        : '⚠ JSON 语法完全合法，但因为被迫先拍板，模型猜成了 false 还硬圆了一段理由！'
      : '点击「采样下一个 Token」看 FSM 如何一步步推着生成合法 JSON…';
  };

  nextBtn.addEventListener('click', () => {
    if (step < flows[order].length) step += 1;
    else step = 0;
    render();
  });

  resetBtn.addEventListener('click', () => {
    step = 0;
    render();
  });

  for (const b of ordBtns) {
    b.addEventListener('click', () => {
      order = b.dataset.ord === 'decision-first' ? 'decision-first' : 'reasoning-first';
      for (const x of ordBtns) x.classList.toggle('is-active', x === b);
      step = 0;
      render();
    });
  }

  render();
}

/* ============================================================================
 * Demo 06: Hybrid Search (BM25 + HNSW Vector + RRF) & Post-Filter Trap
 * ========================================================================== */
export function mountHybridRrfDemo(root: HTMLElement): void {
  type QueryKey = 'errcode' | 'semantic' | 'tenant';
  type ModeKey = 'hybrid' | 'vector' | 'bm25';
  let qKey: QueryKey = 'errcode';
  let mode: ModeKey = 'hybrid';
  let iterativeScan = true;

  const docs = [
    { id: 'doc-A', title: '错误码表：ERR_4092 支付幂等冲突排查手册', tenant: 42 },
    { id: 'doc-B', title: '架构笔记：如何通过 Idempotency-Key 防止用户重复扣款', tenant: 42 },
    { id: 'doc-C', title: '前端指南：弹窗按钮防抖与连点置灰实践', tenant: 99 },
    { id: 'doc-D', title: '通用排查：HTTP 409 状态码语义说明', tenant: 99 },
  ];

  const rankings: Record<QueryKey, { query: string; vec: string[]; bm25: string[] }> = {
    errcode: {
      query: '报错 ERR_4092 怎么解决？',
      // Pure vector puts doc-D #1 and doc-A #3; only doc-A contains exact token ERR_4092 in BM25
      vec: ['doc-D', 'doc-B', 'doc-A', 'doc-C'],
      bm25: ['doc-A'],
    },
    semantic: {
      query: '怎么避免网络抖动导致扣两次钱？',
      // Pure BM25 matches generic "避免/防抖" -> doc-C #1; vector matches "幂等防重扣" -> doc-B #1
      vec: ['doc-B', 'doc-A', 'doc-D', 'doc-C'],
      bm25: ['doc-C', 'doc-B'],
    },
    tenant: {
      query: 'WHERE tenant_id = 42 AND emb <=> $1 LIMIT 2',
      // Top-2 global HNSW neighbors are tenant 99 (doc-D, doc-C); tenant 42 docs sit at ranks #3/#4
      vec: ['doc-D', 'doc-C', 'doc-B', 'doc-A'],
      bm25: ['doc-A', 'doc-B'],
    },
  };

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">实测 BM25 + 向量 RRF 融合，以及 pgvector 加 WHERE 变 0 条的坑</strong>
        </div>
        <div class="demo-mode-tabs" data-qtabs>
          <button type="button" class="demo-tab is-active" data-q="errcode">搜错误码 ERR_4092</button>
          <button type="button" class="demo-tab" data-q="semantic">搜口语语义</button>
          <button type="button" class="demo-tab" data-q="tenant">加 WHERE 租户过滤</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-mode-tabs" data-mtabs>
          <button type="button" class="demo-tab is-active" data-m="hybrid">✓ Hybrid (BM25+向量+RRF)</button>
          <button type="button" class="demo-tab" data-m="vector">仅向量 (HNSW)</button>
          <button type="button" class="demo-tab" data-m="bm25">仅关键词 (BM25)</button>
        </div>
        <label class="demo-toggle" data-iter-wrap hidden>
          <input type="checkbox" data-iter checked />
          <span>开启 pgvector hnsw.iterative_scan</span>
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
    iterWrap.hidden = qKey !== 'tenant';
    qLabel.textContent = `Query: ${cfg.query}`;

    // Apply HNSW ef_search candidate limit + WHERE tenant_id = 42 BEFORE fusion when iterative_scan is off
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
      scored = vecPool.map((id, i) => ({
        id,
        score: Number((0.91 - i * 0.08).toFixed(2)),
        detail: `cosine=${(0.91 - i * 0.08).toFixed(2)}`,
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
        .sort((a, b) => b.score - a.score);
    }

    resultsEl.innerHTML = '';
    if (scored.length === 0) {
      resultsEl.appendChild(
        el(
          'div',
          'demo-mini-code',
          '✕ 返回 0 条结果！(HNSW 扫出的前 2 个近邻全是 tenant=99，被 WHERE 筛完直接变空)'
        )
      );
    } else {
      scored.slice(0, 3).forEach((item, idx) => {
        const doc = docs.find((d) => d.id === item.id)!;
        const isBest =
          (qKey === 'errcode' && item.id === 'doc-A') ||
          (qKey === 'semantic' && item.id === 'doc-B') ||
          (qKey === 'tenant' && doc.tenant === 42);
        resultsEl.appendChild(
          el(
            'div',
            idx === 0 && isBest ? 'demo-mini-ok' : 'demo-mini-step',
            `#${idx + 1} [tenant:${doc.tenant}] ${doc.title} (${item.detail})`
          )
        );
      });
    }

    if (qKey === 'errcode') {
      explainEl.textContent =
        mode === 'vector'
          ? '纯向量不认识精确错误码 ERR_4092，把正确答案 doc-A 排到了第 3（通用 HTTP 409 排第 1）。'
          : mode === 'bm25'
            ? 'BM25 精确狙击到了 ERR_4092，直接把 doc-A 排在第 1。'
            : 'Hybrid RRF 综合两路名次：doc-A 同时上榜（vec#3 + bm25#1），以 0.0323 稳稳登顶 #1！';
    } else if (qKey === 'semantic') {
      explainEl.textContent =
        mode === 'bm25'
          ? '查询里没出现“幂等”这个词，纯 BM25 把仅含字面近词的 doc-C（防抖）排在了第 1。'
          : mode === 'vector'
            ? '纯向量读懂了“避免扣两次钱 ≈ 支付幂等”，把正确答案 doc-B 排在了第 1。'
            : 'Hybrid RRF 综合两路名次：doc-B（vec#1 + bm25#2）以 0.0325 压过 doc-C（0.0320）稳居 #1！';
    } else if (mode === 'bm25') {
      explainEl.textContent =
        '纯 BM25 走倒排索引加 WHERE 过滤，不受 HNSW iterative_scan 开关影响，但会失去语义召回能力。';
    } else {
      explainEl.textContent = !iterativeScan
        ? mode === 'vector'
          ? '关闭 iterative_scan 时，HNSW 只看全库 Top-2 (doc-D, doc-C)，被 WHERE tenant_id=42 筛完直接变 0 条！'
          : '注意：关闭 iterative_scan 时向量路仍返回 0 条（vec#-），此刻全靠 BM25 路兜底召回 tenant=42！勾上开关即可恢复双路融合。'
        : '开启 hnsw.iterative_scan 后，HNSW 会在 max_scan_tuples 等上限内继续沿图扩搜，大幅减少假空（极低占比租户仍建议建分区表或部分索引）。';
    }

    formulaEl.innerHTML = `
      <div class="demo-kv"><span>当前检索模式</span><code>${mode.toUpperCase()}</code></div>
      <div class="demo-kv"><span>融合公式</span><code>RRF = 1/(60+rank_v) + 1/(60+rank_b)</code></div>
    `;
  };

  for (const b of qBtns) {
    b.addEventListener('click', () => {
      qKey = (b.dataset.q as QueryKey) ?? 'errcode';
      for (const x of qBtns) x.classList.toggle('is-active', x === b);
      if (qKey === 'tenant') {
        mode = 'vector';
        iterativeScan = false;
        iterCheck.checked = false;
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

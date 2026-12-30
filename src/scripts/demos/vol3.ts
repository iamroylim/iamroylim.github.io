import { StepPlayer, el } from './shared';

/* ============================================================================
 * Demo 07: MCP stdio console.log Crash + Context Tax vs CLI Calculator
 * ========================================================================== */
export function mountMcpWireDemo(root: HTMLElement): void {
  let tab: 'stdio' | 'tax' = 'stdio';
  let polluteStdout = true;
  let serverCount = 10;

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">亲眼看 console.log 打崩 MCP stdio，再算算 120 个工具的上下文税</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-tab="stdio">① stdio 管道排雷</button>
          <button type="button" class="demo-tab" data-tab="tax">② MCP vs CLI 上下文税</button>
        </div>
      </div>

      <div data-view-stdio>
        <div class="demo-controls">
          <div class="demo-btn-group">
            <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
            <button type="button" class="demo-btn" data-call>▶ 自动播完</button>
            <button type="button" class="demo-btn" data-reset>↺ 重置</button>
          </div>
          <div class="demo-stat-chip"><span data-step-pill>STEP 0 / 3</span></div>
          <label class="demo-toggle">
            <input type="checkbox" data-pollute checked />
            <span>Server 里手滑写了 console.log("db connected")</span>
          </label>
        </div>
        <div class="demo-stage demo-stage-3">
          <div class="demo-node" data-n="host">
            <div class="demo-node-kicker">A · Host 发出 (stdin)</div>
            <div class="demo-node-code" data-in>{"jsonrpc":"2.0","id":7,"method":"tools/call"}</div>
          </div>
          <div class="demo-node" data-n="pipe">
            <div class="demo-node-kicker">B · stdout 管道真实字节</div>
            <div class="demo-stack-lines" data-out></div>
          </div>
          <div class="demo-node" data-n="res">
            <div class="demo-node-kicker">C · Host 解析结果</div>
            <div class="demo-stack-lines" data-res></div>
          </div>
        </div>
      </div>

      <div data-view-tax hidden>
        <div class="demo-controls">
          <div class="demo-mode-tabs" data-counts>
            <button type="button" class="demo-tab" data-c="1">1 个 MCP (12 工具)</button>
            <button type="button" class="demo-tab" data-c="5">5 个 MCP (60 工具)</button>
            <button type="button" class="demo-tab is-active" data-c="10">10 个 MCP (120 工具)</button>
          </div>
        </div>
        <div class="demo-split-2">
          <div class="demo-panel">
            <div class="demo-panel-label">还没说第一句话，先吃掉多少初始 Token？</div>
            <div class="demo-kv-list" data-tax-rows></div>
          </div>
          <div class="demo-panel">
            <div class="demo-panel-label">选型建议</div>
            <div class="demo-caption-note" data-tax-note></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const tabBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-tab]'));
  const viewStdio = root.querySelector<HTMLElement>('[data-view-stdio]')!;
  const viewTax = root.querySelector<HTMLElement>('[data-view-tax]')!;
  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const callBtn = root.querySelector<HTMLButtonElement>('[data-call]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const stepPill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const polluteCheck = root.querySelector<HTMLInputElement>('[data-pollute]')!;
  const nHost = root.querySelector<HTMLElement>('[data-n="host"]')!;
  const nPipe = root.querySelector<HTMLElement>('[data-n="pipe"]')!;
  const nRes = root.querySelector<HTMLElement>('[data-n="res"]')!;
  const outEl = root.querySelector<HTMLElement>('[data-out]')!;
  const resEl = root.querySelector<HTMLElement>('[data-res]')!;
  const countBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-c]'));
  const taxRows = root.querySelector<HTMLElement>('[data-tax-rows]')!;
  const taxNote = root.querySelector<HTMLElement>('[data-tax-note]')!;

  const resetStdio = () => {
    for (const n of [nHost, nPipe, nRes]) n.classList.remove('is-active', 'is-warn', 'is-done');
    outEl.innerHTML = '<div class="demo-placeholder">等待子进程写出 stdout…</div>';
    resEl.innerHTML = '<div class="demo-placeholder">等待 Host 解析…</div>';
  };

  const stdioPlayer = new StepPlayer(
    () => {
      const snapPollute = polluteStdout;
      return [
        () => {
          nHost.classList.add('is-active');
        },
        () => {
          outEl.innerHTML = '';
          if (snapPollute) {
            nPipe.classList.add('is-warn');
            outEl.appendChild(el('div', 'demo-mini-code', 'db connected   ← 混进了 stdout！'));
            outEl.appendChild(el('div', 'demo-mini-step', '{"jsonrpc":"2.0","id":7,"result":{"rows":3}}'));
          } else {
            nPipe.classList.add('is-done');
            outEl.appendChild(el('div', 'demo-mini-ok', '{"jsonrpc":"2.0","id":7,"result":{"rows":3}}'));
            outEl.appendChild(el('div', 'demo-mini-step', '(日志改写 console.error → 安全走 stderr)'));
          }
        },
        () => {
          resEl.innerHTML = '';
          if (snapPollute) {
            nRes.classList.add('is-warn');
            resEl.appendChild(el('div', 'demo-mini-code', '✕ SyntaxError: Unexpected token "d" in JSON → 连接断开！'));
          } else {
            nRes.classList.add('is-done');
            resEl.appendChild(el('div', 'demo-mini-ok', '✓ 解析成功：拿到 rows = 3，继续下一轮推理'));
          }
        },
      ];
    },
    resetStdio,
    (idx, total, playing) => {
      stepPill.textContent = `STEP ${idx} / ${total}`;
      callBtn.disabled = playing;
    },
    360
  );

  const renderTax = () => {
    const tools = serverCount * 12;
    const mcpTokens = tools * 220;
    const deferredTokens = 650;
    const cliTokens = 120;
    taxRows.innerHTML = `
      <div class="demo-kv"><span>全量塞入 ${tools} 个 MCP Schema</span><code class="is-accent">${mcpTokens.toLocaleString()} tokens</code></div>
      <div class="demo-kv"><span>MCP + Deferred Tool Search 按需加载</span><code>~${deferredTokens} tokens</code></div>
      <div class="demo-kv"><span>直接给 Shell CLI + --help</span><code>~${cliTokens} tokens</code></div>
    `;
    taxNote.textContent =
      serverCount >= 5
        ? `挂载 ${serverCount} 个 MCP Server 未开口就先花掉 ${mcpTokens.toLocaleString()} Tokens，不仅贵还会稀释工具选择准确率！如果宿主本来就有 Shell，优先用 CLI + jq；无 Shell 宿主再上 MCP + 按需发现。`
        : '只有 1 个轻量 MCP Server 时上下文税很小，此时直接用 MCP 享受强 Schema 校验和 OAuth 鉴权最省心。';
  };

  for (const b of tabBtns) {
    b.addEventListener('click', () => {
      tab = b.dataset.tab === 'tax' ? 'tax' : 'stdio';
      for (const x of tabBtns) x.classList.toggle('is-active', x === b);
      viewStdio.hidden = tab !== 'stdio';
      viewTax.hidden = tab !== 'tax';
      if (tab === 'stdio') {
        stdioPlayer.reset();
        stdioPlayer.play();
      } else {
        stdioPlayer.stop();
        renderTax();
      }
    });
  }

  for (const b of countBtns) {
    b.addEventListener('click', () => {
      serverCount = Number(b.dataset.c || 10);
      for (const x of countBtns) x.classList.toggle('is-active', x === b);
      renderTax();
    });
  }

  stepBtn.addEventListener('click', () => stdioPlayer.next());
  callBtn.addEventListener('click', () => stdioPlayer.play());
  resetBtn.addEventListener('click', () => stdioPlayer.reset());
  polluteCheck.addEventListener('change', () => {
    polluteStdout = polluteCheck.checked;
    stdioPlayer.reset();
    stdioPlayer.play();
  });

  stdioPlayer.play();
  renderTax();
}

/* ============================================================================
 * Demo 08: Four-Layer Protocol Stack Journey (ACP -> MCP -> A2A -> AG-UI)
 * ========================================================================== */
export function mountProtocolRouterDemo(root: HTMLElement): void {
  const hops = [
    {
      key: 'acp',
      title: '① IDE ↔ Coding Agent (ACP)',
      packet: 'session/prompt { file: "pay.ts", cursor: 42 }',
      why: '需要紧贴编辑器工作区、光标与 Diff 视图，像 LSP 一样解耦不同 IDE 与编程 Agent。',
    },
    {
      key: 'mcp',
      title: '② Agent ↔ 本地数据库 (MCP)',
      packet: 'tools/call { name: "pg_describe", table: "orders" }',
      why: '查表结构是确定性、短平快的本地工具调用，无需跨组织自治推理。',
    },
    {
      key: 'a2a',
      title: '③ 主 Agent ↔ 外部风控 Agent (A2A v0.3)',
      packet: 'GET /.well-known/agent-card.json → POST /a2a (message/send)',
      why: '先拉 Agent Card 发现服务端点，再向卡内声明的 /a2a 接口发异步任务——跨组织不暴露内部 Prompt。',
    },
    {
      key: 'agui',
      title: '④ Agent ↔ Web 控制台 (AG-UI)',
      packet: 'RUN_FINISHED { outcome: { type: "interrupt", interrupts: [{ id: "int_1", reason: "tool_call", toolCallId: "call_diff_1" }] } }',
      why: '面向人类前端 UI：通过标准 AG-UI tool_call interrupt 契约绑定具体工具 ID 暂停审批，同时推送流式文字与状态。',
    },
  ];

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">一条真实需求跑完 4 套协议：为什么谁都替代不了谁？</strong>
        </div>
        <div class="demo-stat-chip"><span data-step-pill>HOP 0 / 4</span></div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-run>▶ 自动播完</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <span class="demo-caption-note">点「下一步 →」逐跳看 ACP → MCP → A2A → AG-UI 各自负责的边界</span>
      </div>

      <div class="demo-stage demo-stage-4">
        ${hops
          .map(
            (h) => `
          <div class="demo-node" data-hop="${h.key}">
            <div class="demo-node-kicker">${h.title}</div>
            <div class="demo-node-code">${h.packet}</div>
            <div class="demo-node-meta">${h.why}</div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const runBtn = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const stepPill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const nodes = hops.map((h) => root.querySelector<HTMLElement>(`[data-hop="${h.key}"]`)!);

  const player = new StepPlayer(
    () =>
      nodes.map((node, i) => () => {
        if (i > 0) {
          nodes[i - 1].classList.remove('is-active');
          nodes[i - 1].classList.add('is-done');
        }
        node.classList.add(i === nodes.length - 1 ? 'is-done' : 'is-active');
      }),
    () => {
      for (const n of nodes) n.classList.remove('is-active', 'is-done');
    },
    (idx, total, playing) => {
      stepPill.textContent = `HOP ${idx} / ${total}`;
      runBtn.disabled = playing;
    },
    500
  );

  stepBtn.addEventListener('click', () => player.next());
  runBtn.addEventListener('click', () => player.play());
  resetBtn.addEventListener('click', () => player.reset());
  player.play();
}

/* ============================================================================
 * Demo 09: CDP + Accessibility Tree vs Pure Screenshot Coordinates
 * ========================================================================== */
export function mountGuiLocateDemo(root: HTMLElement): void {
  let method: 'axtree' | 'vision' | 'dom' = 'axtree';
  let showBanner = true;

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">实测网页突然弹出广告横幅时：无障碍树 Ref vs 纯截图坐标点击</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-m="axtree">✓ CDP + 无障碍树</button>
          <button type="button" class="demo-tab" data-m="vision">纯截图坐标 (x,y)</button>
          <button type="button" class="demo-tab" data-m="dom">裸 HTML DOM</button>
        </div>
      </div>

      <div class="demo-controls">
        <button type="button" class="demo-btn is-primary" data-click>▶ 让 Agent 点击「提交订单」</button>
        <label class="demo-toggle">
          <input type="checkbox" data-banner checked />
          <span>突然在顶部弹出一条公告横幅（页面整体下移 38px）</span>
        </label>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">模拟目标网页</div>
          <div class="demo-mock-web" data-web>
            <div class="demo-mock-banner" data-mock-banner>🔔 限时公告：系统今晚维护（把下方按钮挤下去了！）</div>
            <div class="demo-mock-row">收件邮箱：roy@example.com</div>
            <div class="demo-mock-btn" data-target-btn>提交订单  [ref=e14]</div>
            <div class="demo-click-dot" data-dot hidden></div>
          </div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">Agent 看到的输入 &amp; 点击结果</div>
          <div class="demo-stack-lines" data-out></div>
        </div>
      </div>
    </div>
  `;

  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-m]'));
  const clickBtn = root.querySelector<HTMLButtonElement>('[data-click]')!;
  const bannerCheck = root.querySelector<HTMLInputElement>('[data-banner]')!;
  const mockBanner = root.querySelector<HTMLElement>('[data-mock-banner]')!;
  const targetBtn = root.querySelector<HTMLElement>('[data-target-btn]')!;
  const dot = root.querySelector<HTMLElement>('[data-dot]')!;
  const outEl = root.querySelector<HTMLElement>('[data-out]')!;

  const syncBanner = () => {
    mockBanner.hidden = !showBanner;
    dot.hidden = true;
    targetBtn.classList.remove('is-hit');
  };

  const trigger = () => {
    syncBanner();
    outEl.innerHTML = '';
    if (method === 'axtree') {
      targetBtn.classList.add('is-hit');
      outEl.appendChild(
        el('div', 'demo-mini-step', 'AXTree 仅 4 行 (~180 tok)：[e14] button "提交订单"')
      );
      outEl.appendChild(
        el(
          'div',
          'demo-mini-ok',
          '✓ CDP 按后端节点 ID (ref=e14) 派发点击：不管横幅把按钮挤到哪，100% 精准命中！'
        )
      );
    } else if (method === 'vision') {
      dot.hidden = false;
      dot.style.top = showBanner ? '54px' : '82px';
      dot.style.left = '90px';
      if (showBanner) {
        outEl.appendChild(
          el('div', 'demo-mini-step', '截图发给 VLM 耗时 1.8s → 模型按旧排版预测 click(90, 54)')
        );
        outEl.appendChild(
          el('div', 'demo-mini-code', '✕ 翻车！红点点到了「收件邮箱」空白行上，按钮根本没触发！')
        );
      } else {
        targetBtn.classList.add('is-hit');
        outEl.appendChild(
          el('div', 'demo-mini-ok', '✓ 无排版变化时坐标命中，但单步消耗 ~1,400 图片 Token 且需切前台。')
        );
      }
    } else {
      targetBtn.classList.add('is-hit');
      outEl.appendChild(
        el('div', 'demo-mini-code', '⚠ 整页 HTML 塞进 14,800 Tokens 噪音（div/svg/隐藏节点）')
      );
      outEl.appendChild(
        el('div', 'demo-mini-step', '勉强命中但单页成本是无障碍树的 50 倍，遇 Shadow DOM 直接盲区。')
      );
    }
  };

  for (const b of modeBtns) {
    b.addEventListener('click', () => {
      method = (b.dataset.m as 'axtree' | 'vision' | 'dom') ?? 'axtree';
      for (const x of modeBtns) x.classList.toggle('is-active', x === b);
      trigger();
    });
  }

  bannerCheck.addEventListener('change', () => {
    showBanner = bannerCheck.checked;
    trigger();
  });

  clickBtn.addEventListener('click', trigger);
  trigger();
}

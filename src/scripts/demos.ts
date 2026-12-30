import {
  mountBpeCacheDemo,
  mountConstrainedFsmDemo,
  mountHybridRrfDemo,
} from './demos/vol2';
import {
  mountGuiLocateDemo,
  mountMcpWireDemo,
  mountProtocolRouterDemo,
} from './demos/vol3';
import {
  mountGatewayOpsDemo,
  mountPtyProcessDemo,
  mountWebhookAckDemo,
} from './demos/vol4';
import {
  mountEvalCicdGateDemo,
  mountEvalDatasetPipelineDemo,
  mountEvalJudgeBiasDemo,
  mountEvalPassKDemo,
  mountEvalRagTriadDemo,
  mountEvalRedteamDemo,
  mountEvalTrajectoryDemo,
} from './demos/eval';
import { StepPlayer, TimerBag, el, escapeHtml } from './demos/shared';

/* ============================================================================
 * Demo 1: SSE vs WebSocket / Polling + Production Traps (Nginx, UTF-8, Abort)
 * ========================================================================== */
type TransportMode = 'sse' | 'ws' | 'polling';

function mountSsePipelineDemo(root: HTMLElement): void {
  let mode: TransportMode = 'sse';
  let nginxBuffering = false;
  let brokenUtf8 = false;
  let aborted = false;

  const tokens = [
    '大白话讲，',
    'SSE 就像',
    '收音机直播：',
    '模型吐一个词，',
    '浏览器立刻',
    '蹦出一个词！',
  ];

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">亲眼看一条流式回答从 LLM 传到浏览器</strong>
        </div>
        <div class="demo-mode-tabs" role="tablist" aria-label="切换传输方案">
          <button type="button" class="demo-tab is-active" data-mode="sse">SSE 流式</button>
          <button type="button" class="demo-tab" data-mode="ws">WebSocket</button>
          <button type="button" class="demo-tab" data-mode="polling">短轮询对比</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-run>▶ 自动播完</button>
          <button type="button" class="demo-btn is-danger" data-stop disabled>⏹ 点停止 (测 AbortSignal)</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip"><span data-step-pill>STEP 0 / 8</span></div>
        <div class="demo-toggles" data-sse-toggles>
          <label class="demo-toggle">
            <input type="checkbox" data-toggle-nginx />
            <span>开启 Nginx 缓冲（复现“憋大招”）</span>
          </label>
          <label class="demo-toggle">
            <input type="checkbox" data-toggle-utf8 />
            <span>漏传 stream: true（复现中文 &#xFFFD; 乱码）</span>
          </label>
        </div>
      </div>

      <div class="demo-stage demo-stage-4">
        <div class="demo-node" data-node="llm">
          <div class="demo-node-kicker">A · 上游 LLM</div>
          <div class="demo-node-title" data-llm-state>待命</div>
          <div class="demo-node-meta" data-llm-meta>已生成 0 / 6 块</div>
        </div>
        <div class="demo-node" data-node="bff">
          <div class="demo-node-kicker">B · 你的后端</div>
          <div class="demo-node-title" data-bff-state>等待请求</div>
          <div class="demo-node-code" data-bff-frame>—</div>
        </div>
        <div class="demo-node" data-node="proxy">
          <div class="demo-node-kicker">C · Nginx / 网关</div>
          <div class="demo-node-title" data-proxy-state>直通透传</div>
          <div class="demo-node-meta" data-proxy-meta>X-Accel-Buffering: no</div>
        </div>
        <div class="demo-node" data-node="browser">
          <div class="demo-node-kicker">D · 浏览器气泡</div>
          <div class="demo-chat-bubble" data-browser-text><span class="demo-placeholder">点「下一步 →」逐跳推进，或点「自动播完」…</span></div>
        </div>
      </div>

      <div class="demo-log-wrap">
        <div class="demo-log-head">
          <span>实时链路事件流</span>
          <span class="demo-log-tip" data-summary>提示：推荐点「下一步 →」逐帧观察 A → B → C → D 流转</span>
        </div>
        <ol class="demo-log" data-log aria-live="polite"></ol>
      </div>
    </div>
  `;

  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const runBtn = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const stopBtn = root.querySelector<HTMLButtonElement>('[data-stop]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const stepPill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const sseToggles = root.querySelector<HTMLElement>('[data-sse-toggles]')!;
  const nginxCheck = root.querySelector<HTMLInputElement>('[data-toggle-nginx]')!;
  const utf8Check = root.querySelector<HTMLInputElement>('[data-toggle-utf8]')!;

  const nodeLlm = root.querySelector<HTMLElement>('[data-node="llm"]')!;
  const nodeBff = root.querySelector<HTMLElement>('[data-node="bff"]')!;
  const nodeProxy = root.querySelector<HTMLElement>('[data-node="proxy"]')!;
  const nodeBrowser = root.querySelector<HTMLElement>('[data-node="browser"]')!;

  const llmState = root.querySelector<HTMLElement>('[data-llm-state]')!;
  const llmMeta = root.querySelector<HTMLElement>('[data-llm-meta]')!;
  const bffState = root.querySelector<HTMLElement>('[data-bff-state]')!;
  const bffFrame = root.querySelector<HTMLElement>('[data-bff-frame]')!;
  const proxyState = root.querySelector<HTMLElement>('[data-proxy-state]')!;
  const proxyMeta = root.querySelector<HTMLElement>('[data-proxy-meta]')!;
  const browserText = root.querySelector<HTMLElement>('[data-browser-text]')!;
  const summaryEl = root.querySelector<HTMLElement>('[data-summary]')!;
  const logEl = root.querySelector<HTMLOListElement>('[data-log]')!;

  const pulse = (node: HTMLElement, cls: 'is-active' | 'is-warn' | 'is-done' = 'is-active') => {
    node.classList.remove('is-active', 'is-warn', 'is-done');
    void node.offsetWidth;
    node.classList.add(cls);
  };

  const clearNodeStates = () => {
    for (const n of [nodeLlm, nodeBff, nodeProxy, nodeBrowser]) {
      n.classList.remove('is-active', 'is-warn', 'is-done');
    }
  };

  const appendLog = (ms: number, badge: string, msg: string, tone: 'info' | 'ok' | 'warn' = 'info') => {
    const li = el('li', `demo-log-item is-${tone}`);
    li.innerHTML = `<span class="demo-log-ts">+${String(ms).padStart(4, '0')}ms</span><span class="demo-log-badge">${escapeHtml(badge)}</span><span class="demo-log-msg">${escapeHtml(msg)}</span>`;
    logEl.appendChild(li);
    logEl.scrollTop = logEl.scrollHeight;
  };

  const resetVisuals = () => {
    aborted = false;
    clearNodeStates();
    llmState.textContent = '待命';
    llmMeta.textContent = `已生成 0 / ${tokens.length} 块`;
    bffState.textContent = '等待请求';
    bffFrame.textContent = '—';
    if (mode === 'sse') {
      proxyState.textContent = nginxBuffering ? '缓冲开启 (攒满再发)' : '直通透传';
      proxyMeta.textContent = nginxBuffering
        ? 'proxy_buffering on · 攒包中'
        : 'X-Accel-Buffering: no';
    } else if (mode === 'ws') {
      proxyState.textContent = '101 协议升级';
      proxyMeta.textContent = '有状态全双工长连接';
    } else {
      proxyState.textContent = '普通 HTTP 短连接';
      proxyMeta.textContent = '无流式，每次重新建连';
    }
    browserText.innerHTML = '<span class="demo-placeholder">点「下一步 →」逐跳推进，或点「自动播完」…</span>';
    logEl.innerHTML = '';
  };

  const buildSteps = (): Array<() => void> => {
    const useNginxBuffering = nginxBuffering;
    const useBrokenUtf8 = brokenUtf8;
    const steps: Array<() => void> = [];

    if (mode === 'sse') {
      let bufferedText = '';
      let renderedText = '';
      steps.push(() => {
        browserText.textContent = '';
        summaryEl.textContent = useNginxBuffering
          ? '观察 C 节点：Nginx 正在默默攒包，浏览器半天收不到一个字！'
          : '观察 A → B → C → D：每吐一块立刻透传到浏览器';
        appendLog(0, 'Browser', 'POST /api/chat (Accept: text/event-stream) 发起请求');
        pulse(nodeBff);
        bffState.textContent = '返回 200 流头';
        bffFrame.textContent = 'Content-Type: text/event-stream';
      });
      tokens.forEach((chunk, idx) => {
        const t = 320 + idx * 440;
        steps.push(() => {
          pulse(nodeLlm);
          llmState.textContent = '推理吐字中';
          llmMeta.textContent = `已生成 ${idx + 1} / ${tokens.length} 块 (持续计费)`;
          pulse(nodeBff);
          bffState.textContent = `写出第 ${idx + 1} 帧`;
          bffFrame.textContent = `data: {"delta":"${chunk}"}`;

          const displayChunk = useBrokenUtf8 && idx === 2 ? '收音\uFFFD直\uFFFD：' : chunk;
          if (useNginxBuffering && idx < tokens.length - 1) {
            bufferedText += displayChunk;
            pulse(nodeProxy, 'is-warn');
            proxyState.textContent = `卡在缓冲区 (${(idx + 1) * 640}B / 4KB)`;
            proxyMeta.textContent = '还没攒够 4KB，暂不发给浏览器！';
            appendLog(t, 'Nginx', `扣下第 ${idx + 1} 帧 "${chunk}" 进缓冲区，浏览器此时仍一片空白`, 'warn');
          } else {
            const payload = useNginxBuffering ? bufferedText + displayChunk : displayChunk;
            bufferedText = '';
            pulse(nodeProxy, useNginxBuffering ? 'is-warn' : 'is-active');
            proxyState.textContent = useNginxBuffering ? '流结束，一次性全倒出！' : '实时 flush 透传';
            proxyMeta.textContent = useNginxBuffering ? '憋了 2.5 秒才整段吐给用户' : '0 堆积 · 逐帧直出';
            renderedText += payload;
            pulse(nodeBrowser, useBrokenUtf8 && idx === 2 ? 'is-warn' : 'is-done');
            browserText.textContent = renderedText;
            if (useBrokenUtf8 && idx === 2) {
              appendLog(t, 'Browser', 'TCP 分包把 3 字节汉字从中间劈开，漏传 { stream: true } 导致乱码 \uFFFD！', 'warn');
            } else {
              appendLog(
                t,
                useNginxBuffering ? 'Browser' : 'SSE',
                useNginxBuffering ? `缓冲终于冲刷，浏览器瞬间蹦出整段：“${payload}”` : `透传 data 帧 → 浏览器立刻追加：“${payload}”`,
                'ok'
              );
            }
          }
        });
      });
      steps.push(() => {
        llmState.textContent = '生成完毕';
        bffState.textContent = '发送 [DONE] 关流';
        bffFrame.textContent = 'data: [DONE]';
        pulse(nodeLlm, 'is-done');
        pulse(nodeBff, 'is-done');
        pulse(nodeBrowser, 'is-done');
        appendLog(320 + tokens.length * 440, 'Done', '流正常结束，HTTP 连接归还连接池。', 'ok');
      });
    } else if (mode === 'ws') {
      let rendered = '';
      steps.push(() => {
        browserText.textContent = '';
        summaryEl.textContent = 'WebSocket 需先 101 握手建有状态长连接，适合随时双向打断，纯文本问答显得偏重';
        appendLog(0, 'Browser', 'GET /ws (Upgrade: websocket) 发起 101 协议升级握手');
        pulse(nodeProxy, 'is-warn');
        proxyState.textContent = '101 Switching Protocols';
        proxyMeta.textContent = '绑定到固定后端 Pod（有状态）';
      });
      steps.push(() => {
        pulse(nodeBff);
        bffState.textContent = '已登记长连接会话';
        bffFrame.textContent = 'WS Frame ← {"type":"prompt"}';
        appendLog(420, 'WS', '握手成功，前端通过帧发送 Prompt（同时需维护心跳 ping/pong）');
      });
      tokens.forEach((chunk, idx) => {
        const t = 780 + idx * 360;
        steps.push(() => {
          pulse(nodeLlm);
          llmState.textContent = '推理吐字中';
          llmMeta.textContent = `已生成 ${idx + 1} / ${tokens.length} 块`;
          pulse(nodeBff);
          bffState.textContent = '推送 WS 帧';
          bffFrame.textContent = `WS → {"t":"delta","v":"${chunk}"}`;
          pulse(nodeBrowser, 'is-active');
          rendered += chunk;
          browserText.textContent = rendered;
          appendLog(t, 'WS', `双向信道推送帧：“${chunk}”（此时用户也可随时逆向发语音打断帧）`, 'ok');
        });
      });
      steps.push(() => {
        llmState.textContent = '生成完毕';
        proxyMeta.textContent = '连接仍常驻挂着（占内存与句柄）';
        pulse(nodeBrowser, 'is-done');
        appendLog(3200, 'Note', '回答结束但 WS 连接仍保持存活，K8s 滚动发布时需处理断连重连与状态迁移。', 'warn');
      });
    } else {
      steps.push(() => {
        browserText.textContent = '';
        summaryEl.textContent = '短轮询：每隔 900ms 跑去问一次“好了没”，前几轮全是空跑，最后整段蹦出';
        appendLog(0, 'Browser', 'POST /api/jobs 提交任务，拿到 jobId="job_42"');
        pulse(nodeLlm);
        llmState.textContent = '后台默默推理中...';
        llmMeta.textContent = '前端完全看不到进度';
        pulse(nodeBff);
        bffState.textContent = '入队异步生成';
        bffFrame.textContent = '{"jobId":"job_42","status":"pending"}';
      });
      [1, 2, 3].forEach((round) => {
        const t = round * 750;
        steps.push(() => {
          pulse(nodeProxy, 'is-warn');
          proxyState.textContent = `第 ${round} 次轮询请求`;
          proxyMeta.textContent = 'GET /api/jobs/job_42';
          if (round < 3) {
            llmMeta.textContent = `后台已生成 ${round * 2} / ${tokens.length} 块`;
            bffFrame.textContent = '{"status":"running","text":""}';
            browserText.innerHTML = `<span class="demo-placeholder">思考中…（第 ${round} 次轮询空手而归）</span>`;
            appendLog(t, 'Poll', `第 ${round} 次 GET 询问结果 → 还没好，空转一次 HTTP 请求`, 'warn');
          } else {
            const full = tokens.join('');
            llmState.textContent = '全部生成完毕';
            llmMeta.textContent = `已生成 ${tokens.length} / ${tokens.length} 块`;
            bffState.textContent = '返回整段 JSON';
            bffFrame.textContent = '{"status":"done","text":"..."}';
            pulse(nodeLlm, 'is-done');
            pulse(nodeBrowser, 'is-done');
            browserText.textContent = full;
            appendLog(t, 'Poll', '第 3 次轮询终于拿到全文！前面干等 2.25 秒，无逐字打字机感。', 'ok');
          }
        });
      });
    }
    return steps;
  };

  const player = new StepPlayer(
    buildSteps,
    resetVisuals,
    (idx, total, playing) => {
      const inFlight = !aborted && idx > 0 && idx < total;
      stepPill.textContent = aborted ? '已中断 (Aborted)' : `STEP ${idx} / ${total}`;
      runBtn.disabled = playing;
      stopBtn.disabled = !inFlight;
      nginxCheck.disabled = playing || inFlight;
      utf8Check.disabled = playing || inFlight;
    },
    440
  );

  stopBtn.addEventListener('click', () => {
    if (aborted || player.current === 0 || player.current >= player.total) return;
    aborted = true;
    player.stop();
    pulse(nodeBrowser, 'is-warn');
    pulse(nodeBff, 'is-warn');
    pulse(nodeLlm, 'is-warn');
    bffState.textContent = '捕获 res.close (未 finished) → abort()';
    bffFrame.textContent = 'upstreamController.abort()';
    llmState.textContent = '已立刻掐断推理 ✓';
    llmMeta.textContent = '省下剩余未生成 Token 费用！';
    appendLog(999, 'Abort', '用户点击停止 → 后端把 AbortSignal 透传给上游 LLM，推理瞬间停机止损！', 'ok');
  });

  stepBtn.addEventListener('click', () => {
    if (aborted) player.reset();
    player.next();
  });
  runBtn.addEventListener('click', () => {
    if (aborted) player.reset();
    player.play();
  });
  resetBtn.addEventListener('click', () => player.reset());

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      mode = (btn.dataset.mode as TransportMode) ?? 'sse';
      for (const b of modeBtns) b.classList.toggle('is-active', b === btn);
      sseToggles.hidden = mode !== 'sse';
      player.reset();
    });
  }

  nginxCheck.addEventListener('change', () => {
    nginxBuffering = nginxCheck.checked;
    if (aborted || player.current === 0 || player.current >= player.total) player.reset();
  });

  utf8Check.addEventListener('change', () => {
    brokenUtf8 = utf8Check.checked;
    if (aborted || player.current === 0 || player.current >= player.total) player.reset();
  });

  player.reset();
}

/* ============================================================================
 * Demo 2A: Streaming Markdown — Naive O(N^2) vs Block Memoization + Healer
 * ========================================================================== */
function mountMarkdownFreezeDemo(root: HTMLElement): void {
  const timers = new TimerBag();
  let strategy: 'naive' | 'frozen' = 'frozen';
  let stepIdx = 0;

  const steps: Array<{ b0: string; b1: string; b2: string; note: string }> = [
    {
      b0: '## 为什么卡顿？',
      b1: '',
      b2: '',
      note: '第 1 块标题刚到达',
    },
    {
      b0: '## 为什么卡顿？',
      b1: '```ts\nconst stream = await fetch("/chat")\nconst reader = stream.body.getReader()\n```',
      b2: '',
      note: '第 1 块已空行封口；第 2 块代码块写完闭合',
    },
    {
      b0: '## 为什么卡顿？',
      b1: '```ts\nconst stream = await fetch("/chat")\nconst reader = stream.body.getReader()\n```',
      b2: '核心原因在于：**每来一个字',
      note: '第 3 块刚吐出半截加粗 "**每来一个字"（还没吐闭合 **）',
    },
    {
      b0: '## 为什么卡顿？',
      b1: '```ts\nconst stream = await fetch("/chat")\nconst reader = stream.body.getReader()\n```',
      b2: '核心原因在于：**每来一个字都重算整篇',
      note: '第 3 块继续冒字，前两块内容其实 1 个字符都没变',
    },
    {
      b0: '## 为什么卡顿？',
      b1: '```ts\nconst stream = await fetch("/chat")\nconst reader = stream.body.getReader()\n```',
      b2: '核心原因在于：**每来一个字都重算整篇 AST**，页面必掉帧。',
      note: '第 3 块自然闭合完成！',
    },
  ];

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">对比：全量重算 O(N²) vs 块级“塑封”冻结 O(1)</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-strat="frozen">✓ 块级冻结 + 语法补全</button>
          <button type="button" class="demo-tab" data-strat="naive">✕ 新手暴力全量重算</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-play>▶ 自动流式演示</button>
          <button type="button" class="demo-btn" data-step>单步 +1</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip">
          <span>累计重算字符量：</span>
          <strong data-work-count>0</strong>
          <span>chars</span>
        </div>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">内部 Block 渲染器（看哪几块在重复干活）</div>
          <div class="demo-blocks" data-blocks></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">用户屏幕看到的效果（注意半截 ** 闪不闪）</div>
          <div class="demo-preview-box" data-preview>
            <span class="demo-placeholder">点「自动流式演示」或「单步 +1」观察每一步重算成本…</span>
          </div>
          <div class="demo-caption-note" data-step-note>就绪</div>
        </div>
      </div>
    </div>
  `;

  const stratBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-strat]'));
  const playBtn = root.querySelector<HTMLButtonElement>('[data-play]')!;
  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const workCountEl = root.querySelector<HTMLElement>('[data-work-count]')!;
  const blocksEl = root.querySelector<HTMLElement>('[data-blocks]')!;
  const previewEl = root.querySelector<HTMLElement>('[data-preview]')!;
  const noteEl = root.querySelector<HTMLElement>('[data-step-note]')!;

  let totalWork = 0;

  const healInlineBold = (text: string, enableHeal: boolean): string => {
    const safe = escapeHtml(text);
    const count = (safe.match(/\*\*/g) ?? []).length;
    const processed = enableHeal && count % 2 === 1 ? `${safe}**` : safe;
    return processed.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  };

  const renderStep = (idx: number) => {
    const s = steps[idx];
    const activeBlocks = [
      { id: 0, label: 'Block #0 · 标题', text: s.b0 },
      { id: 1, label: 'Block #1 · 代码块 (Shiki 高亮最耗时)', text: s.b1 },
      { id: 2, label: 'Block #2 · 末尾活跃段落', text: s.b2 },
    ].filter((b) => b.text.length > 0);

    const lastIdx = activeBlocks.length - 1;
    let stepChars = 0;
    blocksEl.innerHTML = '';

    activeBlocks.forEach((b, i) => {
      const isFrozen = strategy === 'frozen' && i < lastIdx;
      const weight = b.id === 1 ? b.text.length * 6 : b.text.length; // highlight is ~6x heavier
      if (!isFrozen) stepChars += weight;

      const card = el(
        'div',
        `demo-block-item ${isFrozen ? 'is-frozen' : strategy === 'naive' ? 'is-rework' : 'is-tail'}`
      );
      card.innerHTML = `
        <div class="demo-block-top">
          <span>${escapeHtml(b.label)}</span>
          <span class="demo-block-badge">${
            isFrozen
              ? '🔒 已塑封 · 0ms 跳过'
              : strategy === 'naive'
                ? `🔥 重复全量重算 (+${weight})`
                : `✎ 仅重算尾块 (+${weight})`
          }</span>
        </div>
        <div class="demo-block-code">${escapeHtml(b.text.replace(/\n/g, ' ↵ '))}</div>
      `;
      blocksEl.appendChild(card);
    });

    totalWork += stepChars;
    workCountEl.textContent = String(totalWork);

    const previewParts: string[] = [];
    if (s.b0) previewParts.push(`<div class="demo-md-h">为什么卡顿？</div>`);
    if (s.b1) {
      previewParts.push(
        `<pre class="demo-md-pre"><code>const stream = await fetch("/chat")\nconst reader = stream.body.getReader()</code></pre>`
      );
    }
    if (s.b2) {
      previewParts.push(
        `<p class="demo-md-p">${healInlineBold(s.b2, strategy === 'frozen')}</p>`
      );
    }
    previewEl.innerHTML = previewParts.join('');
    noteEl.textContent = `步骤 ${idx + 1}/${steps.length}：${s.note}${
      idx === 2 || idx === 3
        ? strategy === 'frozen'
          ? '（缝合器自动临时补齐 **，画面不露星号不闪屏）'
          : '（未闭合星号直接裸露出来，等结尾闭合时画面突然跳一下！）'
        : ''
    }`;
  };

  const reset = () => {
    timers.clear();
    stepIdx = 0;
    totalWork = 0;
    workCountEl.textContent = '0';
    blocksEl.innerHTML = '<div class="demo-placeholder">等待输入流…</div>';
    previewEl.innerHTML =
      '<span class="demo-placeholder">点「自动流式演示」或「单步 +1」观察每一步重算成本…</span>';
    noteEl.textContent = '就绪';
    playBtn.disabled = false;
  };

  playBtn.addEventListener('click', () => {
    reset();
    playBtn.disabled = true;
    steps.forEach((_, i) => {
      timers.after(i * 800, () => {
        stepIdx = i + 1;
        renderStep(i);
        if (i === steps.length - 1) playBtn.disabled = false;
      });
    });
  });

  stepBtn.addEventListener('click', () => {
    timers.clear();
    playBtn.disabled = false;
    if (stepIdx >= steps.length) {
      reset();
    }
    renderStep(stepIdx);
    stepIdx += 1;
  });

  resetBtn.addEventListener('click', reset);

  for (const btn of stratBtns) {
    btn.addEventListener('click', () => {
      strategy = btn.dataset.strat === 'naive' ? 'naive' : 'frozen';
      for (const b of stratBtns) b.classList.toggle('is-active', b === btn);
      reset();
    });
  }

  reset();
}

/* ============================================================================
 * Demo 2B: Live Partial JSON Repairer (Interactive Input + Bracket Stack)
 * ========================================================================== */
function repairPartialJson(raw: string): {
  repaired: string;
  inString: boolean;
  stack: string[];
  suffix: string;
  parsed: unknown | null;
  error: string | null;
} {
  let s = raw.trim();
  if (!s) {
    return { repaired: '', inString: false, stack: [], suffix: '', parsed: null, error: '空输入' };
  }

  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if ((ch === '}' || ch === ']') && stack[stack.length - 1] === ch) {
      stack.pop();
    }
  }

  // Handle trailing dangling backslash inside string
  if (inString && escaped) {
    s = s.slice(0, -1);
  }

  let suffix = '';
  if (inString) {
    suffix += '"';
  }

  let candidate = s + suffix;
  // Clean dangling comma / colon / incomplete boolean keyword outside strings
  const danglingObjKey = /[{,]\s*"(?:\\.|[^"\\])*"\s*$/;
  if (!inString) {
    candidate = candidate.replace(/,\s*$/, '');
    if (/:\s*$/.test(candidate)) {
      candidate += 'null';
      suffix += 'null';
    } else if (/:\s*(t|tr|tru|f|fa|fal|fals|n|nu|nul)$/.test(candidate)) {
      candidate = candidate.replace(/:\s*(t|tr|tru|f|fa|fal|fals|n|nu|nul)$/, ': null');
    } else if (danglingObjKey.test(candidate) && stack[stack.length - 1] === '}') {
      candidate += ': null';
      suffix += ': null';
    }
  } else if (danglingObjKey.test(candidate) && stack[stack.length - 1] === '}') {
    candidate += ': null';
    suffix += ': null';
  }

  const closers = [...stack].reverse().join('');
  const repaired = candidate + closers;
  const fullSuffix = suffix + closers;

  try {
    const parsed = JSON.parse(repaired);
    return { repaired, inString, stack, suffix: fullSuffix, parsed, error: null };
  } catch (err) {
    return {
      repaired,
      inString,
      stack,
      suffix: fullSuffix,
      parsed: null,
      error: err instanceof Error ? err.message : '解析失败',
    };
  }
}

function mountPartialJsonDemo(root: HTMLElement): void {
  const presets: Array<{ label: string; value: string }> = [
    {
      label: '断在字符串中间',
      value: '{"title":"修复超时Bug","files":[{"path":"src/sse.ts","action":"edit',
    },
    {
      label: '断在转义符 \\ 后',
      value: '{"title":"日志转义","snippet":"console.log(\\"hi\\',
    },
    {
      label: '断在悬空 Key 后',
      value: '{"title":"部署检查","steps":["构建","测试"],"ready":',
    },
    {
      label: '断在尾逗号后',
      value: '{"title":"清理缓存","targets":["redis","cdn",',
    },
  ];

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可编辑沙盒</span>
          <strong class="demo-title">亲手删改半截 JSON，看括号栈怎么把它救活</strong>
        </div>
        <div class="demo-mode-tabs" data-presets></div>
      </div>

      <div class="demo-json-input-wrap">
        <label class="demo-panel-label" for="partial-json-input">模拟大模型此刻吐出来的半截字符串（可直接打字或删除末尾测试）：</label>
        <textarea id="partial-json-input" class="demo-textarea" rows="2" spellcheck="false" data-input></textarea>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">① 括号栈状态机透视</div>
          <div class="demo-kv-list" data-stack-view></div>
          <div class="demo-native-err" data-native-err></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">② 补齐后合法 JSON &amp; 实时渲染结果</div>
          <pre class="demo-code-out" data-repaired-out></pre>
        </div>
      </div>
    </div>
  `;

  const presetsWrap = root.querySelector<HTMLElement>('[data-presets]')!;
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]')!;
  const stackView = root.querySelector<HTMLElement>('[data-stack-view]')!;
  const nativeErr = root.querySelector<HTMLElement>('[data-native-err]')!;
  const repairedOut = root.querySelector<HTMLElement>('[data-repaired-out]')!;

  const update = () => {
    const raw = input.value;
    let nativeMsg = '✓ 原生 JSON.parse() 已完整合法';
    let nativeFailed = false;
    try {
      JSON.parse(raw);
    } catch (e) {
      nativeFailed = true;
      nativeMsg = `✕ 原生 JSON.parse() 报错：${e instanceof Error ? e.message : 'SyntaxError'}`;
    }

    const res = repairPartialJson(raw);
    stackView.innerHTML = `
      <div class="demo-kv"><span>是否在字符串内 (inString)</span><code>${String(res.inString)}</code></div>
      <div class="demo-kv"><span>待闭合括号栈 (stack)</span><code>[${res.stack.map((c) => `'${c}'`).join(', ')}]</code></div>
      <div class="demo-kv"><span>自动补全后缀 (suffix)</span><code class="is-accent">${escapeHtml(res.suffix || '(无需补齐)')}</code></div>
    `;

    nativeErr.className = `demo-native-err ${nativeFailed ? 'is-err' : 'is-ok'}`;
    nativeErr.textContent = nativeMsg;

    if (res.error === null) {
      repairedOut.textContent = JSON.stringify(res.parsed, null, 2);
    } else {
      repairedOut.textContent = `暂无法补齐（${res.error ?? '等待下个字符'}）\n当前尝试补全：${res.repaired}`;
    }
  };

  presets.forEach((p, idx) => {
    const b = el('button', `demo-tab ${idx === 0 ? 'is-active' : ''}`, p.label);
    b.type = 'button';
    b.addEventListener('click', () => {
      for (const child of Array.from(presetsWrap.children)) {
        child.classList.toggle('is-active', child === b);
      }
      input.value = p.value;
      update();
    });
    presetsWrap.appendChild(b);
  });

  input.value = presets[0].value;
  input.addEventListener('input', update);
  update();
}

/* ============================================================================
 * Demo 3: OpenAI-Compatible Adapter Dialect Normalizer
 * ========================================================================== */
type ProviderKey = 'openai' | 'anthropic' | 'deepseek' | 'relay';

function mountOpenAiAdapterDemo(root: HTMLElement): void {
  let provider: ProviderKey = 'openai';

  const specs: Record<
    ProviderKey,
    {
      label: string;
      rawChunks: string[];
      pitfall: string;
      adapterOps: string[];
      unified: string[];
    }
  > = {
    openai: {
      label: 'OpenAI 原生',
      rawChunks: [
        '{"delta":{"tool_calls":[{"index":0,"id":"call_9xK2","function":{"name":"read_file","arguments":""}}]}}',
        '{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"path\\":\\"app.ts\\"}"}}]}}',
        '{"choices":[],"usage":{"prompt_tokens":812,"completion_tokens":44}}',
      ],
      pitfall: '必须额外传 stream_options: { include_usage: true }，否则最后一帧 usage 直接消失！',
      adapterOps: [
        '按 index=0 建立槽位，记住 id="call_9xK2" 与 name="read_file"',
        '把碎片 arguments 拼进槽位 buffer，流结束后统一校验 JSON',
        '提取尾帧 usage 记入账单',
      ],
      unified: [
        'event: tool_start  { id: "call_9xK2", name: "read_file" }',
        'event: tool_ready  { id: "call_9xK2", args: { path: "app.ts" } }',
        'event: usage       { input: 812, output: 44 }',
      ],
    },
    anthropic: {
      label: 'Claude / 思考签名',
      rawChunks: [
        '{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"先看下 app.ts..."}}',
        '{"type":"content_block_delta","delta":{"type":"signature_delta","signature":"EqoBCkY..."}}',
        '{"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_01A","name":"read_file"}}',
      ],
      pitfall: 'system 必须单独放顶层参数、首条消息须是 user；且工具回传时必须原样保留加密 signature，丢了就 400 或降智！',
      adapterOps: [
        '把 system 抽到顶层参数，并确保 messages 首条为 user',
        '把 thinking + signature 打包进 opaque meta，工具续聊原样回传',
        '把 toolu_01A 映射成内部统一 toolCallId',
      ],
      unified: [
        'event: thinking    { text: "先看下 app.ts...", opaqueSig: "EqoBCkY..." }',
        'event: tool_start  { id: "t_01", vendorId: "toolu_01A", name: "read_file" }',
        'event: usage       { input: 840, output: 68, cacheRead: 620 }',
      ],
    },
    deepseek: {
      label: 'DeepSeek 思考模式',
      rawChunks: [
        '{"delta":{"reasoning_content":"用户想查报错，我先读文件"}}',
        '{"delta":{"content":null,"tool_calls":[{"index":0,"id":"call_0_abc","function":{"name":"read_file","arguments":"{\\"path\\":\\"app.ts\\"}"}}]}}',
      ],
      pitfall: '思考内容藏在非标字段 reasoning_content 里；在思考模式携带 tools 的后续请求中若把历史 reasoning_content 剥掉，会直接触发 HTTP 400！',
      adapterOps: [
        '从非标字段 delta.reasoning_content 抽取思考流给前端折叠展示',
        '后续所有携带 tools 的请求中，把 assistant 的 reasoning_content 原样保留在厂商专属历史里回传',
        '统一归一化 tool_calls 到内部事件',
      ],
      unified: [
        'event: thinking    { text: "用户想查报错，我先读文件" }',
        'event: tool_ready  { id: "call_0_abc", name: "read_file", args: { path: "app.ts" } }',
      ],
    },
    relay: {
      label: '某第三方兼容中转',
      rawChunks: [
        '{"error":{"code":400,"message":"unknown field: stream_options"}}',
        '（降级重试后）{"delta":{"tool_calls":[{"function":{"name":"read_file","arguments":"{\\"path\\":\\"app.ts\\"}"}}]}}',
      ],
      pitfall: '不认 stream_options 直接 400；返回的 tool_calls 还漏了 id 和 index，直接按 OpenAI 逻辑写立刻崩溃！',
      adapterOps: [
        '按 Provider 能力表关闭 stream_options，改用本地估算 usage',
        '发现缺少 id / index 时自动生成兜底合成 ID（call_synth_0）',
        '隔离脏数据，保证下游 Agent 状态机零感知',
      ],
      unified: [
        'event: warn        { note: "provider 不支持 include_usage，已切换估算" }',
        'event: tool_ready  { id: "call_synth_0", name: "read_file", args: { path: "app.ts" } }',
      ],
    },
  };

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">切换 4 家模型，看 Adapter 如何把方言坑抹平成统一事件</strong>
        </div>
        <div class="demo-mode-tabs" data-providers></div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-run>▶ 自动播完</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip"><span data-step-pill>STEP 0 / 3</span></div>
        <span class="demo-pitfall-pill" data-pitfall></span>
      </div>

      <div class="demo-stage demo-stage-3">
        <div class="demo-node" data-n="raw">
          <div class="demo-node-kicker">A · 厂商吐出的原始流帧</div>
          <div class="demo-stack-lines" data-raw></div>
        </div>
        <div class="demo-node" data-n="adapter">
          <div class="demo-node-kicker">B · 你的 Adapter 翻译层</div>
          <div class="demo-stack-lines" data-adapter></div>
        </div>
        <div class="demo-node" data-n="unified">
          <div class="demo-node-kicker">C · Agent 业务层收到的干净事件</div>
          <div class="demo-stack-lines" data-unified></div>
        </div>
      </div>
    </div>
  `;

  const provWrap = root.querySelector<HTMLElement>('[data-providers]')!;
  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const runBtn = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const stepPill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const pitfallEl = root.querySelector<HTMLElement>('[data-pitfall]')!;
  const nRaw = root.querySelector<HTMLElement>('[data-n="raw"]')!;
  const nAdapter = root.querySelector<HTMLElement>('[data-n="adapter"]')!;
  const nUnified = root.querySelector<HTMLElement>('[data-n="unified"]')!;
  const rawEl = root.querySelector<HTMLElement>('[data-raw]')!;
  const adapterEl = root.querySelector<HTMLElement>('[data-adapter]')!;
  const unifiedEl = root.querySelector<HTMLElement>('[data-unified]')!;

  const renderIdle = () => {
    const spec = specs[provider];
    pitfallEl.textContent = `暗坑提示：${spec.pitfall}`;
    for (const n of [nRaw, nAdapter, nUnified]) n.classList.remove('is-active', 'is-warn', 'is-done');
    rawEl.innerHTML = '<div class="demo-placeholder">点「下一步 →」查看原始报文…</div>';
    adapterEl.innerHTML = '<div class="demo-placeholder">等待翻译…</div>';
    unifiedEl.innerHTML = '<div class="demo-placeholder">等待统一事件…</div>';
  };

  const player = new StepPlayer(
    () => {
      const spec = specs[provider];
      return [
        () => {
          nRaw.classList.add('is-warn');
          rawEl.innerHTML = '';
          for (const line of spec.rawChunks) rawEl.appendChild(el('div', 'demo-mini-code', line));
        },
        () => {
          nAdapter.classList.add('is-active');
          adapterEl.innerHTML = '';
          for (const op of spec.adapterOps) adapterEl.appendChild(el('div', 'demo-mini-step', `→ ${op}`));
        },
        () => {
          nUnified.classList.add('is-done');
          unifiedEl.innerHTML = '';
          for (const ev of spec.unified) unifiedEl.appendChild(el('div', 'demo-mini-ok', ev));
        },
      ];
    },
    renderIdle,
    (idx, total, playing) => {
      stepPill.textContent = `STEP ${idx} / ${total}`;
      runBtn.disabled = playing;
    },
    450
  );

  (Object.keys(specs) as ProviderKey[]).forEach((key) => {
    const b = el('button', `demo-tab ${key === provider ? 'is-active' : ''}`, specs[key].label);
    b.type = 'button';
    b.addEventListener('click', () => {
      provider = key;
      for (const child of Array.from(provWrap.children)) {
        child.classList.toggle('is-active', child === b);
      }
      player.reset();
      player.play();
    });
    provWrap.appendChild(b);
  });

  stepBtn.addEventListener('click', () => player.next());
  runBtn.addEventListener('click', () => player.play());
  resetBtn.addEventListener('click', () => player.reset());
  player.play();
}

export function initInteractiveDemos(): void {
  const mounts = document.querySelectorAll<HTMLElement>('[data-demo]');
  for (const mount of mounts) {
    if (mount.dataset.demoReady === 'true') continue;
    mount.dataset.demoReady = 'true';
    const kind = mount.dataset.demo;
    if (kind === 'sse-pipeline') {
      mountSsePipelineDemo(mount);
    } else if (kind === 'markdown-freeze') {
      mountMarkdownFreezeDemo(mount);
    } else if (kind === 'partial-json') {
      mountPartialJsonDemo(mount);
    } else if (kind === 'openai-adapter') {
      mountOpenAiAdapterDemo(mount);
    } else if (kind === 'bpe-cache') {
      mountBpeCacheDemo(mount);
    } else if (kind === 'constrained-fsm') {
      mountConstrainedFsmDemo(mount);
    } else if (kind === 'hybrid-rrf') {
      mountHybridRrfDemo(mount);
    } else if (kind === 'mcp-wire') {
      mountMcpWireDemo(mount);
    } else if (kind === 'protocol-router') {
      mountProtocolRouterDemo(mount);
    } else if (kind === 'gui-locate') {
      mountGuiLocateDemo(mount);
    } else if (kind === 'pty-process') {
      mountPtyProcessDemo(mount);
    } else if (kind === 'webhook-ack') {
      mountWebhookAckDemo(mount);
    } else if (kind === 'gateway-ops') {
      mountGatewayOpsDemo(mount);
    } else if (kind === 'eval-pass-k') {
      mountEvalPassKDemo(mount);
    } else if (kind === 'eval-dataset-pipeline') {
      mountEvalDatasetPipelineDemo(mount);
    } else if (kind === 'eval-judge-bias') {
      mountEvalJudgeBiasDemo(mount);
    } else if (kind === 'eval-trajectory') {
      mountEvalTrajectoryDemo(mount);
    } else if (kind === 'eval-rag-triad') {
      mountEvalRagTriadDemo(mount);
    } else if (kind === 'eval-redteam') {
      mountEvalRedteamDemo(mount);
    } else if (kind === 'eval-cicd-gate') {
      mountEvalCicdGateDemo(mount);
    }
  }
}

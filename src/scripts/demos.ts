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
import { StepPlayer, TimerBag, el, enhanceDemoRoot, escapeHtml } from './demos/shared';

/* ============================================================================
 * Demo 1: HTTP streaming and cancellation
 * ========================================================================== */
type TransportMode = 'sse' | 'ws' | 'polling';

function mountSsePipelineDemo(root: HTMLElement): void {
  let mode: TransportMode = 'sse';
  let nginxBuffering = false;
  let brokenUtf8 = false;
  let aborted = false;

  const chunks = ['你', '可以先', '核对', '支付', '请求标识', '与参数。'];
  const pollMs = 750;
  let controller = new AbortController();

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">本地模拟</span>
          <strong class="demo-title">浏览器何时能读到第一段文字？</strong>
        </div>
        <div class="demo-mode-tabs" role="group" aria-label="切换传输方案">
          <button type="button" class="demo-tab is-active" data-mode="sse">SSE 流式</button>
          <button type="button" class="demo-tab" data-mode="ws">WebSocket</button>
          <button type="button" class="demo-tab" data-mode="polling">短轮询对比</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-run>▶ 自动播完</button>
          <button type="button" class="demo-btn is-danger" data-stop disabled>停止</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip"><span data-step-pill>STEP 0 / 8</span></div>
        <div class="demo-toggles" data-sse-toggles>
          <label class="demo-toggle">
            <input type="checkbox" data-toggle-nginx />
            <span>模拟代理缓冲到响应结束</span>
          </label>
          <label class="demo-toggle">
            <input type="checkbox" data-toggle-utf8 />
            <span>每段字节单独解码</span>
          </label>
        </div>
      </div>

      <div class="demo-stage demo-stage-4">
        <div class="demo-node" data-node="llm">
          <div class="demo-node-kicker">A · 模型输出</div>
          <div class="demo-node-title" data-llm-state>待命</div>
          <div class="demo-node-meta" data-llm-meta>已生成 0 / 6 块</div>
        </div>
        <div class="demo-node" data-node="bff">
          <div class="demo-node-kicker">B · 应用服务</div>
          <div class="demo-node-title" data-bff-state>等待请求</div>
          <div class="demo-node-code" data-bff-frame>—</div>
        </div>
        <div class="demo-node" data-node="proxy">
          <div class="demo-node-kicker">C · Nginx / 网关</div>
          <div class="demo-node-title" data-proxy-state>分段发送</div>
          <div class="demo-node-meta" data-proxy-meta>X-Accel-Buffering: no</div>
        </div>
        <div class="demo-node" data-node="browser">
          <div class="demo-node-kicker">D · 浏览器显示</div>
          <div class="demo-chat-bubble" data-browser-text><span class="demo-placeholder">等待响应</span></div>
        </div>
      </div>

      <div class="demo-log-wrap">
        <div class="demo-log-head">
          <span>模拟时序</span>
          <span class="demo-log-tip" data-summary>选择传输方式后单步查看</span>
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
    controller = new AbortController();
    clearNodeStates();
    llmState.textContent = '待命';
    llmMeta.textContent = `已生成 0 / ${chunks.length} 段`;
    bffState.textContent = '等待请求';
    bffFrame.textContent = '—';
    proxyState.textContent = mode === 'sse' ? (nginxBuffering ? '等到结束再发送' : '分段发送')
      : mode === 'ws' ? '等待 WebSocket 握手' : '定时查询';
    proxyMeta.textContent = mode === 'sse' ? '按字节转发' : mode === 'ws' ? '双向消息' : 'HTTP 连接可复用';
    summaryEl.textContent = mode === 'polling' ? `示例每隔 ${pollMs} ms 查询一次` : '点击下一步查看模拟时序';
    browserText.textContent = '';
    logEl.replaceChildren();
  };

  const buildSteps = () => {
    const steps: Array<() => void> = [];
    if (mode === 'polling') {
      steps.push(() => {
        llmState.textContent = '正在生成';
        bffState.textContent = '已创建任务';
        bffFrame.textContent = '{"jobId":"job_42"}';
        appendLog(0, 'POST', '/jobs 返回任务编号 job_42');
      });
      for (let n = 1; n <= 3; n++) {
        steps.push(() => {
          const done = n === 3;
          const text = done ? chunks.join('') : '';
          pulse(nodeProxy);
          llmMeta.textContent = `已生成 ${n * 2} / ${chunks.length} 段`;
          proxyState.textContent = `第 ${n} 次 GET`;
          bffState.textContent = done ? '任务完成' : '尚未完成';
          bffFrame.textContent = JSON.stringify({ status: done ? 'done' : 'running', text });
          browserText.textContent = text || '等待完整回答';
          if (done) llmState.textContent = '已完成';
          appendLog(n * pollMs, 'GET', `/jobs/job_42 → ${bffFrame.textContent}`);
        });
      }
      return steps;
    }

    const sse = mode === 'sse';
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let pending = new Uint8Array();
    let lineBuffer = '';
    const transfer = (frame: string, ms: number, done: boolean) => {
      const bytes = encoder.encode(frame);
      const packet = new Uint8Array(pending.length + bytes.length);
      packet.set(pending);
      packet.set(bytes, pending.length);
      if (nginxBuffering && !done) {
        pending = packet;
        pulse(nodeProxy, 'is-warn');
        proxyState.textContent = `已缓冲 ${pending.length} B`;
        appendLog(ms, '代理', `收到 ${bytes.length} B，暂未转发`, 'warn');
        return;
      }
      pending = new Uint8Array();
      pulse(nodeProxy);
      proxyState.textContent = `转发 ${packet.length} B`;
      // Split inside the first UTF-8 character 你 (E4 BD A0), after proxy buffering.
      const first = packet.indexOf(0xe4);
      const split = first >= 0 && packet[first + 1] === 0xbd && packet[first + 2] === 0xa0;
      const parts = split ? [packet.slice(0, first + 2), packet.slice(first + 2)] : [packet];
      for (const part of parts) {
        const decoded = decoder.decode(part, { stream: !brokenUtf8 });
        lineBuffer += decoded;
        appendLog(ms, '解码', `${part.length} B → ${JSON.stringify(decoded)}`,
          decoded.includes('\uFFFD') ? 'warn' : 'info');
      }
      if (done) lineBuffer += decoder.decode();
      // These fixtures contain one data line per event and use LF only.
      const events = lineBuffer.split('\n\n');
      lineBuffer = events.pop()!;
      for (const event of events) {
        const data = event.split('\n').find(line => line.startsWith('data: '))!.slice(6);
        if (data === '[DONE]') {
          appendLog(ms, '结束', '已收到结束标记和空行', 'ok');
        } else {
          const { text } = JSON.parse(data);
          browserText.textContent += text;
          appendLog(ms, 'delta', `追加「${text}」`, text.includes('\uFFFD') ? 'warn' : 'ok');
        }
      }
      pulse(nodeBrowser, browserText.textContent?.includes('\uFFFD') ? 'is-warn' : 'is-done');
    };

    steps.push(() => {
      pulse(nodeBff);
      bffState.textContent = sse ? '200 OK' : '101 Switching Protocols';
      bffFrame.textContent = sse ? 'Content-Type: text/event-stream' : 'Upgrade: websocket';
      if (!sse) proxyState.textContent = '已建立连接';
      summaryEl.textContent = sse ? '在「你」的 E4 BD 与 A0 之间分段' : '双方均可主动发送消息';
      appendLog(0, sse ? 'POST' : 'GET', sse ? '/chat → 200 text/event-stream' : '/ws → 101 升级后发送问题');
    });
    chunks.forEach((text, i) => {
      steps.push(() => {
        const ms = (i + 1) * 440;
        pulse(nodeLlm);
        llmState.textContent = '生成中';
        llmMeta.textContent = `已生成 ${i + 1} / ${chunks.length} 段`;
        bffState.textContent = `发送第 ${i + 1} 段`;
        if (sse) {
          const frame = `id: ${101 + i}\nevent: delta\ndata: ${JSON.stringify({ text })}\n\n`;
          bffFrame.textContent = frame.replaceAll('\n', '\\n');
          transfer(frame, ms, false);
        } else {
          bffFrame.textContent = JSON.stringify({ type: 'delta', text });
          browserText.textContent += text;
          appendLog(ms, 'WS', bffFrame.textContent, 'ok');
        }
      });
    });
    steps.push(() => {
      const ms = (chunks.length + 1) * 440;
      llmState.textContent = '已完成';
      bffState.textContent = sse ? '结束本次响应' : '连接仍然可用';
      bffFrame.textContent = sse ? 'data: [DONE]\\n\\n' : '{"type":"done"}';
      if (sse) transfer('data: [DONE]\n\n', ms, true);
      else appendLog(ms, 'WS', '本轮回答结束，示例保留连接', 'ok');
      pulse(nodeLlm, 'is-done');
      pulse(nodeBff, 'is-done');
    });
    return steps;
  };

  const player = new StepPlayer(buildSteps, resetVisuals, (idx, total, playing) => {
    const active = !aborted && idx > 0 && idx < total;
    stepPill.textContent = aborted ? '已停止' : `步骤 ${idx} / ${total}`;
    runBtn.disabled = playing;
    stopBtn.disabled = !active;
    nginxCheck.disabled = utf8Check.disabled = playing || active;
  }, 440);

  stopBtn.addEventListener('click', () => {
    aborted = true;
    player.stop();
    pulse(nodeBrowser, 'is-warn');
    llmState.textContent = '远端状态未知';
    if (mode === 'sse') {
      controller.abort();
      bffState.textContent = '模拟服务端传播取消信号';
      bffFrame.textContent = `signal.aborted = ${controller.signal.aborted}`;
      summaryEl.textContent = '浏览器取消读取，远端是否停止需另行确认';
    } else if (mode === 'ws') {
      bffFrame.textContent = '{"type":"cancel"}';
      bffState.textContent = '等待取消确认';
      summaryEl.textContent = '示例约定发送 cancel 消息，连接仍可用';
    } else {
      summaryEl.textContent = '停止后续 GET，后台任务可能仍在运行';
    }
    appendLog((player.current - 1) * (mode === 'polling' ? pollMs : 440), '停止', summaryEl.textContent, 'warn');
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

function mountMarkdownFreezeDemo(root: HTMLElement): void {
  const timers = new TimerBag();
  let strategy: 'naive' | 'frozen' = 'frozen';
  let stepIdx = 0;

  const title = '## 哪些块变了？';
  const code = '```ts\nconst res = await fetch(url, options)\nconst reader = res.body!.getReader()\n```';
  const paragraph = '这段说明还在更新，**只需处理末段文本**，标题和代码保持原样。';
  const steps = [[title], [title, code], ...[14, 19, paragraph.length].map(n => [title, code, paragraph.slice(0, n)])];
  const labels = ['标题', '代码', '说明段落'];

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">同一组输入需要重新处理多少字符？</strong>
        </div>
        <div class="demo-mode-tabs" role="group" aria-label="渲染方式">
          <button type="button" class="demo-tab is-active" data-strat="frozen">复用未变化的块</button>
          <button type="button" class="demo-tab" data-strat="naive">每次重建全部块</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-play>▶ 自动流式演示</button>
          <button type="button" class="demo-btn" data-step>单步 +1</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip">
          <span>累计处理</span>
          <strong data-work-count>0</strong>
          <span>字符</span>
        </div>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">各块原文与本次处理量</div>
          <div class="demo-blocks" data-blocks></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">页面预览 · 临时补齐加粗标记</div>
          <div class="demo-preview-box" data-preview>
            <span class="demo-placeholder">等待输入</span>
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

  const renderStep = (idx: number) => {
    let processed = 0;
    const reused: string[] = [];
    steps[idx].forEach((text, i) => {
      const reuse = strategy === 'frozen' && steps[idx - 1]?.[i] === text;
      if (reuse) {
        reused.push(labels[i]);
        const card = blocksEl.children[i];
        card.className = 'demo-block-item is-frozen';
        card.querySelector('.demo-block-badge')!.textContent = '复用原节点';
        return;
      }

      processed += text.length;
      const card = el('div', `demo-block-item ${strategy === 'naive' ? 'is-rework' : 'is-tail'}`);
      const top = el('div', 'demo-block-top');
      top.append(el('span', '', labels[i]), el('span', 'demo-block-badge', `+${text.length} 字符`));
      card.append(top, el('div', 'demo-block-code', text.replaceAll('\n', ' ↵ ')));
      if (blocksEl.children[i]) blocksEl.children[i].replaceWith(card);
      else blocksEl.append(card);

      // Only the three independent block forms in this fixture are supported.
      const node = i === 0 ? el('div', 'demo-md-h', text.slice(3))
        : i === 1 ? el('pre', 'demo-md-pre', text.split('\n').slice(1, -1).join('\n'))
        : el('p', 'demo-md-p');
      if (i === 2) {
        const display = text.includes('**') && text.indexOf('**') === text.lastIndexOf('**') ? text + '**' : text;
        node.innerHTML = escapeHtml(display).replace(/\*\*([^*]+)\*\*/, '<strong>$1</strong>');
      }
      if (previewEl.children[i]) previewEl.children[i].replaceWith(node);
      else previewEl.append(node);
    });
    totalWork += processed;
    workCountEl.textContent = String(totalWork);
    noteEl.textContent = `第 ${idx + 1} / ${steps.length} 步处理 ${processed} 字符。${reused.length ? '复用' + reused.join('、') + '。' : '本次没有复用。'}`;
  };

  const reset = () => {
    timers.clear();
    stepIdx = totalWork = 0;
    workCountEl.textContent = '0';
    blocksEl.replaceChildren();
    previewEl.replaceChildren();
    noteEl.textContent = '依次接收标题、代码和三次段落更新。';
    playBtn.disabled = false;
  };

  playBtn.addEventListener('click', () => {
    reset();
    playBtn.disabled = true;
    steps.forEach((_, i) => {
      timers.after(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : i * 800, () => {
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

function repairPartialJson(raw: string) {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let invalid = false;
  for (const ch of raw) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') {
      if (stack.at(-1) !== ch) { invalid = true; break; }
      stack.pop();
    }
  }

  const state = { inString, escaped, stack };
  if (invalid) return { ...state, status: '括号不匹配' };
  if (escaped) return { ...state, status: '等待转义字符' };

  // Never trim inside an unfinished string or invent missing scalar values.
  const trailingComma = raw.match(/,[\t\n\r ]*$/);
  const removed = !inString && stack.length && trailingComma && !/[\[{]\s*$/.test(raw.slice(0, trailingComma.index))
    ? trailingComma[0] : '';
  const suffix = (inString ? '"' : '') + [...stack].reverse().join('');
  const repaired = raw.slice(0, raw.length - removed.length) + suffix;
  try {
    const parsed: unknown = JSON.parse(repaired);
    return { ...state, status: repaired === raw ? '原文语法有效' : '仅供预览', removed, suffix, repaired, parsed };
  } catch {
    return { ...state, status: '参数不完整或语法错误，等待更多输入或检查原文' };
  }
}

function mountPartialJsonDemo(root: HTMLElement): void {
  const presets = [
    { label: '文件路径', value: '{"files":[{"path":"a' },
    { label: '末尾空格', value: '{"a":"支付 ' },
    { label: '尾逗号', value: '{"a":1,' },
    { label: '转义符', value: '{"a":"x\\' },
    { label: '布尔值', value: '[tr' },
    { label: '指数', value: '{"a":1e' },
    { label: 'Unicode', value: '{"a":"\\u4' },
  ];
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可编辑示例</span>
          <strong class="demo-title">哪些 JSON 片段可以临时预览？</strong>
        </div>
        <div class="demo-mode-tabs" role="group" aria-label="示例输入" data-presets></div>
      </div>

      <div class="demo-json-input-wrap">
        <label><span class="demo-panel-label">实际收到的文本 · 可以直接编辑</span>
          <textarea class="demo-textarea" rows="2" spellcheck="false" data-input></textarea>
        </label>
      </div>

      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">原文状态与临时修改</div>
          <div class="demo-kv-list" data-stack-view></div>
          <div class="demo-native-err" data-native-err></div>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">预览结果 · 不会执行工具</div>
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
    const res = repairPartialJson(input.value);
    const complete = 'parsed' in res && res.repaired === input.value;
    const edits = 'parsed' in res ? [
      ['删除', JSON.stringify(res.removed)],
      ['替换', '无'],
      ['追加', JSON.stringify(res.suffix)],
    ] : [];
    stackView.replaceChildren();
    for (const [key, value] of [
      ['字符串内 / 转义中', `${res.inString} / ${res.escaped}`],
      ['待闭合栈', JSON.stringify(res.stack)],
      ...edits,
    ]) {
      const row = el('div', 'demo-kv');
      row.append(el('span', '', key), el('code', '', value));
      stackView.append(row);
    }
    nativeErr.className = `demo-native-err ${complete ? 'is-ok' : 'is-err'}`;
    nativeErr.textContent = res.status;
    repairedOut.textContent = 'parsed' in res ? res.repaired : '暂无可解析的预览';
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
  input.addEventListener('input', () => {
    for (const button of presetsWrap.children) {
      button.classList.remove('is-active');
      button.setAttribute('aria-pressed', 'false');
    }
    update();
  });
  update();
}

function mountOpenAiAdapterDemo(root: HTMLElement): void {
  // Protocol excerpts. Only the fields read by the example are included.
  const part = (index: number | undefined, args: string, id?: string) => ({
    index, id, type: id ? 'function' : undefined,
    function: { name: id ? 'read_file' : undefined, arguments: args },
  });
  const chat = (...calls: ReturnType<typeof part>[]) => ({
    choices: [{ index: 0, delta: { tool_calls: calls }, finish_reason: null }],
  });
  const finish = (reason: string) => ({ choices: [{ index: 0, delta: {}, finish_reason: reason }] });
  const usage = { choices: [], usage: { prompt_tokens: 812, completion_tokens: 44, total_tokens: 856 } };
  const start = chat(part(0, '{"path":"a', 'call_A'), part(1, '{"path":"b', 'call_B'));
  const args = '{"path":"a.ts"}';
  const specs = [
    {
      label: 'Chat 并行', note: '只有一个候选回答。工具下标 1 先收完，随后才收到下标 0 的结尾。',
      frames: [start, chat(part(1, '.ts"}')), chat(part(0, '.ts"}')), finish('tool_calls'), usage],
    },
    {
      label: 'Responses', note: '按 item_id 归并参数，按 call_id 回传工具结果。',
      frames: [
        { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', id: 'fc_1', call_id: 'call_A', name: 'read_file', arguments: '' } },
        { type: 'response.function_call_arguments.delta', output_index: 0, item_id: 'fc_1', delta: args },
        { type: 'response.function_call_arguments.done', output_index: 0, item_id: 'fc_1', arguments: args },
        { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 812, output_tokens: 44, total_tokens: 856 } } },
      ],
    },
    {
      label: 'Claude Messages', note: '按内容块下标归并。输入和输出用量分别来自 message_start 与 message_delta。',
      frames: [
        { type: 'message_start', message: { id: 'msg_1', role: 'assistant', usage: { input_tokens: 840, output_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_01A', name: 'read_file', input: {} } },
        { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: args } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 68 } },
        { type: 'message_stop' },
      ],
    },
    {
      label: 'DeepSeek', note: '保留本轮 reasoning_content 供后续工具请求使用。本例没有返回用量。',
      frames: [
        { choices: [{ index: 0, delta: { reasoning_content: '需要读取文件。' }, finish_reason: null }] },
        chat(part(0, args, 'call_A')), finish('tool_calls'),
      ],
    },
    {
      label: '缺少 ID', note: '本地编号不能用于回传。本例缺少上游调用 ID。',
      frames: [chat({ index: 0, type: 'function', id: undefined, function: { name: 'read_file', arguments: args } }), finish('tool_calls')],
    },
    {
      label: '缺少下标', note: '两条记录都在等待参数，无法确定归属时终止本轮。',
      frames: [start, chat(part(undefined, '.ts"}')), finish('tool_calls')],
    },
    {
      label: '被截断', note: '即使参数恰好可解析，length 也不表示调用正常完成。',
      frames: [chat(part(0, args, 'call_A')), finish('length')],
    },
  ];
  let spec = specs[0];

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">模拟报文</span>
          <strong class="demo-title">按调用标识收集参数与用量</strong>
        </div>
        <div class="demo-mode-tabs" role="group" aria-label="接口与异常示例" data-providers></div>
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
          <div class="demo-node-kicker">A · 数据帧节选</div>
          <div class="demo-stack-lines" data-raw></div>
        </div>
        <div class="demo-node" data-n="adapter">
          <div class="demo-node-kicker">B · 归并过程</div>
          <div class="demo-stack-lines" data-adapter></div>
        </div>
        <div class="demo-node" data-n="unified">
          <div class="demo-node-kicker">C · 校验结果与用量</div>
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
  const rawEl = root.querySelector<HTMLElement>('[data-raw]')!;
  const adapterEl = root.querySelector<HTMLElement>('[data-adapter]')!;
  const unifiedEl = root.querySelector<HTMLElement>('[data-unified]')!;
  const stats = el('div', 'demo-mini-step');
  const reset = () => {
    pitfallEl.textContent = spec.note;
    rawEl.replaceChildren();
    adapterEl.replaceChildren();
    unifiedEl.replaceChildren(stats);
    stats.textContent = '用量未知';
  };

  const player = new StepPlayer(() => {
    const slots = new Map<string | number, { id?: string; name?: string; raw: string; done: boolean }>();
    let stopped = false;
    let input: number | undefined;
    let output: number | undefined;
    let reasoning = '';
    const note = (text: string) => adapterEl.append(el('div', 'demo-mini-step', text));
    const reject = (reason: string) => {
      stopped = true;
      unifiedEl.append(el('div', 'demo-mini-code', reason));
    };
    const check = () => {
      const ready: string[] = [];
      for (const slot of slots.values()) {
        if (!slot.id || slot.name !== 'read_file' || !slot.done) return reject('缺少上游 ID、工具名称或结束标记');
        try {
          const parsed = JSON.parse(slot.raw);
          if (!['a.ts', 'b.ts'].includes(parsed.path) || Object.keys(parsed).length !== 1) return reject('路径未获准');
          ready.push(`tool_ready · ${slot.id} → ${parsed.path}`);
        } catch { return reject('无法解析完整参数'); }
      }
      for (const text of ready) unifiedEl.append(el('div', 'demo-mini-ok', text));
    };
    return spec.frames.map(frame => () => {
      const raw = JSON.stringify(frame);
      rawEl.append(el('div', 'demo-mini-step', raw));
      if (stopped) return note('本轮已终止，忽略后续调用事件');
      const f = JSON.parse(raw);
      if (f.choices) {
        if (f.usage) {
          input = f.usage.prompt_tokens;
          output = f.usage.completion_tokens;
          note('读取 usage，允许 choices 为空');
        }
        for (const choice of f.choices) {
          if (choice.index !== 0) return reject('本例只处理候选 0');
          if (choice.delta.reasoning_content) {
            reasoning += choice.delta.reasoning_content;
            note(`保留 reasoning_content（${reasoning.length} 字符）`);
          }
          for (const call of choice.delta.tool_calls ?? []) {
            if (!Number.isInteger(call.index) || call.index < 0) return reject('缺少有效 index，无法确认参数归属');
            const slot = slots.get(call.index) ?? { raw: '', done: false };
            if (call.id && slot.id && call.id !== slot.id) return reject('同一工具下标出现不同 ID');
            if (call.function.name && slot.name && call.function.name !== slot.name) return reject('工具名不一致');
            slot.id ??= call.id;
            slot.name ??= call.function.name;
            slot.raw += call.function.arguments ?? '';
            slots.set(call.index, slot);
            note(`[${call.index}] ${slot.id ?? 'ID 未知'} · ${slot.raw}`);
          }
          if (choice.finish_reason) {
            if (choice.finish_reason !== 'tool_calls') return reject(`停止原因 ${choice.finish_reason}，不执行`);
            for (const slot of slots.values()) slot.done = true;
            note('tool_calls 结束，逐项检查 ID 和参数');
            check();
          }
        }
      } else if (f.type === 'response.output_item.added') {
        slots.set(f.item.id, { id: f.item.call_id, name: f.item.name, raw: f.item.arguments, done: false });
        note(`${f.item.id} 对应 ${f.item.call_id}`);
      } else if (f.item_id !== undefined) {
        const slot = slots.get(f.item_id);
        if (!slot) return reject('未知的输出项');
        if (f.type === 'response.function_call_arguments.delta') slot.raw += f.delta;
        if (f.type === 'response.function_call_arguments.done') slot.done = slot.raw === f.arguments;
        note(`${f.item_id} · ${slot.done ? '核对完成' : slot.raw}`);
      } else if (f.type === 'response.completed' && f.response.status === 'completed') {
        input = f.response.usage?.input_tokens;
        output = f.response.usage?.output_tokens;
        note('响应完成，校验后按 call_id 关联');
        check();
      } else if (f.type === 'message_start') {
        input = f.message.usage.input_tokens;
        note('记录输入用量');
      } else if (f.type === 'content_block_start') {
        slots.set(f.index, { id: f.content_block.id, name: f.content_block.name, raw: '', done: false });
        note(`[${f.index}] ${f.content_block.id}`);
      } else if (f.type === 'content_block_delta' || f.type === 'content_block_stop') {
        const slot = slots.get(f.index);
        if (!slot) return reject('未知的内容块');
        if (f.type === 'content_block_stop') slot.done = true;
        else slot.raw += f.delta.partial_json;
        note(`[${f.index}] ${slot.done ? '内容块结束' : slot.raw}`);
      } else if (f.type === 'message_delta') {
        if (f.delta.stop_reason !== 'tool_use') return reject('未正常完成工具调用');
        output = f.usage.output_tokens;
        note('tool_use 结束，记录累计输出用量');
      } else if (f.type === 'message_stop') {
        note('消息结束，检查参数');
        check();
      }
      stats.textContent = `输入 ${input ?? '未知'} / 输出 ${output ?? '未知'}`;
    });
  }, reset, (idx, total, playing) => {
    stepPill.textContent = `步骤 ${idx} / ${total}`;
    runBtn.disabled = playing;
  }, 750);

  for (const item of specs) {
    const btn = el('button', `demo-tab${item === spec ? ' is-active' : ''}`, item.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      spec = item;
      for (const child of provWrap.children) child.classList.toggle('is-active', child === btn);
      player.reset();
    });
    provWrap.append(btn);
  }
  stepBtn.addEventListener('click', () => player.next());
  runBtn.addEventListener('click', () => player.play());
  resetBtn.addEventListener('click', () => player.reset());
  player.reset();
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
    enhanceDemoRoot(mount);
  }
}

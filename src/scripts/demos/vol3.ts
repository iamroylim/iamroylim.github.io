import { StepPlayer, el } from './shared';

const meta = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {},
};

const controls = `
  <div class="demo-btn-group">
    <button type="button" class="demo-btn is-primary" data-step>下一步</button>
    <button type="button" class="demo-btn" data-run>自动播放</button>
    <button type="button" class="demo-btn" data-reset>重置</button>
  </div>
  <span class="demo-stat-chip" data-step-pill></span>`;

function steps(root: HTMLElement, build: () => Array<() => void>, reset: () => void) {
  const run = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const pill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const player = new StepPlayer(build, reset, (i, total, playing) => {
    pill.textContent = `第 ${i} / ${total} 步`;
    run.disabled = playing;
  }, 1100);
  root.querySelector('[data-step]')!.addEventListener('click', () => player.next());
  root.querySelector('[data-reset]')!.addEventListener('click', () => player.reset());
  run.addEventListener('click', () => player.play());
  player.reset();
  return player;
}

export function mountMcpWireDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <strong class="demo-title">MCP 2026-07-28 · 查询 PR #42</strong>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-tab="stdio">逐行解析</button>
          <button type="button" class="demo-tab" data-tab="tokens">估算模型输入</button>
        </div>
      </div>
      <div data-view-stdio>
        <div class="demo-controls">
          ${controls}
          <label class="demo-toggle"><input type="checkbox" data-pollute checked>日志写入 stdout</label>
        </div>
        <div class="demo-stage demo-stage-3">
          <div class="demo-node"><div class="demo-node-kicker">请求 · stdin</div><div class="demo-node-code" data-in></div></div>
          <div class="demo-node"><div class="demo-node-kicker">模拟输出 · 每行一条</div><div class="demo-stack-lines" data-out></div></div>
          <div class="demo-node"><div class="demo-node-kicker">客户端 · 出错后继续读</div><div class="demo-stack-lines" data-res></div></div>
        </div>
      </div>
      <div data-view-tokens hidden>
        <div class="demo-controls">
          <div class="demo-mode-tabs">
            ${[12, 60, 120].map(n => `<button type="button" class="demo-tab${n === 120 ? ' is-active' : ''}" data-count="${n}">${n} 个工具</button>`).join('')}
          </div>
        </div>
        <div class="demo-split-2">
          <div class="demo-panel"><div class="demo-panel-label">本轮额外输入 · Token</div><div class="demo-kv-list" data-cost></div></div>
          <div class="demo-panel"><div class="demo-panel-label">假设值，未经分词器测量</div>
            <div class="demo-caption-note">每份工具定义 220，检索说明 650，命令说明 120。按需方案本轮只选一份定义。三种方案均不计任务、工具结果和后续请求。</div>
          </div>
        </div>
      </div>
    </div>`;
  const request = { jsonrpc: '2.0', id: 7, method: 'tools/call',
    params: { name: 'list_pr_files', arguments: { pr: 42 }, _meta: meta } };
  const response = { jsonrpc: '2.0', id: 7, result: {
    resultType: 'complete', content: [{ type: 'text', text: 'src/pay.ts' }],
  } };
  const pollute = root.querySelector<HTMLInputElement>('[data-pollute]')!;
  const input = root.querySelector<HTMLElement>('[data-in]')!;
  const output = root.querySelector<HTMLElement>('[data-out]')!;
  const result = root.querySelector<HTMLElement>('[data-res]')!;
  const player = steps(root, () => {
    const stdout = (pollute.checked ? 'db connected\n' : '') + JSON.stringify(response) + '\n';
    const lines = stdout.slice(0, -1).split('\n');
    return [
      () => { input.textContent = JSON.stringify(request); },
      () => {
        if (!pollute.checked) output.append(el('div', 'demo-mini-step', 'stderr · db connected'));
        lines.forEach((line, i) => output.append(el('div', 'demo-node-code', `stdout ${i + 1} · ${line}`)));
      },
      ...lines.map((line, i) => () => {
        let packet;
        try {
          packet = JSON.parse(line);
        } catch {
          result.append(el('div', 'demo-mini-code', `第 ${i + 1} 行不是 JSON，记录错误。`));
          return;
        }
        const content = packet?.result?.content?.[0];
        if (packet?.jsonrpc === '2.0' && packet.id === request.id &&
          packet.result?.resultType === 'complete' && content?.type === 'text') {
          if (packet.result.isError) {
            result.append(el('div', 'demo-mini-code', `第 ${i + 1} 行 · 工具执行失败 (isError=true) → ${content.text}`));
          } else {
            result.append(el('div', 'demo-mini-ok', `第 ${i + 1} 行 · id=${packet.id} → ${content.text}`));
          }
        } else {
          result.append(el('div', 'demo-mini-code', `第 ${i + 1} 行与本例预期响应不符。`));
        }
      }),
    ];
  }, () => {
    input.textContent = '等待发送';
    output.replaceChildren();
    result.replaceChildren();
  });
  pollute.addEventListener('change', () => player.reset());
  const renderCost = (n: number) => {
    root.querySelector('[data-cost]')!.innerHTML = `
      <div class="demo-kv"><span>全量 · ${n} × 220</span><code>${(n * 220).toLocaleString('en-US')}</code></div>
      <div class="demo-kv"><span>按需 · 650 + 220</span><code>${650 + 220}</code></div>
      <div class="demo-kv"><span>只提供命令说明</span><code>120</code></div>`;
  };
  renderCost(120);
  const counts = root.querySelectorAll<HTMLButtonElement>('[data-count]');
  for (const button of counts) button.addEventListener('click', () => {
    for (const option of counts) option.classList.toggle('is-active', option === button);
    renderCost(Number(button.dataset.count));
  });
  const tabs = root.querySelectorAll<HTMLButtonElement>('[data-tab]');
  for (const button of tabs) button.addEventListener('click', () => {
    player.stop();
    for (const option of tabs) option.classList.toggle('is-active', option === button);
    const tokens = button.dataset.tab === 'tokens';
    root.querySelector<HTMLElement>('[data-view-stdio]')!.hidden = tokens;
    root.querySelector<HTMLElement>('[data-view-tokens]')!.hidden = !tokens;
    root.querySelector<HTMLButtonElement>('[data-step]')!.disabled = tokens;
  });
}

export function mountProtocolRouterDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head"><strong class="demo-title">检查 pay.ts · 四种协议的请求与响应</strong><span class="demo-pill">本地模拟</span></div>
      <div class="demo-controls">
        ${controls}
        <label class="demo-toggle"><input type="checkbox" data-mismatch>恢复时改错 interruptId</label>
      </div>
      <div class="demo-split-2">
        <div class="demo-panel"><div class="demo-panel-label" data-direction></div><div class="demo-stack-lines" data-packet></div></div>
        <div class="demo-panel"><div class="demo-panel-label">应用保存的状态</div><div class="demo-stack-lines" data-state role="status"></div></div>
      </div>
    </div>`;
  const mismatch = root.querySelector<HTMLInputElement>('[data-mismatch]')!;
  const direction = root.querySelector('[data-direction]')!;
  const packet = root.querySelector('[data-packet]')!;
  const state = root.querySelector('[data-state]')!;
  const fields = new Map<string, string>();
  function show(label: string, ...frames: unknown[]) {
    direction.textContent = label;
    packet.replaceChildren(...frames.map(f => el('div', 'demo-node-code', typeof f === 'string' ? f : JSON.stringify(f))));
    state.replaceChildren(...Array.from(fields, ([k, v]) => el('div', 'demo-mini-step', `${k} · ${v}`)));
  }
  const player = steps(root, () => {
    const jsonrpc = '2.0';
    const threadId = 'th1';
    const toolCallId = 'call1';
    const prompt = { jsonrpc, id: 1, method: 'session/prompt',
      params: { sessionId: 's1', prompt: [{ type: 'text', text: '检查 pay.ts' }] } };
    const card = { supportedInterfaces: [{ url: 'https://review.example/a2a', protocolBinding: 'JSONRPC', protocolVersion: '1.0' }] };
    const task = { id: 't1', contextId: 'c1', status: { state: 'TASK_STATE_INPUT_REQUIRED',
      message: { role: 'ROLE_AGENT', messageId: 'q1', parts: [{ text: '哪个分支？' }] } } };
    const interrupt = { id: 'i1', reason: 'tool_call', toolCallId };
    const send = (id: number, text: string, link = {}) => ({
      jsonrpc, id, method: 'SendMessage',
      params: { message: { role: 'ROLE_USER', messageId: `m${id}`, parts: [{ text }], ...link } },
    });
    return [
      () => {
        fields.set('ACP 会话', `${prompt.params.sessionId} · 执行中`);
        show('ACP · 编辑器 → 编程 Agent', prompt);
      },
      () => {
        const call = { jsonrpc, id: 7, method: 'tools/call', params: { name: 'describe_table', arguments: { table: 'orders' }, _meta: meta } };
        const reply = { jsonrpc, id: call.id, result: { resultType: 'complete', content: [{ type: 'text', text: 'id,status' }] } };
        fields.set(call.params.arguments.table, reply.result.content[0].text);
        show('MCP · 查询表结构', call, reply);
      },
      () => {
        const endpoint = card.supportedInterfaces.find(i => i.protocolVersion === '1.0' && i.protocolBinding === 'JSONRPC')!;
        fields.set('A2A 地址', endpoint.url);
        show('A2A · 服务说明节选', 'GET https://review.example/.well-known/agent-card.json', card);
      },
      () => {
        const request = send(8, `审查 pay.ts，字段为 ${fields.get('orders')}`);
        fields.set('任务', task.id);
        fields.set('上下文', task.contextId);
        fields.set('审查', task.status.state);
        show('A2A · 等待补充', `POST ${fields.get('A2A 地址')} · A2A-Version: 1.0`, request, { jsonrpc, id: request.id, result: { task } });
      },
      () => {
        const link = { taskId: fields.get('任务'), contextId: fields.get('上下文') };
        const request = send(9, 'main', link);
        const done = { ...task, status: { state: 'TASK_STATE_COMPLETED' } };
        fields.set('审查', done.status.state);
        show('A2A · 补充分支', `POST ${fields.get('A2A 地址')} · A2A-Version: 1.0`, request, { jsonrpc, id: request.id, result: { task: done } });
      },
      () => {
        const runId = 'r1';
        fields.set('网页线程', threadId);
        fields.set('待审批', interrupt.id);
        fields.set('工具', `${toolCallId} · 未执行`);
        show('AG-UI · 提交修改建议',
          { type: 'RUN_STARTED', threadId, runId },
          { type: 'TOOL_CALL_START', toolCallId, toolCallName: 'apply_diff' },
          { type: 'TOOL_CALL_ARGS', toolCallId, delta: '{"file":"pay.ts"}' },
          { type: 'TOOL_CALL_END', toolCallId },
          { type: 'RUN_FINISHED', threadId, runId, outcome: { type: 'interrupt', interrupts: [interrupt] } });
      },
      () => {
        const decision = { interruptId: mismatch.checked ? 'i2' : 'i1', status: 'resolved', payload: { approved: true } };
        const pendingId = fields.get('待审批');
        const input = {
          version: '1.0',
          threadId,
          runId: 'r2',
          messages: [
            { id: 'm1', role: 'user', content: '修改 pay.ts 的订单状态判断' },
            { id: 'm2', role: 'assistant', toolCalls: [{ id: toolCallId, function: { name: 'apply_diff', arguments: '{"file":"pay.ts"}' } }] },
          ],
          tools: [{ name: 'apply_diff' }],
          context: [],
          state: { file: 'pay.ts', pendingInterruptId: pendingId },
          forwardedProps: {},
          resume: [decision],
        };
        if (input.threadId !== fields.get('网页线程') || decision.interruptId !== pendingId) {
          show('AG-UI · 客户端发包前拦截（未覆盖待审批项 i1，未发起 r2）', input,
            { clientValidationError: `resume 必须覆盖待审批项 ${pendingId}，实际收到 ${decision.interruptId}` });
          return;
        }
        const start = { type: 'RUN_STARTED', threadId, runId: input.runId };
        fields.delete('待审批');
        const result = { type: 'TOOL_CALL_RESULT', messageId: 'res1', toolCallId: interrupt.toolCallId, content: '已应用修改', role: 'tool' };
        fields.set('工具', `${result.toolCallId} · ${result.content}`);
        fields.set('ACP 会话', `${prompt.params.sessionId} · 空闲`);
        show('AG-UI v1.0 · 携带历史与状态恢复，随后结束 ACP 本轮请求', input,
          start, result,
          { type: 'RUN_FINISHED', threadId, runId: input.runId },
          { jsonrpc, id: prompt.id, result: { stopReason: 'end_turn' } });
      },
    ];
  }, () => {
    fields.clear();
    fields.set('ACP 会话', 's1 · 空闲');
    show('等待编辑器发出请求', '点击「下一步」查看报文。');
  });
  mismatch.addEventListener('change', () => player.reset());
}

export function mountGuiLocateDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <strong class="demo-title">公告出现后，原坐标还能点到按钮吗？</strong>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-m="vision">原坐标</button>
          <button type="button" class="demo-tab" data-m="dom">DOM 查询</button>
          <button type="button" class="demo-tab" data-m="axtree">模拟节点引用</button>
        </div>
      </div>
      <div class="demo-controls">
        <button type="button" class="demo-btn is-primary" data-click>测试点击</button>
        <button type="button" class="demo-btn" data-snapshot>重新记录位置和引用</button>
        <button type="button" class="demo-btn" data-replace>重建按钮</button>
        <label class="demo-toggle"><input type="checkbox" data-banner>显示公告</label>
        <label class="demo-toggle"><input type="checkbox" data-disable>禁用按钮</label>
      </div>
      <div class="demo-split-2">
        <div class="demo-panel">
          <div class="demo-panel-label">练习页面 · 不发送订单</div>
          <div class="demo-mock-web" data-web>
            <div class="demo-mock-banner" style="box-sizing:border-box;height:30px;line-height:18px" data-mock-banner hidden>今晚维护</div>
            <div class="demo-mock-row">订单 #42</div>
            <button type="button" class="demo-mock-btn" data-target-btn>提交订单</button>
            <div class="demo-click-dot" style="transform:translate(-50%,-50%)" data-dot hidden></div>
          </div>
          <span class="demo-caption-note" data-order></span>
        </div>
        <div class="demo-panel">
          <div class="demo-panel-label">相对练习页面左上角的坐标 · CSS 像素</div>
          <div class="demo-stack-lines" data-out role="status"></div>
        </div>
      </div>
    </div>`;
  const web = root.querySelector<HTMLElement>('[data-web]')!;
  const banner = web.querySelector<HTMLElement>('[data-mock-banner]')!;
  const dot = web.querySelector<HTMLElement>('[data-dot]')!;
  const out = root.querySelector('[data-out]')!;
  const order = root.querySelector('[data-order]')!;
  let target = web.querySelector<HTMLButtonElement>('[data-target-btn]')!;
  let method = 'vision';
  let version = 1;
  function center(button: HTMLElement) {
    const frame = web.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    return { x: box.left + box.width / 2 - frame.left, y: box.top + box.height / 2 - frame.top };
  }
  const point = (p: { x: number; y: number }) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`;
  const capture = () => ({ version, node: target, origin: center(target) });
  let saved = capture();
  function inspect() {
    dot.hidden = true;
    target.classList.remove('is-hit');
    order.textContent = '订单 #42 · 待提交';
    const current = center(target);
    out.replaceChildren(
      el('div', 'demo-mini-step', `记录 v${saved.version}/e14 · ${point(saved.origin)}`),
      el('div', 'demo-mini-step', `当前 v${version} · ${point(current)} · Δy = ${(current.y - saved.origin.y).toFixed(1)} px`),
    );
  }
  web.addEventListener('click', event => {
    if (event.target !== target) return;
    target.classList.add('is-hit');
    order.textContent = '订单 #42 · 已提交';
    out.append(el('div', 'demo-mini-ok', `收到 click · isTrusted=${event.isTrusted} · ${order.textContent}`));
  });
  function testClick() {
    inspect();
    const fail = (why: string) => out.append(el('div', 'demo-mini-code', why));
    const matches = web.querySelectorAll<HTMLButtonElement>('button[data-target-btn]');
    if (matches.length !== 1 || matches[0].textContent !== '提交订单') return fail('无法唯一确认目标。');
    if (method === 'axtree' && (saved.version !== version || saved.node !== matches[0] || !saved.node.isConnected)) {
      return fail('旧引用已失效，请重新记录。');
    }
    const p = method === 'vision' ? saved.origin : center(method === 'dom' ? matches[0] : saved.node);
    const frame = web.getBoundingClientRect();
    const x = frame.left + p.x;
    const y = frame.top + p.y;
    const hit = document.elementFromPoint(x, y);
    if (!hit) return fail('测试点在视口外，请将练习页面滚动到可见位置。');
    dot.style.left = `${p.x - web.clientLeft}px`;
    dot.style.top = `${p.y - web.clientTop}px`;
    dot.hidden = false;
    if (!target.contains(hit)) {
      const label = hit === banner ? '公告' : hit.matches('.demo-mock-row') ? '订单行' : hit.tagName;
      return fail(`${point(p)} 命中${label}，未触发提交。`);
    }
    if (target.disabled) return fail('命中按钮，但按钮已禁用。');
    target.click();
    if (order.textContent !== '订单 #42 · 已提交') fail('未观察到提交结果。');
  }
  const modes = root.querySelectorAll<HTMLButtonElement>('[data-m]');
  for (const button of modes) button.addEventListener('click', () => {
    method = button.dataset.m!;
    for (const option of modes) option.classList.toggle('is-active', option === button);
    inspect();
  });
  const toggle = root.querySelector<HTMLInputElement>('[data-banner]')!;
  toggle.addEventListener('change', () => { banner.hidden = !toggle.checked; inspect(); });
  const disable = root.querySelector<HTMLInputElement>('[data-disable]')!;
  disable.addEventListener('change', () => { target.disabled = disable.checked; inspect(); });
  root.querySelector('[data-replace]')!.addEventListener('click', () => {
    const next = target.cloneNode(true) as HTMLButtonElement;
    target.replaceWith(next);
    target = next;
    version++;
    inspect();
  });
  root.querySelector('[data-snapshot]')!.addEventListener('click', () => { saved = capture(); inspect(); });
  root.querySelector('[data-click]')!.addEventListener('click', testClick);
  inspect();
}

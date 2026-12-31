import { StepPlayer, el } from './shared';

function log(list: HTMLElement, time: string, label: string, message: string, tone = 'info') {
  const row = el('li', `demo-log-item is-${tone}`);
  row.append(el('span', 'demo-log-ts', time), el('span', 'demo-log-badge', label), el('span', 'demo-log-msg', message));
  list.append(row);
  list.scrollTop = list.scrollHeight;
}

// Input is a complete record. Only SGR colors and full-line progress updates are modeled.
function cleanOutput(raw: string) {
  return raw.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;]*m/g, '')
    .split('\n').map(line => line.slice(line.lastIndexOf('\r') + 1)).join('\n');
}

export function mountPtyProcessDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <strong class="demo-title">模拟命令输出与进程组信号</strong>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-mode="pty">输出缓冲</button>
          <button type="button" class="demo-tab" data-mode="pgid">PID 与 PGID</button>
        </div>
      </div>
      <div data-v-pty>
        <div class="demo-controls">
          <div class="demo-btn-group">
            <button type="button" class="demo-btn is-primary" data-step>下一步</button>
            <button type="button" class="demo-btn" data-run>自动播放</button>
            <button type="button" class="demo-btn" data-reset>重置</button>
          </div>
          <span class="demo-stat-chip" data-step-pill></span>
          <label class="demo-toggle"><input type="checkbox" data-chk-pty>假设程序遇到 PTY 就逐行刷新</label>
        </div>
        <div class="demo-split-2">
          <div class="demo-panel">
            <div class="demo-panel-label">应用缓冲 · 按清洗后的 UTF-8 字节计数，含换行</div>
            <div class="demo-stack-lines" data-pty-buf></div>
          </div>
          <div class="demo-panel">
            <div class="demo-panel-label">父进程已收到的内容</div>
            <pre class="demo-code-out" data-pty-out></pre>
          </div>
        </div>
      </div>
      <div data-v-pgid hidden>
        <div class="demo-controls">
          <button type="button" class="demo-btn is-danger" data-kill>发送 SIGTERM</button>
          <button type="button" class="demo-btn" data-restart>重新启动</button>
          <label class="demo-toggle"><input type="checkbox" data-chk-pgid>发送给进程组 100</label>
          <label class="demo-toggle"><input type="checkbox" data-split>让 101 另建进程组</label>
        </div>
        <div class="demo-stage demo-stage-3">
          <div class="demo-node"><div class="demo-node-kicker">启动器 · PID 100</div><div class="demo-node-title" data-parent></div></div>
          <div class="demo-node"><div class="demo-node-kicker">服务 · PID 101</div><div class="demo-node-title" data-child></div></div>
          <div class="demo-node"><div class="demo-node-kicker">端口 3000 · 模拟复查</div><div class="demo-node-title" data-port></div></div>
        </div>
        <div class="demo-controls"><span class="demo-caption-note" data-verdict></span></div>
      </div>
    </div>`;
  const pty = root.querySelector<HTMLInputElement>('[data-chk-pty]')!;
  const buffer = root.querySelector('[data-pty-buf]')!;
  const output = root.querySelector('[data-pty-out]')!;
  const run = root.querySelector<HTMLButtonElement>('[data-run]')!;
  const step = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const lines = [
    'test_auth.py::test_login PASSED',
    'test_sse.py::test_reconnect PASSED',
    'test_db.py::test_skip_locked PASSED',
  ];
  const bytes = (s: string) => new TextEncoder().encode(s).byteLength;
  const player = new StepPlayer(() => {
    let pending = '';
    let received = '';
    function update(label: string, flush: boolean) {
      if (flush) {
        received += pending;
        pending = '';
      }
      buffer.append(el('div', 'demo-mini-step', `${label} · 缓冲 ${bytes(pending)} B · 已收 ${bytes(received)} B`));
      output.textContent = received;
    }
    return [
      ...lines.map((line, i) => () => {
        const raw = pty.checked ? `running\r\x1b[32m${line}\x1b[0m\r\n` : line + '\n';
        pending += cleanOutput(raw);
        update(`第 ${i + 1} 行`, pty.checked);
      }),
      () => update('正常退出', true),
    ];
  }, () => {
    buffer.replaceChildren(el('div', 'demo-caption-note', pty.checked ? 'PTY · 每行刷新并清除样式' : '管道 · 本例在正常退出时刷新'));
    output.textContent = '';
  }, (i, total, playing) => {
    root.querySelector('[data-step-pill]')!.textContent = `第 ${i} / ${total} 步`;
    run.disabled = playing;
  }, 850);
  step.addEventListener('click', () => player.next());
  run.addEventListener('click', () => player.play());
  root.querySelector('[data-reset]')!.addEventListener('click', () => player.reset());
  pty.addEventListener('change', () => player.reset());
  player.reset();

  const group = root.querySelector<HTMLInputElement>('[data-chk-pgid]')!;
  const split = root.querySelector<HTMLInputElement>('[data-split]')!;
  const kill = root.querySelector<HTMLButtonElement>('[data-kill]')!;
  function renderProcess(sent: boolean) {
    const pgid = split.checked ? 101 : 100;
    const stopped = sent && group.checked && pgid === 100;
    root.querySelector('[data-parent]')!.textContent = `PGID 100 · ${sent ? '已退出' : '运行中'}`;
    root.querySelector('[data-child]')!.textContent = `PGID ${pgid} · ${stopped ? '已退出' : '运行中'}`;
    root.querySelector('[data-port]')!.textContent = stopped ? '无监听进程' : 'PID 101 正在监听';
    const call = group.checked ? 'process.kill(-100, "SIGTERM")' : 'child.kill("SIGTERM")';
    root.querySelector('[data-verdict]')!.textContent = sent
      ? `${call} · 假设所有收到信号的进程都正常退出。`
      : '尚未发送信号。切换选项会重新模拟启动。';
    kill.disabled = sent;
  }
  kill.addEventListener('click', () => renderProcess(true));
  root.querySelector('[data-restart]')!.addEventListener('click', () => renderProcess(false));
  for (const option of [group, split]) option.addEventListener('change', () => renderProcess(false));
  const tabs = root.querySelectorAll<HTMLButtonElement>('[data-mode]');
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const button of tabs) button.classList.toggle('is-active', tab === button);
    const processes = tab.dataset.mode === 'pgid';
    root.querySelector<HTMLElement>('[data-v-pty]')!.hidden = processes;
    root.querySelector<HTMLElement>('[data-v-pgid]')!.hidden = !processes;
    step.disabled = processes;
    player.reset();
    renderProcess(false);
  });
}

const retryDelays = {
  slack: ['近乎立即', '约 1 分钟', '约 5 分钟'],
  feishu: ['15 秒', '5 分钟', '1 小时', '6 小时'],
};

function deliveryLedger() {
  const events = new Set<string>();
  const effects = new Map<string, number>();
  const counts = { deliveries: 0, enqueues: 0, calls: 0, mutations: 0 };
  return {
    counts,
    accept(eventKey: string, unique: boolean) {
      counts.deliveries++;
      if (unique && events.has(eventKey)) return false;
      events.add(eventKey);
      counts.enqueues++;
      return true;
    },
    execute(operationKey: string, idempotent: boolean) {
      counts.calls++;
      if (idempotent && effects.has(operationKey)) return false;
      effects.set(operationKey, ++counts.mutations);
      return true;
    },
  };
}

export function mountWebhookAckDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <strong class="demo-title">确认响应丢失后 · 重投同一事件</strong>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-platform="slack">Slack</button>
          <button type="button" class="demo-tab" data-platform="feishu">飞书</button>
        </div>
      </div>
      <div class="demo-controls">
        <label class="demo-toggle"><input type="checkbox" data-unique checked>事件唯一键</label>
        <label class="demo-toggle"><input type="checkbox" data-idempotent checked>下游操作键</label>
        <label class="demo-toggle"><input type="checkbox" data-crash checked>首次写入后 Worker 退出并重试</label>
        <label class="demo-toggle"><input type="checkbox" data-lost checked>每次确认都丢失</label>
      </div>
      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步</button>
          <button type="button" class="demo-btn" data-send>自动播放</button>
          <button type="button" class="demo-btn" data-reset>重置</button>
        </div>
        <span class="demo-stat-chip" data-step-pill></span>
        <span class="demo-stat-chip" data-counts role="status"></span>
      </div>
      <div class="demo-log-wrap">
        <div class="demo-log-head">本地模拟 · 时间标注为投递失败后的重试间隔，播放速度已加快</div>
        <ol class="demo-log" data-log aria-live="polite"></ol>
      </div>
    </div>`;
  let platform: keyof typeof retryDelays = 'slack';
  const list = root.querySelector<HTMLElement>('[data-log]')!;
  const send = root.querySelector<HTMLButtonElement>('[data-send]')!;
  const unique = root.querySelector<HTMLInputElement>('[data-unique]')!;
  const idempotent = root.querySelector<HTMLInputElement>('[data-idempotent]')!;
  const crash = root.querySelector<HTMLInputElement>('[data-crash]')!;
  const lost = root.querySelector<HTMLInputElement>('[data-lost]')!;
  let ledger = deliveryLedger();
  const player = new StepPlayer(() => {
    const dedupeKey = platform === 'feishu' ? 'feishu/app1/msg:om_901' : 'slack/app1/evt:evt99';
    const deliveries = ['首发', ...(lost.checked ? retryDelays[platform] : [])];
    const execute = (label: string) => {
      const changed = ledger.execute('case:88:create', idempotent.checked);
      log(list, label, '工具', changed ? '创建工单成功' : '复用已有工单，未重复创建', changed ? 'info' : 'ok');
    };
    return deliveries.flatMap((delay, index) => {
      const steps = [() => {
        const deliveryId = platform === 'feishu' ? `evt_${99 + index}` : 'evt99';
        const accepted = ledger.accept(dedupeKey, unique.checked);
        const ack = lost.checked ? '200 丢失' : '3 秒内收到 200，停止重投';
        log(list, delay, index ? `重试 ${index}` : '接收', `delivery=${deliveryId} · dedupe=${dedupeKey} · ${accepted ? '提交新任务' : '已存在，跳过入队'} · ${ack}`);
        if (accepted) execute('后台');
        if (index === 0 && crash.checked) log(list, '后台', '退出', '工具已成功，Worker 尚未保存结果。', 'warn');
      }];
      if (index === 0 && crash.checked) steps.push(() => execute('恢复后'));
      return steps;
    });
  }, () => {
    ledger = deliveryLedger();
    list.replaceChildren();
    log(list, '投递计划', platform === 'slack' ? 'Slack' : '飞书',
      lost.checked ? `首发 → ${retryDelays[platform].join(' → ')}` : '只投递一次');
  }, (i, total, playing) => {
    const c = ledger.counts;
    root.querySelector('[data-step-pill]')!.textContent = `第 ${i} / ${total} 步`;
    root.querySelector('[data-counts]')!.textContent = `投递 ${c.deliveries} · 入队 ${c.enqueues} · 工具调用 ${c.calls} · 生效 ${c.mutations}`;
    send.disabled = playing;
  }, 1000);
  root.querySelector('[data-step]')!.addEventListener('click', () => player.next());
  send.addEventListener('click', () => player.play());
  root.querySelector('[data-reset]')!.addEventListener('click', () => player.reset());
  for (const check of [unique, idempotent, crash, lost]) check.addEventListener('change', () => player.reset());
  const tabs = root.querySelectorAll<HTMLButtonElement>('[data-platform]');
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const option of tabs) option.classList.toggle('is-active', option === tab);
    platform = tab.dataset.platform === 'feishu' ? 'feishu' : 'slack';
    player.reset();
  });
  player.reset();
}

function tokenBucket() {
  const capacity = 10_000;
  const pending = new Map<number, number>();
  let balance = capacity;
  let seconds = 0;
  let nextId = 1;
  return {
    get balance() { return balance; },
    get seconds() { return seconds; },
    get pending() { return pending.size; },
    get oldest() { return pending.keys().next().value; },
    advance(dt: number) {
      seconds += dt;
      balance = Math.min(capacity, balance + dt * capacity / 60);
    },
    reserve(estimate: number) {
      if (balance < estimate) return;
      const id = nextId++;
      pending.set(id, estimate);
      balance -= estimate;
      return id;
    },
    settle(id: number, actual: number) {
      const estimate = pending.get(id);
      if (estimate === undefined) return false;
      pending.delete(id);
      balance = Math.min(capacity, balance + estimate - actual);
      return true;
    },
  };
}

type StreamEvent = [number, '响应头' | '元数据' | '心跳' | '文字' | '结束'];
function streamVerdict(events: StreamEvent[], split: boolean) {
  let deadline = 30;
  let reason = split ? '首段文字' : '总时限';
  for (const [at, kind] of events) {
    if (at >= deadline) break;
    if (kind === '结束') return `${at} 秒 · 正常结束`;
    if (split && kind === '文字') {
      deadline = Math.min(90, at + 8);
      reason = deadline === 90 ? '总时限' : '输出空闲';
    }
  }
  return `${deadline} 秒 · ${reason}超时，取消请求`;
}

export function mountGatewayOpsDemo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <strong class="demo-title">模拟模型请求 · 用量与等待时间</strong>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-t="tpm">预扣与结算</button>
          <button type="button" class="demo-tab" data-t="timeout">流式超时</button>
        </div>
      </div>
      <div data-v-tpm>
        <div class="demo-controls">
          <button type="button" class="demo-btn is-primary" data-big>预扣 8,000</button>
          <button type="button" class="demo-btn" data-small>预扣 400</button>
          <button type="button" class="demo-btn" data-settle>结算最早请求</button>
          <button type="button" class="demo-btn" data-duplicate>重复上次结算</button>
          <button type="button" class="demo-btn" data-advance>推进 6 秒</button>
          <button type="button" class="demo-btn" data-reset>重置</button>
        </div>
        <div class="demo-controls">
          <span class="demo-stat-chip" data-verdict></span>
          <span class="demo-caption-note">上限 10,000 · 每分钟补充 10,000 · 只在推进时钟时计时</span>
        </div>
        <div class="demo-log-wrap"><ol class="demo-log" data-tpm-log aria-live="polite"></ol></div>
      </div>
      <div data-v-timeout hidden>
        <div class="demo-controls">
          <div class="demo-mode-tabs">
            <button type="button" class="demo-tab is-active" data-case="slow">持续输出</button>
            <button type="button" class="demo-tab" data-case="idle">只有心跳</button>
            <button type="button" class="demo-tab" data-case="late">首段迟到</button>
            <button type="button" class="demo-tab" data-case="long">超过总时限</button>
          </div>
        </div>
        <div class="demo-controls"><span class="demo-caption-note" data-events></span></div>
        <div class="demo-split-2" role="status">
          <div class="demo-panel"><div class="demo-panel-label">只限制总时长 · 30 秒</div><div class="demo-mini-step" data-t-old></div></div>
          <div class="demo-panel"><div class="demo-panel-label">首段 30 秒 · 空闲 8 秒 · 总时长 90 秒</div><div class="demo-mini-step" data-t-new></div></div>
        </div>
        <div class="demo-controls"><span class="demo-caption-note">仅模拟文字流。心跳和元数据不算文字，超时后保留已收内容，不自动重试。</span></div>
      </div>
    </div>`;
  let bucket = tokenBucket();
  let last: number | undefined;
  const usage = new Map<number, number>();
  const list = root.querySelector<HTMLElement>('[data-tpm-log]')!;
  const settle = root.querySelector<HTMLButtonElement>('[data-settle]')!;
  const repeat = root.querySelector<HTMLButtonElement>('[data-duplicate]')!;
  function render(label: string, message: string, tone = 'info') {
    const balance = bucket.balance.toLocaleString('en-US');
    root.querySelector('[data-verdict]')!.textContent = `第 ${bucket.seconds} 秒 · 余额 ${balance} · 待结算 ${bucket.pending}`;
    settle.disabled = !bucket.pending;
    repeat.disabled = last === undefined;
    log(list, `${bucket.seconds}s`, label, `${message} · 余额 ${balance}`, tone);
  }
  function reserve(estimate: number, actual: number) {
    const id = bucket.reserve(estimate);
    if (id === undefined) return render('拒绝', `可用额度不足 ${estimate}`, 'warn');
    usage.set(id, actual);
    render(`请求 #${id}`, `预扣 ${estimate}，模拟实际用量 ${actual}，等待结算`);
  }
  function finish(id: number) {
    const actual = usage.get(id)!;
    if (!bucket.settle(id, actual)) return render(`请求 #${id}`, '已结算，忽略重复通知');
    last = id;
    render(`结算 #${id}`, `按实际用量 ${actual} 调整`, bucket.balance < 0 ? 'warn' : 'ok');
  }
  function reset() {
    bucket = tokenBucket();
    last = undefined;
    usage.clear();
    list.replaceChildren();
    render('开始', '可先连续预扣两次 8,000');
  }
  root.querySelector('[data-big]')!.addEventListener('click', () => reserve(8000, 6200));
  root.querySelector('[data-small]')!.addEventListener('click', () => reserve(400, 2600));
  settle.addEventListener('click', () => finish(bucket.oldest!));
  repeat.addEventListener('click', () => finish(last!));
  root.querySelector('[data-advance]')!.addEventListener('click', () => {
    bucket.advance(6);
    render('推进 6 秒', '按恢复速率补充，最多恢复到上限');
  });
  root.querySelector('[data-reset]')!.addEventListener('click', reset);
  reset();

  const cases: Record<string, StreamEvent[]> = {
    slow: [[22, '文字'], [28, '文字'], [34, '文字'], [40, '文字'], [45, '结束']],
    idle: [[2, '文字'], [6, '心跳'], [9, '心跳'], [35, '结束']],
    late: [[20, '心跳'], [31, '文字'], [32, '结束']],
    long: [...Array.from({ length: 15 }, (_, i): StreamEvent => [2 + i * 6, '文字']), [91, '结束']],
  };
  function simulate(name: string) {
    const events: StreamEvent[] = [[0.2, '响应头'], [0.3, '元数据'], ...cases[name]];
    root.querySelector('[data-events]')!.textContent = '假设未取消时的事件 · ' + events.map(([at, type]) => `${at}s ${type}`).join(' → ');
    root.querySelector('[data-t-old]')!.textContent = streamVerdict(events, false);
    root.querySelector('[data-t-new]')!.textContent = streamVerdict(events, true);
  }
  const scenarios = root.querySelectorAll<HTMLButtonElement>('[data-case]');
  for (const scenario of scenarios) scenario.addEventListener('click', () => {
    for (const button of scenarios) button.classList.toggle('is-active', button === scenario);
    simulate(scenario.dataset.case!);
  });
  simulate('slow');
  const tabs = root.querySelectorAll<HTMLButtonElement>('[data-t]');
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const button of tabs) button.classList.toggle('is-active', tab === button);
    const timeout = tab.dataset.t === 'timeout';
    root.querySelector<HTMLElement>('[data-v-tpm]')!.hidden = timeout;
    root.querySelector<HTMLElement>('[data-v-timeout]')!.hidden = !timeout;
  });
}

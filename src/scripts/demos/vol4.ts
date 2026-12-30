import { StepPlayer, el, escapeHtml } from './shared';

/* ============================================================================
 * Demo 10: Pipe 4KB Buffering vs PTY + PID vs PGID Orphan Process Tree
 * ========================================================================== */
export function mountPtyProcessDemo(root: HTMLElement): void {
  let mode: 'pty' | 'pgid' = 'pty';
  let usePty = false;
  let usePgid = false;

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">实测 OS 两大暗坑：管道 4KB 缓冲卡死 &amp; kill() 杀不死孙进程</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-mode="pty">① Pipe vs PTY 缓冲</button>
          <button type="button" class="demo-tab" data-mode="pgid">② 超时杀进程树 (PGID)</button>
        </div>
      </div>

      <div data-v-pty>
        <div class="demo-controls">
          <div class="demo-btn-group">
            <button type="button" class="demo-btn is-primary" data-step-pty>下一步 →</button>
            <button type="button" class="demo-btn" data-run-pty>▶ 自动播完</button>
            <button type="button" class="demo-btn" data-reset-pty>↺ 重置</button>
          </div>
          <div class="demo-stat-chip"><span data-pty-pill>STEP 0 / 4</span></div>
          <label class="demo-toggle">
            <input type="checkbox" data-chk-pty />
            <span>改用 PTY 伪终端 + ANSI 清洗器</span>
          </label>
        </div>
        <div class="demo-split-2">
          <div class="demo-panel">
            <div class="demo-panel-label">子进程 stdio 缓冲状态</div>
            <div class="demo-stack-lines" data-pty-buf></div>
          </div>
          <div class="demo-panel">
            <div class="demo-panel-label">Agent 实时收到的日志</div>
            <pre class="demo-code-out" data-pty-out></pre>
          </div>
        </div>
      </div>

      <div data-v-pgid hidden>
        <div class="demo-controls">
          <button type="button" class="demo-btn is-danger" data-kill>⏹ 触发 10s 超时并清理进程</button>
          <label class="demo-toggle">
            <input type="checkbox" data-chk-pgid />
            <span>用进程组 kill(-pgid) 替代 child.kill(pid)</span>
          </label>
        </div>
        <div class="demo-stage demo-stage-3">
          <div class="demo-node" data-pn="sh">
            <div class="demo-node-kicker">父进程 · sh -c "..."</div>
            <div class="demo-node-title" data-sh-s>PID 100 · 运行中</div>
            <div class="demo-node-meta">PGID = 100</div>
          </div>
          <div class="demo-node" data-pn="node">
            <div class="demo-node-kicker">孙进程 · node server.js</div>
            <div class="demo-node-title" data-nd-s>PID 101 · 占用 :3000</div>
            <div class="demo-node-meta">PGID = 100 (继承自父组)</div>
          </div>
          <div class="demo-node" data-pn="port">
            <div class="demo-node-kicker">宿主机端口 :3000</div>
            <div class="demo-node-title" data-pt-s>被占用</div>
            <div class="demo-node-meta" data-pt-m>等待清理检验</div>
          </div>
        </div>
      </div>
    </div>
  `;

  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const vPty = root.querySelector<HTMLElement>('[data-v-pty]')!;
  const vPgid = root.querySelector<HTMLElement>('[data-v-pgid]')!;
  const stepPtyBtn = root.querySelector<HTMLButtonElement>('[data-step-pty]')!;
  const runPtyBtn = root.querySelector<HTMLButtonElement>('[data-run-pty]')!;
  const resetPtyBtn = root.querySelector<HTMLButtonElement>('[data-reset-pty]')!;
  const ptyPill = root.querySelector<HTMLElement>('[data-pty-pill]')!;
  const chkPty = root.querySelector<HTMLInputElement>('[data-chk-pty]')!;
  const ptyBuf = root.querySelector<HTMLElement>('[data-pty-buf]')!;
  const ptyOut = root.querySelector<HTMLElement>('[data-pty-out]')!;

  const killBtn = root.querySelector<HTMLButtonElement>('[data-kill]')!;
  const chkPgid = root.querySelector<HTMLInputElement>('[data-chk-pgid]')!;
  const pnSh = root.querySelector<HTMLElement>('[data-pn="sh"]')!;
  const pnNode = root.querySelector<HTMLElement>('[data-pn="node"]')!;
  const pnPort = root.querySelector<HTMLElement>('[data-pn="port"]')!;
  const shS = root.querySelector<HTMLElement>('[data-sh-s]')!;
  const ndS = root.querySelector<HTMLElement>('[data-nd-s]')!;
  const ptS = root.querySelector<HTMLElement>('[data-pt-s]')!;
  const ptM = root.querySelector<HTMLElement>('[data-pt-m]')!;

  const lines = [
    'test_auth.py::test_login PASSED',
    'test_sse.py::test_reconnect PASSED',
    'test_db.py::test_skip_locked PASSED',
  ];

  const ptyPlayer = new StepPlayer(
    () => {
      const snapUsePty = usePty;
      if (!snapUsePty) {
        return [
          ...lines.map((line, i) => () => {
            if (i === 0) {
              ptyBuf.innerHTML = '';
              ptyBuf.appendChild(el('div', 'demo-mini-code', 'isatty() == false → glibc 自动启用 4096B 全缓冲！'));
              ptyOut.textContent = '(0 字节输出… Agent 以为命令卡死了)';
            }
            ptyBuf.appendChild(el('div', 'demo-mini-step', `憋在内存缓冲 (${(i + 1) * 42}B / 4096B)：${line}`));
          }),
          () => {
            ptyOut.textContent = `进程退出时一次性倒出：\n${lines.join('\n')}`;
          },
        ];
      }
      return lines.map((line, i) => () => {
        if (i === 0) {
          ptyBuf.innerHTML = '';
          ptyBuf.appendChild(el('div', 'demo-mini-ok', 'isatty() == true → 逐行立刻 flush，并剥离 ANSI 色码'));
          ptyOut.textContent = '';
        }
        ptyOut.textContent += (i > 0 ? '\n' : '') + `[实时 +${(i + 1) * 350}ms] ${line}`;
        ptyBuf.appendChild(el('div', 'demo-mini-ok', `已剥离 \\x1b[32m 色码与 \\r 进度条，省 ~70% Token`));
      });
    },
    () => {
      ptyBuf.innerHTML = '<div class="demo-placeholder">点「下一步 →」看每行日志怎么进缓冲或实时刷出…</div>';
      ptyOut.textContent = '(等待运行 pytest)';
    },
    (idx, total, playing) => {
      ptyPill.textContent = `STEP ${idx} / ${total}`;
      runPtyBtn.disabled = playing;
    },
    400
  );

  const runKill = () => {
    ptyPlayer.stop();
    for (const n of [pnSh, pnNode, pnPort]) n.classList.remove('is-active', 'is-warn', 'is-done');
    shS.textContent = 'PID 100 · 已终止 (SIGTERM)';
    pnSh.classList.add('is-done');

    if (!usePgid) {
      pnNode.classList.add('is-warn');
      pnPort.classList.add('is-warn');
      ndS.textContent = 'PID 101 · 依然活着！(变成孤儿进程)';
      ptS.textContent = '✕ 仍被死占 (EADDRINUSE)';
      ptM.textContent = 'child.kill(100) 根本没通知到孙进程 101！';
    } else {
      pnNode.classList.add('is-done');
      pnPort.classList.add('is-done');
      ndS.textContent = 'PID 101 · 随进程组一并终止 ✓';
      ptS.textContent = '✓ 已彻底释放';
      ptM.textContent = 'process.kill(-100, "SIGTERM") 整棵进程树清零！';
    }
  };

  for (const b of modeBtns) {
    b.addEventListener('click', () => {
      mode = b.dataset.mode === 'pgid' ? 'pgid' : 'pty';
      for (const x of modeBtns) x.classList.toggle('is-active', x === b);
      vPty.hidden = mode !== 'pty';
      vPgid.hidden = mode !== 'pgid';
      if (mode === 'pty') {
        ptyPlayer.reset();
        ptyPlayer.play();
      } else runKill();
    });
  }

  stepPtyBtn.addEventListener('click', () => ptyPlayer.next());
  runPtyBtn.addEventListener('click', () => ptyPlayer.play());
  resetPtyBtn.addEventListener('click', () => ptyPlayer.reset());
  chkPty.addEventListener('change', () => {
    usePty = chkPty.checked;
    ptyPlayer.reset();
    ptyPlayer.play();
  });
  killBtn.addEventListener('click', runKill);
  chkPgid.addEventListener('change', () => {
    usePgid = chkPgid.checked;
    runKill();
  });

  ptyPlayer.play();
}

/* ============================================================================
 * Demo 11: Webhook 3-Second ACK Retry Storm vs Async Idempotency
 * ========================================================================== */
export function mountWebhookAckDemo(root: HTMLElement): void {
  let mode: 'sync' | 'async' = 'sync';

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">模拟飞书 / Slack 推送：同步等待如何引发“工具连跑 3 遍”血案</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-m="sync">✕ 同步等 Agent 跑完再回 200</button>
          <button type="button" class="demo-tab" data-m="async">✓ 15ms 极速 ACK + 幂等去重</button>
        </div>
      </div>

      <div class="demo-controls">
        <div class="demo-btn-group">
          <button type="button" class="demo-btn is-primary" data-step>下一步 →</button>
          <button type="button" class="demo-btn" data-send>▶ 自动播完</button>
          <button type="button" class="demo-btn" data-reset>↺ 重置</button>
        </div>
        <div class="demo-stat-chip"><span data-step-pill>STEP 0 / 4</span></div>
        <div class="demo-stat-chip">
          <span>工具实际执行次数：</span>
          <strong data-exec-cnt>0</strong>
          <span>次</span>
        </div>
      </div>

      <div class="demo-log-wrap">
        <div class="demo-log-head">
          <span>平台网关 ↔ 你的机器人服务时间线</span>
          <span class="demo-log-tip">点「下一步 →」逐跳看第 3s、6s 触发的平台超时重试</span>
        </div>
        <ol class="demo-log" data-log aria-live="polite"></ol>
      </div>
    </div>
  `;

  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-m]'));
  const stepBtn = root.querySelector<HTMLButtonElement>('[data-step]')!;
  const sendBtn = root.querySelector<HTMLButtonElement>('[data-send]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-reset]')!;
  const stepPill = root.querySelector<HTMLElement>('[data-step-pill]')!;
  const cntEl = root.querySelector<HTMLElement>('[data-exec-cnt]')!;
  const logEl = root.querySelector<HTMLOListElement>('[data-log]')!;

  const log = (ts: string, badge: string, msg: string, tone: 'info' | 'ok' | 'warn' = 'info') => {
    const li = el('li', `demo-log-item is-${tone}`);
    li.innerHTML = `<span class="demo-log-ts">${escapeHtml(ts)}</span><span class="demo-log-badge">${escapeHtml(badge)}</span><span class="demo-log-msg">${escapeHtml(msg)}</span>`;
    logEl.appendChild(li);
    logEl.scrollTop = logEl.scrollHeight;
  };

  const player = new StepPlayer(
    () =>
      mode === 'sync'
        ? [
            () => log('0.0s', 'IM 平台', 'POST /webhook { event_id: "evt_99", text: "退款 #88" }'),
            () => {
              cntEl.textContent = '1';
              log('0.1s', 'Bot', '同步开始跑 Agent（需 10 秒），HTTP 连接一直悬着不回 200…', 'info');
            },
            () => {
              cntEl.textContent = '2';
              log('3.0s', 'Retry #1', '超过 3 秒没收到 200！平台判定丢包重发 evt_99 → 拉起第 2 份 Agent！', 'warn');
            },
            () => {
              cntEl.textContent = '3';
              log('6.0s', 'Retry #2', '依然没收到 200！平台第 3 次重发 evt_99 → 退款工具被并发执行了 3 次！', 'warn');
            },
          ]
        : [
            () => log('0.00s', 'IM 平台', 'POST /webhook { event_id: "evt_99", sig: "hmac..." }'),
            () =>
              log(
                '0.01s',
                '原子去重入队',
                'HMAC 验签通过 + PG 事务内 INSERT ... ON CONFLICT (event_id) DO NOTHING 成功 → 立刻回 200 OK ✓',
                'ok'
              ),
            () =>
              log(
                '0.40s',
                '模拟重发',
                '平台重发 evt_99 → 触发唯一键冲突 ON CONFLICT DO NOTHING，零重复入队，直接回 200 ✓',
                'ok'
              ),
            () => {
              cntEl.textContent = '1';
              log(
                '1.20s',
                'Worker',
                '后台仅入队 1 条任务，并携带 idempotency_key="evt_99" 调退款工具（防 Worker 崩溃重试重扣），再按 800ms 节流 PATCH 刷新卡片 ✓',
                'ok'
              );
            },
          ],
    () => {
      logEl.innerHTML = '';
      cntEl.textContent = '0';
    },
    (idx, total, playing) => {
      stepPill.textContent = `STEP ${idx} / ${total}`;
      sendBtn.disabled = playing;
    },
    460
  );

  for (const b of modeBtns) {
    b.addEventListener('click', () => {
      mode = b.dataset.m === 'async' ? 'async' : 'sync';
      for (const x of modeBtns) x.classList.toggle('is-active', x === b);
      player.reset();
      player.play();
    });
  }

  stepBtn.addEventListener('click', () => player.next());
  sendBtn.addEventListener('click', () => player.play());
  resetBtn.addEventListener('click', () => player.reset());
  player.play();
}

/* ============================================================================
 * Demo 12: Two-Phase TPM Bucket & Split Timeouts (TTFT vs Inter-Token Gap)
 * ========================================================================== */
export function mountGatewayOpsDemo(root: HTMLElement): void {
  let tab: 'tpm' | 'timeout' = 'tpm';
  let bucket = 10000;

  root.innerHTML = `
    <div class="demo-shell">
      <div class="demo-head">
        <div class="demo-head-left">
          <span class="demo-pill">可运行 Demo</span>
          <strong class="demo-title">亲手测 AI 网关两把尺：双阶段 TPM 令牌桶 &amp; 分离超时裁判</strong>
        </div>
        <div class="demo-mode-tabs">
          <button type="button" class="demo-tab is-active" data-t="tpm">① TPM 预扣+返还</button>
          <button type="button" class="demo-tab" data-t="timeout">② 30s总超时 vs 分离超时</button>
        </div>
      </div>

      <div data-v-tpm>
        <div class="demo-controls">
          <div class="demo-btn-group">
            <button type="button" class="demo-btn is-primary" data-big>+ 长文档 (预扣 8,000 / 实耗 6,200)</button>
            <button type="button" class="demo-btn" data-small>+ 长输出低估 (预扣 400 / 实耗 2,600)</button>
            <button type="button" class="demo-btn" data-refill>↺ 重置配额</button>
          </div>
          <div class="demo-stat-chip">
            <span>剩余 TPM：</span>
            <strong data-rem>10,000</strong>
            <span>/ 10,000</span>
          </div>
        </div>
        <div class="demo-log-wrap">
          <ol class="demo-log" data-tpm-log aria-live="polite"></ol>
        </div>
      </div>

      <div data-v-timeout hidden>
        <div class="demo-controls">
          <div class="demo-btn-group">
            <button type="button" class="demo-btn is-primary" data-case="slow-good">模拟：慢思考 22s + 流畅写满 45s 的好请求</button>
            <button type="button" class="demo-btn is-danger" data-case="dead-stream">模拟：第 2s 吐 3 个字后卡死断气的僵死流</button>
          </div>
        </div>
        <div class="demo-split-2">
          <div class="demo-panel">
            <div class="demo-panel-label">✕ 传统固定总超时 (Total = 30s)</div>
            <div class="demo-stack-lines" data-t-old></div>
          </div>
          <div class="demo-panel">
            <div class="demo-panel-label">✓ 分离超时 (TTFT ≤ 30s 且字间 ≤ 8s)</div>
            <div class="demo-stack-lines" data-t-new></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const tabBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-t]'));
  const vTpm = root.querySelector<HTMLElement>('[data-v-tpm]')!;
  const vTimeout = root.querySelector<HTMLElement>('[data-v-timeout]')!;
  const bigBtn = root.querySelector<HTMLButtonElement>('[data-big]')!;
  const smallBtn = root.querySelector<HTMLButtonElement>('[data-small]')!;
  const refillBtn = root.querySelector<HTMLButtonElement>('[data-refill]')!;
  const remEl = root.querySelector<HTMLElement>('[data-rem]')!;
  const tpmLog = root.querySelector<HTMLOListElement>('[data-tpm-log]')!;
  const caseBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-case]'));
  const tOld = root.querySelector<HTMLElement>('[data-t-old]')!;
  const tNew = root.querySelector<HTMLElement>('[data-t-new]')!;

  const pushLog = (badge: string, msg: string, tone: 'ok' | 'warn' | 'info') => {
    const li = el('li', `demo-log-item is-${tone}`);
    li.innerHTML = `<span class="demo-log-badge">${escapeHtml(badge)}</span><span class="demo-log-msg">${escapeHtml(msg)}</span>`;
    tpmLog.appendChild(li);
    tpmLog.scrollTop = tpmLog.scrollHeight;
  };

  const sendReq = (est: number, actual: number, name: string) => {
    if (bucket < est) {
      pushLog(
        '429 拦截',
        `${name} 需要预扣 ${est} tok，剩余仅 ${bucket.toLocaleString()} tok → 在网关层提前限流，保护上游不被打爆！`,
        'warn'
      );
      return;
    }
    // Two-phase signed settlement: delta = actual - est (negative refunds, positive debits / carries debt)
    bucket -= est;
    const delta = actual - est;
    bucket = Math.min(10000, bucket - delta);
    remEl.textContent = bucket.toLocaleString();
    if (delta <= 0) {
      pushLog(
        '预扣→退差',
        `${name} 预扣 ${est} tok → 实际仅用 ${actual} tok → 返还 ${-delta} tok，余量 ${bucket.toLocaleString()} ✓`,
        'ok'
      );
    } else {
      pushLog(
        '预扣→补扣',
        `${name} 预扣 ${est} tok 但实际爆用到 ${actual} tok → 追加补扣 ${delta} tok（若变负欠债则拦截下笔请求），余量 ${bucket.toLocaleString()}`,
        'warn'
      );
    }
  };

  const runTimeoutCase = (kind: 'slow-good' | 'dead-stream') => {
    tOld.innerHTML = '';
    tNew.innerHTML = '';
    if (kind === 'slow-good') {
      tOld.appendChild(
        el('div', 'demo-mini-code', '✕ 误杀！第 30 秒一刀切强制断连，前面白烧 22s 思考 + 半篇报告全废！')
      );
      tNew.appendChild(
        el('div', 'demo-mini-ok', '✓ 稳稳过关！首字 22s ≤ 30s，后续每 0.1s 都在吐字（≤ 8s），45s 完整交付。')
      );
    } else {
      tOld.appendChild(
        el('div', 'demo-mini-code', '✕ 傻等满 30 秒！连接死占着 Worker 句柄白耗 28 秒才超时报错！')
      );
      tNew.appendChild(
        el('div', 'demo-mini-ok', '✓ 止损极快！第 2s 吐完字后连续 8s 没动静，第 10s 秒杀连接并触发重试。')
      );
    }
  };

  bigBtn.addEventListener('click', () => sendReq(8000, 6200, '长文档分析'));
  smallBtn.addEventListener('click', () => sendReq(400, 2600, '低估长输出'));
  refillBtn.addEventListener('click', () => {
    bucket = 10000;
    remEl.textContent = '10,000';
    tpmLog.innerHTML = '';
    pushLog('Reset', 'TPM 令牌桶已重置为 10,000 / min。先点「长文档」，再点第二次看网关如何拦住超额请求！', 'info');
  });

  for (const b of caseBtns) {
    b.addEventListener('click', () => {
      runTimeoutCase(b.dataset.case === 'dead-stream' ? 'dead-stream' : 'slow-good');
    });
  }

  for (const b of tabBtns) {
    b.addEventListener('click', () => {
      tab = b.dataset.t === 'timeout' ? 'timeout' : 'tpm';
      for (const x of tabBtns) x.classList.toggle('is-active', x === b);
      vTpm.hidden = tab !== 'tpm';
      vTimeout.hidden = tab !== 'timeout';
      if (tab === 'timeout') runTimeoutCase('slow-good');
    });
  }

  pushLog('就绪', '初始配额 10,000 TPM。试着连点两次「长文档请求」看看传统 QPS 为什么防不住它！', 'info');
}

import type { SlideDeck } from '../types';

export interface ChapterGuideMeta {
  question: string;
  files: string[];
  cardTitle?: string;
  railTitle?: string;
}

export const industrialAgentChapterMeta: Record<string, ChapterGuideMeta> = {
  'tiny-agent-data-model-preface': {
    question: 'Worker 内存、PostgreSQL、对象存储和 Redis 分别存什么？高频变量名如何一一对应？',
    cardTitle: '前言：数据结构、四层存储与高频变量名',
    railTitle: '前言：数据结构与变量',
    files: ['src/infra/schema.sql', 'src/core/runtime.ts', 'src/infra/checkpoints.ts', 'src/infra/bootstrap.ts', 'src/infra/event-bus.ts'],
  },
  'tiny-agent-architecture': {
    question: '发出 POST /runs 后，谁负责去重、改文件、写回答案？',
    railTitle: '宏观执行链',
    files: ['src/entrypoints/start.ts', 'src/api/server.ts', 'src/infra/db.ts', 'src/worker/worker.ts', 'src/core/runtime.ts', 'src/infra/checkpoints.ts'],
  },
  'agent-realtime-sse-and-redis-bellringer': {
    question: 'Redis 断开时，Worker 怎么发现任务？浏览器重连后能补回哪些内容？',
    railTitle: 'Redis 通知与 SSE',
    files: ['src/infra/event-bus.ts', 'src/worker/worker.ts', 'src/api/server.ts'],
  },
  'durable-agent-runtime-notes': {
    question: '第 4 步等审批时保存了什么？重新认领后为什么能直接处理同一次编辑？',
    railTitle: '检查点与审批恢复',
    files: ['src/core/runtime.ts', 'src/worker/worker.ts', 'src/infra/db.ts', 'src/core/budget.ts'],
  },
  'agent-git-session-and-snapshot-storage': {
    question: '会话如何选择下一轮的起始文件？撤销后还能读到原来的检查点吗？',
    cardTitle: '会话版本、不可变检查点与无损撤销',
    railTitle: '会话版本与对象存储',
    files: ['src/infra/checkpoints.ts', 'src/infra/object-store.ts', 'src/infra/sessions.ts', 'src/infra/db.ts'],
  },
  'context-budgeting-for-long-agents': {
    question: '工具历史超过输入上限时，模型这次实际收到哪些消息？',
    cardTitle: '上下文工程：Token 预算、四级降载与 RunBudget',
    railTitle: '上下文工程',
    files: ['src/core/context.ts', 'src/llm/model.ts', 'src/observability/context-preview.ts'],
  },
  'agent-model-gateway-and-routing': {
    question: '一次模型调用失败后，什么时候可以切换候选模型，什么时候必须停止？',
    cardTitle: '模型网关：路由降级、冷却熔断与流式推理',
    railTitle: '模型网关与路由',
    files: ['src/llm/gateway.ts', 'src/llm/router.ts', 'src/llm/model.ts', 'src/llm/reasoning.ts'],
  },
  'agent-memory-skills-and-trust-boundary': {
    question: '哪些资料在提交时固定，哪些按需读取？谁决定工具能否执行？',
    cardTitle: '记忆分层、Skill 披露与防注入边界',
    railTitle: '记忆、Skill 与权限',
    files: ['src/domains/memory/knowledge.ts', 'src/domains/memory/long-memory.ts', 'src/domains/project/guidance.ts', 'src/core/tools.ts'],
  },
  'agent-multimodal-assets-and-sandbox-evolution': {
    question: '工具进程能读写哪些文件？Worker 怎样检查沙箱返回的改动？',
    cardTitle: '分层沙箱隔离与防篡改项目校验',
    railTitle: '沙箱隔离与校验',
    files: ['src/sandbox/lease-sandbox.ts', 'src/sandbox/tool-process.ts', 'src/sandbox/shell-workspace.ts', 'src/worker/worker.ts'],
  },
  'agent-orchestration-observability-and-fault-eval': {
    question: '子任务中断后怎样核对开销和结果？如何复现一次失败？',
    cardTitle: '子 Agent 编排、可观测排障与编码评测',
    railTitle: '子 Agent、观测与评测',
    files: ['src/core/subagents/subagents.ts', 'src/observability/trace.ts', 'src/observability/eval-suite.ts', 'src/worker/worker.ts'],
  },
};

export const industrialAgentOverview: SlideDeck = {
  id: 'industrial-agent',
  label: '专栏导览 · 8 步',
  title: '从 `POST /runs` 到 `Verified both cases.`',
  subtitle: '先跟着一次 sum.js 修复看执行顺序，再进入各章核对 SQL、审批和断线恢复。',
  modeNote: '使用默认配置、`workspaceMode: "demo"`、连续运行，无会话。下文用 R 代指服务器生成的任务 UUID，选取批准分支。',
  slides: [
    {
      tab: '启动',
      title: '同一份存储配置，启动 API Server 和 Worker',
      file: 'src/entrypoints/start.ts',
      lineRange: [7, 23],
      lines: [
        { num: 7, text: 'const role = process.argv[2]' },
        { num: 8, text: "if (!['dev', 'api', 'worker'].includes(role)) throw new Error('Choose dev, api or worker.')" },
        { num: 9, text: "const isDev = role === 'dev'" },
        { num: 10, text: 'const storage = isDev' },
        { num: 11, text: "  ? await connectLocalStorage(process.env.TINY_DEV_DIR || join(homedir(), '.local', 'state', 'tiny-agent', 'dev'), process.env.TINY_DEV_REDIS)", highlight: true, tag: '本地', gloss: 'PGlite 和本地文件' },
        { num: null, text: '// ...', dim: true },
        { num: 14, text: "const apiServer = role !== 'worker' ? createApiServer(storage, model) : undefined", highlight: true, tag: '接请求', gloss: 'dev 和 api 启动服务' },
        { num: null, text: '// ...', dim: true },
        { num: 22, text: "const stopWorker = role === 'api' ? undefined" },
        { num: 23, text: "  : startWorker(storage, isDev ? 'dev' : hostname() + '-' + process.pid, 15000, { concurrency })", highlight: true, tag: '执行', gloss: 'dev 和 worker 启动执行器' },
      ],
      states: [
        {
          layer: 'Node.js 进程',
          kind: 'memory',
          entries: [
            { key: 'role', value: 'dev' },
            { key: 'apiServer', from: '未创建', value: '监听 4317', changed: true, tone: 'update' },
            { key: 'Worker 并发数', from: '0', value: '1', changed: true, tone: 'update' },
          ],
        },
      ],
      explain: '执行 `TINY_MODEL=mock npm run dev` 时，入口把同一个 `storage` 传给两个函数。API 处理 HTTP，Worker 主动查数据库。拆成两个进程时，各自连接同一套外部存储。',
      ifRemoved: '只启动 API 仍能提交任务，但没有 Worker 时任务会一直处于 queued。',
      nextCall: '浏览器 → api/server.ts:205',
    },
    {
      tab: '提交',
      title: '接口先等 submitRun，再返回任务 ID',
      file: 'src/api/server.ts',
      lineRange: [205, 220],
      lines: [
        { num: 205, text: "      if (post && path === '/runs') {" },
        { num: 206, text: "        const key = z.string().trim().min(1).max(100).parse(req.headers['idempotency-key'])", highlight: true, tag: '校验', gloss: '读取幂等键' },
        { num: 207, text: '        const parsed = runInputSchema.safeParse(await readJsonBody(req, 14 * 1024 * 1024))' },
        { num: null, text: '// ...', dim: true },
        { num: 213, text: '        const input = parsed.data' },
        { num: 214, text: "        const workspaceMode = input.workspaceMode ?? (model === 'mock' ? 'demo' : 'project')" },
        { num: 215, text: "        if (workspaceMode === 'project' && model === 'mock') return json(503, { error: '尚未接入生成模型，无法开始项目对话。' })" },
        { num: 216, text: "        const id = await submitRun(db, key, input.task, workspaceMode === 'project' ? model : 'mock', input.session,", highlight: true, tag: '写库', gloss: '等待任务提交成功' },
        { num: 217, text: '          input.permission, input.runtimeRevision, input.debug, { workspaceMode, files: input.files })' },
        { num: 218, text: "        eventBus.publishSignal(id, 'submit')" },
        { num: 219, text: '        return json(201, { id })', highlight: true, tag: '响应', gloss: '此时还没有最终答案' },
        { num: 220, text: '      }' },
      ],
      states: [
        {
          layer: 'HTTP',
          kind: 'http',
          entries: [
            { key: '请求', value: 'POST /runs' },
            { key: '响应', from: '等待中', value: '201 { id: R }', changed: true, tone: 'update' },
          ],
        },
        {
          layer: 'runs',
          kind: 'persisted',
          entries: [
            { key: 'status', from: '无记录', value: 'queued', changed: true, tone: 'update' },
          ],
        },
      ],
      explain: '同一次提交重试时沿用 `Idempotency-Key`。`await` 等的是存储操作，HTTP 响应里只有任务 ID。后续可以用这个 ID 查询进度。',
      ifRemoved: '如果先返回 ID 再异步存储，写库失败时用户会拿到一个查不到的 ID。',
      nextCall: 'submitRun → db.ts:92，Worker → db.ts:183',
    },
    {
      tab: '认领',
      title: 'claimNextRun 选中一行并取得执行权',
      file: 'src/infra/db.ts',
      lineRange: [183, 193],
      lines: [
        { num: 183, text: 'export function claimNextRun(db: Pool, workerName: string, leaseMs: number) {' },
        { num: 184, text: '  return transaction(db, async tx => {' },
        { num: 185, text: "    const run = (await tx.query<LeasedRun>(`UPDATE runs SET status='running', lease_version=lease_version+1,", highlight: true, tag: '领任务', gloss: '版本号递增' },
        { num: 186, text: "      lease_expires_at=clock_timestamp()+$1*interval '1 millisecond'" },
        { num: 187, text: "      WHERE id=(SELECT id FROM runs WHERE status='queued'" },
        { num: 188, text: "        OR (status='running' AND lease_expires_at <= clock_timestamp())" },
        { num: 189, text: '        ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`, [leaseMs])).rows[0]', highlight: true, tag: '行锁', gloss: '跳过其他事务已锁定的行' },
        { num: 190, text: '    if (!run) return' },
        { num: 191, text: "    await tx.query(\"UPDATE run_leases SET outcome='expired',ended_at=now() WHERE run_id=$1 AND outcome='running'\", [run.id])" },
        { num: 192, text: "    await tx.query('INSERT INTO run_leases(run_id,lease_version,worker) VALUES ($1,$2,$3)', [run.id, run.lease_version, workerName])", highlight: true, tag: '写库', gloss: '保留这次认领记录' },
        { num: 193, text: "    await appendRunEvent(tx, run.id, 'claim', workerName + ' · lease v' + run.lease_version)" },
      ],
      states: [
        {
          layer: 'runs · R',
          kind: 'persisted',
          entries: [
            { key: 'status', from: 'queued', value: 'running', changed: true, tone: 'update' },
            { key: 'lease_version', from: '0', value: '1', changed: true, tone: 'update' },
            { key: 'lease_expires_at', from: 'NULL', value: '数据库当前时间 + 15 秒', changed: true, tone: 'update' },
          ],
        },
      ],
      explain: '认领是一次短事务。先找一条排队中或执行权已过期的记录，锁定、更新并返回整行。事务提交后释放行锁，执行权由版本号和有效期共同限定。',
      ifRemoved: '若去掉过期条件，执行中意外退出的 Worker 会让这条 running 记录一直无人处理。',
      nextCall: 'worker.ts:600 → runWithSandbox → executeRun',
    },
    {
      tab: '载入',
      title: 'Worker 根据 checkpoint_path 创建或恢复工作区',
      file: 'src/worker/worker.ts',
      lineRange: [142, 155],
      lines: [
        { num: 142, text: '    const checkpoint: Checkpoint = run.checkpoint_path' },
        { num: 143, text: '      ? await readCheckpoint(objectStore, run.checkpoint_path, workSignal, objectTimeoutMs)', highlight: true, tag: '恢复', gloss: '有路径就读旧检查点' },
        { num: 144, text: '      : {' },
        { num: 145, text: '          loopState: { ...createLoopState(run.task, run.model, run.shared_note), id: run.id },', highlight: true, tag: '仅内存', gloss: '首次运行从 0 步开始' },
        { num: 146, text: '          files: initialFiles ? { ...initialFiles } : await readSessionFiles(objectStore, run.frozen_inputs.base, workSignal, objectTimeoutMs),' },
        { num: 147, text: '        }' },
        { num: 148, text: "    if (!checkpoint.files) throw new Error('Missing workspace files in checkpoint.')" },
        { num: null, text: '// ...', dim: true },
        { num: 154, text: '    const { loopState } = checkpoint' },
        { num: 155, text: "    if (loopState.id !== run.id || loopState.stepsUsed !== run.steps_used) throw new Error('Invalid checkpoint')", highlight: true, tag: '拦截', gloss: '任务 ID 和步数必须吻合' },
      ],
      states: [
        {
          layer: 'runs',
          kind: 'persisted',
          entries: [
            { key: 'checkpoint_path', value: 'NULL' },
          ],
        },
        {
          layer: '首次构造 Checkpoint',
          kind: 'memory',
          entries: [
            { key: 'loopState.stepsUsed', from: '未创建', value: '0', changed: true, tone: 'update' },
            { key: 'files["sum.js"]', from: '未载入', value: '包含 a - b', changed: true, tone: 'update' },
          ],
        },
      ],
      explain: '`loopState` 记执行进度，`files` 保存文件内容。第一次从提交时固定的输入开始，恢复时用最近提交的检查点，两条路径都得到同一种对象。',
      ifRemoved: '每次认领都新建空历史，会重复调用模型，之前获批的编辑也无法对应到原调用。',
      nextCall: 'worker.ts:516 → core/runtime.ts:178',
    },
    {
      tab: '执行',
      title: '第 4 步先记步数，再保存 edit_file 提案',
      file: 'src/core/runtime.ts',
      lineRange: [228, 285],
      lines: [
        { num: 228, text: '    loopState.stepsUsed++', highlight: true, tag: '仅内存', gloss: '把第 4 步算进预算' },
        { num: 229, text: '    await commitCheckpoint(loopState)', highlight: true, tag: '落盘', gloss: '模型调用前保存' },
        { num: 230, text: "    await captureDebugFrame?.('before-model')" },
        { num: null, text: '// ...', dim: true },
        { num: 234, text: '      modelOutput = await askModel({' },
        { num: null, text: '// ...', dim: true },
        { num: 276, text: '    loopState.pendingToolCall = {' },
        { num: 277, text: "      id: loopState.id + '/' + loopState.stepsUsed," },
        { num: 278, text: '      call,' },
        { num: 279, text: '      ...(modelOutput.reasoning ? { reasoning: modelOutput.reasoning } : {}),' },
        { num: 280, text: '    }' },
        { num: 281, text: '    await commitCheckpoint(loopState)', highlight: true, tag: '落盘', gloss: '工具执行前保存' },
        { num: null, text: '// ...', dim: true },
        { num: 285, text: '    const toolResult = await executeTool(call)', highlight: true, tag: '执行', gloss: '进入权限检查' },
      ],
      states: [
        {
          layer: 'LoopState',
          kind: 'memory',
          entries: [
            { key: 'stepsUsed', from: '3', value: '4', changed: true, tone: 'update' },
            { key: 'pendingToolCall.id', from: '无', value: 'R/4', changed: true, tone: 'update' },
            { key: 'toolHistory.length', value: '3' },
          ],
        },
        {
          layer: 'runs',
          kind: 'persisted',
          entries: [
            { key: 'steps_used', from: '3', value: '4', changed: true, tone: 'update' },
          ],
        },
      ],
      explain: '前 3 步已加载技能、读文件并算出 `sum(2, 3) = -1`。第 4 步模型提出编辑，调用编号写进检查点，文件此时仍是减法。',
      ifRemoved: '少了工具执行前的保存，重启后只能知道第 4 步已计数，无法确定当时提出了哪次编辑。',
      nextCall: '每次保存 → worker.ts:410 → checkpoints.ts:92',
    },
    {
      tab: '保存',
      title: '上传完成并通过 withLease 后才更新路径',
      file: 'src/infra/checkpoints.ts',
      lineRange: [108, 134],
      lines: [
        { num: 108, text: "  const objectPath = 'checkpoints/' + run.id + '/' + run.lease_version + '/' + randomUUID() + '.json.gz'", highlight: true, tag: '新路径', gloss: '每次写入生成新 UUID' },
        { num: 109, text: '  const { stepsUsed, pendingToolCall } = value.loopState' },
        { num: 110, text: "  await db.query('INSERT INTO stored_objects(object_path,run_id,lease_version) VALUES ($1,$2,$3)', [objectPath, run.id, run.lease_version])" },
        { num: null, text: '// ...', dim: true },
        { num: 112, text: '  const content = Buffer.from(JSON.stringify(value))' },
        { num: null, text: '// ...', dim: true },
        { num: 118, text: '    await withAbort(objectStore.put(objectPath, gzipSync(content), active), active)', highlight: true, tag: '上传', gloss: '压缩整个检查点' },
        { num: null, text: '// ...', dim: true },
        { num: 129, text: '  await withLease(db, run, async tx => {', highlight: true, tag: '核验', gloss: '在事务内检查执行权' },
        { num: 130, text: '    await tx.query(`UPDATE runs SET checkpoint_path=$2,steps_used=$3,elapsed_ms=GREATEST(elapsed_ms,$5),', highlight: true, tag: '写库', gloss: '更新当前可恢复版本' },
        { num: 131, text: '      approval_allowed=CASE WHEN $4 THEN approval_allowed END,' },
        { num: 132, text: '      approval_request=CASE WHEN $4 THEN approval_request END WHERE id=$1`,' },
        { num: 133, text: '      [run.id, objectPath, stepsUsed, !!pendingToolCall, persistedElapsedMs])' },
        { num: 134, text: "    await appendRunEvent(tx, run.id, 'flow.worker.objects.write', '已上传检查点并切换版本指针')" },
      ],
      states: [
        {
          layer: '对象存储',
          kind: 'persisted',
          entries: [
            { key: '检查点内容', from: '只有前三条工具记录', value: '另含 R/4 提案', changed: true, tone: 'update' },
          ],
        },
        {
          layer: 'runs',
          kind: 'persisted',
          entries: [
            { key: 'checkpoint_path', from: '第 4 步开始时的路径', value: '含提案的新路径', changed: true, tone: 'update' },
            { key: 'steps_used', value: '4' },
          ],
        },
      ],
      explain: '每次保存都会生成新对象。先写文件，数据库再核对租约并切换路径。等待审批前 Worker 还会保存一次最新预算，文件内容仍未变。',
      ifRemoved: '如果先改路径再上传，上传失败就会让恢复程序请求一个不存在的文件。',
      nextCall: 'worker.ts:329–338 → pauseForApproval',
    },
    {
      tab: '审批',
      title: '等待期间释放租约，批准后重新排队',
      file: 'src/infra/db.ts',
      lineRange: [229, 269],
      lines: [
        { num: 229, text: 'export function pauseForApproval(db: Pool, run: LeasedRun, approvalRequest: ApprovalRequest) {' },
        { num: 230, text: '  return withLease(db, run, async tx => {' },
        { num: 231, text: "    await tx.query(`UPDATE runs SET status='waiting',lease_expires_at=NULL,approval_request=$2,approval_allowed=NULL,answer=NULL", highlight: true, tag: '写库', gloss: 'waiting 不占执行名额' },
        { num: 232, text: '      WHERE id=$1`, [run.id, approvalRequest])' },
        { num: 233, text: "    await tx.query(\"UPDATE run_leases SET outcome='waiting',ended_at=now() WHERE run_id=$1 AND lease_version=$2\", [run.id, run.lease_version])" },
        { num: 234, text: "    await appendRunEvent(tx, run.id, 'waiting', '等待确认 ' + approvalRequest.path)" },
        { num: 235, text: '  })' },
        { num: null, text: '// ...', dim: true },
        { num: 264, text: 'export function applyApproval(db: Pool, id: string, choice: { id: string, allow: boolean, checkpointPath?: string }) {' },
        { num: 265, text: '  return transaction(db, async tx => {' },
        { num: 266, text: "    const changed = await tx.query(`UPDATE runs SET approval_allowed=$3,status='queued'", highlight: true, tag: '再入队', gloss: '只记录决定，尚未执行' },
        { num: 267, text: "      WHERE id=$1 AND status='waiting' AND approval_request->>'id'=$2 AND ($4::text IS NULL OR checkpoint_path=$4) RETURNING lease_version`,", highlight: true, tag: '核验', gloss: '批准时还要匹配检查点路径' },
        { num: 268, text: '      [id, choice.id, choice.allow, choice.checkpointPath ?? null])' },
        { num: 269, text: "    if (!changed.rowCount) throw new Conflict('状态已变化，请刷新')" },
      ],
      states: [
        {
          layer: 'runs',
          kind: 'persisted',
          entries: [
            { key: 'status', from: 'running', value: 'waiting → queued', changed: true, tone: 'update' },
            { key: 'lease_expires_at', from: '有效', value: 'NULL', changed: true, tone: 'clear' },
            { key: 'approval_allowed', from: 'NULL', value: 'true', changed: true, tone: 'update' },
          ],
        },
        {
          layer: '下一次认领',
          kind: 'memory',
          entries: [
            { key: 'leaseVersion', from: '1', value: '2', changed: true, tone: 'update' },
          ],
        },
      ],
      explain: '用户批准后，API 核对检查点中的调用 ID。数据库记录决定，再由 Worker 认领，版本才升到 2。循环先处理 `pendingToolCall`，第 4 步无需再问模型。',
      ifRemoved: '如果不核对审批 ID，旧页面提交的决定可能作用于后来的一次编辑。',
      nextCall: 'runtime.ts:209–217 → 第 5 步检查 → 第 6 步回答',
    },
    {
      tab: '完成',
      title: '独立验证后，finishLease 写入最终结果',
      file: 'src/worker/worker.ts',
      lineRange: [530, 565],
      lines: [
        { num: 530, text: "    if (!isProject && verification?.kind !== 'demo-review'" },
        { num: 531, text: "      && loopState.toolHistory.some(t => ['edit_file', 'run_shell'].includes(t.call.name) && t.result.status === 'ok')) {" },
        { num: 532, text: '      const start = Date.now()' },
        { num: 533, text: "      const verdict = await verifySumSolution(checkpoint.files['sum.js'] ?? '', undefined, signal)", highlight: true, tag: '复核', gloss: '独立检查两个输入' },
        { num: 534, text: '      publishable = verdict.passed' },
        { num: null, text: '// ...', dim: true },
        { num: 562, text: "    const status = stopResult.reason === 'done' ? 'done' : 'failed'", highlight: true, tag: '判停', gloss: '读取主循环停止原因' },
        { num: 563, text: "    const advanceSessionHead = status === 'done' && publishable" },
        { num: 564, text: '    await finishLease(db, run, status, stopResult.answer, { advanceSessionHead, verification })', highlight: true, tag: '写库', gloss: '原子提交回答和复核报告' },
        { num: 565, text: "    if (advanceSessionHead && (!isProject || verification.status === 'passed')) {" },
      ],
      states: [
        {
          layer: 'runs · 无会话',
          kind: 'persisted',
          entries: [
            { key: 'status', from: 'running', value: 'done', changed: true, tone: 'update' },
            { key: 'verification.status', from: '无', value: 'passed', changed: true, tone: 'update' },
            { key: 'published', value: 'false' },
          ],
        },
        {
          layer: 'GET /runs/R',
          kind: 'http',
          entries: [
            { key: 'answer', from: 'null', value: 'Verified both cases.', changed: true, tone: 'update' },
            { key: 'stepsUsed', value: '6' },
          ],
        },
      ],
      explain: '练习中的成功编辑会触发独立复核。`done` 表示主循环给出了回答，`verification` 记录验证结果，`published` 表示是否推进了会话版本。本例没有关联会话。',
      ifRemoved: '若只记录模型的回答，读者无法确认两个算例是否由独立检查实际执行过。',
      nextCall: '第 01 篇 → 重试、锁和检查点的具体契约',
    },
  ],
};

import type { ChapterGuideMeta, SlideDeck } from '../types';

export const ecoVol3To4ChapterMeta: Record<string, ChapterGuideMeta> = {
  'why-mcp-protocol-and-when-cli-wins': {
    question: '查询 PR #42 的文件时，工具定义、调用参数和结果分别在哪里？',
    railTitle: 'MCP 协议与 CLI',
    chips: ['MCP 2026-07-28', 'stdio', 'Streamable HTTP', 'CLI'],
  },
  'why-four-agent-protocols-mcp-agui-a2a-acp': {
    question: '编辑器请求、审查任务和网页审批怎样关联到同一次修改？',
    railTitle: '四大 Agent 协议',
    chips: ['ACP', 'MCP', 'A2A v1.0', 'AG-UI'],
  },
  'why-cdp-and-accessibility-tree': {
    question: '公告改变了布局，怎样确认点中的仍是订单 42 的提交按钮？',
    railTitle: 'CDP 与无障碍树',
    chips: ['CDP', 'DOM', '无障碍树', '命中测试'],
  },
  'why-pty-pgid-and-microvm-for-agents': {
    question: '为什么命令没有输出，终止启动器后又是谁在监听端口？',
    railTitle: '子进程、PTY 与隔离',
    chips: ['标准流', 'PTY', 'PGID', '文件隔离'],
  },
  'why-webhook-async-ack-and-idempotency': {
    question: '确认丢失和后台进程退出，会分别让哪个操作重复？',
    railTitle: 'Webhook 验签与幂等',
    chips: ['Webhook', '验签', '唯一键', '幂等'],
  },
  'why-tpm-ratelimit-ttft-timeout-and-otel-genai': {
    question: '模型调用前怎样预留额度，输出中断后怎样判断超时和用量？',
    railTitle: '限流、超时与 OTel',
    chips: ['TPM', '首段文字', '超时取消', 'OTel GenAI'],
  },
};

type Slide = SlideDeck['slides'][number];

function step(
  tab: string, title: string, file: string,
  lines: (string | [text: string, tag: string, gloss: string])[],
  layer: string, changes: [key: string, from: string, value: string][],
  explain: string, ifRemoved: string, sourceUrl: string,
  kind: Slide['states'][number]['kind'] = 'memory',
): Slide {
  return {
    tab, title, file, sourceUrl,
    lines: lines.map(line => typeof line === 'string'
      ? { num: null, text: line }
      : { num: null, text: line[0], highlight: true, tag: line[1], gloss: line[2] }),
    states: [{
      layer, kind, badge: { memory: '示例状态', http: '请求与响应', persisted: '持久记录', signal: '系统信号' }[kind],
      entries: changes.map(([key, from, value]) => ({ key, from, value, changed: true })),
    }],
    explain, ifRemoved,
  };
}

const mcp = 'https://modelcontextprotocol.io/specification/2026-07-28';
const a2a = 'https://a2a-protocol.org/latest/specification/';
const otel = 'https://github.com/open-telemetry/semantic-conventions-genai/blob/v0.1.0/docs/gen-ai/client-inference.md';
const metadata = '{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}';

export const ecoVol3To4Decks: Record<string, SlideDeck> = {
  'why-mcp-protocol-and-when-cli-wins': {
    id: 'eco-07-mcp', label: '07 · 工具接入', title: '用两种方式取出 PR #42 的文件路径',
    sourceKind: 'protocol', sourceBadge: 'MCP 2026-07-28 · CLI',
    modeNote: '示例仓库只改动了 src/pay.ts。客户端与工具进程已知彼此支持的版本，协议对象为便于阅读分行展示。',
    slides: [
      step('启动', '客户端读写子进程的三条标准流', 'Node.js · 本地工具进程', [
        ['const child = spawn("node", ["server.js"])', '启动', '本次进程编号假设为 321'],
        'child.stdin.write(request + "\\n")',
        ['child.stdout.on("data", collectLines)', '读取', '先缓存不完整的行'],
        'child.stderr.pipe(process.stderr)',
      ], '宿主进程', [['child.pid', 'undefined', '321'], ['stdout 监听器', '0', '1']],
      '宿主写入子进程的标准输入，从标准输出收协议消息，诊断日志单独读取。每次收到的数据可能只包含半行。',
      '父进程不读 stdout，响应不会进入解析器。输出持续积累还可能阻塞写入。', mcp + '/basic/transports/stdio'),
      step('发现', '从 tools/list 的结果读取必填参数', 'JSON-RPC · 请求与工具定义节选', [
        `{"jsonrpc":"2.0","id":6,"method":"tools/list","params":{"_meta":${metadata}}}`,
        'result.tools[0].name = "list_pr_files"',
        'inputSchema.properties.pr = { type: "integer", minimum: 1 }',
        ['inputSchema.required = ["pr"]', '校验', '调用时需要一个正整数编号'],
      ], '本地工具表', [['tools', '[]', '[list_pr_files]'], ['必填字段', '未知', 'pr']],
      '客户端先保存工具定义。模型收到哪些定义由宿主决定，发现工具不会自动调用它。',
      '漏读 required 后，客户端可能提交空对象，服务端需要拒绝缺少 pr 的请求。', mcp + '/server/tools'),
      step('调用', '用 id 7 匹配响应，读取 content', 'tools/call · 请求与结果', [
        '{"jsonrpc":"2.0","id":7,"method":"tools/call",',
        [' "params":{"name":"list_pr_files","arguments":{"pr":42},', '传参', 'pr 属于工具参数'],
        ` "_meta":${metadata}}}`,
        '{"jsonrpc":"2.0","id":7,"result":{"resultType":"complete",',
        [' "content":[{"type":"text","text":"src/pay.ts"}]}}', '结果', '本例只有一个文本块'],
      ], '客户端', [['pending[7]', '等待', '已完成'], ['paths', '[]', '[src/pay.ts]']],
      '响应的 id 对应等待中的请求。再检查结果类型、错误标记和内容类型，最后读取文件路径。',
      '把响应编号改成 8，等待编号 7 的调用仍不会完成。', mcp + '/server/tools'),
      step('传输', '同一个请求怎样写入标准流或 HTTP', 'stdio 与 Streamable HTTP · 二选一', [
        ['child.stdin.write(JSON.stringify(call) + "\\n")', '本地', 'call 是上一步含 _meta 的请求'],
        'POST /mcp HTTP/1.1', 'Content-Type: application/json',
        'Accept: application/json, text/event-stream',
        ['MCP-Protocol-Version: 2026-07-28', '版本', '与正文中的协议版本相同'],
        'Mcp-Method: tools/call', 'Mcp-Name: list_pr_files',
      ], '传输检查', [['标准流完整请求', '0 行', '1 行'], ['HTTP 方法头', '未填写', 'tools/call']],
      '两种传输使用相同的 JSON 正文。2026 版 HTTP 每次请求单独 POST，可以返回一个 JSON 对象或一条事件流。',
      '本地若先向 stdout 写 db connected，第 1 行就无法解析。远端若方法头与正文不符，服务端会拒绝请求。', mcp + '/basic/transports/streamable-http', 'http'),
      step('命令行', '在本地筛选文件路径', 'GitHub CLI · 过滤前后', [
        'gh pr view 42 --json files',
        '{"files":[{"path":"src/pay.ts","additions":3,"deletions":1}]}',
        ['gh pr view 42 --json files --jq ".files[].path"', '筛选', '只输出每个文件的路径'],
        'src/pay.ts',
      ], '交给模型的文件信息', [['字段数', '3', '1'], ['结果形式', 'JSON 对象', '路径文本']],
      '本例命令与工具返回相同路径。比较模型输入时要分别统计工具说明、调用及结果。全量发送 120 份各 220 Token 的定义需要 26,400 Token，这是估算。',
      '删掉筛选表达式，模型还会收到本次任务用不到的增删行数。', 'https://cli.github.com/manual/gh_pr_view'),
    ],
  },
  'why-four-agent-protocols-mcp-agui-a2a-acp': {
    id: 'eco-08-protocols', label: '08 · 多方协议', title: '从检查 pay.ts 到批准修改',
    sourceKind: 'protocol', sourceBadge: 'ACP · MCP · A2A v1.0 · AG-UI',
    modeNote: '按通信顺序列出关键字段，省略鉴权与部分外层结构。应用保存会话、任务和审批之间的关联。',
    slides: [
      step('编辑器', '把用户输入交给会话 s1', 'ACP · session/prompt', [
        '{"jsonrpc":"2.0","id":1,"method":"session/prompt",',
        [' "params":{"sessionId":"s1",', '会话', '已由编辑器建立'],
        ' "prompt":[{"type":"text","text":"检查 pay.ts"}]}}',
      ], '编程 Agent', [['s1', '空闲', '执行中'], ['请求编号', '无', '1']],
      '一个会话可以处理多次请求。能否读取编辑器文件、使用终端，取决于事先声明的能力和实际授权。',
      '去掉 sessionId，接收方无法判断本次输入属于哪个工作会话。', 'https://agentclientprotocol.com/protocol/v1/prompt-turn'),
      step('工具', '请求订单表的列名', 'MCP 2026-07-28 · tools/call', [
        '{"jsonrpc":"2.0","id":7,"method":"tools/call",',
        [' "params":{"name":"describe_table","arguments":{"table":"orders"},', '参数', '表名放在 arguments 中'],
        ` "_meta":${metadata}}}`,
        'result.content = [{type:"text", text:"id,status"}]',
      ], '字段检查', [['columns', '[]', '["id","status"]'], ['status 字段', '待核对', '存在']],
      '工具服务返回表结构。调用方可以用它核对代码使用的字段。工具也可以要求补充输入。',
      '把 table 移到 params 顶层，工具实际收到的 arguments 将缺少必填字段。', mcp + '/server/tools'),
      step('发现服务', '从 Agent Card 选择 v1.0 接口', 'A2A · 服务说明节选', [
        'GET https://review.example/.well-known/agent-card.json',
        '{"supportedInterfaces":[{',
        [' "url":"https://review.example/a2a",', '地址', '在通过信任检查后使用'],
        ' "protocolBinding":"JSONRPC","protocolVersion":"1.0"}]}',
      ], '审查客户端', [['endpoint', 'undefined', 'https://review.example/a2a'], ['版本', '未选', '1.0']],
      '先找到双方都支持的版本和通信方式。本例只有一个匹配项，用它的 url 提交消息。',
      '直接向发现文档的地址发送任务，可能收到方法不允许的响应。', a2a, 'http'),
      step('补充信息', '继续已有任务 t1，补充分支 main', 'A2A · 两次 SendMessage 的字段节选', [
        'POST /a2a · A2A-Version: 1.0',
        'SendMessage → result.task.id = "t1", contextId = "c1"',
        'result.task.status.state = "TASK_STATE_INPUT_REQUIRED"',
        'params.message = { role:"ROLE_USER", messageId:"m9",',
        ['  taskId:"t1", contextId:"c1", parts:[{text:"main"}] }', '继续', '新消息仍对应原任务'],
        'result.task.status.state = "TASK_STATE_COMPLETED"',
      ], '远端审查', [['消息编号', 'm8', 'm9'], ['t1', '等待分支', '已完成']],
      '等待输入时，审查任务还没有结束。要尽快取得任务当前状态，可在首次请求中设置 params.configuration.returnImmediately 为 true。',
      '下一次只发送 main 而没有任务关联字段，服务可能创建新任务，原任务继续等待。', a2a, 'http'),
      step('审批', '用 i1 恢复审批，用 call1 返回执行结果', 'AG-UI · 事件与恢复输入节选', [
        'TOOL_CALL_START · call1 · apply_diff',
        'TOOL_CALL_ARGS · {"file":"pay.ts"}', 'TOOL_CALL_END · call1',
        'RUN_FINISHED · th1 / r1 · outcome.type = "interrupt"',
        'outcome.interrupts = [{id:"i1",reason:"tool_call",toolCallId:"call1"}]',
        ['threadId:"th1", runId:"r2", resume:[{interruptId:"i1",status:"resolved",payload:{approved:true}}]', '恢复', '同一线程，新运行'],
        'TOOL_CALL_RESULT · call1 · 已应用修改',
      ], '审批服务', [['运行', 'r1', 'r2'], ['待答事项', '[i1]', '[]'], ['call1', '未执行', '已应用']],
      '工具提案先发完参数，再等待用户决定。服务验证审批者和提案，执行后沿用原工具调用编号返回结果。',
      '恢复请求若填 i2，待答的 i1 没有匹配结果，不能执行 call1。', 'https://docs.ag-ui.com/concepts/interrupts', 'http'),
    ],
  },
  'why-cdp-and-accessibility-tree': {
    id: 'eco-09-locate', label: '09 · 浏览器定位', title: '从一次坐标记录到一次可核对的提交',
    sourceKind: 'example', sourceBadge: 'DOM · CDP · Playwright',
    modeNote: '示例坐标以 CSS 像素表示。演示会实际测量按钮位置，节点引用由页面模拟。',
    slides: [
      step('记录坐标', '计算订单 42 的按钮中心', 'HTML 与 DOM API', [
        '<button type="button">提交订单</button>',
        'const r = button.getBoundingClientRect()',
        ['const saved = [r.left + r.width / 2, r.top + r.height / 2]', '记录', '保留这次测量值'],
      ], '视口坐标', [['saved', '未记录', '(90, 82)'], ['订单', '未选', '42']],
      '矩形和命中测试都使用视口坐标。这里固定滚动位置，只改变按钮上方的布局。',
      '把截图物理像素直接当作 CSS 像素，缩放后可能点到其他位置。', 'https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect'),
      step('布局变化', '按钮下移 38 像素，旧坐标保持不变', 'DOM · 命中测试', [
        'banner.hidden = false',
        'const current = center(button)',
        ['const hit = document.elementFromPoint(...saved)', '检查', '查询旧位置上的元素'],
        'button.contains(hit) // false',
      ], '示例布局', [['按钮中心 y', '82', '120'], ['旧坐标命中', '按钮', '订单行']],
      '演示中公告高 30 像素，元素间距为 8 像素。程序重新测量位置并检查最上层的命中元素。',
      '每次切换公告都重新记录原坐标，就无法检验旧坐标是否仍有效。', 'https://developer.mozilla.org/en-US/docs/Web/API/Document/elementFromPoint'),
      step('读取节点', '读取浏览器计算的角色和名称', 'CDP · Accessibility.getFullAXTree 节选', [
        '{"id":12,"method":"Accessibility.getFullAXTree"}',
        'role.value = "button"', 'name.value = "提交订单"',
        ['backendDOMNodeId = 314', '映射', '此节点有对应的 DOM 对象'],
        'if (node.ignored || node.backendDOMNodeId == null) continue',
      ], '可操作候选', [['候选数', '0', '1'], ['DOM 标识', '无', '314']],
      '无障碍树提供语义信息。应用只给存在 DOM 映射、并通过筛选的节点分配操作引用。',
      '把可选标识当成必填字段，可能向浏览器提交无法解析的节点引用。', 'https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Accessibility.pdl'),
      step('核对版本', '页面重建后拒绝 v7 的旧引用', '应用维护的节点映射', [
        'v7.refs.get("e14") → 314', 'v8.refs.get("e14") → 411',
        ['if (request.snapshotId !== current.snapshotId) throw Error("快照已更新")', '失效', '重新采集后再选择'],
        'DOM.resolveNode({backendNodeId: 411})',
      ], '当前映射', [['snapshotId', '7', '8'], ['e14', '314', '411']],
      '编号可能复用。只有新请求带上 v8 且重新核对目标后，才能解析 411，并检查文档、订单号和节点身份。',
      '仅按 e14 查表，旧请求可能操作另一个订单的同名按钮。', 'https://chromedevtools.github.io/devtools-protocol/tot/DOM/#method-resolveNode'),
      step('提交验证', '检查能否点击，再读取订单状态', 'Playwright Test · 示例断言', [
        'const order = page.locator("[data-order=\\"42\\"]")',
        'const btn = order.getByRole("button", {name:"提交订单", exact:true})',
        'await expect(btn).toHaveCount(1)',
        ['await btn.click()', '操作', '等待可见、稳定、启用且无遮挡'],
        ['await expect(order.locator("output")).toHaveText("已提交")', '验证', '读取相同订单的结果'],
      ], '订单 42', [['状态', '待提交', '已提交'], ['结果断言', '待检查', '通过']],
      '禁用时应报告按钮不可用。页内直接调用 HTMLElement.click() 产生的点击事件 isTrusted 为 false。',
      '只等点击方法返回而不验证结果，服务端拒绝提交时也可能被记成成功。', 'https://playwright.dev/docs/actionability'),
    ],
  },
  'why-pty-pgid-and-microvm-for-agents': {
    id: 'eco-10-process', label: '10 · 命令执行', title: '从启动命令到检查进程与文件权限',
    sourceKind: 'example', sourceBadge: 'Unix · Node.js · Python',
    modeNote: '前 3 步读取测试日志。后 2 步改用单独的服务进程和文件访问示例。进程编号、端口和权限结果均为模拟值。',
    slides: [
      step('启动', '创建子进程，持续读取两条输出流', 'Node.js · child_process', [
        'const child = spawn("python3", ["check.py"], {detached:true})',
        'child.once("error", reportStartError)',
        ['child.stdout.on("data", collectOutput)', '读取', '程序的标准输出'],
        ['child.stderr.on("data", collectDiagnostics)', '诊断', '错误和日志也要持续读取'],
        'child.once("close", recordExit)',
      ], '父进程', [['child.pid', 'undefined', '321'], ['已监听的输出流', '0', '2']],
      '程序启动失败时记录错误。启动成功后分别读取输出、诊断信息，并在关闭时保存退出码和信号。',
      '只监听退出事件而不读管道，大量输出可能填满管道，子进程会等待可用空间。', 'https://nodejs.org/api/child_process.html'),
      step('读日志', '用同样的三行比较刷新时机', 'Python · 三种运行条件', [
        'print(line)                    # 管道，本例退出时刷新',
        ['print(line, flush=True)', '刷新', '每次打印后主动刷新'],
        'isatty(STDOUT_FILENO)          // C 接口，判断是否连接终端',
        '32 + 35 + 36 = 103 B',
      ], '写完三行，尚未退出', [['默认管道 · 缓冲', '0 B', '103 B'], ['主动刷新 · 已收', '0 B', '103 B'], ['PTY 按行刷新 · 已收', '0 B', '103 B']],
      '每行包含一个换行符。默认管道示例中父进程暂收 0 字节，正常退出后收到 103 字节。PTY 的表现取决于程序。',
      '如果程序不主动刷新且不采用行缓冲，即使接入 PTY，也可能看不到中间进度。', 'https://docs.python.org/3/library/sys.html#sys.stdout'),
      step('清洗', '保留 PASS 后的换行，再处理回车', '完整记录 · 只处理样式与整行更新', [
        'raw = "running\\r\\x1b[32mPASS\\x1b[0m\\r\\n"',
        ['raw.replace(/\\r\\n/g, "\\n")', '换行', '先保留完整的行结束符'],
        '   .replace(/\\x1b\\[[0-9;]*m/g, "")',
        '   .split("\\n").map(s => s.slice(s.lastIndexOf("\\r") + 1)).join("\\n")',
        'cleanOutput("PASS\\r\\n") === "PASS\\n"',
      ], '清洗结果', [['行内容', 'running\\rPASS', 'PASS'], ['行末', '\\r\\n', '\\n']],
      '先合并回车换行，再移除样式，最后只处理行内残留的回车。它假定每次进度更新覆盖整行。',
      '先按回车删除前文，PASS 后的回车也会参与处理，最终只剩换行。', 'https://nodejs.org/api/util.html#utilstripvtcontrolcharactersstr'),
      step('终止', '通知一个进程或同组进程，再复查端口', 'Unix · 两种信号范围对照', [
        'PID   PPID   PGID   程序', '100     90    100   启动器', '101    100    100   服务 :3000',
        'child.kill("SIGTERM")',
        ['process.kill(-100, "SIGTERM")', '发给组', '确认该组归本次任务所有后使用'],
      ], '假设收到信号即退出', [['只通知 PID 100 · 运行中', '100, 101', '101'], ['通知组 100 · 运行中', '100, 101', '无'], ['同组退出后 :3000', '监听中', '空闲']],
      '两次独立试验。kill(2) 发送信号，wait(2) 等待并回收子进程。父进程还应核对退出事件与端口。',
      '101 若另建进程组，向组 100 发送信号无法通知它。此时端口仍由 101 监听。', 'https://man7.org/linux/man-pages/man2/kill.2.html', 'signal'),
      step('限制访问', '用同一进程读取两个路径', 'open(2) · 文件权限演示', [
        ['open("/work/pay.ts", O_RDONLY) → 3', '允许', '3 是本次返回的文件描述符'],
        ['open("/restricted/pay.ts", O_RDONLY) → -1', '拒绝', '本例策略禁止读取'],
        'errno = EACCES',
      ], '隔离环境', [['允许目录', '未测试', '读取成功'], ['受限目录', '未测试', '拒绝访问']],
      'gVisor 提供用户态应用内核，Kata 在轻量虚拟机里运行容器，Firecracker 管理微虚拟机。挂载和权限需要独立配置。',
      '只启用 PTY 或独立进程组，不会缩小文件读写权限。配置未生效时，第二次读取也可能成功。', 'https://man7.org/linux/man-pages/man2/open.2.html'),
    ],
  },
  'why-webhook-async-ack-and-idempotency': {
    id: 'eco-11-webhook', label: '11 · 事件投递', title: '一次建单请求在哪两处可能被重复执行？',
    sourceKind: 'protocol', sourceBadge: 'Slack · 飞书 · PostgreSQL',
    modeNote: '两个平台的事件分别演示。第 3 步起跟踪 Slack 的 evt99，假设任务已提交，第一次 HTTP 响应丢失。',
    slides: [
      step('接收', '辨认事件来源和聊天位置', 'HTTP POST · 验签解密后使用的字段节选', [
        'Slack · {"api_app_id":"A1","event_id":"evt99","event":{"channel":"C1"}}',
        ['飞书 · {"header":{"app_id":"cli_1","event_id":"evt99"},"event":{"message":{"chat_id":"oc_1"}}}', '取字段', '飞书 v2 的事件编号在 header 内'],
        '{platform:"slack", appId:"A1", eventId:"evt99", chatId:"C1"}',
      ], 'Slack 示例', [['来源', '未识别', 'slack / A1'], ['事件与会话', '未知', 'evt99 / C1']],
      '平台请求格式不同。先按已配置的接收地址选验签规则，通过后再规范化字段。地址验证请求单独回答 challenge。',
      '用 Slack 的顶层 event_id 读取飞书 v2 事件会得到空值，后续无法建立正确的唯一键。', 'https://docs.slack.dev/apis/events-api/', 'http'),
      step('验签', '对收到的原始字节计算签名', 'Node.js · 各平台独立计算', [
        'Slack · X-Slack-Request-Timestamp / X-Slack-Signature',
        ['createHmac("sha256", signingSecret).update("v0:" + ts + ":").update(raw).digest("hex")', 'Slack', '添加 v0= 前缀后比较'],
        '飞书 · X-Lark-Request-Timestamp / X-Lark-Request-Nonce / X-Lark-Signature',
        ['createHash("sha256").update(ts + nonce + encryptKey).update(raw).digest("hex")', '飞书', '按顺序连接后计算摘要'],
      ], '保持签名不变的反例', [['请求内容', '问题 88', '问题 89'], ['verified', 'true', 'false']],
      '接收方使用服务端保存的密钥，核对时间戳、原始请求体和签名。这里仅修改正文的一个字符进行对照。',
      '若先解析再序列化，空格或字段顺序改变也会导致合法请求验签失败。', 'https://docs.slack.dev/authentication/verifying-requests-from-slack/', 'http'),
      step('入队', '用唯一约束控制已提交任务数', 'PostgreSQL · 约束与插入语句', [
        'UNIQUE (platform, app_id, event_id)',
        'INSERT INTO jobs (platform, app_id, event_id, chat_id, payload)',
        'VALUES ($1, $2, $3, $4, $5)',
        ['ON CONFLICT (platform, app_id, event_id) DO NOTHING', '去重', '同一事件只保留一条记录'],
        'RETURNING id',
      ], 'jobs 表', [['slack/A1/evt99', '无', 'queued'], ['任务数', '0', '1']],
      '任务记录本身就是队列项。第一次写入返回编号，事务提交后接收方才可以回复成功。',
      '用先查询再插入代替数据库约束，两个并发请求可能同时看到没有记录，随后各自创建一条。', 'https://www.postgresql.org/docs/current/sql-insert.html', 'persisted'),
      step('重投', '第一次确认丢失，平台再次发送 evt99', 'Slack · 相同事件的两次 HTTP 投递', [
        '首发 → COMMIT → HTTP 200 未送达',
        '重试 #1 → INSERT ... ON CONFLICT DO NOTHING',
        ['rowCount = 0', '重复', '已存在，无新增任务'],
        'HTTP/1.1 200 OK',
      ], '平台与数据库', [['投递次数', '1', '2'], ['本次新增', '1', '0'], ['平台确认', '未收到', '已收到']],
      '最终仍只有一条任务。若之后的确认也丢失，Slack 默认共投递四次。飞书默认最多重试四次，合计五次。',
      '若重复请求直接返回错误，平台还可能继续重投。若提交前就回成功，随后写入失败则任务会丢失。', 'https://docs.slack.dev/apis/events-api/', 'http'),
      step('执行', '后台恢复时复用同一业务操作键', '下游建单服务 · 教学接口', [
        ['createTicket({key:"case:88:create"}) → T17', '首次生效', '下游保存操作键与工单编号'],
        'Worker 在保存 T17 之前退出',
        ['createTicket({key:"case:88:create"}) → T17', '复用', '相同操作返回已有结果'],
      ], '故障前后', [['工具调用', '1', '2'], ['本次新增工单', '1', '0'], ['Worker 保存的结果', '无', 'T17']],
      '事件去重限制任务数。下游还要将业务操作键与执行结果可靠关联，才能在重试时返回同一张工单。',
      '第二次调用若改用新键或下游忽略该键，只有一条队列记录也可能创建两张工单。', 'https://www.postgresql.org/docs/current/ddl-constraints.html', 'persisted'),
    ],
  },
  'why-tpm-ratelimit-ttft-timeout-and-otel-genai': {
    id: 'eco-12-gateway', label: '12 · 用量观测', title: '用量怎样结算，等待时间怎样计算？',
    sourceKind: 'example', sourceBadge: '令牌桶 · OTel GenAI v0.1.0',
    modeNote: '使用模拟时钟。先计算一次请求的余额，再单独跟踪一条中断的文字流和一次成功的三步任务。',
    slides: [
      step('预扣', '为 A 预留 8,000，检查同时到达的 B', '应用侧预算 · 容量 10,000', [
        'estimate = 5000 + 3000',
        ['reserve("A", 8000) → accepted', '预扣', '检查余额和扣减需要一起完成'],
        'reserve("B", 8000) → rejected',
      ], '请求接收', [['余额', '10,000', '2,000'], ['待结算', '[]', '[A]'], ['B', '等待', '额度不足']],
      '输入估算加输出上限是本例的预留策略。两次请求数量相同，用量仍要逐笔检查。',
      '并发读取旧余额再分别扣减，两个请求可能都被接收，合计预留 16,000。', 'https://platform.claude.com/docs/en/api/rate-limits'),
      step('结算', '按实际使用量补扣或退回差额', '本地令牌桶 · 每分钟恢复 10,000', [
        ['settle("A", 6200) → 2000 + 8000 - 6200', '退差额', '已结算的编号不再处理'],
        'settle("A", 6200) → ignored',
        'advance(6) → +1000',
        ['reserve("C", 400) → settle("C", 2600)', '补扣', '结算时还要扣 2,200'],
      ], '按时间顺序', [['A 结算', '2,000', '3,800'], ['6 秒后', '3,800', '4,800'], ['C 预扣后再结算', '4,400', '2,200']],
      '余额按时间恢复且不超过容量。低估可能造成负数，恢复到足够余额后才能继续预留。未知用量保留待核对状态。',
      '不记结算编号就会重复退回 1,800。不按时间补充余额，负数可能永久阻止新请求。', 'https://platform.claude.com/docs/en/api/rate-limits'),
      step('计时', '区分网络事件和首个有效输出', '流式响应 · 相对发送时刻', [
        '0.00 s  发出请求', '0.15 s  收到首字节', '0.20 s  收到响应头',
        '0.30 s  首个事件，只有角色',
        ['2.00 s  收到第一段文字', '有效输出', '本例中也是首个有效块'],
        '6.00 s  心跳', '9.00 s  心跳', '10.00 s  本地取消并结束读取',
      ], '文字流', [['首事件', '未收到', '0.30 s'], ['首块', '未收到', '2.00 s'], ['最后有效输出', '无', '2.00 s']],
      '角色与心跳不算有效输出。如果先返回非空工具参数，标准首块时间可以早于首段文字。一个事件也可能包含多个 Token。',
      '把只有角色的事件算成首段文字，记录会提前 1.7 秒。', otel),
      step('取消', '在第 10 秒取消没有后续文字的请求', 'Fetch · 只含文字的示例', [
        'const ctrl = new AbortController()',
        ['fetch(url, {signal: ctrl.signal})', '传递', '让上游读取感知取消'],
        'deadline = Math.min(90, 2 + 8)',
        ['ctrl.abort()', '超时', '到达截止时间后取消，不自动重发'],
      ], '等待状态', [['当前秒数', '9', '10'], ['signal.aborted', 'false', 'true'], ['读取', '等待中', '取消']],
      '首段文字上限 30 秒，空闲上限 8 秒，总时限 90 秒。每次处理事件前检查旧截止时间，只有有效输出才更新空闲计时。',
      '不传 signal 只会停止本地计时逻辑，网络请求可能继续。把心跳当成文字会延后超时。', 'https://developer.mozilla.org/en-US/docs/Web/API/AbortController/abort', 'signal'),
      step('追踪', '用一个 Trace 核对三个串行操作', 'OTel GenAI v0.1.0 · Development', [
        '0.0–1.6 s  chat demo-model',
        '1.6–2.4 s  工具调用', '2.4–4.8 s  chat demo-model',
        ['kind = CLIENT · name = "chat demo-model"', '远端推理', '以下属性属于第一段模型调用'],
        'gen_ai.operation.name = "chat"', 'gen_ai.provider.name = "example"',
        'gen_ai.request.model = "demo-model"', 'gen_ai.request.stream = true',
        ['gen_ai.response.time_to_first_chunk = 0.45', '首块', '单位为秒'],
      ], '同一条追踪', [['已结束的 Span', '0', '3'], ['串行耗时', '0 s', '4.8 s']],
      '每次远端推理生成一个 CLIENT Span。工具调用单独计时。属性未知时不要填写推测的缓存用量，错误时也要结束 Span。',
      '若只记录总时间，无法判断 4.8 秒中有多少用于工具调用。省略 operation.name 还会缺少必填属性。', otel),
    ],
  },
};

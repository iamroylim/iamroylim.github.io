import type { SeriesGuide, SlideDeck } from '../types';

export const agentEcosystemGuide: SeriesGuide = {
  primer: {
    ariaLabel: '查询错误码时会遇到的四组数据',
    kicker: '输入「ERR_4092 怎么解决？」后，先看这四组数据',
    items: [
      {
        title: '1. 请求与事件',
        desc: '浏览器发送 `POST /chat`。服务端在同一次响应中分批写入事件，如 `data: {"text":"支付"}\\n\\n`。浏览器一次可能只读到半行，也可能读到多条事件。',
      },
      {
        title: '2. 预览与工具参数',
        desc: '收到 `**支付` 时，页面可以先显示加粗文字。收到 `{"code":"ERR_40` 时，程序还得等待完整参数，核对错误码和权限后才能调用查询工具。',
      },
      {
        title: '3. Token 与缓存',
        desc: '分词器把文本转换成一串编号，每个编号代表一个 Token。例如 `cl100k_base` 把 `strawberry` 编为 `[496,675,15717]`。请求开头的编号相同时，模型可能复用已有计算。',
      },
      {
        title: '4. 检索与校验',
        desc: '按错误码搜，`doc-A` 排第一。按语义搜，它排第三。合并排名后还要检查文档访问权。即使模型输出 `{"approved":true}`，授权也要由服务端判定。',
      },
    ],
  },
  macroStrip: {
    ariaLabel: '按一次错误码查询的处理阶段选读章节',
    kicker: '从接收请求到运行工具 · 选择一个阶段阅读',
    note: '按观察位置排列。一次请求中，模型计算、检索与页面更新可以交替发生。',
    nodes: [
      { step: '01', title: '接收事件', tag: 'POST /chat', desc: '把多次读取的字节还原成事件', href: '/posts/why-sse-for-agent-streaming/' },
      { step: '02', title: '更新预览', tag: 'Markdown · JSON', desc: '显示未收完的文字和参数', href: '/posts/why-markdown-and-partial-json-for-streaming-ui/' },
      { step: '03', title: '核对用量', tag: 'Token · KV', desc: '比较两轮输入的共同前缀', href: '/posts/why-bpe-tokenizer-and-prefix-cache/' },
      { step: '04', title: '检索文档', tag: 'RRF', desc: '合并关键词与向量排名', href: '/posts/why-hybrid-search-and-rrf/' },
      { step: '05', title: '运行工具', tag: '子进程', desc: '读取输出并检查退出状态', href: '/posts/why-pty-pgid-and-microvm-for-agents/' },
    ],
  },
  deckAriaLabel: '错误码查询的协议与数据变化',
  diagramFoldSummary: '查看四卷十二篇分别处理哪些输入与输出',
  chapterChipsLabel: '核心机制',
  chapterDeckBadge: '含协议与示例图解',
};

export const agentEcosystemOverview: SlideDeck = {
  id: 'agent-ecosystem-overview',
  label: '系列导览',
  title: 'ERR_4092 怎么解决？从请求到查询结果',
  subtitle: '检查浏览器收到的事件、模型输入、文档排名和工具输出。',
  modeNote: '教学数据。ERR_4092 是示例系统定义的支付幂等冲突，表示同一请求标识对应了不同的支付参数。',
  sourceKind: 'protocol',
  sourceBadge: '协议与数据流示例',
  slides: [
    {
      tab: '接收事件', title: 'POST /chat 返回持续写入的 HTTP 响应', file: 'HTTP 请求与 SSE 响应节选',
      lines: [
        { num: null, text: 'POST /chat HTTP/1.1' },
        { num: null, text: '{"question":"ERR_4092 怎么解决？"}' },
        { num: null, text: 'Content-Type: text/event-stream', highlight: true, tag: '响应头', gloss: '按服务端发送事件（SSE）格式读取' },
        { num: null, text: 'event: delta\\ndata: {"text":"**支付"}\\n\\n' },
      ],
      states: [{ layer: '浏览器', kind: 'http', entries: [
        { key: 'status', from: 'pending', value: '200', changed: true },
        { key: 'text', from: '""', value: '**支付', changed: true },
      ] }],
      explain: '服务器可以先写入部分说明。浏览器把字节解码成文字，遇到空行后才处理这条事件。',
      ifRemoved: '如果读到前半行就解析，可能只得到 `{"te`，此时 JSON 解析会抛错。',
    },
    {
      tab: '更新预览', title: '分别保存回答原文和工具参数', file: '页面状态 · 两类增量',
      lines: [
        { num: null, text: 'raw = "**支付"' },
        { num: null, text: 'preview = raw + "**"', highlight: true, tag: '仅显示', gloss: '临时闭合加粗标记' },
        { num: null, text: `args = '{"code":"ERR_40'` },
        { num: null, text: `args += '92"}'` },
      ],
      states: [{ layer: '页面与参数记录', kind: 'memory', entries: [
        { key: 'preview', from: '""', value: '**支付**', changed: true },
        { key: 'code', from: '待接收', value: 'ERR_4092', changed: true },
      ] }],
      explain: 'Markdown 用标记表示文字格式，JSON 用字段和值表示参数。预览可以临时补字符，工具只读取实际收到且已经校验的完整参数。',
      ifRemoved: '如果把预览中的 ERR_40 提交给工具，查到的可能是另一个错误码。',
    },
    {
      tab: '核对用量', title: '第二次请求复用了多少输入？', file: '模型用量 · 模拟 Responses 字段',
      lines: [
        { num: null, text: '{"input_tokens":11200,' },
        { num: null, text: ' "input_tokens_details":{"cached_tokens":9600}}', highlight: true, tag: '已命中', gloss: '包含在输入总量中' },
        { num: null, text: '11200 - 9600 = 1600' },
      ],
      states: [{ layer: '第二轮用量', kind: 'http', entries: [
        { key: 'cached', from: '未知', value: '9600', changed: true },
        { key: 'uncached', from: '未知', value: '1600', changed: true },
      ] }],
      explain: '模型按 Token 编号处理文字。相同的开头可能复用各层已计算的向量。实际命中量要读取接口返回值。',
      ifRemoved: '把命中量再加到输入总量上，会把这一轮误记为 20,800 个 Token。',
    },
    {
      tab: '检索文档', title: '错误码和语义各给出一份排名', file: '示例文档集 · RRF 排名融合',
      lines: [
        { num: null, text: 'keyword = [A]' },
        { num: null, text: 'vector  = [D, B, A, C]' },
        { num: null, text: 'score(A) = 1/61 + 1/63 ≈ 0.0323', highlight: true, tag: '合并', gloss: '两份排名各贡献一次' },
        { num: null, text: 'score(D) = 1/61 ≈ 0.0164' },
      ],
      states: [{ layer: '公开示例集', kind: 'memory', entries: [
        { key: 'doc-A', from: '向量第 3', value: '合并第 1', changed: true },
        { key: 'selected', from: '[]', value: '[doc-A]', changed: true },
      ] }],
      explain: 'A 包含完整错误码。按名次倒数融合（RRF）时，每路贡献为 `1 / (60 + 名次)`。真实查询须在两路排名前分别限制访问范围。',
      ifRemoved: '只取向量前两名会选出 D 和 B，缺少说明 ERR_4092 的 A。',
    },
    {
      tab: '执行工具', title: '读取允许访问的文档并检查进程结果', file: '工具执行 · 模拟进程记录',
      lines: [
        { num: null, text: 'read_doc({"id":"doc-A"})' },
        { num: null, text: 'argv = ["read-doc", "doc-A"]', highlight: true, tag: '已授权', gloss: '程序固定，文档编号单独传入' },
        { num: null, text: 'stdout = "支付幂等冲突，请核对请求标识与支付参数。"' },
        { num: null, text: 'exitCode = 0' },
      ],
      states: [{ layer: '工具进程', kind: 'memory', entries: [
        { key: 'exitCode', from: 'null', value: '0', changed: true },
        { key: 'result', from: '等待', value: '可返回', changed: true },
      ] }],
      explain: '示例服务核对租户和文档权限，运行只读程序，读完输出并确认成功退出，再把查询结果交给模型组织回答。',
      ifRemoved: '只读取第一行就返回，后续进程报错时仍可能把不完整的输出标成成功。',
    },
  ],
};

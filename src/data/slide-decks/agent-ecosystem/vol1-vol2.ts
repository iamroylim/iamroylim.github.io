import type { ChapterGuideMeta, SlideDeck } from '../types';

export const ecoVol1To2ChapterMeta: Record<string, ChapterGuideMeta> = {
  'why-sse-for-agent-streaming': {
    question: '一次读取只有半个汉字时，浏览器怎样还原完整事件？',
    railTitle: 'SSE 流式传输',
    chips: ['SSE', 'TextDecoder', 'Last-Event-ID', 'AbortSignal'],
  },
  'why-markdown-and-partial-json-for-streaming-ui': {
    question: '哪些内容可以先显示，哪些参数必须等调用结束才能使用？',
    railTitle: '流式渲染与部分 JSON',
    chips: ['Markdown', '节点复用', 'JSON 预览'],
  },
  'why-openai-compatible-cracks-and-responses-api': {
    question: '两个工具的参数交错到达时，怎样把结果交回对应的调用？',
    railTitle: 'Chat vs Responses API',
    chips: ['tool_calls', 'index', 'call_id', 'usage'],
  },
  'why-bpe-tokenizer-and-prefix-cache': {
    question: '怎样核对文本的 Token 编号、共同前缀和实际命中量？',
    railTitle: '分词与前缀缓存',
    chips: ['BPE', 'Token ID', 'KV 缓存'],
  },
  'why-json-schema-and-constrained-decoding': {
    question: '为什么格式正确的审批结果仍可能违反业务规则？',
    railTitle: '结构化输出与校验',
    chips: ['JSON Schema', '受限解码', 'Zod'],
  },
  'why-hybrid-search-and-rrf': {
    question: '两份检索结果怎样合并，按租户过滤后为什么可能少于两条？',
    railTitle: '混合检索与 RRF',
    chips: ['BM25', 'RRF', 'pgvector', 'HNSW'],
  },
};

type Slide = SlideDeck['slides'][number];

function step(
  tab: string, title: string, file: string,
  lines: (string | [text: string, tag: string, gloss: string])[],
  layer: string, changes: [key: string, from: string, value: string][],
  explain: string, ifRemoved: string,
  kind: Slide['states'][number]['kind'] = 'memory',
): Slide {
  return {
    tab, title, file,
    lines: lines.map(line => typeof line === 'string'
      ? { num: null, text: line }
      : { num: null, text: line[0], highlight: true, tag: line[1], gloss: line[2] }),
    states: [{
      layer, kind,
      entries: changes.map(([key, from, value]) => ({ key, from, value, changed: true })),
    }],
    explain, ifRemoved,
  };
}

export const ecoVol1To2Decks: Record<string, SlideDeck> = {
  'why-sse-for-agent-streaming': {
    id: 'eco-01-sse', label: '01 · 流式响应', title: '从 UTF-8 字节到一条 SSE 事件',
    sourceKind: 'protocol', sourceBadge: 'HTTP 与 SSE 报文',
    modeNote: '用「你」做单字测试。报文里的 \\n 表示一个换行符。示例服务按递增编号保存事件。',
    slides: [
      step('发请求', '服务端返回事件流', 'HTTP · 请求和响应节选', [
        'POST /chat HTTP/1.1', 'Accept: text/event-stream', 'HTTP/1.1 200 OK',
        ['Content-Type: text/event-stream', '响应类型', '后续内容按 SSE 格式解析'],
      ], '浏览器', [['status', 'pending', '200'], ['Content-Type', '未知', 'text/event-stream']],
      '这里用 fetch 发送带正文的 POST 请求，自己读取响应。原生 EventSource 适合通过 GET 订阅。',
      '只检查 200 就开始读，可能把登录页当作事件流。原生 EventSource 会拒绝错误的响应类型。', 'http'),
      step('解码', '第一次只读到 E4 BD，第二次读到 A0', 'TextDecoder · UTF-8', [
        'const d = new TextDecoder()',
        ['d.decode(Uint8Array.of(0xe4, 0xbd), {stream:true})', '保留', '当前返回空串'],
        'd.decode(Uint8Array.of(0xa0), {stream:true})', 'd.decode()',
      ], '同一个解码器', [['待解码字节', 'E4 BD', '空'], ['输出', '""', '你']],
      'UTF-8 用三个字节编码「你」。前两个字节不足以生成这个字符，最后一次无参数调用用于结束解码。',
      '分别独立解码两段，浏览器会用替换字符表示不完整的字节序列。'),
      step('分行', '保留上次没读完的 data 行', 'SSE · 分段输入', [
        'event: delta\\nid: 102\\n',
        'data: {"te',
        ['xt":"你"}\\n\\n', '追加', '末尾第二个换行结束事件'],
      ], '行缓冲区', [['buffer', 'data: {"te', 'data: {"text":"你"}\\n\\n'], ['完整事件', '0', '1']],
      '一次读取可以只包含半行。先保留末尾未完成的内容，再识别换行。回车与换行也可能分两次到达。',
      '把第一次读取直接交给 JSON.parse，会在字符串中间遇到输入结束。'),
      step('派发', '空行到达后再取出 text', 'SSE · delta 事件', [
        'event: delta', 'id: 102', 'data: {"text":"你"}', '\\n',
        ['JSON.parse(dataLines.join("\\n")).text', '取值', '多行 data 先按换行符合并'],
      ], '事件处理器', [['eventName', 'delta', '重置'], ['dataLines', '[一行]', '[]'], ['text', '""', '你']],
      '这次事件约定 data 是 JSON。处理后清空本条事件的名称和数据，保留最近的事件编号。',
      '逐行派发会拆散多行数据。缺少最后的空行时，规范不会派发这条未完成事件。'),
      step('恢复与停止', '区分意外断线与主动取消', '重连请求与取消信号', [
        ['Last-Event-ID: 102', '断线重连', '请求补发 102 之后的记录'],
        'fetch(url, {signal: controller.signal})',
        ['controller.abort()', '主动停止', '本次不再尝试重连'],
      ], '订阅记录', [['lastEventId', '101', '102'], ['signal.aborted', 'false', 'true']],
      '这是两个分支。fetch 需要应用自行记录编号、重连和去重。用户主动停止时，服务端还需把取消信号传给上游。',
      '没有保存历史事件就不能按编号补发。仅停止页面更新，上游请求可能继续运行。', 'signal'),
    ],
  },
  'why-markdown-and-partial-json-for-streaming-ui': {
    id: 'eco-02-preview', label: '02 · 页面更新', title: '从未闭合的文本到可提交的参数',
    sourceKind: 'example', sourceBadge: '页面状态示例',
    modeNote: '分别观察加粗标记、三个已分段的内容块、文件路径与金额字段。临时补全只影响显示。',
    slides: [
      step('收文本', '把原文与临时预览分开', 'Markdown · 加粗示例', [
        'raw = "**支付"', ['preview = raw + "**"', '仅预览', '这个例子只有一处加粗标记'],
      ], '页面状态', [['raw', '""', '**支付'], ['preview', '""', '**支付**']],
      '页面可以先把「支付」显示成粗体。下一段仍然追加到未修改的原文。',
      '将补出的星号写回原文，后续再收到真实闭合符就会重复。'),
      step('合并更新', '一次绘制前处理两段输入', 'requestAnimationFrame · 回调节选', [
        'pending = ["支", "付"]', ['raw += pending.join("")', '合并', '按到达顺序连接'],
        'pending.length = 0', 'render(raw)',
      ], '从两个星号开始重放', [['pending', '["支","付"]', '[]'], ['renderCount', '0', '1']],
      '收到第一段时安排一次绘制前回调。等待期间只追加到队列，回调执行时统一更新页面。',
      '每段输入都立即更新，浏览器绘制前可能已经解析了同一段文字好几次。'),
      step('复用节点', '标题与代码保持不变，只更新末段', '三个已分段的内容块', [
        'blocks = [title, code, paragraph]',
        ['if (previous[i] === blocks[i]) continue', '复用', '这个示例的三个块互不依赖'],
        'replaceBlock(i, blocks[i])',
      ], '预览区', [['更新下标', '[0,1,2]', '[2]'], ['复用节点', '0', '2']],
      '下标从 0 开始。确认前两块内容和解析上下文都不变时，保留原来的页面节点。',
      '重建整个预览会重复处理代码。若忽略引用式链接的依赖，复用旧节点也可能显示过期内容。'),
      step('参数预览', '记录字符串状态和待闭合括号', 'JSON · 文件路径', [
        '{"files":[{"path":"a', 'inString = true, escaped = false',
        ["suffix = '\"}]}'", '临时追加', '先补引号，再按相反顺序关闭容器'],
        '{"files":[{"path":"a"}]}',
      ], '预览解析器', [['stack', '[]', '["}","]","}"]'], ['path', '未知', 'a（待确认）']],
      '遇到左括号就记下对应的右括号。字符串内部的括号不参与配对，反斜杠可能改变下一个引号的含义。',
      '忽略转义状态，会把字符串中的转义引号误判为字符串结束。'),
      step('最终校验', '等调用结束后再验证金额', '工具参数 · 独立示例', [
        '{"price":10', '00}', ['validate(JSON.parse(raw))', '校验原文', '调用完成后再检查金额和权限'],
      ], '已授权的示例调用', [['price', '10', '1000'], ['complete', 'false', 'true'], ['canSubmit', 'false', 'true']],
      '预览时看到的 10 后面还有两个零。只有正常结束、原文合法、金额符合业务规则且已获授权时才允许提交。',
      '直接使用临时补全的对象会把 1000 误当成 10。'),
    ],
  },
  'why-openai-compatible-cracks-and-responses-api': {
    id: 'eco-03-tools', label: '03 · 模型接口', title: '把交错的参数还原成两次工具调用',
    sourceKind: 'protocol', sourceBadge: '模型接口报文节选',
    modeNote: 'Chat 示例只有一个候选回答，工具下标从 0 开始。最后一步换用 Responses，单独对照标识字段。',
    slides: [
      step('声明工具', '把可用函数和参数约束交给模型', 'Chat Completions · 请求字段', [
        'messages: [{role:"user",content:"读取 a.ts 和 b.ts"}]',
        ['tools: [{type:"function",function:{name:"read_file",', '声明', '函数名由应用提供'],
        '  parameters:{type:"object",properties:{path:{type:"string"}},',
        '  required:["path"],additionalProperties:false}}}]',
      ], '请求', [['tools', '[]', '[read_file]'], ['required', '未指定', '["path"]']],
      '工具定义说明可以请求读取文件。程序仍需独立限制可读路径。',
      '缺少定义，模型无法从这次请求得知函数名和参数要求。', 'http'),
      step('登记调用', '记录工具下标、名称和上游 ID', 'choices[0].delta.tool_calls[0]', [
        ['{"index":0,"id":"call_A","type":"function",', '登记', '本轮用 0 归并，回传用 call_A'],
        ' "function":{"name":"read_file","arguments":""}}',
      ], '本轮调用记录', [['slots[0].id', '未登记', 'call_A'], ['slots[0].rawArgs', '未创建', '""']],
      '第一段可以只有名称和空参数。后续增量可能省略 ID，因此必须保留第一段的值。',
      '临时生成的本地编号无法代替上游 ID，下一轮提交结果时可能无法关联。'),
      step('并行拼接', '先收到 B 的参数，再收到 A 的结尾', 'Chat · 解开外层 JSON 后的参数片段', [
        '0  {"path":"a', '1  {"path":"b.ts"}',
        ['0  .ts"}', '按下标追加', '仍然属于 0，即使最近登记的是 1'],
      ], '两条独立记录', [['slots[0]', '{"path":"a', '{"path":"a.ts"}'], ['slots[1]', '""', '{"path":"b.ts"}']],
      '每条调用保留自己的参数字符串。缺少下标且无法唯一确定归属时，停止处理这轮调用。',
      '按最近一次登记的调用追加，会把 a.ts 的结尾写进 b.ts 的记录。'),
      step('完成与用量', '区分工具结束和用量统计', 'Chat · 两条独立的数据帧', [
        ['{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}', '结束', '检查 ID、名称和完整参数'],
        '{"choices":[],"usage":{"prompt_tokens":812,"completion_tokens":44,"total_tokens":856}}',
      ], '调用与用量', [['finish_reason', 'null', 'tool_calls'], ['ready', 'false', 'true'], ['usage', '未知', '812 / 44']],
      '只有正常结束且校验通过，才生成待执行记录。最后一帧可能只有用量，缺失时保留未知。',
      '遇到 length 仍执行可能使用截断参数。直接读取空数组的第一项会抛错。', 'http'),
      step('对照接口', 'Responses 用 item_id 收集参数，用 call_id 返回结果', 'Responses · 事件和下一次输入节选', [
        'item: {type:"function_call",id:"fc_1",call_id:"call_A"}',
        'response.function_call_arguments.delta  item_id="fc_1"',
        'response.function_call_arguments.done   item_id="fc_1"',
        ['{type:"function_call_output",call_id:"call_A",output:"ok"}', '回传', '保留调用标识'],
      ], 'Responses 调用记录', [['fc_1.arguments', '""', '{"path":"a.ts"}'], ['output.call_id', '未设置', 'call_A']],
      '把输出项和调用标识一起保存。确认响应成功完成、工具获准并执行后，将结果关联到原始调用。',
      '把 fc_1 写到 call_id 会关联错字段。', 'http'),
    ],
  },
  'why-bpe-tokenizer-and-prefix-cache': {
    id: 'eco-04-cache', label: '04 · 文本编码', title: '分词结果怎样影响模型输入与缓存？',
    sourceKind: 'example', sourceBadge: '词表数据与模拟用量',
    modeNote: '第一步使用教学词表，第二步对照真实编码。后面用短序列说明匹配，再核算一轮模拟用量。',
    slides: [
      step('合并符号', '按词表中学到的优先级合并相邻符号', 'BPE · 教学规则', [
        '["a", "b", "a", "b"]', ['a + b → ab', '先合并', '两个不重叠的位置都能使用这条规则'],
        'ab + ab → abab',
      ], '符号序列', [['第 1 轮', 'a b a b', 'ab ab'], ['第 2 轮', 'ab ab', 'abab']],
      '字节对编码（BPE）训练时学习合并顺序，编码时使用已有规则。这里假设词表只有这两条规则。',
      '如果先合并中间的 b 和 a，会得到这份词表没有定义的符号。'),
      step('核对编号', '同一个 strawberry 有两种切分', 'tiktoken · 不含前导空格', [
        'cl100k_base  str | aw | berry', ['[496, 675, 15717]', '解码', '三个编号一起还原 strawberry'],
        'o200k_base   st | raw | berry', '[302, 1618, 19772]',
      ], 'cl100k_base 解码', [['编号', '[496,675]', '[496,675,15717]'], ['文字', 'straw', 'strawberry']],
      '每个 Token 是词表中的一个编码单元。这里两种编码长度都为 3，但切分位置和编号不同。',
      '漏掉最后一个编号 15717，解码结果只剩 straw。'),
      step('比较前缀', '从第一个编号开始逐个比较', '两次数值输入 · 教学序列', [
        'A = [1, 2, 3, 4]', 'B = [1, 2, 3, 5]',
        ['A[3] !== B[3]', '停止', '第四个位置第一次不同'],
      ], '共同前缀', [['length', '0', '3'], ['prefix', '[]', '[1,2,3]']],
      '各层注意力计算产生的 Key 和 Value 向量可以缓存。共同前缀给出可能复用的范围。',
      '只检查整段是否完全一致，会忽略前三个位置的相同输入。'),
      step('移动时间', '比较时间字段放在两端时的差别', '教学序列 · 4 和 5 代表两次时间', [
        'A = [4,1,2,3]   B = [5,1,2,3]',
        ['A = [1,2,3,4]   B = [1,2,3,5]', '移至末尾', '只在不改变指令含义时调整'],
      ], '两次请求', [['首个差异位置', '1', '4'], ['共同长度', '0', '3']],
      '示例中时间占一个编号。真实请求还包含消息角色与模板，需比较实际编码后的顺序。',
      '改动开头的编号，后续即使出现相同文字也不能按原前缀复用。'),
      step('计算用量', '核算缩进 JSON 模式的第二轮', '模拟用量 · 命中单价取普通输入的 0.1 倍', [
        'input = 8000 + 2 × 1600 = 11200', 'cached = 9600',
        ['uncached = 11200 - 9600 = 1600', '分开算', '命中部分已包含在总输入中'],
        'cost = 1600 + 9600 × 0.1 = 2560',
      ], '第二轮', [['未命中', '未知', '1600'], ['等效费用', '11200（全价）', '2560']],
      '演示假定上一轮的输入全部可复用。实际服务可能有最小长度、保留期限和其他条件，需读取用量记录。',
      '把共同前缀直接当作命中量会低估可能的费用。', 'http'),
    ],
  },
  'why-json-schema-and-constrained-decoding': {
    id: 'eco-05-schema', label: '05 · 结构化输出', title: '从 JSON 语法到审批业务规则',
    sourceKind: 'example', sourceBadge: '候选过滤与校验示例',
    modeNote: '先只检查 approved，再增加拒绝原因。候选权重为教学设定，未调用模型。',
    slides: [
      step('解析文本', '合法的 JSON 也能包含错误类型', 'JSON.parse · 单字段测试', [
        'raw = \'{"approved":"yes"}\'', 'value = JSON.parse(raw)',
        ['typeof value.approved', '类型', '结果为 string'],
      ], '解析结果', [['语法', '未检查', '合法'], ['approved 类型', '未知', 'string']],
      'JSON 是表示对象、数组和基本值的文本格式。带引号的 yes 是字符串。',
      '只检查语法会接受这个字符串，甚至可能把非空字符串 "false" 当成真值。'),
      step('约束字段', '要求 approved 存在且为布尔值', 'JSON Schema · 单字段版本', [
        '{"type":"object","properties":{"approved":{"type":"boolean"}},',
        [' "required":["approved"],"additionalProperties":false}', '约束', '必须有此字段，不能增加其他键'],
      ], '结构校验', [['{"approved":"yes"}', '语法通过', '类型错误'], ['{}', '语法通过', '缺少字段']],
      'JSON Schema 是描述数据结构的规则。properties 约束已出现的字段，required 决定哪些字段必须出现。',
      '删掉 required，普通 JSON Schema 校验器会接受空对象。'),
      step('过滤候选', '保留能继续组成布尔值的候选', '简化候选集 · 已生成 {"approved":', [
        'true   false   "yes"', '0.30   0.20    0.50',
        ['0.30   0.20    0', '屏蔽', '保留的概率质量是 0.50'],
        '0.60   0.40    0',
      ], '重新归一化', [['P("yes")', '0.50', '0'], ['P(true)', '0.30', '0.60']],
      '这里把每个完整值当作一个候选。移除不合法的字符串后，分别除以剩余概率之和。实际解码按词表单元进行。',
      '如果不限制候选，就可能选中字符串。如果不重新归一化，剩余概率之和只有 0.50。'),
      step('确认完成', '区分正常输出、拒绝与截断', 'Responses · 应用检查顺序', [
        ['if (status !== "completed") return', '先检查', '单独处理未完成或失败'],
        'if (hasRefusal) return', 'try { value = JSON.parse(raw) } catch { return }',
      ], '示例响应', [['status', 'in_progress', 'completed'], ['允许解析', '否', '是（无拒绝）']],
      '处理结束状态，确认有目标文本且没有拒绝，再捕获解析错误。成功后才进入结构和业务校验。',
      '若在解析前没有判断结束原因，输入可能停在字段中间。后续结构校验捕获不到先发生的解析异常。', 'http'),
      step('检查业务', '批准时拒绝原因必须为空', '扩展结构 · 两个必填字段', [
        '{"approved":true,"rejectReason":"不同意"}',
        ['approved ? reason === null : hasText(reason)', '跨字段', '拒绝时则需要非空文字'],
        '{"approved":true,"rejectReason":null}',
      ], '相同字段类型约束', [['rejectReason', '"不同意"', 'null'], ['业务校验', '失败', '通过']],
      '扩展版允许拒绝原因为字符串或 null。再结合 approved 的实际值判断两者是否一致。',
      '只按字段类型检查，会接受「已批准」同时附带拒绝原因的数据。'),
    ],
  },
  'why-hybrid-search-and-rrf': {
    id: 'eco-06-rrf', label: '06 · 文档检索', title: 'ERR_4092 在两份排名中分别排第几？',
    sourceKind: 'example', sourceBadge: '检索排名与 SQL 示例',
    modeNote: '前三步使用公开教学文档和预设排名。第四步更换查询并限制租户。最后一步对照单独的 70 行数据库测试。',
    slides: [
      step('提取查询', '从用户问题中提取错误码', '公开示例集 · 编号、租户和标题', [
        'A  42  ERR_4092 支付幂等冲突', 'B  42  防止重复扣款',
        'C  99  按钮防抖', 'D  99  HTTP 409 说明',
        ['code = "ERR_4092"', '提取', '保留完整错误码用于关键词查询'],
      ], '查询条件', [['code', '未设置', 'ERR_4092']],
      '先确认系统怎样把文本分成词。可单独提取结构稳定的错误码，同时保留原问题用于语义检索。',
      '若用整句要求每个词都匹配，只有错误码的标题可能被排除。'),
      step('生成排名', '逐份查看关键词与向量结果', '两份预设排名', [
        'keyword = [A]', ['vector = [D,B,A,C]', '检查位置', 'A 在第三位'],
      ], '文档 A', [['关键词名次', '未知', '1'], ['向量名次', '未知', '3']],
      '关键词按文本匹配打分。向量用一组数字表示文本，再用距离比较相关程度。两种排序可能不同。',
      '如果只保留向量前两名，A 在合并前就会退出向量排名。'),
      step('合并名次', '按 RRF 累加每个来源的贡献', '名次从 1 开始 · k = 60', [
        ['A = 1/61 + 1/63 ≈ 0.0323', '两路出现', '关键词第 1，向量第 3'],
        'D = 0 + 1/61 ≈ 0.0164', 'B = 0 + 1/62 ≈ 0.0161', 'C = 0 + 1/64 ≈ 0.0156',
      ], '融合结果', [['A', '向量第 3', '合并第 1'], ['顺序', 'D B A C', 'A D B C']],
      'RRF 对每一路取 1/(60 + 名次)，缺席贡献为 0。按总分降序，同分按文档编号升序。',
      '只取两份列表的交集会丢掉 D、B、C。'),
      step('限制租户', '在另一组候选上检查租户条件', 'pgvector · 演示关闭迭代扫描', [
        'SELECT id FROM docs', ['WHERE tenant_id=42', '访问范围', '候选 D、C 都属于 99'],
        'ORDER BY embedding <=> $1 LIMIT 2',
      ], '模拟索引候选', [['候选', '[D99,C99]', '[]'], ['数量', '2', '0']],
      '这里假定近似索引先返回这两个候选，应用查询条件后没有文档符合。LIMIT 2 只规定最多两条。',
      '删除租户条件会把其他租户的资料交给请求方。'),
      step('继续扫描', '确认版本与查询计划后再对照配置', 'pgvector 1.0.0 · 同一事务内的设置', [
        'BEGIN;', ["SET LOCAL hnsw.iterative_scan = 'strict_order';", '继续搜索', '只影响本事务后续查询'],
        'SELECT id FROM sample_docs WHERE tenant_id=42',
        "ORDER BY embedding <=> '[1,0]' LIMIT 2;", 'COMMIT;',
      ], '70 行测试 · HNSW 索引扫描', [['模式', 'off', 'strict_order'], ['返回编号', '[]', '[64,65]']],
      '1.0.0 默认启用 HNSW 迭代扫描。测试中显式关闭后再恢复，继续扫描仍受数量和内存限制。',
      '忽略计划可能把顺序扫描的结果归因于 HNSW。四行小表就可能选择顺序扫描。'),
    ],
  },
};

---
title: 11｜飞书或 Slack 重复投递同一事件，怎样只创建一张工单？
description: 核对两种平台的请求签名与重试间隔，用数据库唯一键和下游操作键分别处理响应丢失与后台进程退出。
pubDate: 2026-12-30T12:35:00+08:00
category: 工程
tags: [Agent 生态, Webhook, 幂等, IM 机器人, WebSocket]
coverTheme: webhook-im
series: agent-ecosystem
seriesOrder: 11
seriesStage: '卷四 · 命令执行、平台事件与用量观测'
---

```http title="Slack → 机器人服务 · 仅摘录与路由有关的字段"
POST /events/slack HTTP/1.1
Content-Type: application/json

{"type":"event_callback","api_app_id":"A1","event_id":"evt99","event":{"type":"message","channel":"C1","text":"为问题 88 建工单"}}
```

```json title="飞书 v2 事件 · 解密后的字段节选"
{"schema":"2.0","header":{"app_id":"cli_1","event_id":"evt99","event_type":"im.message.receive_v1"},"event":{"message":{"chat_id":"oc_1","content":"{\"text\":\"为问题 88 建工单\"}"}}}
```

这里分别模拟两个平台。平台在事件发生时向预先登记的地址发送 HTTP 请求，这种回调叫 Webhook。接收方返回成功响应，表示已接收请求，这个确认动作常写作 ACK。

假设数据库已经提交任务，返回的 HTTP 200 却在途中丢失。平台只知道没有收到确认，会再次投递。另一个可能的故障发生在后台执行任务的进程（Worker）里。它已经创建了工单，却没来得及记下工单编号就退出了。

**第一次故障可能重复入队，第二次故障可能重复创建工单。** 先把四个计数分开看。

<div class="demo-mount" data-demo="webhook-ack"></div>

保留默认选项，播放 Slack 的四次投递。一次入队，工具被调用两次，最终只创建一张工单。关闭「下游操作键」再播一遍，观察入队数不变时生效次数怎样变化。取消「每次确认都丢失」，可以单独观察 Worker 重试。

## 一、不同平台怎样重投

| 来源 | HTTP 确认要求 | 未成功时的默认行为 |
| :--- | :--- | :--- |
| [Slack Events API](https://docs.slack.dev/apis/events-api/) | 3 秒内返回 2xx | 失败后近乎立即重试，随后约 1 分钟、5 分钟再试，首发加 3 次重试共 4 次 |
| [飞书事件订阅](https://open.feishu.cn/document/server-docs/approval-v4/event/function-introduction) | 3 秒内返回 200 | 重试间隔为 15 秒、5 分钟、1 小时、6 小时，首发加 4 次重试共 5 次 |
| [GitHub Webhook](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) | 10 秒内成功响应 | 超时记为失败，默认不会自动重投 |

这些间隔用于描述重试安排，不能据此精确预测到达时刻。Slack 还提供 [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/)，由应用主动建立 WebSocket 双向连接。收到事件后仍要使用 `envelope_id` 确认这一份投递。

## 二、先验证原始请求，再取事件编号

签名让接收方用双方约定的密钥检查请求来源和内容。先保存请求体原始字节。若先解析 JSON 再重新序列化，空格和字段顺序都可能改变。下面使用 Node.js 内置的摘要与签名函数，`headers` 是标准 `Headers`，`raw` 是原始 `Buffer`。密钥来自服务端针对该入口配置的应用。

```js title="两套独立的验签规则 · 飞书示例已配置 Encrypt Key"
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

function fresh(ts) {
  return /^\d{10}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) <= 300
}

function same(expected, supplied) {
  const a = Buffer.from(expected)
  const b = Buffer.from(supplied ?? '')
  return a.length === b.length && timingSafeEqual(a, b)
}

function verifySlack(headers, raw, signingSecret) {
  const ts = headers.get('X-Slack-Request-Timestamp')
  if (!signingSecret || !fresh(ts)) return false
  const hex = createHmac('sha256', signingSecret)
    .update('v0:' + ts + ':').update(raw).digest('hex')
  return same('v0=' + hex, headers.get('X-Slack-Signature'))
}

function verifyFeishu(headers, raw, encryptKey) {
  const ts = headers.get('X-Lark-Request-Timestamp')
  const nonce = headers.get('X-Lark-Request-Nonce')
  if (!encryptKey || !nonce || !fresh(ts)) return false
  const hex = createHash('sha256')
    .update(ts + nonce + encryptKey, 'utf8').update(raw).digest('hex')
  return same(hex, headers.get('X-Lark-Signature'))
}
```

[Slack 的签名规则](https://docs.slack.dev/authentication/verifying-requests-from-slack/)使用带密钥的消息认证码 HMAC-SHA256。[飞书的签名规则](https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/encrypt-key-encryption-configuration-case)将时间戳、随机字符串 `nonce`、Encrypt Key 和原始请求体依次拼接，计算 SHA-256 摘要。飞书启用加密时，先验签，再按官方流程解密。

`fresh` 仅接受十位秒级时间戳，拒绝非数字输入。这里对两者采用五分钟时差窗口，其中飞书的窗口是本例应用策略。部署时要核对重投请求使用的时间戳及本机时钟。窗口内仍可能有重复事件。

平台验证回调地址时会发送 `url_verification` 挑战。按对应平台的验证流程核实后返回 `challenge`，不要创建任务。普通业务事件还需检查应用身份、事件类型和操作者权限，再将字段整理成同一结构。

| 字段 | Slack | 飞书 v2（收消息事件） |
| :--- | :--- | :--- |
| `platform` | `slack` | `feishu` |
| `appId` | `api_app_id` | `header.app_id` |
| `dedupeKey` | `event_id` | `event.message.message_id`（按[飞书收消息规范](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive.md)按消息 ID 去重，`header.event_id` 单独保留追踪投递） |
| `eventId` | `event_id` | `header.event_id` |
| `chatId` | `event.channel` | `event.message.chat_id` |

## 三、一次数据库提交同时完成事件去重与入队

让一条记录本身就是待执行任务。下面的 PostgreSQL 表把平台、应用和业务去重键 `dedupe_key`（Slack 取 `event_id`，飞书收消息取 `event.message.message_id`）组合成唯一键，另存 `event_id` 用于排障；即使飞书对同一条消息下发不同 `event_id`，数据库也会拦截重复入队。实际部署还要保留足够的去重历史。

```sql title="建表一次 · 接收请求时执行参数化 INSERT"
CREATE TABLE jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  platform text NOT NULL,
  app_id text NOT NULL,
  dedupe_key text NOT NULL,
  event_id text NOT NULL,
  chat_id text NOT NULL,
  payload jsonb NOT NULL,
  state text NOT NULL DEFAULT 'queued',
  UNIQUE (platform, app_id, dedupe_key)
);

INSERT INTO jobs (platform, app_id, dedupe_key, event_id, chat_id, payload)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (platform, app_id, dedupe_key) DO NOTHING
RETURNING id;
```

第一次写入返回一个编号。相同事件再次送达时，`rowCount` 为 0，不会新增记录。两条路径都在确认数据库成功提交后返回 200。若提交失败，就不能向平台报告已接收。若另有外部消息队列，可以在同一事务中保存待发送记录，由后台程序可靠转发。

![Slack 和飞书的重试间隔，以及事件唯一键、操作键各自控制的计数](/images/ecosystem/11-webhook-3s-retry-storm.svg)

## 四、工具已经成功，Worker 却没保存结果

幂等是指重复提交同一操作，最终业务效果与成功提交一次相同。本例约定问题 88 只需一张工单。Worker 每次调用都带上相同的业务操作键 `case:88:create`。实际系统还应限定租户和业务版本，避免把两次独立操作合并。

下游创建工单时要把该键和创建结果一起可靠保存。第一次请求成功、第二次请求携带同一键时，下游返回已有编号。若下游不支持幂等，就需要通过外部业务编号查询或人工核对结果，不能只凭本地超时再次写入。

最后更新聊天消息。针对同一条消息合并待发送的进度，依次等待前一次更新结束。收到最终结果后停止接收旧进度，等待在途更新完成，再写最终内容。这样可以避免旧进度晚于最终结果到达。[飞书更新已发送卡片](https://open.feishu.cn/document/server-docs/im-v1/message-card/patch)使用 PATCH，单条消息每秒最多更新 5 次。[Slack `chat.update`](https://docs.slack.dev/reference/methods/chat.update/) 使用 POST，按其接口限流规则处理。

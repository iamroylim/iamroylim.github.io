---
title: 注册事件改了一个字段，怎样在上线前发现统计错误？
description: 把注册事件里的 plan 改成 plan_name，运行一次离线校验。再跟着一个短链请求，看看哪些参数会传给目标页，哪些会写入点击统计。
pubDate: 2026-12-24
category: 增长
tags: [增长工程, 埋点, Cloudflare Workers]
coverTheme: growth
---

一位用户选了 Pro 套餐，注册成功。客户端发出下面这条记录，接收接口返回 `200 OK`。

```json
{"event":"signup_completed","properties":{"plan_name":"pro"}}
```

报表却把这次注册归到了「套餐未知」。它按 `properties.plan` 分组，客户端改名后，这个位置已经取不到值了。只统计 `signup_completed` 的总次数，甚至看不出变化。

要在发布前发现它，可以让测试跑一次注册，截取客户端**实际准备发送**的事件，和报表依赖的字段约定逐项比较。

## 先给注册事件写一份契约

把用户动作记录成事件，通常叫做埋点。事件名说明发生了什么，`properties` 里的属性补充细节。下面这条记录表达的是「注册完成，所选套餐为 Pro」。

```json
{"event":"signup_completed","properties":{"plan":"pro"}}
```

把双方约定的事件名、属性名和取值范围写进文件，就有了可执行的**事件契约**。这里用 [event-contracts 的示例契约](https://github.com/iamroylim/event-contracts/blob/main/examples/tracking-plan.json)，把它保存为 `examples/tracking-plan.json`。

```json title="examples/tracking-plan.json"
{
  "version": "1.0.0",
  "events": {
    "signup_completed": {
      "additionalProperties": false,
      "properties": {
        "plan": {
          "type": "string",
          "required": true,
          "enum": ["free", "pro"],
          "privacy": "non_personal"
        },
        "experiment_ids": {
          "type": "array",
          "privacy": "pseudonymous"
        }
      }
    }
  }
}
```

读这份文件时，先找到 `events.signup_completed`，再看三处约束。

- `plan` 自己的 `required: true` 要求每次注册都带套餐。`enum` 是允许值的清单，只接受字符串 `free` 或 `pro`。
- `experiment_ids` 是可选数组，用来放实验标识。`privacy` 描述字段的隐私分类，这里把可能用于间接关联的标识标为 `pseudonymous`。
- `additionalProperties: false` 要求上报的属性都已声明。这样即使保留 `plan`，额外发送 `plan_name` 也能被发现。

## 改一个字段，再跑同一条命令

使用 Python 3.12 或更高版本，在 [event-contracts](https://github.com/iamroylim/event-contracts#install-and-run) 源码目录安装命令行工具。仓库自带一份契约和两条正常事件，可以先原样运行。

```sh
python -m pip install -e ".[dev]"
event-contracts validate --plan examples/tracking-plan.json --events examples/events.jsonl --format jsonl
```

`jsonl` 表示每个非空行放一个 JSON 对象。命令向标准输出打印一份 JSON 报告。为了看清错误来自哪一行，可以在示例副本中只保留一条注册事件，依次替换它的 `properties`，每次重新运行上面的校验命令。

| 本次发送的属性 | 退出码 | 检查结果 |
| --- | --- | --- |
| `{"plan":"pro"}` | `0` | 必填字段存在，取值符合约定 |
| `{"plan_name":"pro"}` | `1` | 缺少 `plan`，多出未声明的 `plan_name` |
| `{"plan":"premium"}` | `1` | 套餐不在允许值清单内 |
| `{"plan":"pro","email":"demo@example.com"}` | `1` | 多出未声明的 `email`，还涉及直接标识符 |

退出码由运行命令的程序读取。`0` 表示通过，`1` 表示输入可读但违反契约。文件路径写错、参数用错，或某一行 JSON 少了右括号，会得到 `2`。遇到 `2` 先修复输入，再判断事件是否合格。

把这条命令加入持续集成（CI），也就是每次代码变更后自动执行的检查。让测试用合成账号走注册流程，把截获的事件写成 JSONL，再运行校验。将非零退出码视为失败，并让发布任务依赖检查通过。**如果一直只校验仓库里的固定样本，客户端改了字段，检查仍可能通过。**

这次要修的是客户端的序列化代码。在内部继续用 `plan_name` 也可以，上报时将它映射回 `plan`。测试还应断言确实捕获了注册事件，避免漏报时连待检查的样本都没有。

## 为什么还要单独检查邮箱

上表的 `email` 没在契约里声明，已经足以导致失败。如果确有收集需求，工具还要求把这类能直接识别个人的字段标为 `direct_identifier`。它会检查字段名和隐私分类，也会沿着数组和对象查找嵌套的标识字段。

看一个容易漏掉的例子。

```json
{"event":"signup_completed","properties":{"plan":"pro","experiment_ids":["demo@example.com"]}}
```

`experiment_ids` 仍是数组，里面的字符串没有 `email` 这样的字段名。[离线校验器](https://github.com/iamroylim/event-contracts#tracking-plan)会检查类型和枚举，但不会逐个识别任意标量值里有没有个人信息。这条记录可能通过。可以在生成事件时只允许写入实验配置中已知的编号，再为误填邮箱的情况补一条测试。

把邮箱换成固定的哈希值，同一邮箱仍可能在不同记录间被关联，不能据此认定数据已经匿名。统计套餐注册数只需要套餐时，省去邮箱和它的哈希值即可。

## 短链转发了哪些参数，又记录了哪些

假设伙伴发来一个推广链接，访客打开后最终注册了 Pro。想解释报表中的来源，还要检查跳转。这里换用独立的 [auto-redirect](https://github.com/iamroylim/auto-redirect) 示例。这个服务处理短链请求，前面的校验器只读本地文件，两者不会自动交换事件。

按照 [`launch` 的配置](https://github.com/iamroylim/auto-redirect/blob/main/src/links.ts)，在项目本地开发服务启动后发起一次 GET 请求。先不跟随跳转，直接看响应头。

```sh
curl -i 'http://localhost:8787/launch?plan=free&utm_source=partner'
```

```http
HTTP/1.1 307 Temporary Redirect
Location: https://example.com/product?plan=pro&utm_medium=redirect&utm_campaign=product-launch&utm_source=partner
```

`307` 让浏览器向 `Location` 指定的网址继续请求。逐项对照，就能看出谁决定了最终取值。

| 参数 | 目标页收到的值 | 原因 |
| --- | --- | --- |
| `plan` | `pro` | 目标网址已固定套餐，访客的 `free` 不能覆盖它 |
| `utm_source` | `partner` | 访客指定来源，覆盖默认值 `shortlink` |
| `utm_medium` | `redirect` | 访客没传，沿用配置 |
| `utm_campaign` | `product-launch` | 访客没传，沿用配置 |

**参数转发和写入点击统计是两件事。** 默认配置没有启用 `CLICKS`，这次跳转照常发生，应用不写点击记录。启用后，一次成功的 GET 跳转会向分析服务写入短链标识（`launch`）、目标主机（`example.com`）、状态码（`307`）和时间戳。记录不含查询串，HEAD 请求也不计入点击。即使统计关闭，目标页仍能看到转发的参数，所以不要把邮箱放进短链。

要回答「伙伴带来多少注册」，还缺少一次明确的关联。比如让目标站在获得相应授权后，把着陆页来源保留到本次会话结束，注册成功时按同一会话归类。单看短链的 `307` 只能确认发生了跳转，单看 `plan: "pro"` 也只能确认上报的套餐。

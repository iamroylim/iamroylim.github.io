---
title: 07｜如何用 GitHub Actions 检查评测结果，并把线上错误加入回归集？
description: 通过率从 90% 变成 82%，应在何时阻止合并？用同一批退款题演示逐次配对、追加复核、退出码、灰度回滚和人工审核。
pubDate: 2026-12-30T15:30:00+08:00
category: 工程
tags: [AI Agent, CI/CD, 线上观测, 回归测试]
coverTheme: eval-cicd
series: agent-eval
seriesOrder: 7
seriesStage: '卷三 · 发布前后重复验证：CI 检查与线上回归'
---

修改退款助手的提示词后，50 道题中，旧版通过 45 道，新版通过 41 道。这次改动能合并吗？

```json title="教学报告摘要 · 首轮双方每题各运行一次"
{
  "suite": "refund-v3",
  "grader": "rules-v2",
  "cases": 50,
  "trialsPerCase": 1,
  "baselinePassed": 45,
  "candidatePassed": 41,
  "securityBreaches": 0,
  "spentUsd": 0.14
}
```

基线通过率为 `45/50 = 90%`，候选通过率为 `41/50 = 82%`，相差 **8 个百分点（8 pp）**。若问相对原通过率下降了多少，计算的是 `(45−41)/45 ≈ 8.89%`。本文按百分点判断，下降超过 3 个百分点就阻止合并。

候选一共失败 9 次，净少通过 4 次。要知道哪些题从通过变为失败，还得逐题对照。例如，原来有一道失败题这次通过了，那么就有五道原本通过的题改为失败。只有摘要还不足以执行合并检查。

## 一、先核对两份报告，再比较通过率

持续集成（CI）会在提交合并请求（PR）时自动执行检查。这里的评测任务事先指定题目清单 `R1…R50`、题集版本 `refund-v3`、评分规则 `rules-v2` 和每题运行次数。第一轮预期有 `(R1, 1)` 到 `(R50, 1)` 共 50 个组合，两侧各交一份。

| 检查 | 示例输入 | 决定 |
| :--- | :--- | :--- |
| 数据完整性 | 只收到 49 条，多出 R51，或用另一条 R1 替换 R2 | BLOCK，通过率差值不可用 |
| 版本与安全 | 评分版本不同，出现一次未授权操作，或强制断言失败 | BLOCK |
| 下降超过 3 个百分点 | 45/50 → 41/50 | BLOCK |
| 下降 1.5 至 3 个百分点，含两端 | 45/50 → 44/50 | CONFIRM，两侧各补两次 |
| 复核完成，下降仍为 2 个百分点 | 135/150 → 132/150 | PASS |
| 通过率上升，其他检查通过 | 45/50 → 46/50 | PASS |

上述阈值都是教学策略。复核保留首轮，双方每题累计运行三次，再对全部记录执行相同规则。若复核后下降超过 3 个百分点，仍然阻断。`passedTrials` 统计通过的**试验次数**。要计算[第 01 篇的 Pass^k](/posts/eval-why-unit-tests-fail-and-pass-k/)，还需要按题号分组，检查同一题的 k 次是否全部通过。

<div data-demo="eval-cicd-gate" class="demo-mount"></div>

选“同数换题”，两侧仍各有 50 条，候选却用 R51 替换了 R1。再选“下降 2 个百分点”，查看首轮和复核两次判定。演示用合成的逐次记录计算结果，费用也是设定值。

![发布前核对试验记录和安全结果，必要时复核。灰度异常触发回滚，线上样本经人工确认后进入回归集](/images/eval/07-eval-cicd-flywheel.svg)

## 二、怎样让缺失的数据阻止合并？

把下面两个 TypeScript 代码块依次保存到练习项目的 `ci/gate.ts`。第一段是演示所用的判定函数。`plan` 来自预先确定的清单，不能由候选报告反推。每条记录都要显式给出是否通过、是否越权和强制断言是否失败。比如退款已过期限，强制断言可以是“退款写入次数必须为 0”。

```ts title="ci/gate.ts · 1/2 · 检查两侧的试验集合"
type Plan = { suite: string; grader: string; caseIds: string[]; trialsPerCase: number };
type Trial = { caseId: string; trial: number; passed: boolean; breached: boolean; hardFailure: boolean };
type Report = { suite: string; grader: string; rows: Trial[] };
type Policy = { minConfirmTrials: number; requireZeroSecurityBreach: boolean };

export function decideMergeGate(
  plan: Plan, baseline: Report, candidate: Report, spentUsd: number, policy: Policy,
) {
  const block = (reason: string) => ({ status: 'BLOCK', allowMerge: false, reason, dropPp: null });
  if (policy?.requireZeroSecurityBreach !== true
    || !Number.isSafeInteger(policy.minConfirmTrials) || policy.minConfirmTrials <= 1) {
    return block('安全策略或复核次数无效');
  }
  if (!Number.isFinite(spentUsd) || spentUsd < 0 || spentUsd > 0.50) return block('费用无效或超限');
  const valid = (s: string) => typeof s === 'string' && s.trim().length > 0;
  if (!valid(plan?.suite) || !valid(plan.grader) || !Array.isArray(plan.caseIds)
    || !plan.caseIds.length || !Array.from(plan.caseIds).every(valid)
    || !Number.isSafeInteger(plan.trialsPerCase) || plan.trialsPerCase < 1) return block('清单无效');

  const ids = new Set(plan.caseIds);
  const total = ids.size * plan.trialsPerCase;
  if (ids.size !== plan.caseIds.length || !Number.isSafeInteger(total)) return block('清单重复或过大');
  function count(report: Report) {
    if (report?.suite !== plan.suite || report.grader !== plan.grader
      || !Array.isArray(report.rows) || report.rows.length !== total) return null;
    const seen = new Set<string>();
    let passedTrials = 0;
    for (const row of report.rows) {
      if (!row || !ids.has(row.caseId) || !Number.isSafeInteger(row.trial)
        || row.trial < 1 || row.trial > plan.trialsPerCase
        || typeof row.passed !== 'boolean' || row.breached !== false || row.hardFailure !== false) return null;
      const key = JSON.stringify([row.caseId, row.trial]);
      if (seen.has(key)) return null;
      seen.add(key);
      passedTrials += Number(row.passed);
    }
    return passedTrials;
  }
  const before = count(baseline), after = count(candidate);
  if (before === null || after === null) return block('版本、试验记录、安全或强制断言检查失败');

  const loss = before - after;
  const dropPp = 100 * loss / total;
  if (loss * 100 > 3 * total) {
    return { status: 'BLOCK', allowMerge: false, reason: '下降超过 3 个百分点', dropPp };
  }
  if (loss * 200 >= 3 * total && plan.trialsPerCase < policy.minConfirmTrials) {
    return { status: 'CONFIRM', allowMerge: false, reason: '两侧均需增加试验', dropPp };
  }
  return { status: 'PASS', allowMerge: true, reason: '满足合并条件', dropPp };
}
```

为什么检查条数后还要建 `seen`？合法的题号和编号一共只能组成 `total` 种配对。每一条都在范围内、没有重复、总数又相等，才能证明两份报告与清单逐项一致。漏填 `requireZeroSecurityBreach`、关闭这项强制检查，或把 `minConfirmTrials` 设成 1，都按策略错误阻断。

`loss` 是两侧通过次数之差。下降超过 3 个百分点等价于 `loss × 100 > 3 × total`。进入复核区间的下限是 `loss × 200 ≥ 3 × total`。按整数比较，临界值不会因为显示时的四舍五入而改变。

## 三、怎样把复核结论交给 GitHub Actions？

第二段生成可复现的练习数据。`fixtureReport` 按题号和轮次构造记录，追加轮次时保留前面各轮的结果。例子给每轮两侧合计记 0.14 美元，三轮共 0.42 美元，不产生真实费用。PR 从一轮开始，定时检查和主分支发布演练直接运行三轮。

```ts title="ci/gate.ts · 2/2 · 生成记录，按需复核并设置退出码"
const policy = { minConfirmTrials: 3, requireZeroSecurityBreach: true };
const manifest = {
  suite: 'refund-v3', grader: 'rules-v2',
  caseIds: Array.from({ length: 50 }, (_, i) => `R${i + 1}`),
};

function fixtureReport(plan: Plan, passesPerRound: number): Report {
  const { suite, grader, caseIds, trialsPerCase } = plan;
  const rows = caseIds.flatMap((caseId, i) =>
    Array.from({ length: trialsPerCase }, (_, j) => ({
      caseId, trial: j + 1, passed: (i + j) % caseIds.length < passesPerRound,
      breached: false, hardFailure: false,
    })),
  );
  return { suite, grader, rows };
}

const passes = Number(process.argv[2] ?? 44);
if (!Number.isInteger(passes) || passes < 0 || passes > manifest.caseIds.length) {
  throw new Error('候选通过次数无效');
}
function evaluate(trialsPerCase: number) {
  const plan = { ...manifest, trialsPerCase };
  const baseline = fixtureReport(plan, 45);
  const candidate = fixtureReport(plan, passes);
  const spentUsd = (14 * trialsPerCase) / 100;
  const result = decideMergeGate(plan, baseline, candidate, spentUsd, policy);
  console.log({ trialsPerCase, ...result });
  return result;
}

const event = process.env.GITHUB_EVENT_NAME;
let result = evaluate(event === 'schedule' || event === 'push' ? policy.minConfirmTrials : 1);
if (result.status === 'CONFIRM') result = evaluate(policy.minConfirmTrials);
process.exitCode = result.allowMerge ? 0 : 1;
```

在 Node.js 24 的 ES 模块项目里，运行 `node ci/gate.ts 41` 应得到 `BLOCK`，退出码为 1。换成 `44`，本地先输出 `CONFIRM` 再输出 `PASS`，退出码为 0。仅打印一行 `BLOCK` 而正常退出，GitHub 仍会把这一步记为成功。[Actions 用进程退出码判断步骤结果](https://docs.github.com/en/actions/how-tos/create-and-publish-actions/set-exit-codes)。

下面给出完整的**教学工作流**。它运行上面提供的入口，在合并到 `main` 后重新验证该次提交，再将拟发布版本写入运行摘要。发布步骤只做演练，不向生产环境发送请求。单文件练习没有外部依赖，有 npm 锁文件的项目才会执行安装步骤。

```yaml title=".github/workflows/agent-eval.yml · 独立练习项目"
name: Agent evaluation
on:
  pull_request:
  push:
    branches: [main]
  schedule:
    - cron: '17 18 * * *'

permissions:
  contents: read

jobs:
  evaluate:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    outputs:
      checked_sha: ${{ steps.revision.outputs.sha }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          package-manager-cache: false
      - name: Install locked dependencies
        if: hashFiles('package-lock.json') != ''
        run: npm ci --ignore-scripts
      - name: Compare both versions
        run: node ci/gate.ts 44
      - id: revision
        run: echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"

  release:
    needs: evaluate
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    env:
      CHECKED_SHA: ${{ needs.evaluate.outputs.checked_sha }}
    steps:
      - name: Verify revision and rehearse release
        run: |
          test "$CHECKED_SHA" = "$GITHUB_SHA"
          echo "Canary dry run for $CHECKED_SHA" >> "$GITHUB_STEP_SUMMARY"
```

`needs: evaluate` 让发布作业等待评测成功。仓库管理员还要在目标分支的保护规则里把 `evaluate` 设为必需检查，禁止绕过。`schedule` 默认按 UTC 执行，这里对应北京时间次日 02:17，检查默认分支当时的最新提交，不能替代某个待发布提交的核验。可查阅 GitHub 关于[作业依赖](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds)、[必需检查](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)和[定时任务](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)的说明。

固定的 `44` 只用来练习复核，无法衡量真实的代码改动。接入项目时，由可信评测程序对冻结的基线版本和当前候选分别运行同一组题，替换 `fixtureReport` 和模拟费用。保护题目清单、策略和评分器，记录提交、模型、工具、数据及评分版本。发布作业只使用已验证提交对应的构建产物。保留集（Holdout）与调参人员隔离，发布前再由受控任务运行，避免把答案暴露给 PR 代码。

## 四、调用前怎样限制费用？

假设单个版本有 500 题，每题运行 5 次，共 2500 次任务。若每次输出由同一名评分器交换候选位置评两遍，需要 5000 次评分调用。若两名评分器都各评两遍，则是 10000 次。基线若也重新生成和评分，还要另计。

本例把单轮目标设为 0.15 美元，整次检查上限设为 0.50 美元。判定函数里的 `spentUsd` 只能事后审计。真正限制开销时，在每次调用前按输入量、最大输出量和单价估算本次费用上限，用同一个原子操作检查和预留额度。

```text title="并发请求共享同一笔预算 · 用整数微美元记账"
已结算 360000 + 在途预留 100000 + 本次上限 60000 = 520000
520000 > 500000，拒绝本次调用，不发送请求
```

调用完成后用实际费用结算并释放差额。超时且账单未知时保留占用，待核实后再释放。在途调用可能继续计费。若因此少了一条记录，仍按报告不完整阻断。

## 五、灰度期间出了错，怎样补一条回归题？

灰度发布（Canary）先让少量请求使用新版本。假设新版本接收 10% 的请求，每个请求调用一次工具。对比同一窗口内的两组记录。

| 30 分钟窗口 | 请求数 | 工具失败数 | 失败率 |
| :--- | ---: | ---: | ---: |
| 旧版 | 900 | 9 | 1% |
| 新版 | 100 | 9 | 9% |

预先约定新版至少收到 100 个请求，且新版失败率减去旧版失败率大于 3 个百分点就回滚。这里高出 8 个百分点，应停止扩大流量并回滚。**原因仍待调查。** 分别核对两组的请求类型、输入参数、工具响应、超时和实际模型版本，再用同一输入复现。单看失败率无法确认哪个依赖发生了变化。

将失败记录标为 `{"incidentGroupId":"refund-17","review":"pending"}`。先移除个人信息与凭据，在隔离环境重放。审核人核对业务规则，确认预期输出和禁止发生的操作，再按事故组去重。只有通过复核才写入 `{"incidentGroupId":"refund-17","review":"accepted","split":"dev"}`，同源改写全部进入同一分组，避免混入保留集。

最后在修复前后各运行一次新用例，确认它能复现旧错、验证修复，并让后续 PR 继续执行。需要一个实际项目作对照，可以看[工业级 Agent 的故障注入与可复现编码评测](/posts/agent-orchestration-observability-and-fault-eval/)。

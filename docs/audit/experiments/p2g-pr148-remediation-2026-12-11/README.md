# P2-G PR #148 复审整改：真实落库与运行器闭环证据

> 生成方式：**fake provider + 本地真实 Next + 真实 PocketBase + 正式知识服务**；未调用任何真实供应商接口。
> 生成时间：2026-12-11 15:39（Asia/Shanghai）。

## 0. 证据口径（务必先读）

- **实际执行的是带整改的工作树**：`E:\LEMO-p2g-runner-fixes`，分支 `fix/p2g-citation-timeout`。
- 本目录 `runner-drill.json` 的 `identity.serverDiagnosticsAtStart.build.head` 记录的是**运行时注入的被测 HEAD `4743de5`**，
  该提交是本 PR 的整改提交（含 `citations` / `providerTimings` / T1–T3 逻辑）。
- 更早一轮证据（15:14）曾在同一工作树执行、但注入了审查基准 `92b2474` 作为 `LEMO_BUILD_HEAD`；
  **`92b2474` 本身并不包含这些新增字段**。那一轮 JSON 已按"不改原始实验 JSON"原则保留在原提交里，本文件只做口径说明。
- 结论：证据证明"带整改的代码可以完整落库并回写到运行器结果"，不表示旧提交已具备该能力。

## 1. 运行命令

```bash
# Next（answer 模式）+ LEMO_AI_BASE_URL=http://127.0.0.1:9999/v1（fake provider）
node scripts/p2g-eval-runner.mjs --mode drill --knowledge answer \
  --groups regression --limit 2 --repeat 1 --out <dir>
```

- 模型契约：`glm-4.7-flashx`；索引：formal / 20 docs / 59 chunks / 59 vectors / Hybrid v4
- 服务端预算：`LEMO_AI_EVAL_CALL_BUDGET=4`；drill 模式不落真实批次账本
- 测试账号：隔离 PB 内新建的合成账号（原测试账号当日额度已用尽）

## 2. PocketBase 真实落库记录

来源：`GET /api/collections/agent_usage_requests/records?sort=-created`（超管凭证，已脱敏）。

### 行 A：`p2g-20261211073922-6091-1-204152d6`（settled）

```json
{
  "citations": {
    "injected": 5, "raw": 1, "styled": 1, "legal": 1, "legalOccurrences": 1,
    "invalid": 0, "dropped": 0, "unused": 4, "emittedSources": 1, "eventSent": true
  },
  "providerTimings": [
    {
      "stage": "done", "httpStatus": 200,
      "requestStartedAt": "2026-12-11T07:39:22.647Z",
      "headersMs": 3, "firstSseDataMs": 3, "firstTextMs": 3,
      "endedMs": 41, "doneMs": 41, "aborted": false, "errorKind": null
    }
  ]
}
```

### 行 B：`p2g-20261211073922-6091-1-eb547e96`（settled）

同样的 `citations`（`injected=5 / legal=1 / unused=4 / eventSent=true`）与 `providerTimings`
（`headersMs=17`、`firstSseDataMs=17`、`firstTextMs=17`、`endedMs=doneMs=44`）。

两条行同时保留原有检索指标（`mode/retrievalState/retrieval/evidence/timings/concurrency`）。

## 3. 运行器实验 JSON（同一轮）

`runner-drill.json`（runId `20261211073922-6091`，HEAD `4743de5`）每题含：

```json
{
  "citations": [{ "marker": "S1", "sourceId": "docs/help/publish-note.md" }],
  "citationMetrics": {
    "injected": 5, "raw": 1, "styled": 1, "legal": 1, "legalOccurrences": 1,
    "invalid": 0, "dropped": 0, "unused": 4, "emittedSources": 1, "eventSent": true
  },
  "providerTimings": [
    { "stage": "done", "headersMs": 17, "firstSseDataMs": 17, "firstTextMs": 17, "endedMs": 44, "doneMs": 44 }
  ],
  "injected": { "items": 5, "chars": 211, "tokens": 330 }
}
```

- `citationMetrics` 与 SSE 的 `citations` 数组分开命名，互不覆盖；
- 缺失时写 `null`，不伪造 0 值。

## 4. 断言对应

| 要求 | 证据 |
| --- | --- |
| 真实 PB 持久化 citations + providerTimings | 行 A/B（`pb-metrics-rows.json`） |
| 原检索指标不丢 | `retrieval/evidence/timings/concurrency` 均在 |
| 运行器写入实验结果 | `runner-drill.json` 的 `citationMetrics` / `providerTimings` |
| 缺失保留 null | 字段默认 `null` |
| 非法指标不破坏结算 | hooks 用例 + 真实 PB 集成子测试 11（含新增 7 类非法变体） |
| T1：清洗后 invalid > styled 仍接受 | 真实 PB 集成新增 `req-metrics-cleaned-*` 断言 |
| 4000 字符限制 | hooks 用例断言最满合法新增指标 ≤ 4000；超限剥离新增字段 |

## 5. 附件

- [`pb-metrics-rows.json`](./pb-metrics-rows.json)：两条请求行的脱敏记录
- [`runner-drill.json`](./runner-drill.json)：运行器完整输出（脱敏，无密钥/账号/提示词）

# P2-G PR #148 复审整改：真实落库与运行器闭环证据

> 生成方式：**fake provider + 本地真实 Next + 真实 PocketBase + 正式知识服务**；未调用任何真实供应商接口。
> 生成时间：2026-12-11 15:14（Asia/Shanghai）。
> 被测代码：本 PR 整改提交（`.next` BUILD_ID 时间 15:12）；PB 使用整改后的 `agent.pb.js`。

## 1. 运行命令

```bash
# Next（answer 模式）+ LEMO_AI_BASE_URL=http://127.0.0.1:9999/v1（fake provider）
node scripts/p2g-eval-runner.mjs --mode drill --knowledge answer \
  --groups regression --limit 2 --repeat 1 --out <dir>
```

- 模型契约：`glm-4.7-flashx`（fake provider 回显同一 OpenAI 兼容 SSE）
- 索引：formal / 20 docs / 59 chunks / 59 vectors / Hybrid v4
- 服务端预算：`LEMO_AI_EVAL_CALL_BUDGET=4`；drill 模式不落真实批次账本

## 2. PocketBase 真实落库记录

来源：`GET /api/collections/agent_usage_requests/records?sort=-created`（超管凭证，已脱敏）。

### 行 A：`p2g-20261211071427-202b-1-144552ee`（settled）

```json
{
  "citations": {
    "injected": 5, "raw": 1, "styled": 1, "legal": 1, "legalOccurrences": 1,
    "invalid": 0, "dropped": 0, "unused": 4, "emittedSources": 1, "eventSent": true
  },
  "providerTimings": [
    {
      "stage": "done", "httpStatus": 200,
      "requestStartedAt": "2026-12-11T07:14:27.434Z",
      "headersMs": 4, "firstSseDataMs": 4, "firstTextMs": 4,
      "endedMs": 46, "doneMs": 46, "aborted": false, "errorKind": null
    }
  ]
}
```

### 行 B：`p2g-20261211071427-202b-1-b6961e14`（settled）

同样的 `citations`（`injected=5 / legal=1 / unused=4 / eventSent=true`）与 `providerTimings`
（`headersMs=7`、`firstSseDataMs=8`、`firstTextMs=8`、`endedMs=doneMs=41`）。

两条行同时保留原有检索指标（`mode/retrievalState/retrieval/evidence/timings/concurrency`），`hasBase=true`。

**结论**：`citations` 与 `providerTimings` 通过 PB 白名单/范围/ISO/语义校验并真实持久化；旧指标未丢。

## 3. 运行器实验 JSON（同一轮）

`runner-drill.json`（`drill-20261211071427-202b.json`）中每题含：

```json
{
  "citationMetrics": {
    "injected": 5, "raw": 1, "styled": 1, "legal": 1, "legalOccurrences": 1,
    "invalid": 0, "dropped": 0, "unused": 4, "emittedSources": 1, "eventSent": true
  },
  "providerTimings": [
    { "stage": "done", "headersMs": 4, "firstSseDataMs": 4, "firstTextMs": 4, "endedMs": 46, "doneMs": 46 }
  ],
  "citations": [{ "marker": "S1", "sourceId": "docs/help/publish-note.md" }],
  "injected": { "items": 5, "chars": 211, "tokens": 330 },
  "usage": { "inputTokens": 120, "outputTokens": 40, "usageState": "complete" }
}
```

- 运行器字段用 `citationMetrics`，与 SSE 的 `citations` 数组分开，互不覆盖；
- 缺失时写 `null`，不伪造 0 值。

## 4. 断言对应

| 要求 | 证据 |
| --- | --- |
| 真实 PB 持久化 citations + providerTimings | 行 A/B 原始记录（本目录 `pb-metrics-rows.json`） |
| 原检索指标不丢 | `retrieval/evidence/timings/concurrency` 均在 |
| 运行器写入实验结果 | `runner-drill.json` 的 `citationMetrics` / `providerTimings` |
| 缺失保留 null | 字段默认 `null`；无 metrics 的请求不会写成 0 |
| 非法指标不破坏结算 | `tests/hooks/agent-usage.test.ts` 新增用例 + `tests/pocketbase/agent-citations.integration.mjs` 子测试 11（7 类非法变体） |
| 4000 字符限制 | hooks 用例断言“最满的合法新增指标” ≤ 4000；超限时剥离新增字段保留原指标（防御路径） |

## 5. 附件

- [`pb-metrics-rows.json`](./pb-metrics-rows.json)：两条请求行的脱敏记录
- [`runner-drill.json`](./runner-drill.json)：运行器完整输出（脱敏，无密钥/账号/提示词）

#!/usr/bin/env node
/**
 * P2-F3/F4：隔离 fake provider（OpenAI 兼容 SSE）。
 * 仅用于联合资源/并发/故障测试，**不代表真实模型质量或首字延迟**。
 *
 * 行为：
 * - POST /v1/chat/completions → SSE data: {"choices":[{"delta":{"content":"..."}}]} … [DONE]
 * - 最后一条 user 消息含 `[slow]` 时，首字前延迟 FAKE_PROVIDER_DELAY_MS（默认 600ms）
 * - 最后一条 user 消息含 `[tool]` 时不返回文本（保持简单，本批不用工具）
 * - GET /healthz → {"ok":true}
 */
import { createServer } from "node:http";

const port = Number(process.env.FAKE_PROVIDER_PORT || 9999);
const delayMs = Number(process.env.FAKE_PROVIDER_DELAY_MS || 600);
const chunkDelayMs = Number(process.env.FAKE_PROVIDER_CHUNK_MS || 20);

function lastUser(messages) {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user") return String(messages[i].content ?? "");
  }
  return "";
}

function sse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

const server = createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (!req.url?.startsWith("/v1/chat/completions")) {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", async () => {
    let payload = {};
    try {
      payload = JSON.parse(body || "{}");
    } catch {
      res.writeHead(400).end();
      return;
    }
    const question = lastUser(payload.messages);
    const slow = question.includes("[slow]");
    const hang = process.env.FAKE_PROVIDER_HANG || "";
    if (hang === "headers") {
      /* 不写响应头：模拟 Provider 请求后迟迟不返回响应头。 */
      return;
    }
    if (hang === "sse") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.flushHeaders();
      /* 有响应头但没有 SSE data 行。 */
      return;
    }
    if (hang === "empty_done") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      /* 只有 DONE：没有正文、没有工具调用。 */
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    if (hang === "empty") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.end();
      return;
    }
    if (hang === "premature") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "半截" } }] })}\n\n`);
      res.end();
      return;
    }
    if (hang === "text") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      /* 有 SSE data 行但没有文本增量，随后挂起。 */
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {} }] })}\n\n`);
      return;
    }
    /* P2-G S1 演练：让主模型固定 429，从而触发一次回落 —— 用于证明
       "回落也计入 Provider 调用预算" 且预算用尽后不再发请求。
       2026-12-14：也支持 500（空回落单测需要覆盖 429/5xx 两类），
       用问题里的 `[429]` / `[500]` 标记切换，避免为每个场景起一个子进程。 */
    const forcePrimary429 = process.env.FAKE_PROVIDER_PRIMARY_429 === "1";
    const forcePrimary500 = process.env.FAKE_PROVIDER_PRIMARY_500 === "1";
    const isPrimaryModel = /glm-4\.7/.test(String(payload.model ?? ""));
    if ((forcePrimary429 || question.includes("[429]")) && isPrimaryModel) {
      const headers = { "Content-Type": "application/json" };
      if (process.env.FAKE_PROVIDER_RETRY_AFTER) headers["Retry-After"] = process.env.FAKE_PROVIDER_RETRY_AFTER;
      const error = { message: "fake provider 主模型繁忙" };
      if (process.env.FAKE_PROVIDER_429_CODE) error.code = process.env.FAKE_PROVIDER_429_CODE;
      if (process.env.FAKE_PROVIDER_429_TYPE) error.type = process.env.FAKE_PROVIDER_429_TYPE;
      res.writeHead(429, headers);
      res.end(JSON.stringify({ error }));
      return;
    }
    if ((forcePrimary500 || question.includes("[500]")) && isPrimaryModel) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "fake provider 主模型 5xx" } }));
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    if (slow) await wait(delayMs);
    /* P2-G R7：评测工具演练用的确定性回答。
       - 有证据块时引用 [S1]，让 SSE citations 事件真的产生；
       - `[nosrc]` 让模型"引用"服务端没返回的编号，用于验证虚假引用会被判失败；
       - 仍是 fake，不代表任何真实模型质量。 */
    const hasEvidence = JSON.stringify(payload.messages ?? []).includes("证据结束");
    const fakeCite = question.includes("[nosrc]");
    let answer;
    if (fakeCite) answer = "根据 [S9] 的说明，这一项已经确认（fake provider 故意伪造引用）。";
    else if (hasEvidence) answer = "根据 [S1] 的说明，这里是 fake provider 的固定回答，仅用于工具演练。";
    else if (question.includes("[calc]")) answer = "比例换算：125 mm（fake provider 固定结果）。";
    else answer = "这是 fake provider 的固定回答，用于联合运行接线与资源测试。";
    const chunks = [answer.slice(0, 12), answer.slice(12, 28), answer.slice(28)];
    for (const text of chunks) {
      if (res.writableEnded) return;
      sse(res, { choices: [{ delta: { content: text } }] });
      await wait(chunkDelayMs);
    }
    sse(res, {
      choices: [{ delta: {} }],
      usage: { prompt_tokens: 120, completion_tokens: 40 },
    });
    res.write("data: [DONE]\n\n");
    res.end();
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`[fake-provider] listening on ${port} delay=${delayMs}ms`);
});

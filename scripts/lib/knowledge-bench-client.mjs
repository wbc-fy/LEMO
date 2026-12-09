/**
 * P2-F3/F4 压测客户端口径（S3）：纯函数 + 可注入 fetch，不依赖 Docker。
 *
 * 计时字段（均为相对请求开始）：
 * - clientHeadersMs：收到 HTTP 响应头（首次响应字节）；
 * - clientFirstChunkMs：首个响应 body chunk（兼容旧数据字段 firstTokenMs）；
 * - startEventMs：SSE start 事件；
 * - firstTextDeltaMs：首个非空 text_delta；
 * - doneEventMs：SSE done 事件；
 * - clientTotalMs：客户端完整响应（读到流结束）。
 */

export function parseSse(text) {
  const events = [];
  for (const block of text.split("\n\n")) {
    let event = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7).trim();
      else if (line.startsWith("data: ")) data = line.slice(6);
    }
    if (!data) continue;
    try {
      events.push({ event, data: JSON.parse(data) });
    } catch {
      /* 忽略坏块 */
    }
  }
  return events;
}

export function completionSummary(requests) {
  const summary = { total: requests.length, doneSeen: 0, errorSeen: 0, completed: 0, noDone: 0, statuses: {} };
  for (const item of requests) {
    summary.statuses[item.status] = (summary.statuses[item.status] ?? 0) + 1;
    if (item.doneSeen) summary.doneSeen += 1;
    else summary.noDone += 1;
    if (item.errorSeen) summary.errorSeen += 1;
    if (item.completed) summary.completed += 1;
  }
  return summary;
}

/** PB 额度请求行的结算快照（响应/取消后核对）。 */
export function settlementOf(row) {
  if (!row) return null;
  return {
    state: row.state ?? null,
    settleStatus: row.settleStatus ?? null,
    inputTokens: row.inputTokens ?? null,
    outputTokens: row.outputTokens ?? null,
  };
}

const now = () => performance.now();

export async function chat({
  base,
  token,
  message,
  requestId,
  abortAfterMs = 0,
  fetchImpl = fetch,
  clock = now,
}) {
  const controller = new AbortController();
  const started = clock();
  let firstTokenMs = null;
  let clientHeadersMs = null;
  let clientFirstChunkMs = null;
  let firstTextDeltaMs = null;
  let startEventMs = null;
  let doneEventMs = null;
  let doneSeen = false;
  let errorSeen = false;
  let text = "";
  let status = 0;
  let aborted = false;
  let timer;
  if (abortAfterMs) {
    timer = setTimeout(() => {
      aborted = true;
      controller.abort();
    }, abortAfterMs);
  }
  const baseResult = { requestId };
  try {
    const res = await fetchImpl(`${base}/api/agent/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message, requestId }),
      signal: controller.signal,
    });
    status = res.status;
    clientHeadersMs = clock() - started;
    if (!res.body) {
      return {
        ...baseResult,
        status,
        clientHeadersMs,
        clientFirstChunkMs: null,
        startEventMs: null,
        firstTextDeltaMs: null,
        doneEventMs: null,
        doneSeen: false,
        errorSeen: false,
        completed: false,
        firstTokenMs: null,
        clientTotalMs: clock() - started,
        aborted,
        text,
        events: [],
      };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const at = clock() - started;
      if (clientFirstChunkMs === null) {
        clientFirstChunkMs = at;
        firstTokenMs = at;
      }
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        if (startEventMs === null && block.includes("event: start")) startEventMs = at;
        if (block.includes("event: done")) {
          doneEventMs = at;
          doneSeen = true;
        }
        if (block.includes("event: error")) errorSeen = true;
        if (block.includes("event: text_delta")) {
          const line = block.split("\n").find((item) => item.startsWith("data: "));
          if (line) {
            try {
              const delta = String(JSON.parse(line.slice(6)).text ?? "");
              if (delta) {
                text += delta;
                if (firstTextDeltaMs === null) firstTextDeltaMs = at;
              }
            } catch {
              /* 忽略坏块 */
            }
          }
        }
      }
    }
    const events = parseSse(buffer);
    const completed = doneSeen && !errorSeen && !aborted;
    return {
      ...baseResult,
      status,
      clientHeadersMs,
      clientFirstChunkMs,
      startEventMs,
      firstTextDeltaMs,
      doneEventMs,
      doneSeen,
      errorSeen,
      completed,
      firstTokenMs,
      clientTotalMs: clock() - started,
      aborted,
      text,
      events,
    };
  } catch (error) {
    return {
      ...baseResult,
      status,
      clientHeadersMs,
      clientFirstChunkMs,
      startEventMs,
      firstTextDeltaMs,
      doneEventMs,
      doneSeen,
      errorSeen,
      completed: false,
      firstTokenMs,
      clientTotalMs: clock() - started,
      aborted,
      error: String(error?.message ?? error),
      text,
      events: [],
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

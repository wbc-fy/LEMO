/**
 * 评测/压测共用的 SSE 客户端（R2 整改版）。
 *
 * 与旧版的差别：
 *  - **保留全部已解析事件**（旧版只解析最后一个残包，等于把 citations / knowledge_status 全丢了）；
 *  - 每条事件带到达时间，便于区分 start / 首个 text_delta / done；
 *  - 引用按协议解析 `[S1]`–`[S10]`，并与服务端真正返回的引用集合做差集校验
 *    （编号合法不等于引用可信）；
 *  - 单独汇总 knowledge_status / citations / error，供 runner 直接落盘。
 *
 * 计时字段（相对请求开始）：
 *  - clientHeadersMs：收到 HTTP 响应头；
 *  - clientFirstChunkMs：首个响应 body chunk（兼容旧字段 firstTokenMs）；
 *  - startEventMs：SSE start；
 *  - firstTextDeltaMs：首个**非空** text_delta；
 *  - doneEventMs：SSE done；
 *  - clientTotalMs：读到流结束（或被取消）。
 */

/** 引用协议：只认 `[S1]`–`[S10]`（无方括号形式只出现在 payload.marker）。 */
export const CITATION_MARKER_RE = /\[S([1-9]\d?)\]/g;

export function extractCitationMarkers(text) {
  const out = [];
  const seen = new Set();
  for (const match of String(text ?? "").matchAll(CITATION_MARKER_RE)) {
    const number = Number(match[1]);
    if (number < 1 || number > 10 || seen.has(number)) continue;
    seen.add(number);
    out.push(number);
  }
  return out;
}

/** 解析单个 SSE 块；坏块返回 null，不抛。 */
export function parseSseBlock(block) {
  let event = "message";
  let data = "";
  for (const line of String(block ?? "").split("\n")) {
    if (line.startsWith("event: ")) event = line.slice(7).trim();
    else if (line.startsWith("data: ")) data = line.slice(6);
  }
  if (!data) return null;
  try {
    return { event, data: JSON.parse(data) };
  } catch {
    return null;
  }
}

export function parseSse(text) {
  const events = [];
  for (const block of String(text ?? "").split("\n\n")) {
    const parsed = parseSseBlock(block);
    if (parsed) events.push(parsed);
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

/**
 * 引用可信度：正文引用的编号必须能在本次 citations 事件里找到，且后者必须带 marker。
 * @param {number[]} citedMarkers 正文里出现过的编号
 * @param {Array<Record<string, any>>} citations SSE citations 事件里的条目
 */
export function citationAudit(citedMarkers, citations) {
  const returned = new Set();
  for (const item of citations ?? []) {
    const match = /^S([1-9]\d?)$/.exec(String(item?.marker ?? ""));
    if (match) returned.add(Number(match[1]));
  }
  const cited = new Set(citedMarkers ?? []);
  return {
    cited: [...cited].sort((a, b) => a - b),
    returned: [...returned].sort((a, b) => a - b),
    /** 正文引用了、但服务端没返回的编号（虚假引用） */
    unknown: [...cited].filter((n) => !returned.has(n)).sort((a, b) => a - b),
    /** 服务端返回了、但正文没用到（未使用引用） */
    unused: [...returned].filter((n) => !cited.has(n)).sort((a, b) => a - b),
    /** 正文有引用且全部有来源 */
    allResolved: cited.size > 0 && [...cited].every((n) => returned.has(n)),
  };
}

const now = () => performance.now();

export async function chat({
  base,
  token,
  message,
  requestId,
  conversationId = null,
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
  let providerStatus = null;
  let providerCode = null;
  let providerType = null;
  let retryAfterMs = null;
  let timer;
  /** @type {{event: string, data: any, atMs: number}[]} */
  const events = [];
  const knowledgeStatuses = [];
  let citations = [];
  const errors = [];
  let startPayload = null;
  let donePayload = null;

  if (abortAfterMs) {
    timer = setTimeout(() => {
      aborted = true;
      controller.abort();
    }, abortAfterMs);
  }

  const body = { message, requestId };
  if (conversationId) body.conversationId = conversationId;

  const baseResult = { requestId };

  const finish = (extra = {}) => {
    const citedMarkers = extractCitationMarkers(text);
    const audit = citationAudit(citedMarkers, citations);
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
      completed: doneSeen && !errorSeen && !aborted,
      firstTokenMs,
      clientTotalMs: clock() - started,
      aborted,
      providerStatus,
      providerCode,
      providerType,
      retryAfterMs,
      text,
      citedMarkers,
      citationAudit: audit,
      citations,
      knowledgeStatuses,
      errors,
      startPayload,
      donePayload,
      events,
      eventCounts: countEvents(events),
      ...extra,
    };
  };

  try {
    const res = await fetchImpl(`${base}/api/agent/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    status = res.status;
    clientHeadersMs = clock() - started;
    if (!res.body) return finish();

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
        const parsed = parseSseBlock(block);
        if (!parsed) continue;
        const record = { ...parsed, atMs: at };
        events.push(record);
        applyEvent(record);
      }
    }
    /* 流结束时残包也要解析（服务端可能没补最后的空行）。 */
    const tail = parseSseBlock(buffer);
    if (tail) {
      const record = { ...tail, atMs: clock() - started };
      events.push(record);
      applyEvent(record);
    }
    return finish();
  } catch (error) {
    return finish({ error: String(error?.message ?? error) });
  } finally {
    if (timer) clearTimeout(timer);
  }

  function applyEvent(record) {
    const { event, data, atMs } = record;
    if (event === "start" && startEventMs === null) {
      startEventMs = atMs;
      startPayload = data ?? null;
    } else if (event === "text_delta") {
      const delta = String(data?.text ?? "");
      if (delta) {
        text += delta;
        if (firstTextDeltaMs === null) firstTextDeltaMs = atMs;
      }
    } else if (event === "knowledge_status") {
      knowledgeStatuses.push({ atMs, data: data ?? null });
    } else if (event === "citations") {
      if (Array.isArray(data?.citations)) citations = data.citations;
    } else if (event === "error") {
      errorSeen = true;
      const pStatus = Number(data?.providerStatus);
      const rMs = Number(data?.retryAfterMs);
      const pCode =
        data?.providerCode === null || data?.providerCode === undefined
          ? null
          : String(data.providerCode).slice(0, 64);
      const pType =
        data?.providerType === null || data?.providerType === undefined
          ? null
          : String(data.providerType).slice(0, 64);
      const entry = {
        atMs,
        message: String(data?.message ?? ""),
        providerStatus: Number.isInteger(pStatus) ? pStatus : null,
        providerCode: pCode,
        providerType: pType,
        retryAfterMs: Number.isFinite(rMs) ? rMs : null,
      };
      errors.push(entry);
      if (providerStatus === null && entry.providerStatus !== null) providerStatus = entry.providerStatus;
      if (providerCode === null && entry.providerCode !== null) providerCode = entry.providerCode;
      if (providerType === null && entry.providerType !== null) providerType = entry.providerType;
      if (retryAfterMs === null && entry.retryAfterMs !== null) retryAfterMs = entry.retryAfterMs;
    } else if (event === "done") {
      doneEventMs = atMs;
      doneSeen = true;
      donePayload = data ?? null;
    }
  }
}

function countEvents(events) {
  const counts = {};
  for (const item of events) counts[item.event] = (counts[item.event] ?? 0) + 1;
  return counts;
}

function encode(body) {
  /* P2-F1/R1/S1/S3：知识指标严格白名单 + 全字段值校验。
     - 只接受已知键；任何层级出现额外键、对象/数组冒充标量、非法枚举、
       越界数字、非完整 ISO 时间串、状态语义矛盾，都整条丢弃；
     - 丢弃只影响指标列，额度结算继续正常完成。 */
  let knowledgeMetrics = "";
  try {
    const km = body.knowledgeMetrics;
    const isObj = (value) => value && typeof value === "object" && !Array.isArray(value);
    const onlyKeys = (obj, allowed) => {
      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        if (allowed.indexOf(keys[i]) === -1) return false;
      }
      return true;
    };
    const isInt = (value, min, max) =>
      typeof value === "number" && isFinite(value) && Math.floor(value) === value && value >= min && value <= max;
    const isNum = (value, min, max) =>
      typeof value === "number" && isFinite(value) && value >= min && value <= max;
    const isEnum = (value, allowed) => typeof value === "string" && allowed.indexOf(value) !== -1;
    /* ISO 8601 完整格式：必须带秒与时区，日期必须是真实日历日；
       与 TS 侧 sanitizeKnowledgeMetrics 保持同一套规则（不依赖 Date.parse）。 */
    const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
    const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const isIso = (value) => {
      if (typeof value !== "string" || value.length > 35) return false;
      const m = ISO_RE.exec(value);
      if (!m) return false;
      const year = Number(m[1]);
      const month = Number(m[2]);
      const day = Number(m[3]);
      const hour = Number(m[4]);
      const minute = Number(m[5]);
      const second = Number(m[6]);
      const zone = m[8];
      if (!(year >= 1970 && year <= 2100)) return false;
      if (month < 1 || month > 12) return false;
      const maxDay = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1];
      if (day < 1 || day > maxDay) return false;
      if (hour > 23 || minute > 59 || second > 59) return false;
      if (zone !== "Z") {
        if (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4, 6)) > 59) return false;
      }
      return true;
    };

    const MODES = ["off", "shadow", "answer"];
    const STATES = ["skipped", "not_started", "started"];
    const SKIP_REASONS = [
      "disabled", "skipped", "pure_calculation", "empty_query",
      "query_too_long", "already_retrieved",
    ];
    const HEALTH_OUTCOMES = [
      "ok", "skipped", "invalidated", "unavailable", "schema_error",
      "mode_mismatch", "engine_mismatch", "auth_unhealthy",
      "config_not_frozen", "config_mismatch", "index_mismatch",
      "timeout", "aborted", "body_too_large",
    ];
    const RETRIEVAL_OUTCOMES = ["ok", "skipped", "failed"];
    const FAIL_REASONS = [
      "timeout", "aborted", "unavailable", "http_error", "schema_error",
      "semantic_error", "body_too_large", "index_unverified", "index_mismatch",
      "disabled", "empty_query", "query_too_long", "already_retrieved",
    ];
    const EVIDENCE_STATUS = ["sufficient", "insufficient", "conflict", "none"];
    const PROVIDER_STAGES = [
      "done", "headers_timeout", "sse_timeout", "text_timeout",
      "stream_interrupted", "empty_stream", "premature_eof", "http_error", "cancelled",
    ];
    const PROVIDER_ERROR_KINDS = ["timeout", "cancelled", "http_error", "stream_error"];

    let valid = isObj(km) && onlyKeys(km, [
      "mode", "retrievalState", "skipped", "skipReason", "retrieved",
      "health", "retrieval", "evidence", "timings", "concurrency",
      "citations", "providerTimings",
    ]);
    if (valid) {
      valid = isEnum(km.mode, MODES) &&
        isEnum(km.retrievalState, STATES) &&
        typeof km.skipped === "boolean" &&
        typeof km.retrieved === "boolean" &&
        (km.skipReason === null || isEnum(km.skipReason, SKIP_REASONS));
    }
    if (valid) {
      const health = km.health;
      valid = isObj(health) &&
        onlyKeys(health, ["outcome", "cached", "networkCalls", "elapsedMs"]) &&
        isEnum(health.outcome, HEALTH_OUTCOMES) &&
        typeof health.cached === "boolean" &&
        isInt(health.networkCalls, 0, 100) &&
        isNum(health.elapsedMs, 0, 600000);
    }
    if (valid) {
      const retrieval = km.retrieval;
      valid = isObj(retrieval) &&
        onlyKeys(retrieval, ["outcome", "reason", "status", "evidenceStatus", "hits", "elapsedMs"]) &&
        isEnum(retrieval.outcome, RETRIEVAL_OUTCOMES) &&
        (retrieval.reason === null || isEnum(retrieval.reason, FAIL_REASONS)) &&
        (retrieval.status === null || isInt(retrieval.status, 100, 599)) &&
        (retrieval.evidenceStatus === null || isEnum(retrieval.evidenceStatus, EVIDENCE_STATUS)) &&
        isInt(retrieval.hits, 0, 10) &&
        isNum(retrieval.elapsedMs, 0, 600000);
    }
    if (valid) {
      const evidence = km.evidence;
      const counter = (value, maxItems) =>
        isObj(value) &&
        onlyKeys(value, ["items", "chars", "tokens"]) &&
        isInt(value.items, 0, maxItems) &&
        isInt(value.chars, 0, 100000) &&
        isInt(value.tokens, 0, 100000);
      valid = isObj(evidence) &&
        onlyKeys(evidence, ["candidates", "injected"]) &&
        counter(evidence.candidates, 10) &&
        counter(evidence.injected, 10);
    }
    if (valid) {
      const timings = km.timings;
      valid = isObj(timings) &&
        onlyKeys(timings, ["firstTokenMs", "knowledgeTurnMs", "totalMs"]) &&
        isNum(timings.firstTokenMs, 0, 600000) &&
        isNum(timings.knowledgeTurnMs, 0, 600000) &&
        isNum(timings.totalMs, 0, 600000);
    }
    if (valid) {
      const concurrency = km.concurrency;
      valid = isObj(concurrency) &&
        onlyKeys(concurrency, [
          "activeAtStart", "activeAtEnd", "maxActive", "maxActiveSince",
          "processStartedAt", "limit", "scope",
        ]) &&
        isInt(concurrency.activeAtStart, 0, 1000) &&
        isInt(concurrency.activeAtEnd, 0, 1000) &&
        isInt(concurrency.maxActive, 0, 1000) &&
        isIso(concurrency.maxActiveSince) &&
        isIso(concurrency.processStartedAt) &&
        isInt(concurrency.limit, 1, 100) &&
        concurrency.scope === "process_since_start";
    }
    /* P2-G R3：引用诊断计数（合法新增字段；旧行可缺省）。 */
    if (valid && km.citations !== undefined) {
      const c = km.citations;
      valid = isObj(c) &&
        onlyKeys(c, [
          "injected", "raw", "styled", "legal", "legalOccurrences",
          "invalid", "dropped", "unused", "emittedSources", "eventSent",
        ]) &&
        isInt(c.injected, 0, 1000) &&
        isInt(c.raw, 0, 1000) &&
        isInt(c.styled, 0, 1000) &&
        isInt(c.legal, 0, 1000) &&
        isInt(c.legalOccurrences, 0, 1000) &&
        isInt(c.invalid, 0, 1000) &&
        isInt(c.dropped, 0, 1000) &&
        isInt(c.unused, 0, 1000) &&
        isInt(c.emittedSources, 0, 1000) &&
        typeof c.eventSent === "boolean" &&
        c.eventSent === (c.emittedSources > 0) &&
        /* T1：invalid 可能来自已被清洗的原始非法引用，不要求 ≤ styled；
           其余关系仍须自洽（去重来源 ≤ 出现次数 ≤ 清洗后标记数）。 */
        c.legal <= c.legalOccurrences &&
        c.legalOccurrences <= c.styled &&
        c.invalid <= c.raw + c.styled &&
        c.dropped <= c.raw + c.styled &&
        c.unused <= c.injected;
    }
    /* P2-G R4：Provider 分阶段耗时（脱敏；旧行可缺省）。 */
    if (valid && km.providerTimings !== undefined) {
      const list = km.providerTimings;
      valid = Array.isArray(list) && list.length <= 8;
      if (valid) {
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          if (!isObj(t) ||
            !onlyKeys(t, [
              "stage", "httpStatus", "requestStartedAt", "headersMs",
              "firstSseDataMs", "firstTextMs", "endedMs", "doneMs",
              "aborted", "errorKind",
            ]) ||
            !isEnum(t.stage, PROVIDER_STAGES) ||
            (t.httpStatus !== null && !isInt(t.httpStatus, 100, 599)) ||
            !isIso(t.requestStartedAt) ||
            (t.headersMs !== null && !isNum(t.headersMs, 0, 600000)) ||
            (t.firstSseDataMs !== null && !isNum(t.firstSseDataMs, 0, 600000)) ||
            (t.firstTextMs !== null && !isNum(t.firstTextMs, 0, 600000)) ||
            (t.endedMs !== null && !isNum(t.endedMs, 0, 600000)) ||
            (t.doneMs !== null && !isNum(t.doneMs, 0, 600000)) ||
            typeof t.aborted !== "boolean" ||
            (t.errorKind !== null && !isEnum(t.errorKind, PROVIDER_ERROR_KINDS))) {
            valid = false;
            break;
          }
        }
      }
    }
    /* S3 语义一致性 + 时间自洽：避免“合法字段名 + 矛盾值”。
       三态口径必须与 route.ts 的推导一致：
       - skipped：健康未发起、未检索、有跳过原因、无证据；
       - not_started：健康/预算失败，retrieved=false 且 retrieval=failed；
       - started：健康 ok、确实检索过，注入证据是候选子集。 */
    if (valid) {
      const retrieval = km.retrieval;
      const candidates = km.evidence.candidates;
      const injected = km.evidence.injected;
      const zeroEvidence =
        retrieval.hits === 0 &&
        candidates.items === 0 && candidates.chars === 0 && candidates.tokens === 0 &&
        injected.items === 0 && injected.chars === 0 && injected.tokens === 0;
      if (km.retrievalState === "skipped") {
        valid = km.skipped === true &&
          km.retrieved === false &&
          km.skipReason !== null &&
          retrieval.outcome === "skipped" &&
          retrieval.reason === null &&
          retrieval.evidenceStatus === null &&
          km.health.outcome === "skipped" &&
          zeroEvidence;
      } else if (km.retrievalState === "not_started") {
        valid = km.skipped === false &&
          km.retrieved === false &&
          km.skipReason === null &&
          retrieval.outcome === "failed" &&
          retrieval.evidenceStatus === null &&
          km.health.outcome !== "skipped" &&
          zeroEvidence;
      } else {
        valid = km.skipped === false &&
          km.retrieved === true &&
          km.skipReason === null &&
          km.health.outcome === "ok" &&
          retrieval.outcome !== "skipped" &&
          injected.items <= candidates.items &&
          injected.chars <= candidates.chars &&
          (injected.items === 0 || km.mode === "answer");
        if (valid && retrieval.outcome === "ok") {
          valid = retrieval.evidenceStatus !== null && candidates.items <= retrieval.hits;
        } else if (valid) {
          valid = zeroEvidence;
        }
      }
      if (valid) {
        const zeroIfEmpty = (counter) => counter.items !== 0 || (counter.chars === 0 && counter.tokens === 0);
        valid = zeroIfEmpty(candidates) && zeroIfEmpty(injected);
      }
      if (valid) {
        const timings = km.timings;
        valid = km.health.elapsedMs <= timings.knowledgeTurnMs &&
          retrieval.elapsedMs <= timings.knowledgeTurnMs &&
          timings.knowledgeTurnMs <= timings.totalMs &&
          timings.firstTokenMs <= timings.totalMs &&
          km.concurrency.activeAtStart <= km.concurrency.maxActive &&
          km.concurrency.activeAtEnd <= km.concurrency.maxActive;
      }
    }
    if (valid) {
      let encoded = JSON.stringify(km);
      /* 4000 字符硬限：新增指标超限时先保留原有指标，不能让整条丢失。 */
      if (encoded.length > 4000) {
        const base = {};
        const keys = Object.keys(km);
        for (let i = 0; i < keys.length; i++) {
          if (keys[i] !== "citations" && keys[i] !== "providerTimings") base[keys[i]] = km[keys[i]];
        }
        encoded = JSON.stringify(base);
      }
      if (encoded.length <= 4000) knowledgeMetrics = encoded;
    }
  } catch (err) {
    knowledgeMetrics = "";
  }
  return knowledgeMetrics;
}

module.exports = { encode };

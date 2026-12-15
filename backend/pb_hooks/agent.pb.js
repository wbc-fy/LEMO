/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 批C（2026-12-01）：小乐额度账本终端路由。
 *
 * POST /api/lemo/agent/usage {action:"consume"} → 事务内原子 upsert 自增 + 双闸：
 *   - 个人日上限 LEMO_AI_DAILY_LIMIT（默认 20）：自增后回读 > 上限 → throw 回滚（不消耗）；
 *   - 全局日上限 LEMO_AI_GLOBAL_DAILY_LIMIT（默认 100）：同一张表 ownerId="_global"
 *     哨兵行自增后回读 > 上限 → throw 回滚；
 *   - UNIQUE(ownerId,date) 支撑 ON CONFLICT upsert；SQLite 写锁串行化并发（红线11①：
 *     禁 getInt()+1→save；counters.pb.js 同款事务原子 SQL 教义）。
 * POST {action:"tokens", input, output, status?, firstTokenMs?} → 原子累加 tokenUsage
 *   （个人行 + 全局哨兵行），并按 status 累加 errorCount / abortedCount 与 firstTokenMsSum
 *   （1797900000 新列；观测用，行不存在即忽略）。
 *   失败请求也要记账——正是要看到它消耗了多少 token、多久出首字。
 *
 * 2026-12-04：全局额度原来是 findRecordsByFilter 取当天前 1000 行再求和，用户破千后
 *   静默少算 —— 改为哨兵行原子自增。哨兵 ownerId 不是 PB 记录 id，users 的
 *   listRule（ownerId = @request.auth.id）天然看不到它。
 *
 * 终端路由（return e.json）无需 e.next()——四铁律④只约束 record 钩子链。
 * 身份 = e.auth（Next 持用户 Bearer 调本路由）；无登录 401。超管不豁免额度闸。
 *
 * V3.1.1 信任边界：浏览器持用户 token 直连 PB 也会带 e.auth，光看身份分不清
 *   "真模型请求"与"手工刷额度"。配了 LEMO_INTERNAL_SECRET 时额外要求
 *   X-Lemo-Internal-Key 与之一致（只有 web 服务端 env 里有）。
 *   未配置时**只有显式 LEMO_INTERNAL_ALLOW_OPEN=1（本地开关）才放行**，
 *   其余一律 503——生产漏配不能静默退回"谁都能刷"。
 *   ⚠️ 请求头读法（真实 PB 实测 2026-12-05）：`e.requestInfo().headers` 的键被规范化成
 *   **小写下划线**（`x_lemo_internal_key`），不是原始 `X-Lemo-Internal-Key`；
 *   优先走 `e.request.header.get("X-Lemo-Internal-Key")`，再兜下划线/连字符两种拼写。
 *
 * V3.1.3 请求级幂等（2026-12-06 P2 AI 额度批）：所有动作都带 requestId（8–64），
 *   `agent_usage_requests` UNIQUE(ownerId, requestId) 作幂等锚点：
 *   - consume：INSERT ... ON CONFLICT DO NOTHING；rowsAffected=0 即重复请求，
 *     原样返回首次扣减后的 remaining，不再自增个人/全局计数；
 *   - tokens：先条件更新 state reserved→settled（并发/重复结算只有一个能赢），
 *     赢家再在同一事务里把 token/错误/中断/首字用时 UPSERT 进个人 + 全局日账本；
 *     日账本日期取请求行的 date，跨零点结算不会写到第二天的空行；
 *   - 结算失败语义：额度在请求开始时已扣（每问一次算一次），token 结算按实际用量；
 *     失败/中断/超时同样落状态与已产生的 token（chat 路由 finally 里结算）。
 * 改本文件必须重启 serve 才生效（铁律①）。
 */
routerAdd("POST", "/api/lemo/agent/usage", (e) => {
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    /* R-05：封禁期不消耗 AI 额度、不进入模型调用（token 轮换之外的请求级兜底）。 */
    let banned = false;
    try {
      if (e.auth.getBool("isBanned")) {
        const until = e.auth.getString("bannedUntil") || "";
        const now = new Date().toISOString().slice(0, 19).replace("T", " ");
        banned = !until || until >= now;
      }
    } catch (err) {
      console.log("[agent] 封禁判定异常，拒绝: " + err);
      return e.json(503, { ok: false, error: "暂时无法校验账号状态" });
    }
    if (banned) return e.json(403, { ok: false, error: "账号已被封禁" });
    const info = e.requestInfo();
    /* 内部凭证：sha256 后等长比较（不泄露长度/前缀）；env 读不到时**失败即拒**——
       这是安全闸门，宁可 chat 降级也不能退回"任何登录用户都能刷额度"。 */
    try {
      const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
      if (!internal) {
        if ($os.getenv("LEMO_INTERNAL_ALLOW_OPEN") !== "1") {
          return e.json(503, { ok: false, error: "额度服务未配置内部凭证" });
        }
      } else {
        let got = "";
        try { got = String(e.request.header.get("X-Lemo-Internal-Key") || ""); } catch (err) { got = ""; }
        if (!got) {
          const hs = (info && info.headers) || {};
          got = String(
            hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || ""
          );
        }
        if ($security.sha256(got) !== $security.sha256(internal)) {
          return e.json(401, { ok: false, error: "额度服务仅限内部调用" });
        }
      }
    } catch (err) {
      console.log("[agent] 内部凭证校验异常，拒绝: " + err);
      return e.json(503, { ok: false, error: "额度服务未配置内部凭证" });
    }
    const body = info && info.body ? info.body : {};
    const action = String(body.action || "");
    const uid = String(e.auth.id);
    /** 全局额度的哨兵行 ownerId：不是 PB 记录 id，用户按 row 权限读不到 */
    const GLOBAL_OWNER = "_global";
    /* 日额度按北京时间切日（服务器 UTC，中国无夏令时，+8 固定） */
    const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    /* PB datetime 形如 "2026-12-01 16:00:00.000Z"（空格 + Z），别丢 Z */
    const now = new Date().toISOString().replace("T", " ");
    const perCap = parseInt($os.getenv("LEMO_AI_DAILY_LIMIT") || "20", 10) || 20;
    const globalCap = parseInt($os.getenv("LEMO_AI_GLOBAL_DAILY_LIMIT") || "100", 10) || 100;
    // 管理员无限额度；其他用户可被管理员经 agent_quotas 覆盖（dailyLimit=0 亦=无限）
    const isAdmin = e.auth.getBool("isAdmin");
    let limit = perCap;
    let unlimited = isAdmin;
    if (!isAdmin) {
      try {
        const ov = e.app.findFirstRecordByFilter("agent_quotas", "ownerId = {:u}", { u: uid });
        if (ov) {
          const dl = ov.getInt("dailyLimit");
          /* 0 = 显式无限（后台手建空行也是 0，属已知口径）；正数=覆盖，负数=回落默认 */
          if (dl === 0) unlimited = true;
          else if (dl > 0) limit = dl;
        }
      } catch (err) { /* 无覆盖行 = 用默认 perCap */ }
    }

    /* 费用控制（2026-12-14）：当日全站 token 汇总，供 web 侧在模型调用前估算人民币费用。
       与其它 action 不同，本动作不需要 requestId；鉴权仍走顶部内部凭证 + 登录态，
       返回的是已写入行的 token（reserved 行尚未结算，按 0 计）。 */
    if (action === "summary") {
      const summary = new DynamicModel({ inputTokens: 0, outputTokens: 0, requests: 0 });
      e.app.db().newQuery(
        "SELECT COALESCE(SUM(inputTokens), 0) AS inputTokens, " +
        "COALESCE(SUM(outputTokens), 0) AS outputTokens, " +
        "COUNT(*) AS requests FROM agent_usage_requests WHERE date = {:d}"
      ).bind({ d: day }).one(summary);
      return e.json(200, {
        ok: true,
        date: day,
        inputTokens: Number(summary.inputTokens || 0),
        outputTokens: Number(summary.outputTokens || 0),
        requests: Number(summary.requests || 0),
      });
    }

    /* V3.1.3 请求级幂等：所有动作都要求客户端携带 requestId（chat 路由的 bodySchema 已保证 8–64） */
    const requestId = String(body.requestId || "").trim();
    if (requestId.length < 8 || requestId.length > 64) {
      return e.json(400, { ok: false, error: "缺少请求标识" });
    }

    if (action === "consume") {
      let remaining = 0;
      let duplicate = false;
      e.app.runInTransaction((tx) => {
        /* 幂等锚点：同 (ownerId, requestId) 只有第一次插入成功才扣额度；
           重试/双击/断线重连原样返回首次结论（remaining），不再自增。 */
        const inserted = tx.db().newQuery(
          "INSERT INTO agent_usage_requests (id, requestId, ownerId, date, state, remaining, created, updated) " +
          "VALUES ({:id}, {:r}, {:u}, {:d}, 'reserved', 0, {:now}, {:now}) " +
          "ON CONFLICT(ownerId, requestId) DO NOTHING"
        ).bind({ id: $security.randomString(15), r: requestId, u: uid, d: day, now: now }).execute();

        if (inserted.rowsAffected() === 0) {
          const existing = tx.findFirstRecordByFilter(
            "agent_usage_requests",
            "ownerId = {:u} && requestId = {:r}",
            { u: uid, r: requestId }
          );
          duplicate = true;
          remaining = existing.getInt("remaining");
          return;
        }

        /* 同一张表的哨兵行承担全局计数：原子自增后回读，不再扫全表求和。 */
        const bump = (owner) => {
          tx.db().newQuery(
            "INSERT INTO agent_usage_daily (id, ownerId, date, requestCount, tokenUsage, created, updated) " +
            "VALUES ({:id}, {:u}, {:d}, 1, 0, {:now}, {:now}) " +
            "ON CONFLICT(ownerId, date) DO UPDATE SET requestCount = requestCount + 1, updated = {:now}"
          ).bind({ id: $security.randomString(15), u: owner, d: day, now: now }).execute();
          const row = tx.findFirstRecordByFilter(
            "agent_usage_daily", "ownerId = {:u} && date = {:d}", { u: owner, d: day }
          );
          return row.getInt("requestCount");
        };
        const count = bump(uid);
        if (!unlimited && count > limit) throw new BadRequestError("今日提问额度已用完，明天再来找小乐");
        /* 管理员也计入全局消耗（口径与旧版 SUM 一致），只是不参与上限判定 */
        const total = bump(GLOBAL_OWNER);
        if (!isAdmin && total > globalCap) throw new BadRequestError("今日全站额度已用完，明天再来");
        remaining = unlimited ? -1 : limit - count;
        /* 把首次结论写回幂等行，供重复请求原样返回 */
        tx.db().newQuery(
          "UPDATE agent_usage_requests SET remaining = {:rem}, updated = {:now} " +
          "WHERE ownerId = {:u} AND requestId = {:r}"
        ).bind({ rem: remaining, now: now, u: uid, r: requestId }).execute();
      });
      return e.json(200, { ok: true, remaining: remaining, duplicate: duplicate });
    }

    if (action === "tokens") {
      const n = Math.max(0, (parseInt(body.input, 10) || 0) + (parseInt(body.output, 10) || 0));
      const status = String(body.status || "");
      /* 用 CASE 式累加而不是拼动态 SET：语句只有一条，两行各跑一次 */
      const isError = status === "error" ? 1 : 0;
      const isAborted = status === "aborted" ? 1 : 0;
      const firstTokenMs = Math.max(0, parseInt(body.firstTokenMs, 10) || 0);
      /* 用量完整性三态（complete/partial/unknown）：unknown 不是 0 消耗，partial 只拿到部分；
         兼容旧字段 usageKnown=false（映射为 unknown）。 */
      const rawState = String(body.usageState || "");
      const usageState = (rawState === "complete" || rawState === "partial" || rawState === "unknown")
        ? rawState
        : (body.usageKnown === false ? "unknown" : "complete");
      const reason = String(body.reason || "").trim().slice(0, 40);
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
          "query_too_long", "already_retrieved", "gray_denied",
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
          "citations", "providerTimings", "grayCohort", "grayDenied",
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
          /* 2026-12-14：按账号灰度字段（旧行可缺省；出现则必须成对且语义自洽）。 */
          if (valid && (km.grayCohort !== undefined || km.grayDenied !== undefined)) {
            const GRAY_COHORTS = ["allowlist", "percent", "denied", "not_applicable", "unauthenticated"];
            const denied = km.grayDenied;
            valid = isEnum(km.grayCohort, GRAY_COHORTS) && typeof denied === "boolean";
            if (valid && denied) {
              valid = (km.grayCohort === "denied" || km.grayCohort === "unauthenticated") &&
                km.retrievalState === "skipped" && km.skipReason === "gray_denied";
            } else if (valid) {
              valid = km.grayCohort !== "denied" && km.grayCohort !== "unauthenticated" &&
                km.skipReason !== "gray_denied";
            }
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
      const settleStatus = status +
        (usageState === "complete" ? "" : "|usage=" + usageState) +
        (reason ? "|" + reason : "");
      /* 测试专用故障注入（生产不设该 env 即为死代码）：
         LEMO_FAULT_AGENT_SETTLE=global 时，第一次结算在个人行写完后抛错，
         用于验证"中途失败 → 请求行/个人/全局全部回滚；故障解除后重试成功"。
         用 app.store 记录已触发，保证只失败一次，无需重启进程。 */
      const faultMode = $os.getenv("LEMO_FAULT_AGENT_SETTLE") || "";
      let duplicate = false;
      e.app.runInTransaction((tx) => {
        let reqRow = null;
        try {
          reqRow = tx.findFirstRecordByFilter(
            "agent_usage_requests",
            "ownerId = {:u} && requestId = {:r}",
            { u: uid, r: requestId }
          );
        } catch (err) { reqRow = null; }
        if (!reqRow) throw new BadRequestError("未知的请求标识");

        /* 日账本日期取请求行自己的 date：跨零点结算不会写到"第二天"的空行上。
           条件更新 state='reserved' 是第二个幂等闸：并发/重复结算只有一个能赢。 */
        const settled = tx.db().newQuery(
          "UPDATE agent_usage_requests SET state = 'settled', inputTokens = {:in}, outputTokens = {:out}, " +
          "settleStatus = {:st}, knowledgeMetrics = {:km}, updated = {:now} " +
          "WHERE id = {:id} AND state = 'reserved'"
        ).bind({
          in: Math.max(0, parseInt(body.input, 10) || 0),
          out: Math.max(0, parseInt(body.output, 10) || 0),
          st: settleStatus,
          km: knowledgeMetrics || null,
          now: now,
          id: String(reqRow.id),
        }).execute();
        if (settled.rowsAffected() === 0) {
          duplicate = true;
          return;
        }

        const reqDay = reqRow.getString("date") || day;
        for (let i = 0; i < 2; i++) {
          const owner = i === 0 ? uid : GLOBAL_OWNER;
          /* 故障注入（仅测试环境）：模拟"个人行已写、全局行更新时失败" */
          if (faultMode === "global" && i === 1) {
            let fired = false;
            try { fired = !!e.app.store().get("lemoFaultAgentSettle"); } catch (err) { fired = false; }
            if (!fired) {
              try { e.app.store().set("lemoFaultAgentSettle", true); } catch (err) { /* 无 store 也不影响 */ }
              throw new Error("fault injected: agent settle global ledger");
            }
          }
          /* UPSERT 而不是 UPDATE：个人行一定由 consume 建过；全局行/跨日场景下兜底创建，
             整个动作在同一个事务里，个人与全局账本要么一起生效要么一起回滚。 */
          tx.db().newQuery(
            "INSERT INTO agent_usage_daily " +
            "(id, ownerId, date, requestCount, tokenUsage, errorCount, abortedCount, firstTokenMsSum, created, updated) " +
            "VALUES ({:id}, {:u}, {:d}, 0, {:n}, {:err}, {:abort}, {:ftm}, {:now}, {:now}) " +
            "ON CONFLICT(ownerId, date) DO UPDATE SET " +
            "tokenUsage = COALESCE(tokenUsage, 0) + {:n}, " +
            "errorCount = COALESCE(errorCount, 0) + {:err}, " +
            "abortedCount = COALESCE(abortedCount, 0) + {:abort}, " +
            "firstTokenMsSum = COALESCE(firstTokenMsSum, 0) + {:ftm}, " +
            "updated = {:now}"
          ).bind({
            id: $security.randomString(15), u: owner, d: reqDay, n: n,
            err: isError, abort: isAborted, ftm: firstTokenMs, now: now,
          }).execute();
        }
      });
      return e.json(200, { ok: true, duplicate: duplicate });
    }

    return e.json(400, { ok: false, error: "未知 action" });
  } catch (err) {
    if (err instanceof BadRequestError) return e.json(400, { ok: false, error: String(err.message || err) });
    /* 不把内部错误文本回给客户端；服务端日志留痕 */
    console.log("[agent] usage route error: " + String(err && err.message ? err.message : err));
    return e.json(500, { ok: false, error: "额度服务异常" });
  }
});

/**
 * AI 额度：长期 reserved 请求的对账（P2 最后一批 · AI 用量运维）。
 *
 * 背景：`agent_usage_requests` 的一次提问 = 一行。`reserved` 是"已扣额度、尚未写 token"
 * 的中间态。正常流程会被 settle 推进到 `settled`；如果进程在扣额度后、结算前崩掉，
 * 这一行会永远停在 reserved（额度已扣、token 未知）。
 *
 * 这里做的**只有识别 + 标记**，绝不编造 token：
 *   - 找出 `state='reserved'` 且 created 早于 `minAgeMinutes`（默认 30 分钟）的行；
 *   - 把 `settleStatus` 标成 `abandoned`（不改 state、不写 inputTokens/outputTokens、
 *     不动 agent_usage_daily 的计费），因此不会重复结算，也不会伪造未知用量；
 *   - 返回计数与最老样例，供运维告警（连续 >0 说明结算链路有洞）。
 *
 * 幂等：已标 abandoned 的行不会被再次选中。
 * 鉴权：与 /usage 一致，只允许内部调用（X-Lemo-Internal-Key）。
 */
routerAdd("POST", "/api/lemo/agent/usage/reconcile", (e) => {
  try {
    const info = e.requestInfo();
    /* 内部凭据（与 /usage 同口径：缺配置即拒绝，不放行匿名） */
    try {
      const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
      if (!internal) {
        if ($os.getenv("LEMO_INTERNAL_ALLOW_OPEN") !== "1") {
          return e.json(503, { ok: false, error: "额度服务未配置内部凭据" });
        }
      } else {
        let got = "";
        try { got = String(e.request.header.get("X-Lemo-Internal-Key") || ""); } catch (err) { got = ""; }
        if (!got) {
          const hs = (info && info.headers) || {};
          got = String(hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || "");
        }
        if ($security.sha256(got) !== $security.sha256(internal)) {
          return e.json(401, { ok: false, error: "额度对账仅限内部调用" });
        }
      }
    } catch (err) {
      return e.json(503, { ok: false, error: "额度服务未配置内部凭据" });
    }

    const body = (info && info.body) || {};
    /* 下限 0 只为可测（演练时用 0 立即对账）；线上默认 30 分钟。
       注意 0 是合法值：不能用 `parseInt(x) || 30`（0 会被 || 吞掉） */
    /* 下限 0 只为可测；线上默认 30 分钟（0 不能被 || 吞掉） */
    const rawAge = body.minAgeMinutes;
    const parsedAge = rawAge === undefined || rawAge === null || rawAge === "" ? NaN : parseInt(rawAge, 10);
    const minAgeMinutes = Math.max(0, Number.isFinite(parsedAge) ? parsedAge : 30);
    const batchSize = Math.min(200, Math.max(1, parseInt(body.limit, 10) || 200));
    const maxBatches = Math.min(50, Math.max(1, parseInt(body.maxBatches, 10) || 20));
    /* +1s 余量：避免"创建与对账同一毫秒"被 created<cutoff 边界漏掉（语义差 1 秒可忽略） */
    const cutoff = new Date(Date.now() - minAgeMinutes * 60000 + 1000).toISOString().replace("T", " ");

    let scanned = 0;
    let abandoned = 0;
    let oldestMinutes = 0;
    const samples = [];
    /* 数据库层就排除已 abandoned 与未超时的行：旧记录不会堵住后续批次 */
    const filter = 'state = "reserved" && settleStatus = "" && created < {:cutoff}';

    for (let batch = 0; batch < maxBatches; batch++) {
      const rows = e.app.findRecordsByFilter("agent_usage_requests", filter, "created", batchSize, 0, { cutoff: cutoff });
      if (!rows.length) break;
      scanned += rows.length;
      let changedInBatch = 0;
      for (let i = 0; i < rows.length; i++) {
        const rec = rows[i];
        const id = String(rec.id || "");
        const created = String(rec.getString("created") || "");
        const ts = created ? Date.parse(created.replace(" ", "T")) : NaN;
        if (id && Number.isFinite(ts)) {
          const ageMinutes = Math.round((Date.now() - ts) / 60000);
          if (ageMinutes > oldestMinutes) oldestMinutes = ageMinutes;
          if (samples.length < 5) samples.push({ requestId: String(rec.getString("requestId") || ""), ageMinutes });
        }
        /* 条件原子更新：正常结算抢先（state 已 settled）时 rowsAffected=0，不重复计数 */
        const upd = e.app.db().newQuery(
          "UPDATE agent_usage_requests SET settleStatus = 'abandoned' " +
          "WHERE id = {:id} AND state = 'reserved' AND (settleStatus = '' OR settleStatus IS NULL)"
        ).bind({ id: id }).execute();
        if (upd.rowsAffected() === 1) {
          abandoned += 1;
          changedInBatch += 1;
        }
      }
      if (!changedInBatch) break;
    }

    if (abandoned > 0) {
      console.log("[agent] 长期 reserved 对账：标记 " + abandoned + " 行 abandoned（最老 " + oldestMinutes + " 分钟）");
    }
    return e.json(200, {
      ok: true,
      scanned,
      abandoned,
      oldestMinutes,
      minAgeMinutes,
      samples,
    });
  } catch (err) {
    console.log("[agent] reconcile error: " + String(err && err.message ? err.message : err));
    return e.json(500, { ok: false, error: "额度对账异常" });
  }
});

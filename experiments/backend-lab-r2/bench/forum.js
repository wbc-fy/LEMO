/**
 * k6 共用论坛负载场景（B1/B2/B3/B5/B6 修正版）
 *
 * - PB 点赞/取消走 bench/lib/pb-like.mjs：400 冲突必须回查关系、lookup 失败不得当成功、
 *   取消后必须回查、requests 与 completed 分开。
 * - 列表走 bench/lib/list-core.mjs：合法末页（0..limit）成功，超 limit/结构错/非 200 失败。
 * - 体积用 res.body_size（wire bytes），列表/点赞/overlay 分项；不再用 string.length。
 * - TTFB/全量耗时由 k6 内置 http_req_waiting / http_req_duration 提供（summary 中按 name 标签聚合）。
 */
import http from "k6/http";
import { Counter, Rate, Trend } from "k6/metrics";
import { runLike } from "./lib/pb-like.mjs";
import { judgeList } from "./lib/list-core.mjs";
import { utf8Bytes, wireBytesOf } from "./lib/bytes.mjs";
import { JAVA_BENCH_USER_IDS } from "./lib/java-users.mjs";
import { projectionFields } from "./lib/fields.mjs";


const BACKEND = __ENV.BACKEND || "java";
const BASE = __ENV.BASE_URL || (BACKEND === "pb" ? "http://pocketbase:8090" : "http://api:8080");
const MIX = __ENV.MIX || "mixed";
const LIKE_SHARE = Number(__ENV.LIKE_SHARE ?? 0.1);
const CATEGORY = __ENV.CATEGORY ?? "";
const SORT = __ENV.SORT ?? "lastReply";
const LIMIT = Number(__ENV.LIMIT ?? 20);
const RATE = Number(__ENV.RATE ?? 10);
const DURATION = __ENV.DURATION ?? "3m";
const IDENTITY_MODE = __ENV.IDENTITY_MODE ?? "shared";
const PB_ACCOUNTS = Number(__ENV.PB_ACCOUNTS ?? 20);
const PRE_VUS = Number(__ENV.PRE_VUS ?? (IDENTITY_MODE === "unique" ? PB_ACCOUNTS : Math.max(20, RATE * 2)));
const MAX_VUS = Number(__ENV.MAX_VUS ?? (IDENTITY_MODE === "unique" ? PB_ACCOUNTS : Math.max(100, RATE * 10)));
const PB_APP = (__ENV.PB_APP ?? "1") === "1";
const PB_SKIP_TOTAL = (__ENV.PB_SKIP_TOTAL ?? "0") === "1";
const PB_SIMPLE_FILTER = (__ENV.PB_SIMPLE_FILTER ?? "0") === "1";
const PB_AD_EQ = (__ENV.PB_AD_EQ ?? "0") === "1";
const PROJECTION = __ENV.PROJECTION ?? "full";
const FIELDS = projectionFields(PROJECTION);
const RUN_ID = __ENV.RUN_ID || "run";

const listDuration = new Trend("list_duration", true);
const listTTFB = new Trend("list_ttfb", true);
const listTotal = new Trend("list_total", true);
const likeDuration = new Trend("like_duration", true);
const likeTTFB = new Trend("like_ttfb", true);
const likeTotal = new Trend("like_total", true);
const listBytes = new Trend("list_bytes", true);
const listWireBytes = new Trend("list_wire_bytes", true);
const overlayBytes = new Trend("overlay_bytes", true);
const overlayWireBytes = new Trend("overlay_wire_bytes", true);
const likeBytes = new Trend("like_bytes", true);
const likeWireBytes = new Trend("like_wire_bytes", true);
const failed = new Rate("ops_failed");
const conflicts = new Rate("ops_conflict");
const ops = new Counter("ops_total");
const completed = new Counter("ops_completed");
const listOps = new Counter("list_ops");
const likeOps = new Counter("like_ops");
const likeRequests = new Counter("like_http_requests");
const likeCompleted = new Counter("like_business_completed");
const pbFail = new Counter("pb_fail");
const pbStep = new Counter("pb_step");
const listFail = new Counter("list_fail");
const overlayFail = new Counter("overlay_fail");
const postsBytes = new Trend("posts_bytes", true);
const usersBytes = new Trend("users_bytes", true);
const listSuccessBytes = new Trend("list_success_bytes", true);
const listEncoding = new Counter("list_encoding");
const listOverlay = new Counter("list_overlay");

const status = {};
for (const code of [200, 201, 204, 400, 401, 404, 429, 500, 503]) {
  status[code] = new Counter(`status_${code}`);
}
const statusOther = new Counter("status_other");
function tally(res) {
  const s = res.status;
  if (status[s]) status[s].add(1);
  else if (s >= 500) status[503].add(1);
  else statusOther.add(1);
}

export const options = {
  scenarios: {
    ops: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: PRE_VUS,
      maxVUs: MAX_VUS,
      exec: "default",
      gracefulStop: "10s",
    },
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
};

const PB_SORTS = { lastReply: "-pinned,-lastReplyTime", newest: "-pinned,-time", hot: "-pinned,-repliesCount,-likes" };
const JAVA_SORTS = { lastReply: "lastReply", newest: "newest", hot: "hot" };
const vuState = { liked: false, rowId: null };

export function setup() {
  if (BACKEND !== "pb") return { tokens: [], userIds: [] };
  const tokens = [];
  const userIds = [];
  for (let i = 1; i <= PB_ACCOUNTS; i++) {
    const name = `labload${String(i).padStart(2, "0")}`;
    const res = http.post(
      `${BASE}/api/collections/users/auth-with-password`,
      JSON.stringify({ identity: name, password: "labpass12345" }),
      { headers: { "content-type": "application/json" }, tags: { name: "setup-auth" } }
    );
    if (res.status !== 200) throw new Error(`setup auth ${name} → ${res.status}`);
    tokens.push(res.json("token"));
    userIds.push(res.json("record").id);
  }
  return { tokens, userIds };
}

export default async function (data) {
  ops.add(1);
  if (MIX === "mixed" && Math.random() < LIKE_SHARE) {
    await likeOp(data);
  } else {
    listOp();
  }
}

function listOp() {
  const t0 = Date.now();
  let res;
  if (BACKEND === "pb") {
    const filterParts = ['status="published"'];
    if (!PB_SIMPLE_FILTER) filterParts.push(PB_AD_EQ ? "isAd=false" : "isAd!=true");
    if (CATEGORY) filterParts.push(`tags~'"${CATEGORY}"'`);
    const params = {
      page: "1",
      perPage: String(LIMIT),
      filter: filterParts.join(" && "),
      sort: PB_SORTS[SORT] || PB_SORTS.lastReply,
    };
    if (PB_SKIP_TOTAL) params.skipTotal = "1";
    if (FIELDS.posts) params.fields = FIELDS.posts;
    res = http.get(`${BASE}/api/collections/posts/records?${qs(params)}`, { tags: { name: "list" } });
    tally(res);
    const wire = utf8Bytes(res.body ?? "");
    listBytes.add(wire);
    listWireBytes.add(wireBytesOf(res));
    const judged = judgeList(res, LIMIT, "new");
    let ok = judged.ok;
    if (!ok) listFail.add(1, { reason: judged.reason || "unknown", status: String(res.status), identity: IDENTITY_MODE });
    let overlayWire = 0;
    let overlayRan = false;
    if (ok && PB_APP) {
      const body = res.json();
      const uniq = [...new Set(body.items.map((r) => r.authorId).filter(Boolean))];
      if (uniq.length) {
        const f = `(${uniq.map((id) => `id="${id}"`).join(" || ")})`;
        const users = http.get(
          `${BASE}/api/collections/users/records?${qs({ page: "1", perPage: "200", filter: f, ...(FIELDS.users ? { fields: FIELDS.users } : {}) })}`,
          { tags: { name: "list-overlay" } }
        );
        tally(users);
        overlayRan = true;
        overlayWire = utf8Bytes(users.body ?? "");
        overlayBytes.add(overlayWire);
        overlayWireBytes.add(wireBytesOf(users));
        ok = users.status === 200;
        if (!ok) overlayFail.add(1, { status: String(users.status), identity: IDENTITY_MODE });
      }
    }
    if (ok) {
      const postsWire = utf8Bytes(res.body ?? "");
      postsBytes.add(postsWire);
      if (overlayWire) usersBytes.add(overlayWire);
      listSuccessBytes.add(postsWire + overlayWire);
      listEncoding.add(1, { encoding: res.headers["Content-Encoding"] || "identity", projection: PROJECTION });
      listOverlay.add(1, { present: overlayRan ? "yes" : "no", projection: PROJECTION });
    }
    listDuration.add(Date.now() - t0);
    listTTFB.add(res.timings.waiting);
    listTotal.add(res.timings.duration);
    listOps.add(1);
    failed.add(!ok);
    if (ok) completed.add(1);
  } else {
    const params = { sort: JAVA_SORTS[SORT] || "lastReply", limit: String(LIMIT) };
    if (CATEGORY) params.category = CATEGORY;
    res = http.get(`${BASE}/lab/v1/forum/posts?${qs(params)}`, { tags: { name: "list" } });
    tally(res);
    listBytes.add(utf8Bytes(res.body ?? ""));
    listWireBytes.add(wireBytesOf(res));
    listDuration.add(Date.now() - t0);
    listTTFB.add(res.timings.waiting);
    listTotal.add(res.timings.duration);
    listOps.add(1);
    const judged = judgeList(res, LIMIT, "new");
    if (!judged.ok) listFail.add(1, { reason: judged.reason || "unknown", status: String(res.status), identity: IDENTITY_MODE });
    failed.add(!judged.ok);
    if (judged.ok) completed.add(1);
  }
}

async function likeOp(data) {
  const t0 = Date.now();
  let likeRes = null;
  if (BACKEND === "pb") {
    const idx = IDENTITY_MODE === "unique" ? (__VU - 1) % data.tokens.length : (__VU - 1) % data.tokens.length;
    const token = data.tokens[idx];
    const userId = data.userIds[idx];
    const client = {
      get: (url, headers) => http.get(url, { headers, tags: { name: "like-lookup" } }),
      post: (url, body, headers) => http.post(url, body, { headers, tags: { name: "like" } }),
      del: (url, headers) => http.del(url, null, { headers, tags: { name: "unlike" } }),
    };
    const out = await runLike(client, {
      base: BASE,
      token,
      userId,
      postId: currentPostId(),
      state: vuState,
      mode: "new",
    });
    likeRequests.add(out.requests);
    for (const ev of out.events) {
      pbStep.add(1, { step: ev.step, status: String(ev.status), identity: IDENTITY_MODE });
    }
    if (out.failed) {
      pbFail.add(1, {
        op: "like",
        reason: out.reason || "unknown",
        step: out.failureStep || "unknown",
        status: String(out.statuses[out.statuses.length - 1] ?? 0),
        identity: IDENTITY_MODE,
      });
    }
    likeCompleted.add(out.completed);
    if (out.completed) completed.add(1);
    failed.add(out.failed > 0);
    conflicts.add(out.conflict > 0);
    // body_size 由 k6 的内置指标记录，这里仅统计逻辑请求数
  } else {
    const userId = JAVA_BENCH_USER_IDS[(__VU - 1) % JAVA_BENCH_USER_IDS.length];
    const target = !vuState.liked;
    likeRes = http.put(
      `${BASE}/lab/v1/forum/posts/${currentPostId()}/like`,
      JSON.stringify({ liked: target }),
      { headers: { "content-type": "application/json", "X-Lab-User": String(userId) }, tags: { name: "like" } }
    );
    tally(likeRes);
    likeBytes.add(utf8Bytes(likeRes.body ?? ""));
    likeWireBytes.add(wireBytesOf(likeRes));
    const ok = likeRes.status === 200;
    if (ok) {
      vuState.liked = target;
      completed.add(1);
    }
    failed.add(!ok);
  }
  likeDuration.add(Date.now() - t0);
  likeTTFB.add(likeRes?.timings?.waiting ?? 0);
  likeTotal.add(likeRes?.timings?.duration ?? 0);
  likeOps.add(1);
}

function currentPostId() {
  return __ENV.POST_LEGACY_ID || "p00000000000001";
}

function qs(obj) {
  return Object.keys(obj)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(obj[k])}`)
    .join("&");
}

export function handleSummary(data) {
  const meta = {
    backend: BACKEND,
    base: BASE,
    mix: MIX,
    category: CATEGORY || "all",
    sort: SORT,
    limit: LIMIT,
    rate: RATE,
    duration: DURATION,
    pbApp: PB_APP,
    pbSkipTotal: PB_SKIP_TOTAL,
    pbSimpleFilter: PB_SIMPLE_FILTER,
    pbAdEq: PB_AD_EQ,
    projection: PROJECTION,
    postFields: FIELDS.posts,
    userFields: FIELDS.users,
    identityMode: IDENTITY_MODE,
    generatedAt: new Date().toISOString(),
  };
  return {
    [`/results/${RUN_ID}.json`]: JSON.stringify({ meta, summary: data }, null, 2),
    stdout: `\n[k6] ${RUN_ID} done\n`,
  };
}











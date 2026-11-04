/**
 * M1 后端闸门探针（发版后必须在生产再打一遍的那套断言）
 *   本地：npm run verify:m1                     → 打 compose 栈的 127.0.0.1:8090
 *   生产：LEMO_PROBE_PB=https://api.lemo67.com LEMO_PROBE_EMAIL=… LEMO_PROBE_PASSWORD=… npm run verify:m1
 *
 * 覆盖的是**服务端真相**，不是界面：schema 三态（draft 枚举 / 两套规则 / 索引齐不齐）+
 * 身份守卫（冒名投稿被盖回、authorId 改不动、glbKey 越前缀被 400）+ 可见性
 * （draft 只本人可见、published 游客可见、非作者 404）+ 任务表写权限。
 * 探针自建自删账号与改件行，跑完不留数据。
 * 输出纪律：不打印凭据；PB 对不可见行的拒绝形状是 **404 不是 403**（红线10 的另一半）。
 */
import fs from "node:fs";

const PB = (process.env.LEMO_PROBE_PB || "http://127.0.0.1:8090").replace(/\/+$/, "");
/** 本地默认从 docker-compose.yml 的 ${VAR:-回落值} 取超管（值不进对话、不打印）；生产用 env 显式给 */
function localFallback(key) {
  try {
    const y = fs.readFileSync(new URL("../docker-compose.yml", import.meta.url), "utf8");
    return (y.match(new RegExp(key + ": \\$\\{" + key + ":-([^}]+)\\}", "m")) || [])[1];
  } catch { return undefined; }
}
const EMAIL = process.env.LEMO_PROBE_EMAIL || localFallback("SUPERUSER_EMAIL");
const PASS = process.env.LEMO_PROBE_PASSWORD || localFallback("SUPERUSER_PASSWORD");
if (!EMAIL || !PASS) {
  console.error("缺超管身份：本地走 compose 回落值，生产要设 LEMO_PROBE_EMAIL/LEMO_PROBE_PASSWORD");
  process.exit(2);
}

const TS = Date.now();
const PW = "probe-" + TS + "-tmp"; // 一次性探针口令，非任何真实凭据
let bad = 0;
const ok = (n, c, e = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (e ? "  " + e : "")); };

const call = async (m, p, h, b) => {
  const r = await fetch(PB + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined });
  let j = null;
  try { j = await r.json(); } catch { /* 空响应 */ }
  return { s: r.status, j };
};
const as = (t) => ({ Authorization: "Bearer " + t, "Content-Type": "application/json" });

const adm = await call("POST", "/api/collections/_superusers/auth-with-password", { "Content-Type": "application/json" }, { identity: EMAIL, password: PASS });
if (!adm.j?.token) { console.error("超管登录失败 status=" + adm.s + "（探针依赖 PB 可达 " + PB + "）"); process.exit(2); }
const AH = as(adm.j.token);
console.log("目标 PB =", PB);

/* ---------- schema 面 ---------- */
const mp = (await call("GET", "/api/collections/mod_parts", AH)).j;
const st = (mp.fields || []).find((f) => f.name === "status");
ok("mod_parts.status 枚举含 draft", (st?.values || []).includes("draft"), JSON.stringify(st?.values));
ok("mod_parts createRule=任意登录用户", mp.createRule === "@request.auth.id != ''", String(mp.createRule));
ok("mod_parts updateRule=本人或管理员", mp.updateRule === "authorId = @request.auth.id || @request.auth.isAdmin = true", String(mp.updateRule));
ok("category 索引在（1793770002 幂等补建）", (mp.indexes || []).some((s) => String(s).includes("idx_mod_parts_category")), (mp.indexes || []).length + " 条索引");
const jobs = (await call("GET", "/api/collections/upload_jobs", AH)).j;
ok("upload_jobs 存在且三索引齐", jobs.id && (jobs.indexes || []).length === 3, jobs.id ? (jobs.indexes || []).length + " 条" : "集合缺失");
ok("upload_jobs 写=仅超管（null）", jobs.createRule === null && jobs.updateRule === null && jobs.deleteRule === null);
ok("upload_jobs 读=本人或管理员", /ownerId = \@request\.auth\.id/.test(jobs.listRule || ""), String(jobs.listRule));

/* ---------- 行为面 ---------- */
const mk = async (tag) => (await call("POST", "/api/collections/users/records", AH,
  { email: tag + "-" + TS + "@probe.lemo.local", password: PW, passwordConfirm: PW, verified: true })).j;
const A = await mk("probeA");
const B = await mk("probeB");
ok("两个探针账号建出", Boolean(A?.id && B?.id), A?.message || B?.message || "");
if (!A?.id || !B?.id) { console.log("建不出账号，后续无意义。FAILURES=" + (bad + 1)); process.exit(1); }
const tokA = (await call("POST", "/api/collections/users/auth-with-password", { "Content-Type": "application/json" }, { identity: A.email, password: PW })).j?.token;
const tokB = (await call("POST", "/api/collections/users/auth-with-password", { "Content-Type": "application/json" }, { identity: B.email, password: PW })).j?.token;
ok("两账号可登录（verified 生效）", Boolean(tokA && tokB));

const fake = await call("POST", "/api/collections/mod_parts/records", as(tokA),
  { title: "探针改件" + TS, authorId: B.id, status: "draft", license: "online" });
ok("登录用户可投稿（决策1：不设上传门槛）", fake.s === 200, "status=" + fake.s + " " + (fake.j?.message || ""));
ok("⚠ 冒名投稿被服务端盖回本人", fake.j?.authorId === A.id, "声称=" + String(B.id).slice(0, 6) + " 实得=" + String(fake.j?.authorId).slice(0, 6));
const rowId = fake.j?.id;

const guest = await call("GET", "/api/collections/mod_parts/records?perPage=100", {});
ok("draft 游客不可见", guest.s === 200 && !(guest.j?.items || []).some((x) => x.id === rowId));
const self = await call("GET", "/api/collections/mod_parts/records?perPage=100", as(tokA));
ok("draft 本人可见", (self.j?.items || []).some((x) => x.id === rowId));
const other = await call("GET", "/api/collections/mod_parts/records?perPage=100", as(tokB));
ok("draft 他人不可见", !(other.j?.items || []).some((x) => x.id === rowId));

const hijack = await call("PATCH", "/api/collections/mod_parts/records/" + rowId, as(tokB), { title: "被抢改" + TS });
ok("非作者改不动（404 是 PB 对不可见行的正确拒绝形状）", [400, 403, 404].includes(hijack.s), "status=" + hijack.s);

const foreign = await call("PATCH", "/api/collections/mod_parts/records/" + rowId, as(tokA), { glbKey: "mod-parts/" + B.id + "/x.glb" });
ok("⚠ glbKey 指他人前缀 → 400 拒绝", foreign.s === 400, "status=" + foreign.s + " " + (foreign.j?.message || ""));
const own = await call("PATCH", "/api/collections/mod_parts/records/" + rowId, as(tokA), { glbKey: "mod-parts/" + A.id + "/ok.glb", status: "published" });
ok("本人前缀内的键可写 + 可发布", own.s === 200, "status=" + own.s + " " + (own.j?.message || ""));
ok("authorId 仍回滚（归属改不动）", own.j?.authorId === A.id);
const guest2 = await call("GET", "/api/collections/mod_parts/records?perPage=100", {});
ok("published 后游客可见", (guest2.j?.items || []).some((x) => x.id === rowId));

const jobTry = await call("POST", "/api/collections/upload_jobs/records", as(tokA),
  { partId: rowId, ownerId: A.id, status: "pending", inputKey: "mod-parts/" + A.id + "/x.glb" });
ok("设计师不能自建任务（createRule=null）", jobTry.s === 403 || jobTry.s === 400, "status=" + jobTry.s);
const job = await call("POST", "/api/collections/upload_jobs/records", AH,
  { partId: rowId, ownerId: A.id, status: "pending", stage: "download", inputKey: "mod-parts/" + A.id + "/x.glb", originalBytes: 123 });
ok("worker（超管）可建任务", job.s === 200, "status=" + job.s + " " + (job.j?.message || ""));
const jobsA = await call("GET", "/api/collections/upload_jobs/records?perPage=100", as(tokA));
const jobsB = await call("GET", "/api/collections/upload_jobs/records?perPage=100", as(tokB));
ok("任务只进本人列表", (jobsA.j?.items || []).some((x) => x.id === job.j?.id) && !(jobsB.j?.items || []).some((x) => x.id === job.j?.id));
const jobPatch = await call("PATCH", "/api/collections/upload_jobs/records/" + job.j?.id, as(tokA), { status: "succeeded" });
ok("本人不能把任务改成 succeeded", jobPatch.s === 403 || jobPatch.s === 400 || jobPatch.s === 404, "status=" + jobPatch.s);

/* ---------- M1-e：mod_part_kits 父行归属（决策12 设计师自选适配机体） ---------- */
const kit = await call("POST", "/api/collections/kits/records", AH, { name: "探针机体" + TS, brand: "探针" });
ok("探针机体建出（超管通道，kits 写=仅超管）", kit.s === 200, "status=" + kit.s);
const theirPart = await call("POST", "/api/collections/mod_parts/records", AH,
  { title: "探针他人改件" + TS, authorId: B.id, status: "published", license: "online" });
ok("造出归属 B 的改件（超管可代建）", theirPart.s === 200, "status=" + theirPart.s);

const linkOwn = await call("POST", "/api/collections/mod_part_kits/records", as(tokA), { partId: rowId, kitId: kit.j.id });
ok("A 给自己改件挂机体 → 200", linkOwn.s === 200, "status=" + linkOwn.s + " " + (linkOwn.j?.message || ""));
const linkTheirs = await call("POST", "/api/collections/mod_part_kits/records", as(tokA), { partId: theirPart.j?.id, kitId: kit.j.id });
ok("⚠ A 往 B 的改件上挂 → 被父行归属拒", linkTheirs.s === 400, "status=" + linkTheirs.s + " " + (linkTheirs.j?.message || ""));
const linkGhost = await call("POST", "/api/collections/mod_part_kits/records", as(tokA), { partId: "nosuchpart", kitId: kit.j.id });
ok("⚠ 挂到不存在的改件 → 拒（垃圾数据不留）", linkGhost.s === 400, "status=" + linkGhost.s);
const linkGuest = await call("POST", "/api/collections/mod_part_kits/records", {}, { partId: rowId, kitId: kit.j.id });
ok("匿名挂链接被拒", linkGuest.s === 400 || linkGuest.s === 401, "status=" + linkGuest.s);
const kitList = await call("GET", "/api/collections/mod_part_kits/records?perPage=50", {});
ok("链接对游客可读（条目页要反显适配机体）", kitList.s === 200 && (kitList.j?.items || []).some((x) => x.id === linkOwn.j?.id), "status=" + kitList.s);
const delTheirs = await call("DELETE", "/api/collections/mod_part_kits/records/" + linkOwn.j?.id, as(tokB));
ok("B 删不掉 A 的链接（父行归属）", [400, 403, 404].includes(delTheirs.s), "status=" + delTheirs.s);

/* ---------- 清理 ---------- */
await call("DELETE", "/api/collections/mod_part_kits/records/" + linkOwn.j?.id, AH);
await call("DELETE", "/api/collections/kits/records/" + kit.j?.id, AH);
await call("DELETE", "/api/collections/mod_parts/records/" + theirPart.j?.id, AH);
await call("DELETE", "/api/collections/upload_jobs/records/" + job.j?.id, AH);
await call("DELETE", "/api/collections/mod_parts/records/" + rowId, AH);
for (const u of [A, B]) await call("DELETE", "/api/collections/users/records/" + u.id, AH);
const leftU = await call("GET", "/api/collections/users/records?perPage=50&filter=" + encodeURIComponent('email ~ "@probe.lemo.local"'), AH);
const leftJ = await call("GET", "/api/collections/upload_jobs/records?perPage=50", AH);
ok("探针账号与任务已清干净", (leftU.j?.items || []).length === 0 && (leftJ.j?.items || []).length === 0,
  "账号剩 " + (leftU.j?.items || []).length + "，任务剩 " + (leftJ.j?.items || []).length);

console.log(bad === 0 ? "\nALL GREEN" : "\nFAILURES=" + bad);
process.exit(bad === 0 ? 0 : 1);

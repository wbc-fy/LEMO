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
const JSON_CT = { "Content-Type": "application/json" };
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
// 1793770004 起四条规则都带 `@request.auth.id != ''` 前置（LESSONS §八:462：单写
// authorId = @request.auth.id 对匿名解析成空串普通过滤，不是 403）。与迁移**两处同步**。
const OWN_RULE = "@request.auth.id != '' && (authorId = @request.auth.id || @request.auth.isAdmin = true)";
const READ_RULE = "status = \"published\" || (@request.auth.id != '' && authorId = @request.auth.id) || @request.auth.isAdmin = true";
ok("mod_parts updateRule=本人或管理员（带非空前置）", mp.updateRule === OWN_RULE, String(mp.updateRule));
ok("mod_parts deleteRule 同款", mp.deleteRule === OWN_RULE, String(mp.deleteRule));
ok("mod_parts listRule 保留游客读 published 那一支", mp.listRule === READ_RULE, String(mp.listRule));
ok("mod_parts viewRule 同款", mp.viewRule === READ_RULE, String(mp.viewRule));
ok("category 索引在（1793770002 幂等补建）", (mp.indexes || []).some((s) => String(s).includes("idx_mod_parts_category")), (mp.indexes || []).length + " 条索引");
const jobs = (await call("GET", "/api/collections/upload_jobs", AH)).j;
ok("upload_jobs 存在且三索引齐", jobs.id && (jobs.indexes || []).length === 3, jobs.id ? (jobs.indexes || []).length + " 条" : "集合缺失");
ok("upload_jobs 写=超管建/删 + worker 专写（1795700002 起 updateRule 非 null）",
  jobs.createRule === null && jobs.deleteRule === null && /@request\.auth\.collectionId = '/.test(jobs.updateRule || "") && /ownerId:changed = false/.test(jobs.updateRule || ""),
  String(jobs.updateRule));
ok("upload_jobs 列表只对 worker 身份开放", /^@request\.auth\.collectionId = '[^']+'$/.test(jobs.listRule || ""), String(jobs.listRule));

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

/* ---------- A1：绑定上传票据，服务端同事务自动入队 ----------
   upload_jobs 的 createRule=null（仅超管）。票据在探针独立库内用于验证数据库契约。
   任务行的 partId 用 filter 精确取，**不做全表断言**（生产上会有别人的真任务行）。 */
const jobsOf = (pid) => call("GET", "/api/collections/upload_jobs/records?perPage=50&filter=" + encodeURIComponent(`partId="${pid}"`), AH);
const ticketFor = (targetPartId) => call("POST", "/api/collections/upload_reservations/records", as(tokA),
  { ownerId: A.id, bytes: 123, ext: "glb", targetPartId });
const ticketKey = (ticket) => `mod-parts/${A.id}/ticket-${ticket.j?.id}.glb`;
const noKeyJobs = await jobsOf(rowId);
ok("没带 glbKey 的投稿不入队（不造注定失败的任务）", (noKeyJobs.j?.items || []).length === 0, "条数=" + (noKeyJobs.j?.items || []).length);

const creationTicket = await ticketFor("");
const withKey = await call("POST", "/api/collections/mod_parts/records", as(tokA),
  { title: "探针带件改件" + TS, status: "draft", license: "online", glbKey: ticketKey(creationTicket) });
ok("带 glbKey 的投稿建出", withKey.s === 200, "status=" + withKey.s + " " + (withKey.j?.message || ""));
const autoJobs = await jobsOf(withKey.j?.id);
const aj = (autoJobs.j?.items || [])[0];
ok("⚠ 建行即自动入队一条任务（否则加工链永不触发）", (autoJobs.j?.items || []).length === 1, "条数=" + (autoJobs.j?.items || []).length);
ok("任务字段对：pending / download / inputKey=glbKey / ownerId=作者",
  Boolean(aj) && aj.status === "pending" && aj.stage === "download" && aj.inputKey === withKey.j?.glbKey && aj.ownerId === A.id,
  aj ? `${aj.status}/${aj.stage}/${aj.inputKey}/${aj.ownerId}` : "无任务行");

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
const patchTicket = await ticketFor(rowId);
const own = await call("PATCH", "/api/collections/mod_parts/records/" + rowId, as(tokA), { glbKey: ticketKey(patchTicket), status: "published" });
ok("本人票据可绑定原作品并发布", own.s === 200, "status=" + own.s + " " + (own.j?.message || ""));
ok("authorId 仍回滚（归属改不动）", own.j?.authorId === A.id);
const patchJobs = await jobsOf(rowId);
ok("PATCH 补传在原作品下入队一次",
  (patchJobs.j?.items || []).length === 1, "条数=" + (patchJobs.j?.items || []).length);
const guest2 = await call("GET", "/api/collections/mod_parts/records?perPage=100", {});
ok("published 后游客可见", (guest2.j?.items || []).some((x) => x.id === rowId));

const jobTry = await call("POST", "/api/collections/upload_jobs/records", as(tokA),
  { partId: rowId, ownerId: A.id, status: "pending", inputKey: "mod-parts/" + A.id + "/x.glb" });
ok("设计师不能**直接**自建任务（createRule=null；入队只由服务端钩子做）", jobTry.s === 403 || jobTry.s === 400, "status=" + jobTry.s);
const job = await call("POST", "/api/collections/upload_jobs/records", AH,
  { partId: rowId, ownerId: A.id, status: "pending", stage: "download", inputKey: ticketKey(patchTicket), originalBytes: 123 });
ok("worker（超管）可建任务", job.s === 200, "status=" + job.s + " " + (job.j?.message || ""));
const jobsA = await call("GET", "/api/collections/upload_jobs/records?perPage=100", as(tokA));
const jobsB = await call("GET", "/api/collections/upload_jobs/records?perPage=100", as(tokB));
ok("普通作者及其他用户均读不到内部任务", [jobsA, jobsB].every((response) =>
  response.s === 200 && Array.isArray(response.j?.items) && response.j.items.length === 0));
const jobPatch = await call("PATCH", "/api/collections/upload_jobs/records/" + job.j?.id, as(tokA), { status: "succeeded" });
ok("本人不能把任务改成 succeeded", jobPatch.s === 403 || jobPatch.s === 400 || jobPatch.s === 404, "status=" + jobPatch.s);

/* ---------- M1-f：succeeded 回写产物键（钩子职责六，迁移 1794300800 新列） ---------- */
const OUTKEY = "mod-parts/" + A.id + "/x.processed.v1.glb";
const jobDone = await call("PATCH", "/api/collections/upload_jobs/records/" + job.j?.id, AH,
  { status: "succeeded", outputKey: OUTKEY });
ok("超管（worker 身份）可把任务改 succeeded", jobDone.s === 200, "status=" + jobDone.s);
const partAfter = await call("GET", "/api/collections/mod_parts/records/" + rowId, AH);
ok("⚠ 钩子职责六：succeeded 时 outputKey 回写父行 processedKey",
  partAfter.j?.processedKey === OUTKEY, "processedKey=" + (partAfter.j?.processedKey ?? "(空)"));
const guestSeeKey = await call("GET", "/api/collections/mod_parts/records/" + rowId, {});
ok("processedKey 对游客可读（播放端含游客；键名本身不是凭据，匿名取字节仍 403）",
  guestSeeKey.s === 200 && guestSeeKey.j?.processedKey === OUTKEY, "status=" + guestSeeKey.s);

/* ---------- M1-g：摆位 transform（迁移 1794400000 的 json 列；写规则=本人既有规则） ---------- */
const PL = { p: [0, 1.2, 0.25], r: [0, 0.5, 0], s: 1.25, standV: 1 };
const plOwn = await call("PATCH", "/api/collections/mod_parts/records/" + rowId, as(tokA), { placement: PL });
ok("作者可写自己改件的摆位", plOwn.s === 200, "status=" + plOwn.s);
const plRead = await call("GET", "/api/collections/mod_parts/records/" + rowId, as(tokA));
ok("⚠ 摆位存读回合：写进去的 = 读回来的（json 列不被 PB 改形）",
  JSON.stringify(plRead.j?.placement) === JSON.stringify(PL), "read=" + JSON.stringify(plRead.j?.placement));
const plForeign = await call("PATCH", "/api/collections/mod_parts/records/" + rowId, as(tokB), { placement: PL });
ok("非作者改不了摆位（404 是 PB 对不可见行的正确拒绝形状）", [403, 404].includes(plForeign.s), "status=" + plForeign.s);
const plGuest = await call("GET", "/api/collections/mod_parts/records/" + rowId, {});
ok("摆位对游客可读（详情页支架形态含游客）", plGuest.s === 200 && JSON.stringify(plGuest.j?.placement) === JSON.stringify(PL), "status=" + plGuest.s);

/* ---------- M1-h：事件计数路由（D2 去重 / D3 量级 / 未发布隔离） ---------- */
const ev1 = await call("POST", "/api/lemo/mod-events", JSON_CT, { partId: rowId, kind: "jump", link: "https://shop.example/probe" });
ok("游客 jump 事件首写成功且只返回确认", ev1.s === 200 && ev1.j?.ok === true && ev1.j?.persons === undefined && ev1.j?.deduped === false, "status=" + ev1.s);
const ev2 = await call("POST", "/api/lemo/mod-events", JSON_CT, { partId: rowId, kind: "jump", link: "https://shop.example/probe" });
const ownerStats = await call("POST", "/api/lemo/mod-stats", as(tokA), { partId: rowId });
ok("⚠ D2 去重：同 IP+UA 同链接同日 → 作者汇总 1 人次、2 次",
  ev2.s === 200 && ev2.j?.deduped === true && ev2.j?.total === undefined &&
  ownerStats.j?.kinds?.jump?.persons === 1 && ownerStats.j?.kinds?.jump?.total === 2, JSON.stringify(ownerStats.j?.kinds?.jump));
const evDraft = await call("POST", "/api/lemo/mod-events", JSON_CT, { partId: withKey.j?.id, kind: "download" });
ok("draft 件游客计写被拒 404（未发布的数只许作者自己试计）", evDraft.s === 404, "status=" + evDraft.s);
const mag = await call("GET", "/api/lemo/mod-magnitude?partId=" + rowId, {});
ok("D3 量级：persons<10 藏（空串）、路由形状对", mag.s === 200 && mag.j?.magnitudes?.jump === "", JSON.stringify(mag.j));
const evOpen = await call("POST", "/api/lemo/mod-events", JSON_CT, { partId: rowId, kind: "experience_open" });
ok("M2-a experience_open 收（体验打开）", evOpen.s === 200, "status=" + evOpen.s);
const evDone = await call("POST", "/api/lemo/mod-events", JSON_CT, { partId: rowId, kind: "experience" });
ok("M2-a experience 收（完成口径≥3s 或一次交互，客户端发）", evDone.s === 200, "status=" + evDone.s);
const tagGuest = await call("POST", "/api/collections/owned_model_parts/records", {}, { ownedModelId: "nosuch", modPartId: rowId });
ok("⚠ 游客挂不了改件标签（归属靠跨集合规则 ownedModelId.ownerId）", [400, 401, 403, 404].includes(tagGuest.s), "status=" + tagGuest.s);

/* ---------- M1-e：mod_part_kits 父行归属（决策12 设计师自选适配机体） ---------- */
const kit = await call("POST", "/api/collections/kits/records", AH, { name: "探针机体" + TS, brand: "探针" });
ok("探针机体建出（超管通道，kits 写=仅超管）", kit.s === 200, "status=" + kit.s);
const theirPart = await call("POST", "/api/collections/mod_parts/records", AH,
  { title: "探针他人改件" + TS, authorId: B.id, status: "draft", license: "online" });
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

/* ---------- 清理 + B7 级联断言 ----------
   刻意**不**手工删 linkOwn：让父行删除去级联，把清理动作本身变成断言。 */
await call("DELETE", "/api/collections/kits/records/" + kit.j?.id, AH);
await call("DELETE", "/api/collections/mod_parts/records/" + theirPart.j?.id, AH);
// ⚠ 证人任务行（job，partId=rowId）在这里**不能先删**：下面 jobKept 断言的就是
// "删父行不级联删任务"，先删证人等于断言空气；它的清理由末尾按 partId 精确循环做。
const delPart = await call("DELETE", "/api/collections/mod_parts/records/" + rowId, AH);
ok("删改件行 = 204", delPart.s === 204, "status=" + delPart.s);
const linkLeft = await call("GET", "/api/collections/mod_part_kits/records?perPage=50&filter=" + encodeURIComponent(`partId="${rowId}"`), AH);
ok("⚠ 适配机体链接被级联清掉（父行没了不留孤儿）", (linkLeft.j?.items || []).length === 0, "残留=" + (linkLeft.j?.items || []).length);
const jobKept = await jobsOf(rowId);
ok("任务行**保留**（PLAN §6「上传→发布转化率」的分母不可抹）", (jobKept.j?.items || []).length >= 1, "条数=" + (jobKept.j?.items || []).length);
await call("DELETE", "/api/collections/mod_parts/records/" + withKey.j?.id, AH);
// 任务行按 partId 精确清：钩子自动建的那些我手里没有 id，而**全表删会毁掉生产上的真任务行**
for (const pid of [rowId, withKey.j?.id]) {
  for (const r of ((await jobsOf(pid)).j?.items || [])) await call("DELETE", "/api/collections/upload_jobs/records/" + r.id, AH);
}
for (const ticket of [creationTicket, patchTicket]) {
  if (ticket.j?.id) await call("DELETE", "/api/collections/upload_reservations/records/" + ticket.j.id, AH);
}
// 只清本次探针作品产生的事件。
for (const coll of ["mod_event_days", "mod_event_seen"]) {
  if (!rowId) continue;
  const filter = encodeURIComponent(`partId="${rowId}"`);
  const left = await call("GET", `/api/collections/${coll}/records?perPage=200&filter=${filter}`, AH);
  for (const r of left.j?.items || []) await call("DELETE", `/api/collections/${coll}/records/${r.id}`, AH);
}
for (const u of [A, B]) await call("DELETE", "/api/collections/users/records/" + u.id, AH);
const leftU = await call("GET", "/api/collections/users/records?perPage=50&filter=" + encodeURIComponent('email ~ "@probe.lemo.local"'), AH);
const leftP = await call("GET", "/api/collections/mod_parts/records?perPage=50&filter=" + encodeURIComponent(`title ~ "${TS}"`), AH);
const leftJ = [...(((await jobsOf(rowId)).j?.items) || []), ...(((await jobsOf(withKey.j?.id)).j?.items) || [])];
ok("探针数据清干净（账号 / 改件行 / 任务行）",
  (leftU.j?.items || []).length === 0 && (leftP.j?.items || []).length === 0 && leftJ.length === 0,
  `账号剩 ${(leftU.j?.items || []).length}，改件剩 ${(leftP.j?.items || []).length}，任务剩 ${leftJ.length}`);

console.log(bad === 0 ? "\nALL GREEN" : "\nFAILURES=" + bad);
process.exit(bad === 0 ? 0 : 1);

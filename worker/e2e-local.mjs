/**
 * M1-d worker 端到端自检（本地 PB + 本地文件 transport，**不依赖桶权限**）
 *   前置：backend/pocketbase.exe serve（迁移 1793770000 已应用）
 *   用法：node worker/e2e-local.mjs
 * 覆盖：领取 → 逐 stage 回写 → 成功落产物 → 产物可回读且网格数不变 →
 *       失败任务写 error → 崩溃自愈（running 退回 pending）→ 无任务时不空转。
 */
import { readFileSync, existsSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Pb } from "./pb.mjs";
import { makeIO, processGlb } from "./process.mjs";
import { makeLocalTransport } from "./transport-local.mjs";
import { mainLoop } from "./index.mjs";

const PB_URL = process.env.LEMO_PB_SERVER_URL || "http://127.0.0.1:8090";
const OUT = join(tmpdir(), "lemo-worker-out");
const TS = Date.now();
let bad = 0;
const ok = (n, c, e = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (e ? "  " + e : "")); };

mkdirSync(OUT, { recursive: true });
const SUP_PW = process.env.SUPERUSER_PASSWORD ?? "";
if (!SUP_PW) { console.error("SUPERUSER_PASSWORD env 缺失（与本地超管口令同值）"); process.exit(1); }
const pb = new Pb({ collection: "_superusers", baseUrl: PB_URL, identity: "admin@lemo.local", password: SUP_PW });
const transport = makeLocalTransport({ inDir: "E:/LEMO/public/models", outDir: OUT });
const io = await makeIO();

const adminTok = await (async () => {
  const r = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: "admin@lemo.local", password: SUP_PW }),
  });
  if (!r.ok) throw new Error("PB 登录失败——先跑 backend/pocketbase.exe serve");
  return (await r.json()).token;
})();
const AH = { Authorization: `Bearer ${adminTok}`, "Content-Type": "application/json" };
/* 前置清场：只删本自检前缀的历史任务（上一轮中断留下的），真实任务不碰 */
const pre = await (await fetch(`${PB_URL}/api/collections/upload_jobs/records?perPage=100`, { headers: AH })).json();
for (const r of (pre.items || []).filter((x) => String(x.partId).startsWith("part_"))) {
  await fetch(`${PB_URL}/api/collections/upload_jobs/records/${r.id}`, { method: "DELETE", headers: AH });
}
if ((pre.items || []).length) console.log(`前置清场：删除 ${pre.items.length} 条历史自检任务`);
const mkJob = async (body) => {
  const r = await fetch(`${PB_URL}/api/collections/upload_jobs/records`, { method: "POST", headers: AH, body: JSON.stringify(body) });
  return { s: r.status, j: await r.json() };
};
const getJob = async (id) => (await (await fetch(`${PB_URL}/api/collections/upload_jobs/records/${id}`, { headers: AH })).json());

/* 1) 正常件 */
const good = await mkJob({ partId: "part_demo", ownerId: "u_" + TS, status: "pending", inputKey: "lm01/parts.glb" });
ok("能建 pending 任务（超管通道）", good.s === 200, "status=" + good.s + " " + (good.j?.message || ""));
/* 2) 失败件：键不存在 */
const broken = await mkJob({ partId: "part_broken", ownerId: "u_" + TS, status: "pending", inputKey: "lm01/does-not-exist.glb" });
ok("能建第二条任务", broken.s === 200);
/* 3) 崩溃自愈件：停在 running */
const stale = await mkJob({ partId: "part_stale", ownerId: "u_" + TS, status: "running", stage: "optimize", inputKey: "lm01/parts.glb" });
ok("能建 running 僵尸任务", stale.s === 200);

const ran = await mainLoop({ pb, transport, io, maxJobs: 3, idleMs: 50 });
ok("循环跑完 3 件后退出", ran === 3, "实得 " + ran);

const jGood = await getJob(good.j.id);
ok("正常件 → succeeded", jGood.status === "succeeded", "status=" + jGood.status + " err=" + (jGood.error || ""));
ok("stage 收尾在 verify", jGood.stage === "verify", "stage=" + jGood.stage);
ok("originalBytes 记的是输入字节", Number(jGood.originalBytes) === readFileSync("E:/LEMO/public/models/lm01/parts.glb").length, "记=" + jGood.originalBytes);
ok("optimizedBytes 与产物文件一致", existsSync(join(OUT, jGood.outputKey)) && readFileSync(join(OUT, jGood.outputKey)).length === Number(jGood.optimizedBytes), "out=" + jGood.outputKey);
ok("产物键带版本且仍在同一路径下", /\.processed\.v1\.glb$/.test(jGood.outputKey || "") && (jGood.outputKey || "").startsWith("lm01/"), jGood.outputKey);

/* 产物回读：网格数必须还是 234（加工不许丢件） */
const back = await io.readBinary(readFileSync(join(OUT, jGood.outputKey)));
const nMesh = back.getRoot().listMeshes().length;
ok("产物可回读且网格数不变（234）", nMesh === 234, "实得 " + nMesh);
const rt = await processGlb(await makeIO(), readFileSync(join(OUT, jGood.outputKey)));
ok("产物再跑一遍链不炸（幂等可读）", rt.stats.outBytes > 0, "二次产物 " + rt.stats.outBytes + " B");

const jBroken = await getJob(broken.j.id);
ok("坏键件 → failed 且 error 有内容", jBroken.status === "failed" && /本地没有该对象/.test(jBroken.error || ""), "status=" + jBroken.status + " err=" + (jBroken.error || "").slice(0, 60));

const jStale = await getJob(stale.j.id);
ok("僵尸 running 被回收后仍跑完", jStale.status === "succeeded" && Number(jStale.attempts) >= 2, "status=" + jStale.status + " attempts=" + jStale.attempts);

const idle = await mainLoop({ pb, transport, io, maxIdlePasses: 1, idleMs: 50 });
ok("无任务时不空转（quick exit）", idle === 0, "跑了 " + idle + " 件");

/* 清理 */
for (const id of [good.j.id, broken.j.id, stale.j.id]) {
  await fetch(`${PB_URL}/api/collections/upload_jobs/records/${id}`, { method: "DELETE", headers: AH });
}
rmSync(OUT, { recursive: true, force: true });
const left = await (await fetch(`${PB_URL}/api/collections/upload_jobs/records?perPage=50`, { headers: AH })).json();
ok("任务表已清干净", (left.items || []).length === 0, "剩 " + (left.items || []).length);

console.log(bad === 0 ? "\nALL GREEN" : "\nFAILURES=" + bad);
process.exit(bad === 0 ? 0 : 1);

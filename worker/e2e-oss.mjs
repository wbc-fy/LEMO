/**
 * M1-d/① 云端端到端：真 OSS + 真 PB + 真加工（**不依赖容器**，一条命令跑完）
 *   前置：backend/pocketbase.exe serve --http=127.0.0.1:8099（该库已应用 1793770000）
 *   用法：node worker/e2e-oss.mjs
 * 链路：签 PUT 上传原始件 → 建 pending 任务 → worker 领取 → 从 OSS 拉 → 加工 →
 *       回传产物 → 回写 succeeded → 再把产物签 GET 读回并验网格数 → 全清。
 * 输出纪律：不打印 AK/SK，也不打印任何签名 URL（签名 = 限时能力凭据）。
 */
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import { Pb } from "./pb.mjs";
import { makeIO, processGlb } from "./process.mjs";
import { makeOssTransport } from "./transport-oss.mjs";
import { mainLoop } from "./index.mjs";

const PB_URL = "http://127.0.0.1:8099";
const SRC = "E:/LEMO/public/models/lm01/parts.glb";
const env = fs.readFileSync("E:/LEMO/.env", "utf8");
const V = (k) => env.split("\n").find((x) => x.startsWith(k + "="))?.slice(k.length + 1);
const ossEnv = { ak: V("OSS_MODS_AK"), sk: V("OSS_MODS_SK"), bucket: V("OSS_MODS_BUCKET"), endpoint: V("OSS_MODS_ENDPOINT") };
const TS = Date.now();
const PREFIX = "mod-parts/e2e-" + TS;

let bad = 0;
const ok = (n, c, e = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (e ? "  " + e : "")); };

const SUP_PW = process.env.SUPERUSER_PASSWORD ?? "";
if (!SUP_PW) { console.error("SUPERUSER_PASSWORD env 缺失（与本地超管口令同值）"); process.exit(1); }
const admin = await (await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ identity: "admin@lemo.local", password: SUP_PW }),
})).json();
if (!admin.token) { console.error("PB(8099) 登录失败——先起 pocketbase.exe serve --http=127.0.0.1:8099"); process.exit(2); }
const AH = { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" };

const transport = makeOssTransport(ossEnv);
console.log("transport =", transport.name);

/* 1) 把真实 4.35MB 原始件传进桶（走 worker 同一套签名通道，顺带验大文件 PUT） */
const inputKey = `${PREFIX}/parts.glb`;
const raw = readFileSync(SRC);
const t0 = Date.now();
await transport.put(inputKey, raw);
ok("原始件 PUT 上桶（4.35MB 大文件）", true, `${Date.now() - t0}ms`);

/* 2) 建任务 */
const job = await (await fetch(`${PB_URL}/api/collections/upload_jobs/records`, {
  method: "POST", headers: AH,
  body: JSON.stringify({ partId: "part_e2e", ownerId: "u_e2e", status: "pending", inputKey }),
})).json();
ok("任务建出 pending", Boolean(job.id) && job.status === "pending", job.message || "");

/* 3) 跑 worker（本地 node 进程，非容器） */
const io = await makeIO();
const ran = await mainLoop({ pb: new Pb({ collection: "_superusers", baseUrl: PB_URL, identity: "admin@lemo.local", password: SUP_PW }), transport, io, maxJobs: 1, idleMs: 50 });
ok("worker 跑完 1 件", ran === 1, "实得 " + ran);

/* 4) 断言任务终态 */
const done = await (await fetch(`${PB_URL}/api/collections/upload_jobs/records/${job.id}`, { headers: AH })).json();
ok("任务 → succeeded", done.status === "succeeded", "status=" + done.status + " err=" + (done.error || "").slice(0, 120));
ok("stage 收尾 verify", done.stage === "verify", "stage=" + done.stage);
ok("产物键 = 原始键 + .processed.v1.glb", done.outputKey === `${PREFIX}/parts.processed.v1.glb`, done.outputKey);
ok("originalBytes 记对", Number(done.originalBytes) === raw.length, done.originalBytes);

/* 5) 从桶里把产物读回来验（不是只看 worker 自己报的数） */
const outBytes = await transport.get(done.outputKey);
ok("产物可从 OSS 读回且字节数与库里一致", outBytes.length === Number(done.optimizedBytes), `读回=${outBytes.length} 库里=${done.optimizedBytes}`);
const backDoc = await (await makeIO()).readBinary(outBytes);
const meshes = backDoc.getRoot().listMeshes().length;
ok("产物网格数 234 不丢（云端往返后）", meshes === 234, "实得 " + meshes);
ok("压缩比落在 15% 上下", outBytes.length / raw.length < 0.2, ((100 * outBytes.length) / raw.length).toFixed(1) + "%");

/* 6) 全清：产物、原始件、任务 */
for (const k of [done.outputKey, inputKey]) {
  const exp = Math.floor(Date.now() / 1000) + 300;
  const sts = ["DELETE", "", "", String(exp), `/${ossEnv.bucket}/${k}`].join("\n");
  const sig = encodeURIComponent(createHmac("sha1", ossEnv.sk).update(sts, "utf8").digest("base64"));
  const u = `https://${ossEnv.bucket}.${ossEnv.endpoint}/${k.split("/").map(encodeURIComponent).join("/")}?OSSAccessKeyId=${encodeURIComponent(ossEnv.ak)}&Expires=${exp}&Signature=${sig}`;
  const r = await fetch(u, { method: "DELETE" });
  ok(`清理 ${k.split("/").pop()}`, r.status === 204 || r.status === 200, "status=" + r.status);
}
await fetch(`${PB_URL}/api/collections/upload_jobs/records/${job.id}`, { method: "DELETE", headers: AH });
const left = await (await fetch(`${PB_URL}/api/collections/upload_jobs/records?perPage=50`, { headers: AH })).json();
ok("任务表无残留", (left.items || []).length === 0, "剩 " + (left.items || []).length);

console.log(bad === 0 ? "\nALL GREEN" : "\nFAILURES=" + bad);
process.exit(bad === 0 ? 0 : 1);

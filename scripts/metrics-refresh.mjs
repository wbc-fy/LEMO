/** 指标台账一键刷新：ssh 服务器 shell 取聚合数（超管 token 只留在服务器 shell），
 *  重写 docs/planning/METRICS.md 的 LIVE 块。只回显计数/payload 摘要，凭据不进对话不进 git。
 *  用法：node scripts/metrics-refresh.mjs（本地跑）；跑完随当批 commit 一起交。 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const remote = `cd /opt/lemo && E=$(sed -n 's/^SUPERUSER_EMAIL=//p' .env | head -1) && P=$(sed -n 's/^SUPERUSER_PASSWORD=//p' .env | head -1) && TOK=$(curl -s -X POST http://127.0.0.1:8090/api/collections/_superusers/auth-with-password -H 'Content-Type: application/json' -d "{\\"identity\\":\\"$E\\",\\"password\\":\\"$P\\"}" | sed -n 's/.*"token":"\\([^"]*\\)".*/\\1/p') && ti() { curl -s -H "Authorization: Bearer $TOK" "http://127.0.0.1:8090/api/collections/$1/records?perPage=1&filter=$2" | sed -n 's/.*"totalItems":\\([0-9]*\\).*/\\1/p'; } && echo "USERS=$(ti users '')" && echo "POSTS=$(ti posts '')" && echo "PARTS_PUB=$(ti mod_parts 'status%3D%22published%22')" && echo "PARTS_GLB=$(ti mod_parts 'glbKey!%3D%22%22')" && echo "PARTS_PUBGLB=$(ti mod_parts 'status%3D%22published%22%20%26%26%20glbKey!%3D%22%22')" && echo "JOBS_P=$(ti upload_jobs 'status%3D%22pending%22')" && echo "JOBS_R=$(ti upload_jobs 'status%3D%22running%22')" && echo "JOBS_S=$(ti upload_jobs 'status%3D%22succeeded%22')" && echo "JOBS_F=$(ti upload_jobs 'status%3D%22failed%22')" && echo "JOBS_W=$(ti upload_jobs 'status%3D%22swept%22')" && echo "OPS=$(curl -s -H "Authorization: Bearer $TOK" 'http://127.0.0.1:8090/api/collections/ops_snapshots/records?perPage=1&filter=kind%3D%22observe%22&sort=-created&fields=payload' | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin)["items"][0]["payload"],ensure_ascii=False))')" && echo "DRILL=$(curl -s -H "Authorization: Bearer $TOK" 'http://127.0.0.1:8090/api/collections/ops_snapshots/records?perPage=1&filter=kind%3D%22drill%22&sort=-created&fields=payload' | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin)["items"][0]["payload"],ensure_ascii=False))')" && echo "EVENTS=$(curl -s -H "Authorization: Bearer $TOK" 'http://127.0.0.1:8090/api/collections/mod_event_days/records?perPage=500&fields=kind,persons,total' | python3 -c 'import json,sys,collections
agg=collections.defaultdict(lambda:[0,0])
for i in json.load(sys.stdin)["items"]:
    a=agg[i["kind"]]; a[0]+=i["persons"]; a[1]+=i["total"]
print(json.dumps(dict(agg)))')" && echo "SHA=$(git rev-parse --short HEAD)" && echo "TS=$(date -u +%Y-%m-%dT%H:%M:%SZ)"`;
const r = spawnSync("ssh", ["root@60.205.4.163", remote], { encoding: "utf8", timeout: 120000 });
if (r.status !== 0) {
  console.error("REFRESH FAIL ssh status=" + r.status + " " + (r.stderr || "").slice(0, 200));
  process.exit(1);
}
const kv = {};
for (const line of (r.stdout || "").split("\n")) {
  const i = line.indexOf("=");
  if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1);
}
const need = ["USERS", "POSTS", "PARTS_PUB", "PARTS_GLB", "PARTS_PUBGLB", "OPS", "DRILL", "SHA", "TS"];
for (const k of need) {
  if (!kv[k]) { console.error("REFRESH FAIL missing " + k); process.exit(1); }
}
const ops = JSON.parse(kv.OPS);
const drill = JSON.parse(kv.DRILL);
let events = {};
try { events = JSON.parse(kv.EVENTS || "{}"); } catch { events = {}; }
const n = Number(kv.PARTS_GLB), m = Number(kv.PARTS_PUBGLB);
const conv = n > 0 ? Math.round((m / n) * 100) + `%（${m}/${n}）` : "—（无传过文件的件）";
const ev = (k) => (events[k] ? `${events[k][0]} 累计日人次 / ${events[k][1]} 次` : "0");
const jobs = (ops.jobs ?? {});
const live = [
  `刷新时点：${kv.TS} · 服务器 HEAD ${kv.SHA} · 来源 scripts/metrics-refresh.mjs（ssh 聚合，凭据不出服务器）`,
  "",
  "| 指标 | 值 | 来源 |",
  "| --- | --- | --- |",
  `| 注册用户 | ${kv.USERS} | users totalItems（公开读） |`,
  `| 已发布帖子 | ${kv.POSTS} | posts listRule=published |`,
  `| 已发布改件 / 其中传过模型文件 | ${kv.PARTS_PUB} / ${kv.PARTS_GLB} | mod_parts 服务端 filter |`,
  `| 上传→发布转化（推导） | ${conv} | 已发布且传过文件 ÷ 传过文件（含草稿），件数口径 |`,
  `| 加工队列 排/加/成/败/清 | ${kv.JOBS_P}/${kv.JOBS_R}/${kv.JOBS_S}/${kv.JOBS_F}/${kv.JOBS_W} | upload_jobs 超管计数 |`,
  `| 队列最老等待 | ${ops.oldestPendingWaitSec ?? 0}s | observe payload |`,
  `| 源站流量 reqs/bytes | ${ops.traffic ?? "—"} | observe（caddy 日志按 host 聚合） |`,
  `| 容器内存快照 | ${ops.containers ?? "—"} | observe（docker stats 瞬时） |`,
  `| 最新备份 | ${ops.backupLatest ?? "—"} | observe |`,
  `| CDN 回源/证书 | ${ops.cdn ?? "—"} | observe |`,
  `| 最近演练 | ${drill.durationSec ?? "—"}s · match=${drill.match} · fileRefOk=${drill.fileRefOk} · 计数 ${JSON.stringify(drill.counts ?? {})} | drill payload |`,
  `| 跳店事件 | ${ev("jump")} | mod_event_days 全作者求和（超管） |`,
  `| 下载事件 | ${ev("download")} | 同上 |`,
  `| 体验打开 / 完成 | ${ev("experience_open")} / ${ev("experience")} | 同上；完成率=完成÷打开（推导） |`,
].join("\n");
const docPath = path.join(root, "docs", "planning", "METRICS.md");
const doc = fs.readFileSync(docPath, "utf8");
const START = "<!-- METRICS:LIVE:START -->";
const END = "<!-- METRICS:LIVE:END -->";
const a = doc.indexOf(START), b = doc.indexOf(END);
if (a < 0 || b < 0) { console.error("REFRESH FAIL markers missing"); process.exit(1); }
fs.writeFileSync(docPath, doc.slice(0, a + START.length) + "\n" + live + "\n" + doc.slice(b));
console.log("REFRESH OK | " + kv.TS + " | sha=" + kv.SHA + " | conv=" + conv);
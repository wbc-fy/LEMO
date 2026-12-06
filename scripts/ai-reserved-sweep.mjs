/**
 * AI 用量运维：长期 reserved 请求对账（P2 最后一批）。
 *
 * 只做识别 + 标记，不写 token、不改计费：
 *   - 调用 PB 的 /api/lemo/agent/usage/reconcile（内部密钥）；
 *   - 输出"扫描 / 标记 / 最老分钟数 / 样例"，任一 >0 建议接告警。
 *
 * 用法（服务器或本机，指向目标 PB）：
 *   PB_BASE=http://127.0.0.1:8090 LEMO_INTERNAL_SECRET=… node scripts/ai-reserved-sweep.mjs [--min-age 30]
 *
 * 退出码：0 = 正常（无论是否标记）；2 = 配置缺失；1 = 调用失败。
 */
const args = process.argv.slice(2);
const opt = (name, fallback = "") => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const base = (process.env.PB_BASE || process.env.LEMO_PB_SERVER_URL || "").replace(/\/+$/, "");
const secret = process.env.LEMO_INTERNAL_SECRET || "";
if (!base || !secret) {
  console.error("缺少 PB_BASE / LEMO_INTERNAL_SECRET：拒绝在无凭据的情况下对账。");
  process.exit(2);
}

const minAgeMinutes = Number(opt("min-age", "30")) || 30;
const res = await fetch(base + "/api/lemo/agent/usage/reconcile", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Lemo-Internal-Key": secret },
  body: JSON.stringify({ minAgeMinutes }),
});
const body = await res.json().catch(() => null);
if (!res.ok || !body?.ok) {
  console.error("AI 对账失败 status=" + res.status + " " + JSON.stringify(body).slice(0, 200));
  process.exit(1);
}

console.log(
  `AI 长期 reserved 对账：扫描 ${body.scanned} 行，标记 abandoned ${body.abandoned} 行，最老 ${body.oldestMinutes} 分钟（阈值 ${body.minAgeMinutes} 分钟）`
);
if (body.samples?.length) {
  for (const s of body.samples) console.log(`  样例 requestId=${s.requestId} age=${s.ageMinutes}m`);
}
if (body.abandoned > 0) {
  console.log("提示：出现 abandoned 说明有请求扣了额度但没结算完，建议接入告警并查 worker/网关崩溃日志。");
  /* 告警接入点：--alert-cmd "<命令>"，只通过环境变量传计数，不传用户标识；
     命令失败不改变巡检结论（退出码仍为 0）。 */
  const flagIndex = process.argv.indexOf("--alert-cmd");
  const alertCmd = flagIndex >= 0 ? process.argv[flagIndex + 1] : "";
  if (alertCmd) {
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(alertCmd, {
      shell: true,
      env: { ...process.env, LEMO_ABANDONED: String(body.abandoned), LEMO_OLDEST_MINUTES: String(body.oldestMinutes) },
      stdio: "inherit",
    });
    if (r.status !== 0) console.error("告警命令失败 status=" + r.status + "（不影响巡检结论）");
  }
}

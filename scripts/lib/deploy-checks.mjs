/**
 * 部署检查的纯逻辑 + 远程协议（P2 最后一批 · 紧急修复）。
 *
 * 远程协议（统一）：
 *   - 每条远程命令由 `wrapRemote()` 统一追加 `; echo __SSH_OK__`，
 *     没有这个标记 = SSH/命令通道失败（≠ 配置失败）；
 *   - 体检脚本自己的产出是 `DEPLOY_PREFLIGHT=ok|fail` + `PREFLIGHT_FAIL=n`，
 *     退出码只用 0 / 91；
 *   - 调用方据此区分两类失败：**SSH 失败**（连不上/命令没跑完）与**配置失败**（91）。
 *
 * 这些是"字符串协议 + POSIX sh"，必须能被真实 shell 执行验证，
 * 所以所有检查都在 tests/scripts/deploy-shell.test.ts 里用 fake docker/curl 跑。
 */

import { buildComposeStructureCheck, buildPostDeployPortCheck } from "./compose-structure.mjs";

/**
 * R-06/R-07/R-08/R-19：校验 **docker compose 解析后** 的安全环境，而不是只看 .env 原文。
 * 这样 compose 默认值/插值/缺失变量导致的“原文有、容器没收到”会在部署前暴露。
 * 只输出键名/失败标记，不输出任何值。
 */
export function buildComposeSecurityEnvCheck() {
  return [
    'CFG_SEC=$(mktemp); docker compose config --format json > "$CFG_SEC" 2>/dev/null; SEC_RC=$?',
    'if [ "$SEC_RC" -ne 0 ] || [ ! -s "$CFG_SEC" ]; then',
    '  pf 0 "compose 解析后安全配置" "docker compose config 失败"',
    'else',
    '  SEC_OUT=$(python3 - "$CFG_SEC" <<\'PY\'',
    'import json,sys',
    'try:',
    '    cfg=json.load(open(sys.argv[1],encoding="utf-8"))',
    'except Exception as e:',
    '    print("PARSE_FAIL",e); sys.exit(0)',
    'services=cfg.get("services") or {}',
    'def val(svc,key):',
    '    env=(services.get(svc) or {}).get("environment") or {}',
    '    v=env.get(key,"")',
    '    return "" if v is None else str(v)',
    'errs=[]',
    'if val("pocketbase","LEMO_SECURITY_STRICT") != "1": errs.append("pocketbase:security-strict")',
    'if val("pocketbase","LEMO_ALLOW_DEMO") == "1": errs.append("pocketbase:allow-demo")',
    'if val("pocketbase","LEMO_RATE_LIMITS_ENABLED") != "1": errs.append("pocketbase:rate-limits")',
    /* R-12 复审：LEMO_LIMIT_WINDOW_SCALE 是测试专用窗口缩放（生产设了等于把限流窗口缩没）。
       只允许空（默认=1）或 1；其余值一律配置失败。 */
    'if val("pocketbase","LEMO_LIMIT_WINDOW_SCALE").strip() not in ("", "1"): errs.append("pocketbase:limit-window-scale")',
    'if val("pocketbase","ADMIN_USER_ID") == "" or len(val("pocketbase","ADMIN_USER_ID")) != 15: errs.append("pocketbase:admin-id")',
    'ts=val("pocketbase","TURNSTILE_SECRET")',
    'if ts == "" or ts.startswith("<"): errs.append("pocketbase:turnstile")',
    'if val("web","LEMO_SECURITY_STRICT") != "1": errs.append("web:security-strict")',
    'if val("web","TURNSTILE_SECRET") == "": errs.append("web:turnstile")',
    'if "caddy" in services:',
    '    aips=val("caddy","LEMO_ADMIN_ALLOW_IPS")',
    '    if aips == "" or "<" in aips or "0.0.0.0/0" in aips or "::/0" in aips: errs.append("caddy:admin-ips")',
    'if "backup" in services:',
    '    bak=val("backup","LEMO_BACKUP_ACL_VERIFIED")',
    /* backup 容器实际消费的是 rclone 命名（RCLONE_CONFIG_OSS_*）；OSS_BACKUP_* 只是 .env 习惯名。
       两者都接受，避免"配置齐全但预检永远 FAIL"的死锁。 */
    '    bak_ak=val("backup","OSS_BACKUP_AK") or val("backup","RCLONE_CONFIG_OSS_ACCESS_KEY_ID")',
    '    bak_sk=val("backup","OSS_BACKUP_SK") or val("backup","RCLONE_CONFIG_OSS_SECRET_ACCESS_KEY")',
    '    bak_b=val("backup","OSS_BUCKET")',
    '    if bak != "1" or not bak_ak or bak_ak.startswith("<") or not bak_sk or bak_sk.startswith("<") or not bak_b or bak_b.startswith("<"): errs.append("backup:verified")',
    'print("OK" if not errs else "ERR " + ";".join(errs[:10]))',
    'PY',
    '  )',
    '  case "$SEC_OUT" in',
    '    OK) pf 1 "compose 解析后安全配置与 .env 一致" ;;',
    '    PARSE_FAIL*) pf 0 "compose 解析后安全配置" "$SEC_OUT" ;;',
    '    *) pf 0 "compose 解析后安全配置与 .env 一致" "$SEC_OUT" ;;',
    '  esac',
    'fi',
    'rm -f "$CFG_SEC"',
  ].join("\n");
}

/** 部署退出码（与 docs/RELEASE-CHECKLIST.md 必须一致） */
export const DEPLOY_EXIT = {
  ok: 0,
  ssh: 2,
  cd: 90,
  config: 91,
  version: 92,
  buildPocketBase: 93,
  buildWeb: 94,
  imageMissing: 96,
};

/** Compose 默认值（与 docker-compose.yml 的 ${VAR:-default} 对齐） */
export const COMPOSE_DEFAULTS = {
  PB_PORT: "8090",
  WEB_PORT: "3000",
  HOST_BIND: "127.0.0.1",
  OSS_BUCKET: "lemo-backup-hb2",
};

export const SSH_OK = "__SSH_OK__";

/** 统一包装远程命令：输出里必须带 __SSH_OK__ 才算"命令通道正常" */
export function wrapRemote(cmd) {
  const body = String(cmd || "").replace(/\s+$/, "");
  /* 关键：body 里可能有 exit（体检失败 exit 91）。直接追加 echo 会永远不执行，
     所以放进子 shell 执行、捕获状态，再打标记；通道本身恒 exit 0，
     由调用方按 DEPLOY_PREFLIGHT=ok|fail（以及 rc）判断业务结论。 */
  return "(\n" + body + "\n); __lemo_rc=$?; echo \"" + SSH_OK + " rc=$__lemo_rc\"; exit 0";
}

/** 远程输出是否证明命令真的跑完了（否则是 SSH 失败，不是配置失败） */
export function hasSshOk(output) {
  return String(output || "").includes(SSH_OK);
}

/** 计数：避免 `grep -c ... || echo 0` 在零匹配时输出 "0\n0" */
function countExpr(pattern, file = ".env") {
  /* grep -c 零匹配时打印 0 且退出码 1；用 `| head -1` 只留一个数字 */
  return `$(grep -c "${pattern}" ${file} 2>/dev/null | head -1)`;
}

/**
 * 服务器端体检脚本（POSIX sh）。只读 `.env` / `docker-compose.yml` / `docker compose config`，
 * 不回显任何密钥值；退出码 0 通过 / 91 失败。
 */
export function buildServerPreflight() {
  return [
    "PREFLIGHT_FAIL=0; PREFLIGHT_TOTAL=0",
    'pf() { PREFLIGHT_TOTAL=$((PREFLIGHT_TOTAL+1)); if [ "$1" = "1" ]; then echo "  PASS  $2${3:+ — $3}"; else echo "  FAIL  $2${3:+ — $3}"; PREFLIGHT_FAIL=$((PREFLIGHT_FAIL+1)); fi; }',
    'VAL() { sed -n "s/^$1=//p" .env 2>/dev/null | head -1 | tr -d "\\r" | sed "s/^[[:space:]]*//;s/[[:space:]]*$//"; }',
    'LEN() { VAL "$1" | wc -c | tr -d " "; }',
    'PB_PORT=$(VAL PB_PORT); [ -n "$PB_PORT" ] || PB_PORT="' + COMPOSE_DEFAULTS.PB_PORT + '"',
    'WEB_PORT=$(VAL WEB_PORT); [ -n "$WEB_PORT" ] || WEB_PORT="' + COMPOSE_DEFAULTS.WEB_PORT + '"',
    'HOST_BIND=$(VAL HOST_BIND); [ -n "$HOST_BIND" ] || HOST_BIND="' + COMPOSE_DEFAULTS.HOST_BIND + '"',
    'OSS_BUCKET_VAL=$(VAL OSS_BUCKET); [ -n "$OSS_BUCKET_VAL" ] || OSS_BUCKET_VAL="' + COMPOSE_DEFAULTS.OSS_BUCKET + '"',
    "PROFILES=$(VAL COMPOSE_PROFILES)",
    'echo "── 服务器端配置体检（只读 .env，不回显密钥）──"',
    /* --- Compose 查询：失败必须算失败，不能当成"没有服务" --- */
    'SERVICES=$(docker compose config --services 2>/dev/null)',
    'if [ -n "$SERVICES" ]; then pf 1 "compose 配置可解析" "$(echo "$SERVICES" | tr "\\n" "," )"; else pf 0 "compose 配置可解析" "docker compose config 失败或未启用"; fi',
    buildComposeStructureCheck(),
    buildComposeSecurityEnvCheck(),
    /* --- 数据面：http(s) + 生产禁止明文 + 禁止 PB 直接公网暴露 --- */
    "PB_URL=$(VAL NEXT_PUBLIC_POCKETBASE_URL)",
    'case "$PB_URL" in http://*|https://*) pf 1 "数据面地址是 http(s)" ;; *) pf 0 "数据面地址是 http(s)" "$PB_URL" ;; esac',
    'case "$PB_URL" in https://*) pf 1 "数据面使用 https" ;; *) pf 0 "数据面使用 https（生产禁止明文 http）" "$PB_URL" ;; esac',
    'case "$PB_URL" in *localhost*|*127.0.0.1*) pf 0 "数据面不是 localhost" "$PB_URL" ;; *) pf 1 "数据面不是 localhost" ;; esac',
    'case "$HOST_BIND" in 127.0.0.1|localhost) pf 1 "PB 端口未直接公网暴露" "HOST_BIND=$HOST_BIND" ;; *) pf 0 "PB 端口未直接公网暴露" "HOST_BIND=$HOST_BIND（实际绑定，proxy 不改变端口映射）" ;; esac',
    /* --- 模式与口令 --- */
    'BACKEND=$(VAL NEXT_PUBLIC_LEMO_BACKEND); [ -n "$BACKEND" ] || BACKEND=auto',
    'case "$BACKEND" in auto|pocketbase) pf 1 "后端模式合法" "$BACKEND" ;; *) pf 0 "后端模式合法（mock 不得上生产）" "$BACKEND" ;; esac',
    '[ "$(LEN SUPERUSER_PASSWORD)" -ge 16 ] && pf 1 "超管口令长度 ≥ 16" || pf 0 "超管口令长度 ≥ 16"',
    '[ "$(LEN LEMO_INTERNAL_SECRET)" -ge 24 ] && pf 1 "内部密钥长度 ≥ 24" || pf 0 "内部密钥长度 ≥ 24"',
    /* --- R-01/R-06/R-07/R-08/R-19：生产安全基线 --- */
    '[ "$(VAL LEMO_SECURITY_STRICT)" = "1" ] && pf 1 "生产严格模式已开启" || pf 0 "生产严格模式已开启"',
    '[ "$(VAL LEMO_ALLOW_DEMO)" = "1" ] && pf 0 "生产未开启 demo" || pf 1 "生产未开启 demo"',
    '[ -z "$(VAL NEXT_PUBLIC_LEMO_DEMO_PASSWORD)" ] && pf 1 "生产未内联 demo 口令" || pf 0 "生产未内联 demo 口令"',
    'TS=$(VAL TURNSTILE_SECRET); if [ -n "$TS" ] && [ "${TS#<}" = "$TS" ]; then pf 1 "生产 Turnstile 已配置"; else pf 0 "生产 Turnstile 已配置"; fi',
    '[ "$(VAL LEMO_RATE_LIMITS_ENABLED)" = "1" ] && pf 1 "生产限流已开启" || pf 0 "生产限流已开启"',
    'AID=$(VAL ADMIN_USER_ID); if [ "${#AID}" -eq 15 ]; then pf 1 "生产管理员绑定 users.id"; else pf 0 "生产管理员绑定 users.id"; fi',
    'AIPS=$(VAL LEMO_ADMIN_ALLOW_IPS); if [ -n "$AIPS" ] && ! echo "$AIPS" | grep -q "<" && ! echo "$AIPS" | grep -Eq "(^| )(0\\.0\\.0\\.0/0|::/0)( |$)"; then pf 1 "/_/ 来源白名单已收紧"; else pf 0 "/_/ 来源白名单已收紧"; fi',
    '[ "$(VAL LEMO_BACKUP_ACL_VERIFIED)" = "1" ] && pf 1 "备份桶 ACL/SSE 已人工核查" || pf 0 "备份桶 ACL/SSE 已人工核查"',
    '[ "$(VAL LEMO_INTERNAL_ALLOW_OPEN)" = "1" ] && pf 0 "开发放行开关未开启" || pf 1 "开发放行开关未开启"',
    'FAULTS=' + countExpr("^LEMO_FAULT_[A-Z_]*=.") + '; [ -n "$FAULTS" ] || FAULTS=0',
    '[ "$FAULTS" = "0" ] && pf 1 "无故障注入变量残留" || pf 0 "无故障注入变量残留" "$FAULTS 个"',
    /* --- OSS / 备份（OSS_BUCKET 允许用 compose 默认值） --- */
    'OSS_N=' + countExpr("^OSS_MODS_\\(AK\\|SK\\|BUCKET\\|ENDPOINT\\)=.") + '; [ -n "$OSS_N" ] || OSS_N=0',
    'if [ "$OSS_N" = "0" ] || [ "$OSS_N" = "4" ]; then pf 1 "改件 OSS 配置要么全配要么全空" "$OSS_N/4"; else pf 0 "改件 OSS 配置要么全配要么全空" "$OSS_N/4"; fi',
    'BK_N=' + countExpr("^OSS_BACKUP_\\(AK\\|SK\\)=.") + '; [ -n "$BK_N" ] || BK_N=0',
    'if [ "$BK_N" = "2" ] && [ -n "$OSS_BUCKET_VAL" ]; then pf 1 "备份异地凭据完整" "bucket=$OSS_BUCKET_VAL"; else pf 0 "备份异地凭据完整" "ak/sk=$BK_N/2 bucket=$OSS_BUCKET_VAL"; fi',
    /* --- 端口 / 绑定 --- */
    '[ "$PB_PORT" = "$WEB_PORT" ] && pf 0 "PB 与 Web 端口不冲突" "$PB_PORT" || pf 1 "PB 与 Web 端口不冲突" "PB=$PB_PORT WEB=$WEB_PORT"',
    'if [ "$HOST_BIND" = "0.0.0.0" ]; then echo "$PROFILES" | grep -q proxy && pf 1 "公网绑定走反代" "0.0.0.0 + proxy" || pf 0 "公网绑定走反代" "0.0.0.0 且未启用 proxy"; else pf 1 "公网绑定走反代" "HOST_BIND=$HOST_BIND"; fi',
    /* --- worker --- */
    'if [ -n "$SERVICES" ] && echo "$SERVICES" | grep -qx worker; then if [ "$OSS_N" = "4" ]; then pf 1 "worker 启用时 OSS 凭据齐全"; else pf 0 "worker 启用时 OSS 凭据齐全" "$OSS_N/4"; fi; fi',
    /* --- AI：启用才要求密钥与 https 基址 --- */
    'AI_ON=$(VAL LEMO_AGENT_ENABLED)',
    'if [ "$AI_ON" = "true" ]; then AI_KEY=$(VAL LEMO_AI_API_KEY); [ -n "$AI_KEY" ] && pf 1 "AI 通道已配置密钥" || pf 0 "AI 通道已配置密钥"; AI_URL=$(VAL LEMO_AI_BASE_URL); if [ -z "$AI_URL" ]; then pf 1 "AI 基址为 https（留空=官方默认）"; else case "$AI_URL" in https://*) pf 1 "AI 基址为 https" ;; *) pf 0 "AI 基址为 https" "$AI_URL" ;; esac; fi; fi',
    'echo "PREFLIGHT_FAIL=$PREFLIGHT_FAIL"',
    'echo "PREFLIGHT_TOTAL=$PREFLIGHT_TOTAL"',
    'if [ "$PREFLIGHT_FAIL" = "0" ]; then echo "DEPLOY_PREFLIGHT=ok"; exit 0; fi',
    `echo "DEPLOY_PREFLIGHT=fail"; exit ${DEPLOY_EXIT.config}`,
  ].join("\n");
}

/** 生成 HTTP 健康检查片段（PB 契约：{"code":200,"message":"API is healthy.",...}） */
export function buildHealthCheck() {
  return [
    'echo "── HTTP 健康检查（回环，有限重试）──"',
    /* 独立远程 shell：这里必须自带读取器，不能依赖别段定义的函数 */
    'hv() { sed -n "s/^$1=//p" .env 2>/dev/null | head -1 | tr -d "\\r"; }',
    'PB_PORT=$(hv PB_PORT); [ -n "$PB_PORT" ] || PB_PORT="' + COMPOSE_DEFAULTS.PB_PORT + '"',
    'WEB_PORT=$(hv WEB_PORT); [ -n "$WEB_PORT" ] || WEB_PORT="' + COMPOSE_DEFAULTS.WEB_PORT + '"',
    "pb_ok=0; i=0; body=''",
    "while [ $i -lt 12 ]; do",
    '  body=$(curl -fsS -m 5 "http://127.0.0.1:$PB_PORT/api/health" 2>/dev/null || true)',
    '  if echo "$body" | grep -q \'"code":200\'; then if echo "$body" | grep -qi healthy; then pb_ok=1; break; fi; fi',
    "  i=$((i+1)); sleep 3",
    "done",
    'PB_URL="http://127.0.0.1:$PB_PORT/api/health"',
    'if [ "$pb_ok" = "1" ]; then echo "✓ PB $PB_URL: $body"; else echo "✗ PB $PB_URL 未达契约（12 次重试后仍失败）"; GATE_FAIL=1; fi',
    "web_ok=0; i=0; code=000",
    "while [ $i -lt 12 ]; do",
    '  code=$(curl -s -o /dev/null -w \'%{http_code}\' -m 10 "http://127.0.0.1:$WEB_PORT/" 2>/dev/null || echo 000)',
    '  [ "$code" = "200" ] && { web_ok=1; break; }',
    "  i=$((i+1)); sleep 3",
    "done",
    'WEB_URL="http://127.0.0.1:$WEB_PORT/"',
    'if [ "$web_ok" = "1" ]; then echo "✓ Web $WEB_URL HTTP 200"; else echo "✗ Web $WEB_URL HTTP $code（12 次重试后仍失败）"; GATE_FAIL=1; fi',
    buildPostDeployPortCheck(),
  ].join("\n");
}

/** 解析体检输出：区分"命令通道失败"与"配置失败" */
export function parseServerPreflight(output) {
  const text = String(output || "");
  const ok = /DEPLOY_PREFLIGHT=ok/.test(text) && /PREFLIGHT_FAIL=0\b/.test(text);
  const rc = Number((/rc=(\d+)/.exec(text) || [])[1] || 0);
  return {
    sshOk: hasSshOk(text),
    rc,
    ok,
    failed: Number((/PREFLIGHT_FAIL=(\d+)/.exec(text) || [])[1] || 0),
    total: Number((/PREFLIGHT_TOTAL=(\d+)/.exec(text) || [])[1] || 0),
    text,
  };
}

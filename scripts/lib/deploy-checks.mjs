/**
 * 部署检查的纯逻辑（可单测，P2 最后一批 · 复审）。
 *
 * 为什么单独一个文件：
 *   - **服务器体检**必须检查目标机真实 `.env`，但生产密钥不能复制到开发机。
 *     做法 = 远程 POSIX sh 就地检查、只回 PASS/FAIL 与条数，不回值；
 *   - 这些检查是**字符串协议**（退出码 + 关键字），最容易写错又无法本地跑，
 *     所以把生成/解析逻辑抽成纯函数，用单测锁死。
 */

/** 部署退出码（与 docs/RELEASE-CHECKLIST.md 必须一致） */
export const DEPLOY_EXIT = {
  ok: 0,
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
};

/**
 * 生成服务器端体检脚本（POSIX sh）。只读 `.env` 与 `docker compose config`，
 * **不打印任何密钥值**，只输出 PASS/FAIL。退出码：0 通过 / 91 失败。
 */
export function buildServerPreflight() {
  return [
    "PREFLIGHT_FAIL=0",
    'pf() { if [ "$1" = "1" ]; then echo "  PASS  $2${3:+ — $3}"; else echo "  FAIL  $2${3:+ — $3}"; PREFLIGHT_FAIL=$((PREFLIGHT_FAIL+1)); fi; }',
    'HAS() { grep -q "^$1=" .env 2>/dev/null; }',
    'VAL() { sed -n "s/^$1=//p" .env 2>/dev/null | head -1; }',
    'LEN() { VAL "$1" | tr -d "\\r" | wc -c | tr -d " "; }',
    /* 远程脚本里没有 preflight 的 VAL 助手，这里自带一个只读 .env 的读取器 */
    'hv() { sed -n "s/^$1=//p" .env 2>/dev/null | head -1; }',
    'PB_PORT=$(hv PB_PORT); [ -n "$PB_PORT" ] || PB_PORT="' + COMPOSE_DEFAULTS.PB_PORT + '"',
    'WEB_PORT=$(hv WEB_PORT); [ -n "$WEB_PORT" ] || WEB_PORT="' + COMPOSE_DEFAULTS.WEB_PORT + '"',
    'HOST_BIND=$(VAL HOST_BIND); [ -n "$HOST_BIND" ] || HOST_BIND="' + COMPOSE_DEFAULTS.HOST_BIND + '"',
    "PROFILES=$(VAL COMPOSE_PROFILES)",
    "SERVICES=$(docker compose config --services 2>/dev/null || true)",
    'echo "── 服务器端配置体检（只读 .env，不回显密钥）──"',
    "PB_URL=$(VAL NEXT_PUBLIC_POCKETBASE_URL)",
    'echo "$PB_URL" | grep -Eq \'^https?://\' && pf 1 "数据面地址是 http(s)" || pf 0 "数据面地址是 http(s)" "$PB_URL"',
    'echo "$PB_URL" | grep -Eq \'(^|[/:])(localhost|127\\.0\\.0\\.1)([:/]|$)\' && pf 0 "数据面不是 localhost（公网直连）" "$PB_URL" || pf 1 "数据面不是 localhost（公网直连）"',
    "BACKEND=$(VAL NEXT_PUBLIC_LEMO_BACKEND); [ -n \"$BACKEND\" ] || BACKEND=auto",
    'case "$BACKEND" in auto|pocketbase) pf 1 "后端模式合法" "$BACKEND" ;; *) pf 0 "后端模式合法（mock 不得上生产）" "$BACKEND" ;; esac',
    '[ "$(LEN SUPERUSER_PASSWORD)" -ge 16 ] && pf 1 "超管口令长度 ≥ 16" || pf 0 "超管口令长度 ≥ 16"',
    '[ "$(LEN LEMO_INTERNAL_SECRET)" -ge 24 ] && pf 1 "内部密钥长度 ≥ 24" || pf 0 "内部密钥长度 ≥ 24"',
    '[ "$(VAL LEMO_INTERNAL_ALLOW_OPEN)" = "1" ] && pf 0 "开发放行开关未开启" || pf 1 "开发放行开关未开启"',
    'FAULTS=$(grep -c "^LEMO_FAULT_[A-Z_]*=." .env 2>/dev/null || echo 0)',
    '[ "$FAULTS" = "0" ] && pf 1 "无故障注入变量残留" || pf 0 "无故障注入变量残留" "$FAULTS 个"',
    'OSS_N=$(grep -c "^OSS_MODS_\\(AK\\|SK\\|BUCKET\\|ENDPOINT\\)=." .env 2>/dev/null || echo 0)',
    'if [ "$OSS_N" = "0" ] || [ "$OSS_N" = "4" ]; then pf 1 "改件 OSS 配置要么全配要么全空" "$OSS_N/4"; else pf 0 "改件 OSS 配置要么全配要么全空" "$OSS_N/4"; fi',
    'BK_N=$(grep -c "^OSS_BACKUP_\\(AK\\|SK\\)=.\\|^OSS_BUCKET=." .env 2>/dev/null || echo 0)',
    '[ "$BK_N" = "3" ] && pf 1 "备份异地凭据完整" "$BK_N/3" || pf 0 "备份异地凭据完整" "$BK_N/3"',
    '[ "$PB_PORT" = "$WEB_PORT" ] && pf 0 "PB 与 Web 端口不冲突" "$PB_PORT" || pf 1 "PB 与 Web 端口不冲突" "PB=$PB_PORT WEB=$WEB_PORT"',
    'if [ "$HOST_BIND" = "0.0.0.0" ]; then echo "$PROFILES" | grep -q proxy && pf 1 "公网绑定走反代" "0.0.0.0 + proxy" || pf 0 "公网绑定走反代" "0.0.0.0 且未启用 proxy"; else pf 1 "公网绑定走反代" "HOST_BIND=$HOST_BIND"; fi',
    'if echo "$SERVICES" | grep -qx worker; then if [ "$OSS_N" = "4" ]; then pf 1 "worker 启用时 OSS 凭据齐全"; else pf 0 "worker 启用时 OSS 凭据齐全" "$OSS_N/4"; fi; fi',
    'echo "PREFLIGHT_FAIL=$PREFLIGHT_FAIL"',
    'if [ "$PREFLIGHT_FAIL" = "0" ]; then echo "DEPLOY_PREFLIGHT=ok"; exit 0; fi',
    `echo "DEPLOY_PREFLIGHT=fail"; exit ${DEPLOY_EXIT.config}`,
  ].join("\n");
}

/**
 * 生成 HTTP 健康检查片段（PB 契约：{"code":200,"message":"API is healthy.",...}）。
 * 真实 Compose 端口 + 有限次重试；任一不达标置 GATE_FAIL=1。
 */
export function buildHealthCheck() {
  return [
    'echo "── HTTP 健康检查（回环，有限重试）──"',
    'PB_PORT=$(hv PB_PORT); [ -n "$PB_PORT" ] || PB_PORT="' + COMPOSE_DEFAULTS.PB_PORT + '"',
    'WEB_PORT=$(hv WEB_PORT); [ -n "$WEB_PORT" ] || WEB_PORT="' + COMPOSE_DEFAULTS.WEB_PORT + '"',
    "pb_ok=0; i=0",
    "while [ $i -lt 12 ]; do",
    '  body=$(curl -fsS -m 5 "http://127.0.0.1:$PB_PORT/api/health" 2>/dev/null || true)',
    '  if echo "$body" | grep -q \'"code":200\'; then if echo "$body" | grep -qi healthy; then pb_ok=1; break; fi; fi',
    "  i=$((i+1)); sleep 3",
    "done",
    'if [ "$pb_ok" = "1" ]; then echo "✓ PB /api/health: $body"; else echo "✗ PB /api/health 未达契约（12 次重试后仍失败）"; GATE_FAIL=1; fi',
    "web_ok=0; i=0; code=000",
    "while [ $i -lt 12 ]; do",
    '  code=$(curl -s -o /dev/null -w \'%{http_code}\' -m 10 "http://127.0.0.1:$WEB_PORT/" 2>/dev/null || echo 000)',
    '  [ "$code" = "200" ] && { web_ok=1; break; }',
    "  i=$((i+1)); sleep 3",
    "done",
    'if [ "$web_ok" = "1" ]; then echo "✓ Web 首页 HTTP 200"; else echo "✗ Web 首页 HTTP $code（12 次重试后仍失败）"; GATE_FAIL=1; fi',
  ].join("\n");
}

/** 从远程体检输出判断是否通过（两种证据都要求） */
export function parseServerPreflight(output) {
  const text = String(output || "");
  return {
    ok: text.includes("DEPLOY_PREFLIGHT=ok") && /PREFLIGHT_FAIL=0/.test(text),
    failed: (text.match(/^\s*FAIL\s+/gm) || []).length,
    text,
  };
}

/**
 * 部署端口映射的**结构化校验**（P2 收尾 · 部署边界；2026-12-07 复审扩面）。
 *
 * 语义纠偏：
 *   - `docker compose port <service> <port>` 的端口参数是**容器内部端口**（8090），
 *     不是宿主端口；且它依赖容器已启动，首次部署必然失败；
 *   - 所以部署前用 `docker compose config --format json` 读真实 ports 配置，
 *     部署后再用内部端口查询真实映射。
 *
 * 白名单（复审 P1：validation 不能只盯 pb/web）：
 *   - pocketbase / web：**必须**绑定 `$HOST_BIND`、**必须**发布到 `$PB_PORT`/`$WEB_PORT`；
 *   - caddy：`proxy` profile 下的**有意公网反代**，只允许 80/443 且 published==target；
 *   - worker / backup：**零端口**；
 *   - 其余服务名一律 unknown-service（新服务要暴露端口，先改这份白名单）。
 *   - 任何 `network_mode`（host 等）直接拒绝：换网络模式会绕过端口映射审查。
 *
 * 严格性（复审要求）：
 *   - `host_ip` **缺失即拒绝**，不再"为空就放行"；
 *   - 同一内部端口的**所有**映射都要检查（不是只看第一个）；
 *   - **任何非预期映射一律拒绝**（不同 target 的额外映射也不例外），
 *     判断依据是映射本身而非 `host_ip` 是否存在——缺 `host_ip` 不能成为放行理由；
 *     不允许额外公网绑定，也不允许端口白名单之外的映射；
 *   - 白名单内服务缺必需的 target 也拒绝（不能"没写端口"混过）；
 *   - JSON 解析失败/缺 python3 → 失败关闭；任何分支都不打印密钥值。
 */

export const COMPOSE_PORT_GUIDE = {
  pbInternalPort: 8090,
  webInternalPort: 3000,
  /** 反代只在 profile=proxy 时出现；出现就必须是这两个端口 */
  caddyPublicPorts: [80, 443],
  /** 这些服务不允许发布任何宿主端口 */
  zeroPortServices: ["worker", "backup"],
};

/** 部署前：结构化 ports + 已解析环境（POSIX sh 片段） */
export function buildComposeStructureCheck({ pbInternal = COMPOSE_PORT_GUIDE.pbInternalPort, webInternal = COMPOSE_PORT_GUIDE.webInternalPort } = {}) {
  return [
    `CFG_JSON=$(mktemp); docker compose config --format json > "$CFG_JSON" 2>/dev/null; CFG_RC=$?`,
    'if [ "$CFG_RC" -eq 0 ] && [ -s "$CFG_JSON" ]; then pf 1 "compose config --format json 可解析"; else pf 0 "compose config --format json 可解析" "退出码 $CFG_RC"; fi',
    'if ! command -v python3 >/dev/null 2>&1; then',
    '  pf 0 "结构化端口校验可用（python3）" "缺少 python3，无法解析 compose JSON"',
    'else',
    `  PORT_OUT=$(python3 - "$CFG_JSON" "$PB_PORT" "$WEB_PORT" "$HOST_BIND" ${pbInternal} ${webInternal} <<'PY'`,
    'import json,sys',
    'path,pb_port,web_port,host_bind,pb_internal,web_internal = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]), int(sys.argv[6])',
    'try:',
    '    cfg = json.load(open(path, encoding="utf-8"))',
    'except Exception as e:',
    '    print("PARSE_FAIL", e); sys.exit(0)',
    'services = cfg.get("services") or {}',
    'allowed = {',
    '    "pocketbase": {str(pb_internal): {"bind": str(host_bind), "published": str(pb_port)}},',
    '    "web": {str(web_internal): {"bind": str(host_bind), "published": str(web_port)}},',
    '    "caddy": {"80": {"published": "80"}, "443": {"published": "443"}},',
    '    "worker": {},',
    '    "backup": {},',
    '}',
    'required = ["pocketbase", "web"]',
    'errs = []',
    'for name, svc in services.items():',
    '    rule = allowed.get(name)',
    '    if rule is None:',
    '        errs.append(name + ":unknown-service"); continue',
    '    mode = svc.get("network_mode")',
    '    if mode:',
    '        errs.append(name + ":network_mode=" + str(mode))',
    '    seen = set()',
    '    for p in (svc.get("ports") or []):',
    '        target = str(p.get("target", ""))',
    '        spec = rule.get(target)',
    '        if spec is None:',
    '            extra = name + ":extra-map target=" + target + " published=" + str(p.get("published"))',
    '            host = p.get("host_ip")',
    '            if host is not None and str(host) != "":',
    '                extra += " host_ip=" + str(host)',
    '            errs.append(extra); continue',
    '        seen.add(target)',
    '        if "bind" in spec:',
    '            host = p.get("host_ip", None)',
    '            if host is None or str(host) == "":',
    '                errs.append(name + ":host_ip-missing")',
    '            elif str(host) != spec["bind"]:',
    '                errs.append(name + ":host_ip=" + str(host) + "!=" + spec["bind"])',
    '        if str(p.get("published", "")) != spec["published"]:',
    '            errs.append(name + ":published=" + str(p.get("published")) + "!=" + spec["published"])',
    '        proto = str(p.get("protocol", "tcp")).lower()',
    '        if proto != "tcp":',
    '            errs.append(name + ":protocol=" + proto)',
    '    for target in rule:',
    '        if target not in seen:',
    '            errs.append(name + ":target-" + target + "-missing")',
    'for name in required:',
    '    if name not in services:',
    '        errs.append(name + ":missing-service")',
    'print("OK" if not errs else "ERR " + ";".join(errs[:10]))',
    'PY',
    '  )',
    '  case "$PORT_OUT" in',
    '    OK) pf 1 "compose 真实 ports（host_ip/target/published）与环境已解析" "pb=${pbInternal}->${PB_PORT} web=${webInternal}->${WEB_PORT}" ;;',
    '    PARSE_FAIL*) pf 0 "compose 真实 ports 可解析" "$PORT_OUT" ;;',
    '    *) pf 0 "compose 真实 ports（host_ip/target/published）与环境已解析" "$PORT_OUT" ;;',
    '  esac',
    'fi',
    'rm -f "$CFG_JSON"',
  ].join("\n");
}

/** 部署后逐个服务：用**容器内部端口**查询真实映射，写日志并置 GATE_FAIL=1 */
function postDeployBlock({ service, internal, label, portVar, defaultPort }) {
  const key = service.toUpperCase();
  return [
    `MAP_${key}=$(docker compose port ${service} ${internal} 2>/dev/null); RC_${key}=$?`,
    `PD_${key}=$(pd_port ${portVar} ${defaultPort})`,
    `if [ "$RC_${key}" -ne 0 ] || [ -z "$MAP_${key}" ]; then`,
    `  echo "✗ 部署后可查询 ${label} 映射（${internal}/tcp）：docker compose port 退出码 $RC_${key}（容器可能未启动）"`,
    '  GATE_FAIL=1',
    'else',
    `  M_HOST_${key}=\${MAP_${key}%:*}; M_PORT_${key}=\${MAP_${key}##*:}`,
    `  if [ "$M_HOST_${key}" = "$PD_HOST" ] && [ "$M_PORT_${key}" = "$PD_${key}" ]; then`,
    `    echo "✓ 部署后 ${label} 映射 ${internal}/tcp -> $MAP_${key}"`,
    '  else',
    `    echo "✗ 部署后 ${label} 映射 ${internal}/tcp 实际 $MAP_${key}（期望 $PD_HOST:$PD_${key}）"`,
    '    GATE_FAIL=1',
    '  fi',
    'fi',
  ].join("\n");
}

/**
 * 部署后：用**容器内部端口**查询真实映射（PB + Web 都要，复审 P1）。
 * 独立片段：不依赖 pf()，自己写日志并置 GATE_FAIL=1（不一致/查询失败/无容器都算失败），
 * 保证最终不会输出 DEPLOY_EXIT=0。
 */
export function buildPostDeployPortCheck({
  pbInternal = COMPOSE_PORT_GUIDE.pbInternalPort,
  webInternal = COMPOSE_PORT_GUIDE.webInternalPort,
} = {}) {
  return [
    'echo "── 部署后端口映射（容器内部端口）──"',
    'pd_host() { if [ -n "${HOST_BIND:-}" ]; then echo "$HOST_BIND"; else V=$(sed -n "s/^HOST_BIND=//p" .env 2>/dev/null | head -1); [ -n "$V" ] || V=127.0.0.1; echo "$V"; fi; }',
    'pd_port() { case "$1" in PB_PORT) V=${PB_PORT:-} ;; WEB_PORT) V=${WEB_PORT:-} ;; *) V="" ;; esac; [ -n "$V" ] || V=$(sed -n "s/^$1=//p" .env 2>/dev/null | head -1); [ -n "$V" ] || V=$2; echo "$V"; }',
    'PD_HOST=$(pd_host)',
    postDeployBlock({ service: "pocketbase", internal: pbInternal, label: "PocketBase", portVar: "PB_PORT", defaultPort: 8090 }),
    postDeployBlock({ service: "web", internal: webInternal, label: "Web", portVar: "WEB_PORT", defaultPort: 3000 }),
  ].join("\n");
}

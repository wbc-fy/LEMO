/**
 * 部署端口映射的**结构化校验**（P2 收尾 · 部署边界；复审修订）。
 *
 * 语义纠偏：
 *   - `docker compose port <service> <port>` 的端口参数是**容器内部端口**（8090），
 *     不是宿主端口；且它依赖容器已启动，首次部署必然失败；
 *   - 所以部署前用 `docker compose config --format json` 读真实 ports 配置，
 *     部署后再用内部端口 8090 查询真实映射。
 *
 * 严格性（复审要求）：
 *   - `host_ip` **缺失即拒绝**，不再"为空就放行"；
 *   - 同一内部端口的**所有**映射都要检查（不是只看第一个）；
 *   - **任何非预期映射一律拒绝**（不同 target 的额外映射也不例外），
 *     判断依据是映射本身而非 `host_ip` 是否存在——缺 `host_ip` 不能成为放行理由；
 *     不允许额外公网绑定，也不允许端口白名单之外的映射；
 *   - JSON 解析失败/缺 python3 → 失败关闭；任何分支都不打印密钥值。
 */

export const COMPOSE_PORT_GUIDE = {
  pbInternalPort: 8090,
  webInternalPort: 3000,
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
    'errs = []',
    'def check(name, internal, published):',
    '    svc = services.get(name)',
    '    if not svc:',
    '        errs.append(f"{name}:missing-service"); return',
    '    all_ports = svc.get("ports") or []',
    '    matched = [p for p in all_ports if str(p.get("target", "")) == str(internal)]',
    '    if not matched:',
    '        errs.append(f"{name}:target-{internal}-missing"); return',
    '    for p in matched:',
    '        host = p.get("host_ip", None)',
    '        if host is None or str(host) == "":',
    '            errs.append(f"{name}:host_ip-missing"); continue',
    '        if str(host) != str(host_bind):',
    '            errs.append(f"{name}:host_ip={host}!={host_bind}")',
    '        if str(p.get("published", "")) != str(published):',
    '            errs.append(f"{name}:published={p.get(\'published\')}!={published}")',
    '    for p in all_ports:',
    '        if p in matched:',
    '            continue',
    '        extra = f"{name}:extra-map target={p.get(\'target\')} published={p.get(\'published\')}"',
    '        host = p.get("host_ip", None)',
    '        if host is not None and str(host) != "":',
    '            extra += f" host_ip={host}"',
    '        errs.append(extra)',
    'check("pocketbase", pb_internal, pb_port)',
    'check("web", web_internal, web_port)',
    'print("OK" if not errs else "ERR " + ";".join(errs[:6]))',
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

/**
 * 部署后：用**容器内部端口 8090** 查询真实映射。
 * 独立片段：不依赖 pf()，自己写日志并置 GATE_FAIL=1（不一致/查询失败/无容器都算失败），
 * 保证最终不会输出 DEPLOY_EXIT=0。
 */
export function buildPostDeployPortCheck({ pbInternal = COMPOSE_PORT_GUIDE.pbInternalPort } = {}) {
  return [
    'echo "── 部署后 PocketBase 端口映射（容器内部端口）──"',
    'pd_host() { if [ -n "${HOST_BIND:-}" ]; then echo "$HOST_BIND"; else V=$(sed -n "s/^HOST_BIND=//p" .env 2>/dev/null | head -1); [ -n "$V" ] || V=127.0.0.1; echo "$V"; fi; }',
    'pd_port() { if [ -n "${PB_PORT:-}" ]; then echo "$PB_PORT"; else V=$(sed -n "s/^PB_PORT=//p" .env 2>/dev/null | head -1); [ -n "$V" ] || V=8090; echo "$V"; fi; }',
    `MAP=$(docker compose port pocketbase ${pbInternal} 2>/dev/null); MAP_RC=$?`,
    'PD_HOST=$(pd_host); PD_PORT=$(pd_port)',
    'if [ "$MAP_RC" -ne 0 ] || [ -z "$MAP" ]; then',
    `  echo "✗ 部署后可查询 PocketBase 映射（${pbInternal}/tcp）：docker compose port 退出码 $MAP_RC（容器可能未启动）"`,
    '  GATE_FAIL=1',
    'else',
    '  MAP_HOST=${MAP%:*}; MAP_PORT=${MAP##*:}',
    '  if [ "$MAP_HOST" = "$PD_HOST" ] && [ "$MAP_PORT" = "$PD_PORT" ]; then',
    `    echo "✓ 部署后 PocketBase 映射 ${pbInternal}/tcp -> $MAP"`,
    '  else',
    `    echo "✗ 部署后 PocketBase 映射 ${pbInternal}/tcp 实际 $MAP（期望 $PD_HOST:$PD_PORT）"`,
    '    GATE_FAIL=1',
    '  fi',
    'fi',
  ].join("\n");
}

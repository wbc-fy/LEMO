/**
 * 部署端口映射的**结构化校验**（P2 收尾 · 部署边界）。
 *
 * 为什么不能再用 `docker compose port pocketbase "$PB_PORT"`：
 *   - `docker compose port <service> <port>` 的端口参数是**容器内部端口**（8090），
 *     不是宿主端口；宿主端口是 published，正是我们要校验的对象；
 *   - 它依赖容器已启动：首次部署（还没 up）必然失败，会把"没部署"误判成"配置错误"。
 *
 * 所以拆成两段：
 *   1) **部署前**：`docker compose config --format json`，直接读目标服务（pocketbase/web）
 *      真实的 ports 配置（host_ip / target / published）与**已解析**的环境变量；
 *   2) **部署后**：`docker compose port pocketbase 8090`（内部端口）比对真实映射。
 *
 * JSON 解析：远程 shell 里用 python3（Ubuntu 自带）；缺 python3 就**失败关闭**，
 * 不退回 grep 整份文件的糊弄式校验。**任何分支都不打印密钥值。**
 */

export const COMPOSE_PORT_GUIDE = {
  /** PocketBase 在容器内固定监听 8090（backend/Dockerfile 的 serve 参数） */
  pbInternalPort: 8090,
  /** Next.js standalone 在容器内固定监听 3000 */
  webInternalPort: 3000,
};

/**
 * 生成"部署前：结构化 ports + 环境"检查片段（POSIX sh）。
 * 依赖变量：PB_PORT / WEB_PORT / HOST_BIND（由 buildServerPreflight 计算）。
 */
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
    '    ports = svc.get("ports") or []',
    '    hit = None',
    '    for p in ports:',
    '        t = str(p.get("target", ""))',
    '        if t == str(internal):',
    '            hit = p; break',
    '    if not hit:',
    '        errs.append(f"{name}:target-{internal}-missing"); return',
    '    got_pub = str(hit.get("published", ""))',
    '    got_host = str(hit.get("host_ip", ""))',
    '    if got_pub != str(published):',
    '        errs.append(f"{name}:published={got_pub}!={published}")',
    '    expected_host = host_bind',
    '    if got_host and got_host != expected_host:',
    '        errs.append(f"{name}:host_ip={got_host}!={expected_host}")',
    '    env = svc.get("environment") or {}',
    '    for k, v in (env.items() if isinstance(env, dict) else []):',
    '        if isinstance(v, str) and v.startswith("${"):',
    '            errs.append(f"{name}:env-unresolved:{k}")',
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
 * 生成"部署后：用容器内部端口查真实映射"片段（POSIX sh）。
 * 首次部署（容器仍在启动/未起）会明确报"映射不可用"，而不是假装通过。
 */
export function buildPostDeployPortCheck({ pbInternal = COMPOSE_PORT_GUIDE.pbInternalPort } = {}) {
  return [
    `MAP=$(docker compose port pocketbase ${pbInternal} 2>/dev/null); MAP_RC=$?`,
    'if [ "$MAP_RC" -eq 0 ] && [ -n "$MAP" ]; then',
    '  MAP_HOST=${MAP%:*}; MAP_PORT=${MAP##*:}',
    '  if [ "$MAP_HOST" = "$HOST_BIND" ] && [ "$MAP_PORT" = "$PB_PORT" ]; then',
    `    pf 1 "部署后 PocketBase 真实映射" "${pbInternal}/tcp -> $MAP"`,
    '  else',
    `    pf 0 "部署后 PocketBase 真实映射" "${pbInternal}/tcp 实际 $MAP（期望 $HOST_BIND:$PB_PORT）"`,
    '  fi',
    'else',
    `  pf 0 "部署后 PocketBase 真实映射可查询" "docker compose port pocketbase ${pbInternal} 退出码 $MAP_RC（首次部署/容器未启动时属预期，部署完成后复核）"`,
    'fi',
  ].join("\n");
}

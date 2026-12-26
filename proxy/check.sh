#!/bin/sh
# 只输出固定错误码，不输出运行配置、域名、白名单或访问日志。
set -eu
fail() { echo "$1" >&2; exit 1; }
sha256sum -c /tmp/lemo-caddy.sha256 >/dev/null 2>&1 || fail config-drift
# 管理 API 仅走容器回环。两站的 log 编号可能调换。
seen=""
for id in log0 log1; do
  cfg=$(wget -T 3 -qO- "http://127.0.0.1:2019/config/logging/logs/$id") || fail admin
  case "$cfg" in
    *'"filename":"/var/log/caddy/access-main.log"'*) site=main ;;
    *'"filename":"/var/log/caddy/access-api.log"'*) site=api ;;
    *) fail writer ;;
  esac
  [ "$seen" != "$site" ] || fail duplicate
  seen=$site
  [ -w /var/log/caddy ] || fail volume
  printf '%s' "$cfg" | grep -Eq '"roll_keep":2147483647[,}]' || fail count
  printf '%s' "$cfg" | grep -Eq '"roll_keep_days":200[,}]' || fail days
  for field in request:headers:Authorization request:headers:Proxy-Authorization request:headers:Cookie \
    request:headers:X-Lemo-Internal-Key request:headers:X-Lemo-Push request:headers:X-Lemo-Green resp_headers:Set-Cookie; do
    printf '%s' "$cfg" | sed 's/\\u003e/>/g' | tr '>' ':' |
      grep -Fq "\"$field\":{\"filter\":\"delete\"}" || fail redaction
  done
done
# 剩余不足 2 GiB 或使用率达到 85% 时告警，拒绝用删除近期日志换空间。
df -Pk /var/log/caddy | awk 'NR==2 {ok=($4>=2097152 && $5+0<85)} END{exit !ok}' || fail disk

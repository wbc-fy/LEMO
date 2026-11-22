#!/bin/sh
# B7 四类轻量观测（ROADMAP 批 4）。**在生产服务器宿主跑**：sh scripts/observe.sh
# 凭据纪律：.env 只在服务器 shell source，超管 token 只进变量；回显与落库只有计数/耗时/到期日。
# 落库 ops_snapshots(kind=observe) 供管理后台「运维观测」页签读；不写令牌/私信/签名 URL。
set -eu
cd /opt/lemo
# .env 含带空格值（compose 容忍、sh source 不容忍）——只取超管两变量，不 source 全文件
SUPERUSER_EMAIL=$(sed -n 's/^SUPERUSER_EMAIL=//p' .env | head -1)
SUPERUSER_PASSWORD=$(sed -n 's/^SUPERUSER_PASSWORD=//p' .env | head -1)
PB=http://127.0.0.1:8090
TOK=$(curl -s -X POST "$PB/api/collections/_superusers/auth-with-password" \
  -H 'Content-Type: application/json' \
  -d "{\"identity\":\"$SUPERUSER_EMAIL\",\"password\":\"$SUPERUSER_PASSWORD\"}" \
  | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
[ -n "$TOK" ] || { echo "OBSERVE FAIL superuser auth"; exit 1; }
AUTH="Authorization: Bearer $TOK"

count() { # count <collection> <filter-urlencoded>
  curl -s -H "$AUTH" "$PB/api/collections/$1/records?perPage=1&filter=$2" \
    | sed -n 's/.*"totalItems":\([0-9]*\).*/\1/p'
}
P=$(count upload_jobs 'status%3D%22pending%22')
R=$(count upload_jobs 'status%3D%22running%22')
S=$(count upload_jobs 'status%3D%22succeeded%22')
F=$(count upload_jobs 'status%3D%22failed%22')
W=$(count upload_jobs 'status%3D%22swept%22')
OLDEST=$(curl -s -H "$AUTH" "$PB/api/collections/upload_jobs/records?perPage=1&filter=status%3D%22pending%22&sort=created&fields=created" \
  | sed -n 's/.*"created":"\([^"]*\)".*/\1/p')
WAIT=0
if [ -n "$OLDEST" ]; then
  O=$(date -u -d "$(echo "$OLDEST" | tr ' ' 'T')" +%s 2>/dev/null || echo 0)
  N=$(date -u +%s)
  WAIT=$((N - O))
fi
# 签票/直传/挂图各步结果：以 job stage 计数近似（download=取文件/直传后领取, optimize=加工, upload=回传, verify=校验）
SD=$(count upload_jobs 'stage%3D%22download%22')
SO=$(count upload_jobs 'stage%3D%22optimize%22')
SU=$(count upload_jobs 'stage%3D%22upload%22')
SV=$(count upload_jobs 'stage%3D%22verify%22')
# 三容器峰值资源（瞬时快照；峰值趋势靠周期跑本脚本积累）
STATS=$(docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' lemo-web-1 lemo-pocketbase-1 lemo-worker 2>/dev/null | tr '\n' ';')
# 各资源域源站流量（caddy 访问日志近 20000 行按 host 聚合 reqs/bytes；CDN 命中侧流量归控制台）
# 访问日志在 caddy 容器内（caddy_logs 卷），宿主无 /var/log/caddy——docker exec 取
TRAFFIC=$(docker exec lemo-caddy sh -c 'tail -n 20000 /var/log/caddy/access-main.log /var/log/caddy/access-api.log 2>/dev/null' | awk '{ h=""; s=0;
    if (match($0, /"host":"[^"]*"/)) h=substr($0, RSTART+8, RLENGTH-9);
    if (match($0, /"size":[0-9]+/)) s=substr($0, RSTART+7, RLENGTH-7);
    if (h!="") { r[h]++; b[h]+=s } }
    END { for (k in r) printf "%s=%d/%d;", k, r[k], b[k] }')
# 备份最新一份（PB 原生 backups 目录）
BK=$(docker exec lemo-pocketbase-1 sh -c 'ls -t /pb/pb_data/backups/*.zip 2>/dev/null | head -1' | sed 's|.*/||')
SHA=$(git -C /opt/lemo rev-parse --short HEAD 2>/dev/null || echo unknown)
# 三类 CDN 域：回源结果（X-Cache）+ 证书到期
CDN=""
for d in assets.lemo67.com static.lemo67.com api.lemo67.com; do
  H=$(curl -s -o /dev/null -D - "https://$d/" --max-time 10 | tr -d '\r' | awk 'tolower($1)=="x-cache:"{print $2}' | head -1)
  E=$(echo | openssl s_client -servername "$d" -connect "$d:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | sed 's/notAfter=//')
  CDN="$CDN$d=${H:-none}/${E:-unknown};"
done
PAYLOAD=$(printf '{"jobs":{"pending":%s,"running":%s,"succeeded":%s,"failed":%s,"swept":%s},"oldestPendingWaitSec":%s,"stages":{"download":%s,"optimize":%s,"upload":%s,"verify":%s},"containers":"%s","traffic":"%s","backupLatest":"%s","cdn":"%s"}' \
  "$P" "$R" "$S" "$F" "$W" "$WAIT" "$SD" "$SO" "$SU" "$SV" "$STATS" "$TRAFFIC" "$BK" "$CDN")
curl -s -o /dev/null -w "OBSERVE HTTP %{http_code}\n" -X POST "$PB/api/collections/ops_snapshots/records" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"observe\",\"sha\":\"$SHA\",\"payload\":$PAYLOAD}"
echo "OBSERVE | jobs p=$P r=$R s=$S f=$F w=$W | oldestWait=${WAIT}s | backup=$BK | sha=$SHA"
echo "OBSERVE | traffic=$TRAFFIC"
echo "OBSERVE | cdn=$CDN"
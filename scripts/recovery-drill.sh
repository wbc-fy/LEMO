#!/bin/sh
# B7 隔离恢复演练（ROADMAP 批 4 退出条件）。**在生产服务器宿主跑**：sh scripts/recovery-drill.sh
# 流程：取最新 PB 备份 → 解到临时目录 → 起一次性 PB 容器（独立端口 8099，不碰生产容器）
#       → 对照作品/帖子/用户/队列计数与文件引用 → 落 ops_snapshots(kind=drill) → 拆容器删目录。
# 凭据纪律：.env 只 source 在服务器 shell；回显只有计数/耗时/布尔。
set -eu
cd /opt/lemo
# .env 含带空格值（compose 容忍、sh source 不容忍）——只取超管两变量，不 source 全文件
SUPERUSER_EMAIL=$(sed -n 's/^SUPERUSER_EMAIL=//p' .env | head -1)
SUPERUSER_PASSWORD=$(sed -n 's/^SUPERUSER_PASSWORD=//p' .env | head -1)
PB=http://127.0.0.1:8090
T0=$(date -u +%s)
TOK=$(curl -s -X POST "$PB/api/collections/_superusers/auth-with-password" \
  -H 'Content-Type: application/json' \
  -d "{\"identity\":\"$SUPERUSER_EMAIL\",\"password\":\"$SUPERUSER_PASSWORD\"}" \
  | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
[ -n "$TOK" ] || { echo "DRILL FAIL superuser auth"; exit 1; }
AUTH="Authorization: Bearer $TOK"
BK=$(docker exec lemo-pocketbase-1 sh -c 'ls -t /pb/pb_data/backups/*.zip 2>/dev/null | head -1')
[ -n "$BK" ] || { echo "DRILL FAIL no backup"; exit 1; }
D=/tmp/lemo-drill-$$
mkdir -p "$D"
# trap 早注册：解包/拷贝阶段失败也要清目录（旧版 trap 在 serve 后才注册，留过残留目录）
cleanup() {
  docker rm -f "${NAME:-}" >/dev/null 2>&1 || true
  rm -rf "$D"
}
trap cleanup EXIT
docker cp "lemo-pocketbase-1:$BK" "$D/backup.zip"
# 宿主无 unzip（PB 镜像内有）——用镜像解包到挂载目录
docker run --rm -v "$D:/d" --entrypoint unzip lemo-pocketbase:latest -q /d/backup.zip -d /d
# PB 原生备份只含 DB；照片/文件在 storage（rclone 另道同步）——只读拷贝补文件引用
docker cp lemo-pocketbase-1:/pb/pb_data/storage "$D/storage" 2>/dev/null || true
NAME="lemo-drill-$$"
docker run -d --name "$NAME" --network lemo_default \
  -v "$D:/pb/pb_data" -p 127.0.0.1:8099:8090 \
  --entrypoint /pb/pocketbase lemo-pocketbase:latest \
  serve --http 0.0.0.0:8090 --dir /pb/pb_data >/dev/null
for i in $(seq 1 60); do
  curl -s -o /dev/null "http://127.0.0.1:8099/api/health" && break
  sleep 1
done
DR=http://127.0.0.1:8099
DTOK=$(curl -s -X POST "$DR/api/collections/_superusers/auth-with-password" \
  -H 'Content-Type: application/json' \
  -d "{\"identity\":\"$SUPERUSER_EMAIL\",\"password\":\"$SUPERUSER_PASSWORD\"}" \
  | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
DAUTH="Authorization: Bearer $DTOK"
dcount() {
  curl -s -H "$DAUTH" "$DR/api/collections/$1/records?perPage=1" \
    | sed -n 's/.*"totalItems":\([0-9]*\).*/\1/p'
}
pcount() {
  curl -s -H "$AUTH" "$PB/api/collections/$1/records?perPage=1" \
    | sed -n 's/.*"totalItems":\([0-9]*\).*/\1/p'
}
MP_D=$(dcount mod_parts); MP_P=$(pcount mod_parts)
PO_D=$(dcount posts); PO_P=$(pcount posts)
US_D=$(dcount users); US_P=$(pcount users)
JO_D=$(dcount upload_jobs); JO_P=$(pcount upload_jobs)
# 文件引用抽查：恢复库最新一件有 photo 的帖子，其文件直链可达（storage 只读拷贝补齐）
FILE_OK=false
FID=$(curl -s -H "$DAUTH" "$DR/api/collections/posts/records?perPage=1&filter=photo%3Alength%3E0&sort=-created&fields=id,photo" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
# photo 批次14 起是多图数组 ["x.webp"]——取首元素（单值旧 sed 失配，生产实跑实锤）
FNAME=$(curl -s -H "$DAUTH" "$DR/api/collections/posts/records?perPage=1&filter=photo%3Alength%3E0&sort=-created&fields=id,photo" | sed -n 's/.*"photo":\["\([^"]*\)".*/\1/p')
if [ -n "$FID" ] && [ -n "$FNAME" ]; then
  CODE=$(curl -s -o /dev/null -w "%{http_code}" "$DR/api/files/posts/$FID/$FNAME")
  [ "$CODE" = "200" ] && FILE_OK=true
fi
T1=$(date -u +%s)
DUR=$((T1 - T0))
MATCH=false
[ "$MP_D" = "$MP_P" ] && [ "$PO_D" = "$PO_P" ] && [ "$US_D" = "$US_P" ] && [ "$JO_D" = "$JO_P" ] && MATCH=true
PAYLOAD=$(printf '{"backup":"%s","durationSec":%s,"counts":{"mod_parts":[%s,%s],"posts":[%s,%s],"users":[%s,%s],"upload_jobs":[%s,%s]},"fileRefOk":%s,"match":%s}' \
  "$(echo "$BK" | sed 's|.*/||')" "$DUR" "$MP_D" "$MP_P" "$PO_D" "$PO_P" "$US_D" "$US_P" "$JO_D" "$JO_P" "$FILE_OK" "$MATCH")
curl -s -o /dev/null -w "DRILL HTTP %{http_code}\n" -X POST "$PB/api/collections/ops_snapshots/records" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"drill\",\"sha\":\"$(git -C /opt/lemo rev-parse --short HEAD)\",\"payload\":$PAYLOAD}"
echo "DRILL | backup=$(echo "$BK" | sed 's|.*/||') | duration=${DUR}s | match=$MATCH | fileRefOk=$FILE_OK"
echo "DRILL | counts drill/prod: mod_parts=$MP_D/$MP_P posts=$PO_D/$PO_P users=$US_D/$US_P jobs=$JO_D/$JO_P"
#!/bin/sh
# B7 隔离恢复演练（ROADMAP 批 4 退出条件）。**在生产服务器宿主跑**：sh scripts/recovery-drill.sh
# 流程：取最新 PB 备份 zip → 解到临时目录 → **storage 从异地备份目的地（OSS 备份桶）rclone 恢复**
#       （审查 P1：从生产卷拷照片证明不了异地文件备份可恢复）→ 起一次性 PB 容器（独立端口 8099）
#       → 计数对照（信息性 delta）+ **恢复库 integrity_check + DB 全量文件引用清单对账恢复 storage** + 直链抽查
#       → 落 ops_snapshots(kind=drill) → 拆容器删目录。
# 退出码：integrity/清单/直链/快照写任一失败 → 非零；计数差=备份后生产增量变更（预期差，仅 NOTE）。
# 凭据纪律：.env 只 sed 取超管两变量与 OSS_BUCKET（带空格值 sh source 不容忍）；回显只有计数/耗时/布尔。
set -eu
cd /opt/lemo
SUPERUSER_EMAIL=$(sed -n 's/^SUPERUSER_EMAIL=//p' .env | head -1)
SUPERUSER_PASSWORD=$(sed -n 's/^SUPERUSER_PASSWORD=//p' .env | head -1)
OSS_BUCKET=$(sed -n 's/^OSS_BUCKET=//p' .env | head -1)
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
# trap 早注册：解包/恢复阶段失败也要清目录与容器
cleanup() {
  docker rm -f "${NAME:-}" >/dev/null 2>&1 || true
  docker exec lemo-backup sh -c "rm -rf /tmp/drill-storage-$$" >/dev/null 2>&1 || true
  rm -rf "$D"
}
trap cleanup EXIT
docker cp "lemo-pocketbase-1:$BK" "$D/backup.zip"
# 宿主无 unzip（PB 镜像内有）——用镜像解包到挂载目录
docker run --rm -v "$D:/d" --entrypoint unzip lemo-pocketbase:latest -q /d/backup.zip -d /d
# storage 从异地备份目的地恢复（backup 容器持 rclone 配置）；失败即演练失败，不回落生产卷
[ -n "$OSS_BUCKET" ] || { echo "DRILL FAIL no OSS_BUCKET"; exit 1; }
docker exec lemo-backup sh -c "rclone copy oss:$OSS_BUCKET/storage/ /tmp/drill-storage-$$/ --log-level ERROR"
docker cp "lemo-backup:/tmp/drill-storage-$$" "$D/storage"
docker exec lemo-backup sh -c "rm -rf /tmp/drill-storage-$$"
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
# 恢复库完整性：sqlite integrity_check（坏备份 = corruption 行即失败）
INTEGRITY=$(python3 - "$D" <<'PY'
import os, sqlite3, sys
con = sqlite3.connect(os.path.join(sys.argv[1], "data.db"))
print(con.execute("PRAGMA integrity_check").fetchone()[0])
PY
)
# 清单对账：恢复库 DB 里全部文件引用（多图数组/单值两态）逐条查恢复 storage 存在性
MANIFEST=$(python3 - "$D" <<'PY'
import json, os, sqlite3, sys
d = sys.argv[1]
con = sqlite3.connect(os.path.join(d, "data.db"))
cols = {name: cid for cid, name in con.execute("SELECT id, name FROM _collections")}
checked = missing = 0
for table, field in [("posts", "photo"), ("owned_models", "photo"), ("virtual_collectibles", "photo"), ("mod_parts", "effectPhotos"), ("users", "avatar")]:
    cid = cols.get(table)
    if not cid:
        continue
    for rid, val in con.execute(f"SELECT id, {field} FROM {table}"):
        if not val:
            continue
        try:
            names = json.loads(val) if val.startswith("[") else [val]
        except Exception:
            names = [val]
        for n in names:
            if not n:
                continue
            checked += 1
            if not os.path.exists(os.path.join(d, "storage", cid, rid, n)):
                missing += 1
print(checked, missing)
PY
)
CHECKED=$(echo "$MANIFEST" | awk '{print $1}')
MISSING=$(echo "$MANIFEST" | awk '{print $2}')
# 直链抽查：恢复库最新一件有 photo 的帖子（photo:length>0；photo!="" 会命中空数组行）
FILE_OK=false
FID=$(curl -s -H "$DAUTH" "$DR/api/collections/posts/records?perPage=1&filter=photo%3Alength%3E0&sort=-created&fields=id,photo" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
FNAME=$(curl -s -H "$DAUTH" "$DR/api/collections/posts/records?perPage=1&filter=photo%3Alength%3E0&sort=-created&fields=id,photo" | sed -n 's/.*"photo":\["\([^"]*\)".*/\1/p')
if [ -n "$FID" ] && [ -n "$FNAME" ]; then
  CODE=$(curl -s -o /dev/null -w "%{http_code}" "$DR/api/files/posts/$FID/$FNAME")
  [ "$CODE" = "200" ] && FILE_OK=true
fi
# 清单缺文件 = 异地备份不完整 = 演练失败（哪怕直链抽查碰巧过）
[ "$MISSING" = "0" ] && [ "$CHECKED" != "0" ] || FILE_OK=false
T1=$(date -u +%s)
DUR=$((T1 - T0))
# 计数对照 = 信息性 delta：备份后生产有合法增删时不等是预期差（审查轮实锤：
# 并行会话清测试号致 4→1），不作过闸判据；过闸 = 可恢复性（integrity+清单+直链+快照写）
MATCH=false
[ "$MP_D" = "$MP_P" ] && [ "$PO_D" = "$PO_P" ] && [ "$US_D" = "$US_P" ] && [ "$JO_D" = "$JO_P" ] && MATCH=true
PAYLOAD=$(printf '{"backup":"%s","durationSec":%s,"counts":{"mod_parts":[%s,%s],"posts":[%s,%s],"users":[%s,%s],"upload_jobs":[%s,%s]},"fileRefOk":%s,"match":%s,"manifest":{"checked":%s,"missing":%s},"integrity":"%s","storageFrom":"oss-backup"}' \
  "$(echo "$BK" | sed 's|.*/||')" "$DUR" "$MP_D" "$MP_P" "$PO_D" "$PO_P" "$US_D" "$US_P" "$JO_D" "$JO_P" "$FILE_OK" "$MATCH" "$CHECKED" "$MISSING" "$INTEGRITY")
SNAP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$PB/api/collections/ops_snapshots/records" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -d "{\"kind\":\"drill\",\"sha\":\"$(git -C /opt/lemo rev-parse --short HEAD)\",\"payload\":$PAYLOAD}")
echo "DRILL HTTP $SNAP_CODE"
[ "$SNAP_CODE" = "200" ] || [ "$SNAP_CODE" = "201" ] || { echo "DRILL FAIL snapshot write"; exit 1; }
echo "DRILL | backup=$(echo "$BK" | sed 's|.*/||') | duration=${DUR}s | integrity=$INTEGRITY | fileRefOk=$FILE_OK | manifest checked=$CHECKED missing=$MISSING | storageFrom=oss-backup"
echo "DRILL | counts drill/prod: mod_parts=$MP_D/$MP_P posts=$PO_D/$PO_P users=$US_D/$US_P jobs=$JO_D/$JO_P (match=$MATCH)"
[ "$MATCH" = "true" ] || echo "DRILL NOTE | 计数差=备份后生产增量变更（预期差，非恢复失败）；过闸判据=可恢复性"
[ "$INTEGRITY" = "ok" ] && [ "$FILE_OK" = "true" ] || { echo "DRILL FAIL integrity/fileRef"; exit 1; }
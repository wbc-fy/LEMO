#!/usr/bin/env bash
# 已签名 APK 进入正式发布目录后触发。回源文件保留，CDN 校验完毕才启用跳转。
set -euo pipefail
export LC_ALL=C
base=/opt/lemo-releases/android
bucket=oss:lemo-assets-hb2/downloads/
signer=c200463b4a804a2cc4aa67c779a2c184e393d7ec51e19a92e2e1c58fe20f4e22
mkdir -p "$base/cdn/downloads"
exec 9>"$base/cdn/.lock"
flock -n 9 || exit 0

publish() (
  set -e
  name=$(basename "$1")
  [[ $name =~ ^lemo-([0-9]+\.[0-9]+\.[0-9]+)\.apk$ ]] || exit 0
  version=${BASH_REMATCH[1]}
  marker="$base/cdn/downloads/$name.sha256"
  if [[ -e "$marker" ]]; then
    # 版本化对象不可覆盖，拒绝同名不同内容。
    [[ "$(cut -d' ' -f1 < "$marker")" == "$(sha256sum "$1" | cut -d' ' -f1)" ]] || exit 1
    exit 0
  fi
  [[ -f "$1" && ! -L "$1" && -s "$1" ]]
  work=$(mktemp -d)
  remote=
  cleanup() {
    if [[ -n "$remote" ]]; then
      docker exec lemo-backup rm -f "$remote/$name" || true
      docker exec lemo-backup rmdir "$remote" || true
    fi
    rm -f "$work/source.apk" "$work/edge.apk" "$marker.tmp"
    rmdir "$work"
  }
  trap cleanup EXIT
  cp "$1" "$work/source.apk"
  apk="$work/source.apk"
  cert=$(apksigner verify --print-certs "$apk" | awk '/certificate SHA-256 digest:/ {print $NF}')
  [[ "$cert" == "$signer" ]] || { echo "签名不符 $name" >&2; exit 1; }
  info=$(aapt dump badging "$apk" | sed -n '1p')
  [[ "$info" == "package: name='com.lemo67.app' versionCode='"*"' versionName='$version'"* ]] ||
    { echo "包名或版本不符 $name" >&2; exit 1; }
  digest=$(sha256sum "$apk" | cut -d' ' -f1)
  remote=$(docker exec lemo-backup mktemp -d /tmp/lemo-apk.XXXXXX)
  docker cp "$apk" "lemo-backup:$remote/$name"
  docker exec lemo-backup rclone copy "$remote" "$bucket" --immutable --checksum --s3-no-check-bucket \
    --header-upload 'Content-Type: application/vnd.android.package-archive' \
    --header-upload 'Content-Disposition: attachment' \
    --header-upload 'Cache-Control: public, max-age=31536000, immutable'
  status=$(curl -fsS --retry 2 --max-time 90 "https://assets.lemo67.com/downloads/$name" -o "$work/edge.apk" -w '%{http_code}')
  [[ "$status" == 200 ]]
  cmp "$apk" "$work/edge.apk"
  cmp "$apk" "$1"
  printf '%s\n' "$digest" > "$marker.tmp"
  mv "$marker.tmp" "$marker"
  echo "CDN 已验证 $name $digest"
)

# 不在 if/|| 中调用 publish，否则 Bash 会对整个函数忽略 errexit。
failed=0
for file in "$base"/downloads/lemo-*.apk; do
  [[ -f "$file" ]] || continue
  set +e
  publish "$file"
  rc=$?
  set -e
  if ((rc != 0)); then failed=1; echo "未切换 $file" >&2; fi
done
exit "$failed"

#!/bin/sh
# ============================================================
# PocketBase 容器入口（批次5⑦）——引导顺序与本地手工流程一致：
#   superuser upsert → serve（自动应用 pb_migrations + 加载 pb_hooks）
#   → 健康等待 → node setup.mjs（演示账号 + 种子归属收敛，幂等）
#   → serve 前台常驻（PID 1 语义交给 wait，SIGTERM 可透传优雅停机）
# setup.mjs 失败不致命（打印重跑命令后继续 serve）——例如迁移失败时
# 容器仍活着可进 shell 排查，好过 crash-loop 看不到现场。
# ============================================================
set -e

echo "[entrypoint] 超管 upsert：${SUPERUSER_EMAIL}"
/pb/pocketbase superuser upsert "${SUPERUSER_EMAIL}" "${SUPERUSER_PASSWORD}"

echo "[entrypoint] 启动 serve（自动迁移 + pb_hooks）…"
/pb/pocketbase serve --http=0.0.0.0:8090 &
SERVE_PID=$!

# 等健康（迁移多时首启可能要几秒；30 秒未起判定失败）
i=0
until wget -q -O /dev/null http://127.0.0.1:8090/api/health 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 30 ]; then
    echo "[entrypoint] ✗ PocketBase 30 秒未就绪，退出（serve 日志见上方）"
    exit 1
  fi
  sleep 1
done
echo "[entrypoint] ✓ PocketBase 就绪（等待 ${i}s）"

if PB_URL=http://127.0.0.1:8090 node /pb/setup.mjs; then
  echo "[entrypoint] ✓ setup.mjs 数据引导完成"
else
  echo "[entrypoint] ⚠ setup.mjs 失败（不致命）；排查后可重跑："
  echo "    docker compose exec pocketbase node /pb/setup.mjs"
fi

# serve 前台常驻；容器 stop 的 SIGTERM 转发给 serve 优雅退出
trap 'kill -TERM $SERVE_PID 2>/dev/null' TERM INT
wait $SERVE_PID

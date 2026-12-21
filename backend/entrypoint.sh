#!/bin/sh
# ============================================================
# PocketBase 容器入口（批次5⑦）——引导顺序与本地手工流程一致：
#   superuser upsert → serve（自动应用 pb_migrations + 加载 pb_hooks）
#   → 健康等待 → node setup.mjs（演示账号 + 种子归属收敛，幂等）
#   → serve 前台常驻（PID 1 语义交给 wait，SIGTERM 可透传优雅停机）
# 严格模式引导失败即停机。仅非严格模式下 setup.mjs 失败不致命（打印重跑命令后继续 serve）——例如迁移失败时
# 容器仍活着可进 shell 排查，好过 crash-loop 看不到现场。
# ============================================================
set -e

# 超管凭据先做形态检查，且失败信息绝不回显值本身。
# 原因（LESSONS §五.11/12 实证）：服务器 .env 被 echo 追加挤成一行、或 Windows
# 编辑带入 CRLF 时，SUPERUSER_EMAIL 的值会变成 "x@x.com SUPERUSER_PASSWORD=y"，
# PocketBase 把整串当邮箱报错并**回显该值** → 超管密码进容器日志。
# 本地判掉这一形态，既避免 crash-loop，也堵住日志泄密。
# 写法刻意避开 case 的 [[:space:]] 字符类（BusyBox ash 支持度不确定，语法错=容器起不来），
# 只用 printf/tr/[ 这些 POSIX 铁定有的东西。
CLEAN_EMAIL=$(printf '%s' "${SUPERUSER_EMAIL-}" | tr -d ' \t\r\n=')
if [ -z "${CLEAN_EMAIL}" ] || [ "$CLEAN_EMAIL" != "${SUPERUSER_EMAIL-}" ]; then
  echo "[entrypoint] ✗ SUPERUSER_EMAIL 缺失或含空格/等号——.env 有变量被拼到同一行，请逐行检查（不回显值）"
  exit 1
fi
if [ -z "${SUPERUSER_PASSWORD-}" ]; then
  # 只判空，不判空白字符：强密码里含空格是合法的，管太宽等于给自己造一次起不来的事故
  echo "[entrypoint] ✗ SUPERUSER_PASSWORD 缺失（不回显值）"
  exit 1
fi

rm -f /tmp/lemo-setup-ready
echo "[entrypoint] 超管 upsert"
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
  touch /tmp/lemo-setup-ready
  echo "[entrypoint] ✓ setup.mjs 数据引导完成"
else
  echo "[entrypoint] ⚠ setup.mjs 失败"
  if [ "${LEMO_SECURITY_STRICT-}" = "1" ]; then
    # 严格模式：配置/安全引导失败不能带着已知缺口继续 serve（fail-closed）。
    echo "[entrypoint] ✗ 严格模式下 setup 失败，停止容器（修复配置后重启）"
    kill -TERM "$SERVE_PID" 2>/dev/null || true
    exit 1
  fi
  echo "[entrypoint] 非严格模式继续；排查后可重跑："
  echo "    docker compose exec pocketbase node /pb/setup.mjs"
fi

# serve 前台常驻；容器 stop 的 SIGTERM 转发给 serve 优雅退出
trap 'kill -TERM $SERVE_PID 2>/dev/null' TERM INT
wait $SERVE_PID

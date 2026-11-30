#!/bin/sh
# 3 Mbps egress edge: shape responses on eth0, forward to api / pocketbase.
# B8：整形失败必须让容器失败（不再 warn 后继续跑无整形轮次）。
# EDGE_MODE=netem|tbf；EDGE_FORCE_TC_FAIL=1 用于证明执行器会中止/标无效。
set -e

RATE="${EDGE_RATE:-3mbit}"
BURST="${EDGE_BURST:-256kbit}"
LATENCY="${EDGE_LATENCY:-400ms}"
MODE="${EDGE_MODE:-netem}"

if [ "${EDGE_FORCE_TC_FAIL:-0}" = "1" ]; then
  echo "[edge] forced tc failure (B8 drill)" >&2
  exit 1
fi

echo "[edge] mode=${MODE} rate=${RATE} (burst=${BURST}, latency=${LATENCY})"
tc qdisc del dev eth0 root 2>/dev/null || true
if [ "$MODE" = "tbf" ]; then
  if ! tc qdisc add dev eth0 root tbf rate "${RATE}" burst "${BURST}" latency "${LATENCY}"; then
    echo "[edge] ERROR: tc tbf failed; refusing to serve unshaped traffic" >&2
    exit 1
  fi
else
  if ! tc qdisc add dev eth0 root netem rate "${RATE}" limit 2000; then
    echo "[edge] ERROR: tc netem failed; refusing to serve unshaped traffic" >&2
    exit 1
  fi
fi

tc -s qdisc show dev eth0
printf '{"mode":"%s","rate":"%s","burst":"%s","startedAt":"%s","txBytes":%s}\n' \
  "$MODE" "$RATE" "$BURST" "$(date -Iseconds)" "$(cat /sys/class/net/eth0/statistics/tx_bytes)" \
  > /tmp/edge-state.json

socat TCP-LISTEN:8080,fork,reuseaddr TCP:api:8080 &
socat TCP-LISTEN:8090,fork,reuseaddr TCP:pocketbase:8090 &
wait

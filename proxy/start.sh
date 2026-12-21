#!/bin/sh
set -eu
# 记录进程启动时的配置，目录挂载随 git 原子换文件更新，旧进程必须重新启动。
sha256sum /etc/caddy/Caddyfile > /tmp/lemo-caddy.sha256
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile

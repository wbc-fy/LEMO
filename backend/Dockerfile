# ============================================================
# 乐模 LEMO 后端镜像（批次5⑦）—— PocketBase v0.40.5 (linux-amd64)
# ============================================================
# 注：刻意不写 `# syntax=docker/dockerfile:1` —— 该指令会让 BuildKit 绕过
#   registry mirror 直连 docker.io 拉 frontend 镜像（受限网络下必炸，本机实证）；
#   Docker 29 内置 frontend 已覆盖本文件全部语法。
# ⚠️ 仓库里的 backend/pocketbase.exe 是 Windows 二进制且被 .gitignore 忽略，
#   不可 COPY 进 linux 容器 → 构建时从 GitHub 官方 release 下载对应版本。
#   版本升级 = 改 ARG PB_VERSION（与本地开发用的 exe 版本保持一致！）。
#
# 入库内容（.gitignore 白名单同款）：pb_migrations/（schema 唯一真相源，
#   serve 启动自动应用）+ pb_hooks/（服务端事件真相源）+ setup.mjs（数据引导）。
# 数据持久化：pb_data 挂 volume（compose 定义），容器重建数据不丢。
#
# 启动顺序（entrypoint.sh）：superuser upsert → serve（自动迁移+钩子）→
#   健康等待 → setup.mjs（演示账号 + 种子归属收敛）→ serve 前台常驻。

FROM node:22-alpine

ARG PB_VERSION=0.40.5
WORKDIR /pb

# curl/unzip 取官方 release；wget(busybox 自带) 供健康检查
RUN apk add --no-cache curl unzip \
    && curl -fsSL "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip" -o /tmp/pb.zip \
    && unzip /tmp/pb.zip -d /pb pocketbase \
    && rm /tmp/pb.zip \
    && chmod +x /pb/pocketbase

COPY pb_migrations ./pb_migrations
COPY pb_hooks ./pb_hooks
COPY setup.mjs ./
COPY entrypoint.sh ./
RUN chmod +x ./entrypoint.sh

# 超管凭据（可被 compose environment 覆盖；生产环境务必改密）
ENV SUPERUSER_EMAIL=admin@lemo.local \
    SUPERUSER_PASSWORD=lemo-admin-2026

VOLUME /pb/pb_data
EXPOSE 8090
HEALTHCHECK --interval=10s --timeout=3s --retries=5 --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1:8090/api/health || exit 1

ENTRYPOINT ["/pb/entrypoint.sh"]

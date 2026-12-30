# ============================================================
# 乐模 LEMO 前端镜像（批次5⑦ 本地生产化就绪）
# ============================================================
# 注：刻意不写 `# syntax=docker/dockerfile:1`（同 backend/Dockerfile：受限网络下
#   frontend 拉取绕过 mirror 直连 docker.io 必炸；内置 frontend 语法已够用）。
# 三段式：deps（装依赖）→ build（next build 产 standalone）→ runner（最小运行层）。
#
# ⚠️ NEXT_PUBLIC_POCKETBASE_URL 是【构建期】内联进 JS 产物的（Next.js 语义：
#   NEXT_PUBLIC_* 在 build 时被静态替换进 bundle）——运行时改环境变量无效！
#   值必须是【浏览器可达】的 PocketBase 地址（不是容器互访地址）：
#   compose 默认传 http://localhost:8090（宿主机端口映射）；改端口/上域名时
#   用 --build-arg 重新构建。详见 docs/DEPLOY.md。
#
# 构建：docker compose up --build web（或 npm run docker:up）
# 运行层用 standalone 自包含包（next.config.mjs output:"standalone"）。

########## ① deps：仅锁文件变化时才重装（层缓存） ##########
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/assembly/package.json ./packages/assembly/
COPY packages/auth/package.json ./packages/auth/
COPY packages/cabinet/package.json ./packages/cabinet/
COPY packages/community/package.json ./packages/community/
COPY packages/mascot/package.json ./packages/mascot/
COPY packages/mod-parts/package.json ./packages/mod-parts/
COPY packages/model-library/package.json ./packages/model-library/
COPY packages/ui/package.json ./packages/ui/
COPY packages/viewer-3d/package.json ./packages/viewer-3d/
RUN npm ci --no-audit --no-fund

########## ② build：产出 .next/standalone ##########
FROM node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8090
ARG NEXT_PUBLIC_PHOTO_CDN=
ARG NEXT_PUBLIC_PHOTO_UPLOAD=0
ARG NEXT_PUBLIC_LEMO_BACKEND=auto
ARG NEXT_PUBLIC_LEMO_EDITION=legacy
ARG NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN=
ENV NEXT_PUBLIC_LEMO_EDITION=$NEXT_PUBLIC_LEMO_EDITION NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN=$NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN
# 完整原站仅在显式配置时共享账号。公开地址和开关会内联进客户端，修改后须重新构建。
ARG NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=0
ARG NEXT_PUBLIC_LEMO_MEDIA=0
ENV NEXT_PUBLIC_LEMO_MEDIA=$NEXT_PUBLIC_LEMO_MEDIA
ARG NEXT_PUBLIC_LEMO_TOOL_PB_URL=
ARG NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN=
ENV NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=$NEXT_PUBLIC_LEMO_SHARED_ACCOUNT \
    NEXT_PUBLIC_LEMO_TOOL_PB_URL=$NEXT_PUBLIC_LEMO_TOOL_PB_URL \
    NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN=$NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN
ARG NEXT_PUBLIC_TURNSTILE_SITEKEY=
ARG NEXT_PUBLIC_LEMO_OPERATOR=
ARG NEXT_PUBLIC_ASSETS_BASE=
ARG NEXT_PUBLIC_ASSET_PREFIX=
ARG NEXT_PUBLIC_LEMO_DEMO_PASSWORD=
ENV NEXT_PUBLIC_PHOTO_CDN=$NEXT_PUBLIC_PHOTO_CDN NEXT_PUBLIC_PHOTO_UPLOAD=$NEXT_PUBLIC_PHOTO_UPLOAD
ENV NEXT_PUBLIC_POCKETBASE_URL=$NEXT_PUBLIC_POCKETBASE_URL \
    NEXT_PUBLIC_LEMO_BACKEND=$NEXT_PUBLIC_LEMO_BACKEND \
    NEXT_PUBLIC_TURNSTILE_SITEKEY=$NEXT_PUBLIC_TURNSTILE_SITEKEY \
    NEXT_PUBLIC_LEMO_OPERATOR=$NEXT_PUBLIC_LEMO_OPERATOR \
    NEXT_PUBLIC_ASSETS_BASE=$NEXT_PUBLIC_ASSETS_BASE \
    NEXT_PUBLIC_ASSET_PREFIX=$NEXT_PUBLIC_ASSET_PREFIX \
    NEXT_PUBLIC_LEMO_DEMO_PASSWORD=$NEXT_PUBLIC_LEMO_DEMO_PASSWORD \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

########## ③ runner：最小运行层（不装 devDependencies、不含源码） ##########
FROM node:22-alpine AS runner
WORKDIR /app
# runner 独立起层，重新声明同一组公开参数，供服务端读取。
ARG NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=0
ARG NEXT_PUBLIC_LEMO_MEDIA=0
ENV NEXT_PUBLIC_LEMO_MEDIA=$NEXT_PUBLIC_LEMO_MEDIA
ARG NEXT_PUBLIC_LEMO_TOOL_PB_URL=
ARG NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN=
ENV NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=$NEXT_PUBLIC_LEMO_SHARED_ACCOUNT \
    NEXT_PUBLIC_LEMO_TOOL_PB_URL=$NEXT_PUBLIC_LEMO_TOOL_PB_URL \
    NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN=$NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# next 官方建议：非 root 用户运行
RUN addgroup -S nodejs -g 1001 && adduser -S nextjs -u 1001 -G nodejs
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public
# 采集器只在运行时挂载源码，Next standalone 无法追踪它通过 modelSync 使用的校验库。
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/zod ./node_modules/zod
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/aws4fetch ./node_modules/aws4fetch
RUN mkdir /media-state && chown nextjs:nodejs /media-state
USER nextjs
RUN node --input-type=module -e "import { z } from 'zod'; import sharp from 'sharp'; z.iso.date(); sharp.cache(false)"
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

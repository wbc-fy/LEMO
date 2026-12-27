# 以仓库根目录为上下文。前端独立构建，运行时镜像只带国际站和文字社区。
FROM node:24-bookworm-slim AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-fund --no-audit
COPY src/components/ui/ src/components/ui/
COPY src/lib/utils.ts src/lib/useKeyboardInset.ts src/lib/
COPY src/styles/ src/styles/
COPY public/brand/lemo-m15.svg public/brand/
COPY international/build.mjs international/
COPY international/web/ international/web/
RUN node international/build.mjs

FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY international/server.mjs international/start.mjs international/http.mjs international/protocol.mjs international/store.mjs international/schema.sql ./
COPY --from=build /build/international/public/ ./public/
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/community.sqlite
USER node
EXPOSE 8787
CMD ["node","start.mjs"]

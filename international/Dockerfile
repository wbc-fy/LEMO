# 国际版网页使用根 Dockerfile 独立构建。此服务仅提供互动和账号换票。
FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY international/*.mjs international/schema.sql ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/community.sqlite
USER node
EXPOSE 8787
CMD ["node","start.mjs"]

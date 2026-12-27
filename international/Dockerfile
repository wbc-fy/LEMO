FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY server.mjs start.mjs protocol.mjs store.mjs schema.sql ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/community.sqlite
USER node
EXPOSE 8787
CMD ["node","start.mjs"]

FROM node:24-bookworm-slim AS decoder
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=decoder /deps/node_modules/sharp ./node_modules/sharp
COPY --from=decoder /deps/node_modules/@img ./node_modules/@img
COPY --from=decoder /deps/node_modules/detect-libc ./node_modules/detect-libc
COPY --from=decoder /deps/node_modules/semver ./node_modules/semver
RUN node -e "require('sharp')({create:{width:1,height:1,channels:3,background:'white'}}).jpeg().toBuffer().catch(()=>process.exit(1))"
RUN mkdir /data && chown node:node /data
COPY international/*.mjs international/schema.sql ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/community.sqlite
USER node
EXPOSE 8787
CMD ["node","start.mjs"]

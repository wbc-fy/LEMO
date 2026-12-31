# 独立携带 curl 8.24、其 musl 运行库与 CA，避免替换 Bookworm 的系统库。
FROM curlimages/curl@sha256:7e4453d5b75226300a567e6b7b865d8c0da503d1550bbf5cd57849d69c8d9d4c AS client
USER root
RUN mkdir /client && cp /usr/bin/curl /etc/ssl/certs/ca-certificates.crt /client/ && \
    cp -L /lib/ld-musl-*.so.1 /client/loader && \
    for lib in $(ldd /usr/bin/curl | awk '$2 == "=>" {print $3}'); do cp -L "$lib" /client/ || exit 1; done

FROM node:24-bookworm-slim AS decoder
WORKDIR /deps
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
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=client /client /opt/curl
RUN printf '%s\n' '#!/bin/sh' 'exec /opt/curl/loader --library-path /opt/curl /opt/curl/curl --disable --cacert /opt/curl/ca-certificates.crt "$@"' > /usr/bin/curl && \
    chmod 755 /usr/bin/curl && curl --variable test=ok --expand-user '{{test}}' --aws-sigv4 aws:amz:auto:s3 --version
COPY --from=decoder /deps/node_modules/sharp ./node_modules/sharp
COPY --from=decoder /deps/node_modules/@img ./node_modules/@img
COPY --from=decoder /deps/node_modules/detect-libc ./node_modules/detect-libc
COPY --from=decoder /deps/node_modules/semver ./node_modules/semver
RUN node -e "require('sharp')({create:{width:1,height:1,channels:3,background:'white'}}).jpeg().toBuffer().catch(()=>process.exit(1))"
RUN mkdir /data && chown node:node /data
COPY international/archive/*.mjs international/archive/schema.sql ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/community.sqlite
USER node
EXPOSE 8787
CMD ["node","start.mjs"]

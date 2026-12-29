# ⚠ 第一行不写 `# syntax=docker/dockerfile:1`——它会绕过镜像加速直连 docker.io，
#   受限网络下构建必炸（CLAUDE 红线8 / LESSONS §八.14 同款教训，backend/Dockerfile 同规）
FROM node:22-alpine

# 从仓库根目录构建。Dockerfile.dockerignore 仅放行 worker 的锁文件和运行源码。
WORKDIR /app/worker

# 只装生产依赖。构建期依赖面（11-04 查证，别再猜）：
#   draco3dgltf / meshoptimizer = 纯 wasm，无编译；
#   sharp 是**硬依赖**（functions → ndarray-pixels → sharp），甩不掉，
#   但 package-lock 里全平台二进制都在（含 @img/sharp-linuxmusl-x64 + 对应 libvips），
#   npm ci 会按 os/cpu/libc 自动挑 alpine 那份 ⇒ 不需要 apk 编译工具链、也不需要退化成 npm install。
COPY worker/package.json worker/package-lock.json ./
# 国内构建可覆盖：docker compose build --build-arg NPM_REGISTRY=https://registry.npmmirror.com worker
ARG NPM_REGISTRY=
RUN npm ci --omit=dev ${NPM_REGISTRY:+--registry=${NPM_REGISTRY}}

COPY worker/*.mjs ./
COPY services/model-worker/*.mjs /app/services/model-worker/

# 只读根文件系统下的唯一可写点（compose tmpfs 也挂这里）。
ENV NODE_ENV=production \
    TMPDIR=/tmp
RUN mkdir -p /tmp && chown node:node /tmp

# node 用户只读挂载加工身份的凭据卷。
USER node

# 日志走 stdout，由 docker logs / deploy 脚本 tail 收取（不写文件、不自建轮转）
CMD ["node", "index.mjs"]

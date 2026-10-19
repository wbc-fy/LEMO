# LEMO 部署手册（本地生产化就绪 · 批次5⑦）

> 目标形态：**一台机器（或 VPS）上 `docker compose up --build` 一条命令拉起全站**。
> 本文档覆盖：编排结构、环境变量、数据持久化、常见陷阱（尤其 `NEXT_PUBLIC_*`
> 构建期内联）、非 Docker 的裸机替代方案。

## 1. 编排结构

```
docker-compose.yml
├── pocketbase   后端单二进制（backend/Dockerfile）
│     entrypoint：superuser upsert → serve（自动应用 pb_migrations + 加载 pb_hooks）
│                 → 健康等待 → node setup.mjs（演示账号 + 种子归属收敛）→ 常驻
│     端口 8090：REST API + 管理后台（http://localhost:8090/_/）
│     数据卷 pb_data → /pb/pb_data（迁移记录/业务数据/上传的图片文件全在这）
└── web          Next.js standalone（根 Dockerfile，三段式 deps→build→runner）
      node server.js，端口 3000，depends_on pocketbase healthy
      非 root 运行（nextjs:1001）
```

- PocketBase 版本由 `backend/Dockerfile` 的 `ARG PB_VERSION=0.40.5` 钉死，
  **与本地开发用的 `backend/pocketbase.exe` 版本保持一致**（升级两处同改）。
- 镜像从 GitHub 官方 release 下载 linux-amd64 二进制——仓库里的 exe 是
  Windows 版且被 gitignore，不参与镜像构建。

## 2. 快速起停

```bash
npm run docker:up      # = docker compose up --build -d
npm run docker:down    # = docker compose down（pb_data 卷保留，数据不丢）
```

首启完成后：

| 入口 | 地址 |
|---|---|
| 前端 | http://localhost:3000 |
| PocketBase API | http://localhost:8090/api/health |
| PB 管理后台 | http://localhost:8090/_/ （admin@lemo.local / lemo-admin-2026） |
| 演示账号 | demo@lemo.local / demo12345678（setup.mjs 自动创建） |

**生产环境务必改掉默认超管密码**：`.env` 里设 `SUPERUSER_EMAIL/SUPERUSER_PASSWORD`
（compose 已透传），或起容器后进后台修改。

## 3. 环境变量

样例见根目录 `.env.example`（compose 自动读同目录 `.env`）。

| 变量 | 消费方 | 默认 | 说明 |
|---|---|---|---|
| `NEXT_PUBLIC_POCKETBASE_URL` | web（**构建期**） | `http://localhost:8090` | 浏览器可达的 PB 地址 |
| `NEXT_PUBLIC_LEMO_BACKEND` | web（**构建期**） | `auto` | `auto` 探测健康走远程，不可达回落 mock；`pocketbase` 强制远程；`mock` 纯前端 |
| `SUPERUSER_EMAIL/PASSWORD` | pocketbase 容器 | admin@lemo.local / … | entrypoint 幂等 upsert |
| `PB_URL` | backend/setup.mjs（裸机直跑时） | `http://127.0.0.1:8090` | 容器内 entrypoint 已自动注入 |

### ⚠️ 头号陷阱：`NEXT_PUBLIC_*` 是构建期内联

Next.js 在 `next build` 时把 `NEXT_PUBLIC_*` 的值**静态替换进 JS bundle**，
运行时改环境变量**无效**。因此：

- 值必须是**浏览器**可达的地址（`localhost:8090` 是宿主机映射端口视角；
  **不要**填 `http://pocketbase:8090` 这种容器互访名——浏览器解析不到）；
- 改地址/端口/域名后必须 `docker compose build web` 重新构建；
- 前端连不上后端时，第一检查项就是构建时用的这个值。

### 反代 / 公网部署注意

- PocketBase 走反代（nginx/caddy/traefik）时须转发真实客户端 IP，并在
  PB 设置里开启 trustedProxy（否则匿名浏览计数的 `e.realIP()` 全部折叠成
  反代地址，同日只计一次——批次5⑥ 的去重键语义）；
- 全站上 HTTPS 后 `NEXT_PUBLIC_POCKETBASE_URL` 同步换 `https://`，重建 web；
- PB 管理后台 `/_/` 建议用反代做 IP 白名单或 basic auth 加锁。

## 4. 数据持久化与备份

- 一切状态在命名卷 `pb_data`：SQLite 库（业务数据+迁移记录）+ `storage/`
  （上传的藏品/帖子照片）；
- 备份：`docker compose exec pocketbase tar czf - /pb/pb_data > backup.tgz`
  （或停服后直接拷卷）；恢复 = 解包回卷再起容器（迁移幂等，自动跳过已应用项）；
- `docker compose down -v` 会**删卷**（连同全部数据），慎用；
- 迁移是唯一 schema 真相源：新字段/新集合 = 追加 `backend/pb_migrations/`
  文件，重启容器自动应用（红线 §5）。

## 5. 裸机替代（不用 Docker）

1. 后端：下载对应平台 PocketBase v0.40.5 → `superuser upsert` → `serve`
   （自动迁移）→ `PB_URL=… node backend/setup.mjs`；
2. 前端：`npm ci && npm run build && npm run start`（standalone 产物同样可用：
   `node .next/standalone/server.js`，需手动拷 `.next/static` 与 `public/` 进
   standalone 目录——Docker runner 层做的就是这件事）；
3. Windows 本地开发快捷方式：`npm run pb:serve` + `npm run pb:setup` + `npm run dev`。

## 6. 故障排查

| 症状 | 排查 |
|---|---|
| web 起不来，日志 `EADDRINUSE` | 宿主 3000 被占（常见：`next dev` 还开着）；先停本地 dev |
| 前端页面能开但全部回落 mock 内容 | ①`NEXT_PUBLIC_POCKETBASE_URL` 构建值是否浏览器可达 ②pocketbase 容器 healthy？③`NEXT_PUBLIC_LEMO_BACKEND=mock` 误设？ |
| pocketbase 容器 crash-loop | `docker compose logs pocketbase`——常见：迁移报错（全批回滚，修迁移文件后 `up --build`）；entrypoint 在 setup 失败时不退出，可进容器排查 |
| 匿名浏览数不涨 | 同日同人只计一次是**预期**（post_views UNIQUE 去重）；反代未透传真实 IP 也会全员折叠成一个键，见 §3 |
| 上传的照片 404 | 图片文件存 `pb_data/storage/`——确认卷没被 `down -v` 删掉 |

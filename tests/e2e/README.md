# 浏览器 E2E（Playwright）

真实 Next.js（生产构建）+ 临时 PocketBase（全量迁移）+ 真实 Chromium。
编排入口 `run.mjs`；规格在 `specs/`，夹具在 `support/`。

## 本地运行

```sh
# 首次：
npm ci
npm ci --prefix worker          # 根 npm test 的 worker 用例需要（E2E 本身不需要）
node node_modules/playwright/cli.js install chromium   # 本机 Git Bash 下 npx 可能被 ExecutionPolicy 拦
# 本机需有 PocketBase 二进制：
#   backend/pocketbase.exe（Windows）或 backend/pocketbase；
#   也可 PB_BINARY=<绝对路径> 指向已有二进制。
npm run test:e2e
```

- 固定端口：web `13100` / PB `18090`。被占时直接报错退出，不杀占用者。
- **构建隔离**：构建与启动都用 `.e2e-next/`（`LEMO_E2E_DIST_DIR`），普通 `.next` 的 `BUILD_ID` 在运行前后必须不变；没有"跳过构建复用旧产物"模式，每次都用当轮临时 PB 地址重新构建。
- **环境隔离**：`support/env.mjs` 先清掉宿主继承的全部 `LEMO_* / NEXT_PUBLIC_* / OSS_* / SMTP_* / TURNSTILE_*`，只写回回环地址、每轮随机 `LEMO_INTERNAL_SECRET`，并关停 AI/OSS/CDN/SMTP/Turnstile；`assertE2EIsolation` 在构建前、起服务前各复核一次。
- 每次新建临时 PB 库（`%TEMP%/lemo-e2e-pb-*`），跑完删除；不碰本机 `:3000/:8090`。
- 调试单条：`npm run test:e2e -- --grep 分页`（仍会完整构建，避免复用错误产物）。
- 失败证据：`test-results/`（trace、截图、error-context）与 `e2e-artifacts/`（PB/Next/构建日志、夹具 state）。两者都已 gitignore；CI 失败时上传为附件。

## 约定

- 0 retry、1 worker：过就是可重复的过，不允许用重试掩盖竞态。
- 规格内禁止固定 `sleep`：等元素/响应/帧；旧请求竞态用 `route.fetch()` 扣住真实响应，由测试闸门放行后再断言没有闪回。
- 隔离回归双份：`isolation.test.ts`（vitest，假生产地址验证清洗/拒绝，不发网络）与 `specs/isolation.spec.ts`（真实浏览器断言全部请求只到回环）。
- 新增用例只加 `specs/*.spec.ts`；夹具数据放 `support/seed.mjs`，账号/标题从 `state` 取，不硬编码随机 ID。

# 性能测量工具

接口延迟、帖子容量和迁移前对账见[数据库性能手册](../../docs/perf/database-capacity.md)。下文介绍首页首屏测量。

本目录是「首屏性能专项」的可复跑量具。原则：**先建立生产构建基线，再改代码，同口径复测**。
所有结论都要能由这里的命令重现，不靠体感。

| 文件 | 作用 |
| --- | --- |
| `home-first-paint.mjs` | 真实 Chromium（iPhone 13 仿真 + CPU 4× 节流）跑生产站点，输出 TTFB/FCP/LCP/TBT/主线程耗时/传输字节/请求条数与原始请求日志 |
| `home-bundle.mjs` | 解析 `.next/app-build-manifest.json`，列出某路由首屏实际引用的 chunk 与字节，并扫描 three/R3F/drei 等重包特征 |
| `compare.mjs` | 两份测量 JSON 的同口径对照表（支持 `--md`） |

## 一、准备（独立工作树）

不要在主工作树构建（会顶掉用户 `next dev` 的 `.next`）。示例端口：Web `13200`、PB `18090`。

```powershell
git fetch origin
git worktree add -b perf/home-first-paint E:\LEMO-perf origin/main
cd E:\LEMO-perf
npm ci
npm ci --prefix worker        # 跑 npm test 才需要
```

复制一份 PocketBase 数据目录，避免污染本机开发库：

```powershell
Copy-Item -Recurse E:\LEMO\backend\pb_data E:\LEMO-perf-runtime\pb_data
E:\LEMO\backend\pocketbase.exe serve --http=0.0.0.0:18090 `
  --dir=E:\LEMO-perf-runtime\pb_data `
  --hooksDir=E:\LEMO\backend\pb_hooks `
  --migrationsDir=E:\LEMO\backend\pb_migrations
```

## 二、构建与启动（构建期与预览严格串行）

`NEXT_PUBLIC_POCKETBASE_URL` 是**构建期内联**的客户端基址（LESSONS §1.15）。用非
localhost 的地址（如本机 LAN IP）可以让服务端/客户端都走「远程」语义：

```powershell
$env:NEXT_PUBLIC_POCKETBASE_URL = "http://<LAN-IP>:18090"
$env:LEMO_PB_SERVER_URL = "http://<LAN-IP>:18090"
npm run build
npx next start -p 13200 -H 127.0.0.1
```

先确认服务端缓存已从 `STALE` 稳定到 `HIT`，再开始浏览器测量（脚本会自动预探）。

## 三、测量

```powershell
# 移动端 4× CPU（本地链路）：游客 + 登录 × 冷/暖缓存，5 轮取中位数
node scripts/perf/home-first-paint.mjs --base-url http://127.0.0.1:13200 `
  --pb-url http://<LAN-IP>:18090 --label baseline --runs 5 --cpu 4 --network none `
  --out perf/before-nonet.json

# 叠加 Fast 3G（1.6Mbps / 150ms RTT）：真实弱网首访，3 轮
node scripts/perf/home-first-paint.mjs --base-url http://127.0.0.1:13200 `
  --pb-url http://<LAN-IP>:18090 --label baseline-3g --runs 3 --cpu 4 --network fast3g `
  --out perf/before-3g.json

# A/B 交替（推荐）：两套构建各起一个端口，同一轮内交替测量并逐轮对调顺序，
# 抵消机器负载漂移；summary 的 key 会带 a:/b: 前缀
node scripts/perf/home-first-paint.mjs --base-url http://127.0.0.1:13200 `
  --pair-url http://127.0.0.1:13201 --pb-url http://<LAN-IP>:18090 `
  --label pair-3g --runs 3 --cpu 4 --network fast3g --out perf/pair-3g.json

# 首屏 bundle 结构（不需要起服务，但需要 build 产物）
node scripts/perf/home-bundle.mjs --json perf/bundle-before.json

# 优化后复跑同样命令 → after-*.json，再对比
node scripts/perf/compare.mjs perf/before-nonet.json perf/after-nonet.json --md
```

## 四、口径与边界

- **冷缓存**：全新浏览器上下文的首个导航（无 HTTP 缓存、无连接复用）。
- **暖缓存**：同一上下文里**新开页面**的第二次导航（复用 HTTP 缓存）。不用同页
  reload——Chromium 可能走 bfcache/同渲染进程，脚本不执行，TBT 会假性归零（本工
  具早期版本踩过，已修）。
- **游客** = `lemo.auth.choice=out`；**登录** = 直接向 PB 换取真实用户会话并写入
  `lemo.pb.auth`（与 App 的 AsyncAuthStore 持久化格式一致）。
- **服务端 ISR**：首页是 `revalidate = 60` 的静态页。测量脚本每轮先 GET 到 `HIT`
  再开浏览器，避免「刚好赶上重验证」污染冷/暖对照；重验证本身另做一次 70s 空闲
  后的单请求探测。
- LCP/TBT/CLS 由页面内 `PerformanceObserver` 采集；主线程耗时用 CDP
  `Performance.getMetrics` 增量（TaskDuration/ScriptDuration/LayoutDuration）。
- 跨机器/跨网络绝对值不可比，只能同环境前后对照；结构性指标（请求条数、字节数、
  RSC 预取数）可以跨环境比较。

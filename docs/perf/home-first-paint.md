# 首页首屏性能专项（2026-12-07）

> 目标：解决首次进入网站的短暂卡顿，优先移动端；不改 UI/交互，不删功能，不靠隐藏内容或人为延迟。
> 所有数字都可用 `scripts/perf/` 下的量具复跑，口径见 §1。

## 0. 结论摘要

| 指标（移动端 4× CPU） | 优化前 | 优化后 | 变化 |
| --- | ---: | ---: | ---: |
| 3G 首访 LCP（游客） | **9152 ms** | **2488 ms** | **−72.8%** |
| 3G 首访 LCP（登录） | 8392 ms | 2352 ms | −72.0% |
| 首访图片传输（3G，游客） | 1535 KB | 362 KB | −76.4% |
| 3G 首访 TBT（游客） | 868 ms | 671 ms | −22.7% |
| 本地链路 TBT（游客） | 822 ms | 604 ms | −26.5% |
| 主线程任务（本地链路，游客） | 2520 ms | 2226 ms | −11.7% |
| 首屏 JS（load 前发起，游客） | 263 KB | 219 KB | −16.7% |
| 首页 First Load JS（构建表） | 234 KB | 189 KB | −19.2% |
| 首屏 HTML（gzip） | 18.6 KB | 12.3 KB | −33.9% |
| 首屏 DOM 节点 | 964 | 493 | −48.9% |
| 首屏 RSC 请求 | 10 | 4 | −60% |
| 帖卡自动 prefetch | 6 | 0 | −100% |

一句话：**首屏卡顿的主因不是 RSC 取数，而是（1）webp 缩略图被 PocketBase 转成更大的 PNG、
（2）非首屏频道的数据与 DOM 全进了首屏、（3）重 barrel/自动预取把首屏带宽和主线程占满。**
三处都按测量结果修掉后，弱网首访 LCP 从 9.1s 降到 2.5s。

## 1. 测量口径（可复跑）

完整步骤见 [`scripts/perf/README.md`](../../scripts/perf/README.md)。要点：

- 生产构建（`next build` + `next start`），**不是** `next dev`；首页是 `revalidate = 60` 的静态页。
- Chromium 移动端仿真（iPhone 13：390×844、DPR 3、触屏），CDP CPU 4× 节流。
- 冷缓存 = 全新浏览器上下文首个导航；暖缓存 = 同上下文**新开页面**的第二次导航
  （同页 reload 可能走 bfcache/同渲染进程，脚本不执行，TBT 会假性归零）。
- 游客 = `lemo.auth.choice=out`；登录 = 向 PB 换取真实会话后写入 `lemo.pb.auth`
  （与 App 的 AsyncAuthStore 同格式），`lemo.auth.choice=user`。
- 网络两档：`none`（同机回环）与 `fast3g`（1.6 Mbps ↓ / 150 ms RTT）。
- **A/B 交替**：同一轮里依次测优化前/优化后两套构建，并逐轮对调顺序，抵消机器负载漂移
  （本轮测量时机器的 CPU 占用在 85–94%，绝对值偏大；结构性指标与交替对照仍可比）。
- 数据：`E:\LEMO-perf-runtime\pair-*.json`（本机临时目录，不入库）；命令可重新生成。

## 2. 优化前瓶颈（按实测证据排序）

### 2.1 图片：`thumb=640x0` 反而把 webp 放大 4.5 倍
6 张可见卡片各 232 KB，图片合计 1.44–1.54 MB。`HEAD` 同一文件：

| 请求 | 实际格式 | 字节 |
| --- | --- | ---: |
| `…/01_home_xxx.webp`（原图） | webp 780×1688 | **51,072** |
| `…?thumb=640x0` | **PNG 640×1385** | **231,909** |
| `…?thumb=1080x0` | **PNG** | 487,403 |

PocketBase 0.40 对 webp/gif 生成缩略图时重新编码成 PNG；上传链路又把照片统一压成 webp，
于是「列表小图」等于把每张图放大。根因与对策已记入 [LESSONS §1.17](../LESSONS.md#environment)。

### 2.2 非首屏频道在 RSC 首屏里取数 + 渲染
`page.tsx` 的 `Promise.all` 取了广场、论坛、广告、官方、公告五份数据，`HomeTabs` 又把
论坛 20 行帖子与官方 5 张组织卡**始终挂载**（`display:none`）：
首屏 HTML 145 KB（gzip 18.6 KB）、DOM 964 个节点；论坛/官方的数据与客户端 chunk 都算了首屏账。
另外 `featureFlags.plazaAds=false` 时仍无条件 `getPlazaAds()`，查完永不渲染。

### 2.3 `@/lib/api` 总入口把 12 个域 + 全量 mock 拖进首屏
`BanKickListener`（layout 级）、`useAuth`、`MessagesBadge`、`HomeTabs`、两个 feed loader、
`useInteractions` 都从 `@/lib/api` 静态导入；该 barrel 再导出 admin/modparts/build/cabinet…，
各域又从 `@/lib/mock` 总入口取种子 → `mock/builds.ts` 等整包进首屏。
首页 First Load JS 234 KB（首屏 chunk 228.5 KB gzip / 17 块），其中两块「全域名 + mock」约 54 KB gzip。

### 2.4 帖卡自动 prefetch 抢带宽
Next 15 对带 `loading.tsx` 的动态路由会预取 RSC + 路由 chunk：首屏 6 张卡 → 6 条 `_rsc`
与约 74 KB 路由 JS，和封面图抢同一批连接（3G 下直接推高 LCP）。

### 2.5 其余首屏成本
- 布局层静态引入 Radix Tabs（首页只用轻标签）与 Radix Dialog（创作抽屉默认关闭）。
- 小乐桌宠在水合窗口挂载、首次进入预载 2 张表情（≈98 KB），并且先请求 `idle.webp`
  再立刻切 `greet.webp`，把前者 abort。
- 同一页两个 `useAuth`（TopNavActions + MessagesBadge）各跑一次
  `getCurrentUser → /api/lemo/self-flags`，登录态首屏重复 1 条请求。
- 15 张 `NoteCard` 各挂一对 window 监听器、各读两次 localStorage（互动状态）。
- 移动端隐藏的页脚备案图仍参与首屏下载（19 KB）。
- `HomeTabs` 在 effect 里同步读 `offsetHeight`（强制布局）。

## 3. 做了什么（与不改什么）

| 文件 | 改动 | 对应瓶颈 |
| --- | --- | --- |
| `src/lib/api/core/media.ts` | webp/gif 跳过 `thumb` 回原图；JPEG/PNG 保持档位 | 2.1 |
| `src/app/page.tsx` | 首屏只取广场 + 公告；广告按 flag 取；删除论坛/官方取数 | 2.2 |
| `src/features/feed/HomeTabs.tsx` | 论坛/官方/关注**首次点开才动态挂载**；之后常驻（状态/滚动保留）；RO 替代手动量高 | 2.2 / 2.5 |
| `src/features/feed/ForumFeedLoader.tsx` | `initial` 变可选，挂载自行拉第 1 页 | 2.2 |
| `src/features/feed/OfficialOrgsPanel.tsx`（新） | 官方列表首次点开才取数/渲染，搜索与排序语义不变 | 2.2 |
| 首页路径 8 个文件 | 改为直连域文件（`api/posts/queries`、`api/users`、`api/messages` …），不再走总 barrel | 2.3 |
| `src/lib/api/**` 9 个文件 | mock 总入口改子模块（`mock/users`、`mock/posts`…） | 2.3 |
| `src/components/ui/Tabs.tsx` + `TabsPanels.tsx`（新） | 轻形态不带 Radix；传 `panels` 的页面按需加载 Radix 实现（保留 SSR） | 2.5 |
| `src/components/ui/BottomNav.tsx` | 创作抽屉 `next/dynamic` 按需；一级导航 prefetch 延后到 load/idle（3s 兜底） | 2.5 |
| `src/components/post/NoteCard.tsx`、`features/feed/PostItem.tsx` | `prefetch={false}`（详情页点击时再取） | 2.4 |
| `src/features/mascot/MascotPet.tsx` | 首帧后 idle 挂载（2s 兜底）；预载减为 1 张且 idle 后；首访先定 greet 防 abort；`decoding=async` + 低优先级 | 2.5 |
| `src/features/auth/useAuth.ts` | 身份快照共享（在途合并 + 5s TTL，`refresh()` 绕过），等会话水合避免 anon→uid 双键 | 2.5 |
| `src/lib/interactions.ts` | 模块级单快照 + `useSyncExternalStore`：N 张卡共享 1 对监听器/1 次存储读 | 2.5 |
| `src/components/ui/FilingLinks.tsx` | 备案图标 `loading=lazy` | 2.5 |
| `next.config.mjs` | 显式 `compress: true`、`poweredByHeader: false` | 审计项 |

**明确没做**：不改视觉与交互、不删频道/筛选/搜索/实时消息/权限判断、不改数据口径；
没有把首屏内容延迟渲染来「刷分」（桌宠是装饰层，且仍会在 2s 内出现；论坛/官方本来就不可见）。
`zod`（约 24 KB gzip）仍留在首屏：客户端续页/本机副本解析确实需要它，拆它属于另一笔架构账。

## 4. 优化前后数据

### 4.1 本地链路（CPU 4×，无网络节流，5 轮中位数）

| 场景 | LCP | TBT | 主线程 | 首屏 JS | 图片 | 请求 | RSC | 帖卡预取 | DOM |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 游客首访 · 前 | 380 | 822 | 2520 | 263 KB | 1440 KB | 57 | 10 | 6 | 964 |
| 游客首访 · 后 | 368 | **604** | **2226** | **219 KB** | **408 KB** | 55 | **4** | **0** | **493** |
| 登录首访 · 前 | 384 | 999 | 2825 | 263 KB | 1440 KB | 82 | 10 | 6 | 967 |
| 登录首访 · 后 | 400 | **758** | **2419** | **219 KB** | **408 KB** | 77 | **4** | **0** | 496 |
| 游客暖缓存 · 前 | 368 | 817 | 2380 | 0 | 49 KB | 57 | 10 | 6 | 953 |
| 游客暖缓存 · 后 | 332 | **706** | **2193** | 0 | 49 KB | 55 | 4 | 0 | 482 |

> 本地回环下图片不是瓶颈，LCP 主要由首屏文本决定，所以 LCP 变化小；看弱网一档。
> 「首屏 JS」= 文档 `load` 之前**发起**的脚本请求字节；load 后才启动的预取不计入。

### 4.2 Fast 3G（1.6 Mbps / 150 ms RTT，CPU 4×，3 轮中位数）

| 场景 | LCP | FCP | TBT | 图片 | JS | 请求 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 游客首访 · 前 | **9152** | 1252 | 868 | 1535 KB | 337 KB | 59 |
| 游客首访 · 后 | **2488** | 1180 | 671 | 362 KB | 290 KB | 55 |
| 登录首访 · 前 | 8392 | 1196 | 3105 | 1487 KB | 337 KB | 86 |
| 登录首访 · 后 | 2352 | 2088 | 2274 | 314 KB | 219 KB | 33* |

\* 登录态 3G 的请求条数受测量窗口影响（页面更慢时部分延后预取来不及进入窗口），
不宜单独当收益；登录态稳定的结构性收益是 `self-flags` 2→1 与首屏 RSC 10→4。

### 4.3 构建产物 / 服务端 payload

| 指标 | 前 | 后 |
| --- | ---: | ---: |
| 首页 First Load JS（`next build`） | 234 KB | **189 KB**（−19.2%） |
| 首屏 chunk（gzip） | 228.5 KB / 17 块 | **184.3 KB / 14 块**（−19.3%） |
| 首屏 HTML 原始 / gzip | 145,145 / 18,637 B | **74,737 / 12,315 B**（−48.5% / −33.9%） |
| ISR `HIT` TTFB（空闲 70s 后第二请求） | 22 ms | 15–26 ms |
| ISR `STALE` 首个请求 TTFB | 38–39 ms | 31–66 ms |

说明：ISR 在本次环境下本来就是「STALE 先回、后台重验证」，没有稳定复现出基线 3.5s 的阻塞；
因此**不把 ISR TTFB 下降算成本次收益**，只认 HTML/RSC payload 减半这个结构性结果
（首屏少渲染 20 行帖子 + 5 张组织卡 + 对应 flight 数据）。

## 5. Bundle 审计（需求第 4 条）

- 首页首屏**未引入** three.js / `@react-three/fiber` / `@react-three/drei` / `three-stdlib` /
  灯箱（`home-bundle.mjs` 特征串扫描 + 浏览器 HTML 脚本双查）。3D 仍然只在 `/build/*`、
  `/mod-parts/*`、`/me/parts/*/place` 等路由按需加载。
- 首页确实曾引入：全量 API 域 + 全量 mock（经 barrel）、Radix Tabs（`Tabs`）、
  Radix Dialog（`Sheet`）。后两者现已按需；前两者已按域/按 mock 子模块拆开。
- `zod` 仍在首屏（帖子解析需要），作为已知剩余成本记录在案。

## 6. 其他核对项（需求第 7、8、9 条）

- **用户状态初始化**：`remoteBoot` 本身已全局单飞；本次修掉的是 `getCurrentUser → self-flags`
  在两个 `useAuth` 实例间的重复（登录态首屏 2→1，CDP 计数验证）。
- **实时连接**：封锁踢出、私信、通知三路订阅共用 PocketBase SDK 的**同一条 SSE 连接**，
  未发现重复连接；本次未改动（安全/实时语义保持）。
- **未读数**：`getUnreadCount + getNewNotifCount` 各一条，是产品语义要求的两个来源，无重复挂载。
- **本机副本对账**：`reconcileLocalPosts()` 在无本机帖子时直接返回（不发请求），典型用户零成本。
- **图片/懒加载/CDN/ISR/压缩**：
  - 缩略图档位「实际生效」为负收益，已按格式分派修正（§2.1）；
  - 列表图 `loading=lazy` + 首两张 `eager/high` 保持；页脚隐藏图改为 lazy；
  - CDN 走 `NEXT_PUBLIC_ASSET_PREFIX`（构建期注入，本机未设，生产按三步启用）；
  - ISR 与 gzip 均实测生效（`x-nextjs-cache: HIT`、`content-encoding: gzip`）；
  - `next.config.mjs` 显式写出 `compress: true` 便于审计。
- **强制同步布局 / 长任务 / 无效重渲染**：
  - 去掉 `HomeTabs` 水合期同步 `offsetHeight`（ResizeObserver 首次回调即给值）；
  - `NoteCard` 的互动状态改为共享快照，15 张卡不再各挂 2 个监听器、各读 2 次 localStorage；
  - 首屏 DOM 减半直接降低水合量；TBT/主线程数据见 §4。

## 7. 回归测试

新增（`npm test` 即跑）：

- `tests/perf/home-import-graph.test.ts`：首屏客户端依赖图不得含 three/R3F/drei/灯箱；
  不得静态到达 `src/lib/api/index.ts` 与 `src/lib/mock/index.ts`；论坛/官方/关注必须动态 import。
- `tests/lib/media-thumb.test.ts`：webp/gif 不带 thumb，jpeg/png 保持档位；三档派生语义。
- `tests/ui/auth-snapshot.test.ts`：同页两个 `useAuth` 只发一次身份请求；`refresh()` 绕过缓存。
- `tests/ui/home-tabs-lazy.test.ts`：首屏不挂载论坛/官方；点开才挂载；切走不卸载。

量具（手动/CI 可选，见 `scripts/perf/README.md`）：
`home-first-paint.mjs`（A/B 交替）、`home-bundle.mjs`、`compare.mjs`。

## 8. 复跑命令

```powershell
# 两套构建各起一个端口（13200=优化后，13201=优化前），然后：
node scripts/perf/home-first-paint.mjs `
  --base-url http://127.0.0.1:13200 --pair-url http://127.0.0.1:13201 `
  --pb-url http://<LAN-IP>:18090 --label pair-nonet --runs 5 --cpu 4 --network none `
  --out perf/pair-nonet.json
node scripts/perf/home-first-paint.mjs ... --runs 3 --network fast3g --out perf/pair-3g.json
node scripts/perf/home-bundle.mjs --json perf/bundle-after.json
```

## 9. 环境与边界

- 本机 Windows / Node v24.16.0 / Next 15.5.29 / PocketBase 0.40.5；PB 用 `pb_data` 的隔离副本，
  Web/PB 端口 `13200`/`13201` 与 `18090`，不碰用户 `:3000`/`:8090`。
- 基线 = `origin/main`（合并最新上游后的 `c28f6bd`）；优化后 = 同基线 + 本批改动。
  两套构建用同一份 PB 数据、同一台机器、同一脚本、交替测量。
- 测量期间机器 CPU 占用 85–94%（有无关的 Android 模拟器/Java 进程），绝对毫秒偏大；
  LCP/图片/字节/DOM 这类结构性结果稳定，TBT/主线程看相对方向。
- 本地 PB 走 LAN IP（非 localhost）以避开 `demoLocal` 的 mock 垫底，接近生产远程语义；
  因此本地数据是 15 条精选、19 条论坛首页，生产条数不同但结构性结论不变。

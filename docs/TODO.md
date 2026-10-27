# LEMO 待做清单（未开工项）

> 只收**还没动手**的事。开工了就挪出本文，成果与验证记 [`CHANGELOG.md`](../CHANGELOG.md)，踩到的坑记 [`LESSONS.md`](./LESSONS.md)。
> 每条写清：现状与代价 → 触发条件（什么时候必须做）→ 打算怎么做。**触发条件没到就别做**（防止为不会发生的问题上锁）。

---

## 1. 灯箱（Lightbox）原图窗口化

- **现状**：灯箱一开，整组照片的**原图**就开始下载。实测：三图帖 = 3 条原图请求，两图藏品 = 2 条。引擎 `yet-another-react-lightbox` 会渲染相邻 slide 以备滑动，面板可见时全部命中。落点 [`src/components/ui/Lightbox.tsx`](../src/components/ui/Lightbox.tsx)（`images` 由调用方整组传入：帖子详情 [`PostGallery.tsx`](../src/features/feed/PostGallery.tsx)、展柜抽屉 [`ModelDetailSheet.tsx`](../src/features/cabinet/ModelDetailSheet.tsx)）。
- **为什么先不做**：主图早已吃 1080x0、切换有预取，**日常浏览不再等原图**；灯箱是用户显式点「原图」后的动作，多下几张属于"他要才下"。真痛点要等图多且网差时才出现。
- **代价上限**：帖子最多 9 张（`uploadConfig.maxPhotos` + 迁移 1793400000）。客户端压图后单张原图通常几十至几百 KB（`compressImageFile`：webp 0.85、长边 2560、≤200KB 直通），九张全下最坏量级 = 数 MB / 帖。⚠️ 未压过的**小 PNG 截图**是反例：`thumb=1080x0` 会被服务端放大、字节可能大于原图（LESSONS §八.46③ 同源现象）。
- **触发条件（满足任一条再做）**：① 出现带 6–9 张图的真实帖子并被投诉打开慢/费流量；② 上 CDN/OSS+流量计费开始产生可观测成本；③ 弱网内测用户实测反馈。
- **打算怎么做**：给灯箱喂**窗口**而不是整组——只渲染当前 ±1 张，滑动到边界再补；保持 `index`/`onIndexChange` 对外契约不变（两消费方零 diff）。验收断言照本轮手法：切到第 N 张时"未进入窗口的原图"不出现在 `performance.getEntriesByType('resource')` 里。
- **登记时间**：2026-10-27（图片切换提速批次实测暴露，用户决定"先这样"）。

---

## 2. 收口：users 公开面泄漏特权字段（安全）

- **现状（本机实测）**：`GET /api/collections/users/records` 匿名可读（1792343522 `up` 段刻意放开 list/view，官方主页按 handle 查人 + `overlayAuthors` 作者名覆盖都依赖它），返回体含 **`isAdmin` / `isBanned` / `bannedUntil` / `verified`**。本机三行样本直接读出 `admin1 → isAdmin:true`。`email` 没漏（`emailVisibility=false` 生效）。
- **危害**：任何人可枚举**哪个 handle 是管理员**（钓鱼/定向撞库的第一步），以及谁被封禁、封到几时。不涉及凭据泄露，但显著降低攻击成本。
- **为什么不能只打 `hidden=true`**：PB 的字段 hidden 对**非超管一律隐藏**，而后台准入正是靠客户端读**本人** `isAdmin`（[`src/lib/api/admin.ts`](../src/lib/api/admin.ts) 头注 L16 记录的设计：`getOne(myId).isAdmin` 即服务端真值，无服务端代理）。直接隐藏 = 他的 /admin 入口坏掉。
- **打算怎么做**（要动安全面，改完必须跑 LESSONS §八 的**提权探针六连**）：
  1. 给"本人"开一条能取自己特权位的通道——`pb_hooks` 加只读路由（如 `GET /api/users/self-flags`，handler 自包含 + `finally { e.next() }`），或 users 加 `@request.auth.id != "" && id = @request.auth.id` 的字段级 `hiddenRule`（先核 `backend/pb_data/types.d.ts` 是否支持该属性，别凭记忆写）；
  2. `admin.ts` / `useAuth` 的 `isAdmin` 读取改走这条通道；
  3. 迁移里把四个字段设 `hidden=true`，并用匿名 + 本人 + 他人三种身份各打一发断言（匿名读不到、本人读得到、他人读不到）。
- **触发条件**：这条不该等触发条件——**建议在对外开放注册/发广告之前做**（现在内测，风险可容忍但记账中）。
- **登记时间**：2026-10-27（排查"通知已读游标放哪"时发现；用户决定先记账不动）。


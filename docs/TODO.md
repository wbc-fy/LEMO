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


## 3. 收口：build_sessions 匿名可读（安全，与 §2 同根）

- **现状（本机实测）**：匿名 `GET /api/collections/build_sessions/records` 直接返回真实行——本轮无凭据打本机 PB，读回 `ownerId / modelId / stepIndex / mode / layout / completedAt`。根因：迁移 1792229127 建表时 `listRule`/`viewRule` 都是 `""`，而 1792343522 的 `up` 段对 ownerColls **只收紧了 update/delete**，没碰 list/view。同一段里 users 放开匿名读是刻意的（官方主页按 handle 查人 + `overlayAuthors` 依赖它，见 §2），**build_sessions 没有这个依赖**。
- **危害**：任何人可枚举「谁（ownerId）在拼哪个型号、拼到第几步、拼完没有」。拼装进度 = 消费偏好 + 在线作息画像；且 `ownerId` 可直接 join §2 泄漏的 users 公开面（谁 `isAdmin`、谁被封），两洞叠起来就是"点名盯人"。
- **打算怎么做**（抄现成范式，零前端改动）：新增一条幂等 update 迁移，照 notifications 私有化那段（1792441601 把 `listRule`/`viewRule` 设成 `ownerId = @request.auth.id`，`down` 还原 `""`）。前端读路径本就带 `ownerId=` 过滤（`src/lib/api/core.ts:746`），收紧后不破。
- **验收断言**：① 匿名 list → **200 + items=[]**（§八.2：list 规则不满足不是 403）；② 本人 token 读得到自己行；③ 他人 token 读到空；④ 登录后换设备仍能恢复拼装进度（证明读路径没被打破）。
- **触发条件**：与 §2 同一条线（对外开放注册前）。**但这条比 §2 便宜得多**——纯迁移、不动 `admin.ts`/`useAuth`、不需要新路由，建议排在 §2 前面做。
- **登记时间**：2026-10-27（本轮代码严谨性复查，匿名 curl 实测拿到行）。

---

## 4. 仓库卫生：真 IP 入 git / 超管默认口令字面量 / 44 张截图已入库（安全纪律）

- **现状三处**：① `CHANGELOG.md` 三处写死生产公网 IP（L224、L628、L697），直接违 [OPERATIONS.md](./OPERATIONS.md) §一 的明文纪律「任何真实密码、授权码、公网凭据一律不写进仓库任何文件……本文出现 `<公网IP>` 占位而不写死 IP」。② 超管密码**默认字面量**明文四处：`backend/setup.mjs:42`、`backend/Dockerfile:44`、`.env.example:22`、`docker-compose.yml:35`（`${SUPERUSER_PASSWORD:-…}` 兜底）；`DEPLOY.md` 只写了"生产务必改掉"，没把"默认值本身在仓库里"记成债。③ `.gitignore` 的截图规则写成 `.shots$name.png`——它只匹配**这一个字面文件名**（仓库根目录确有一张 2026-10-16 的 99 KB PNG 就叫这名字，是某次 shell 变量没展开的产物），**匹配不到 `.shots/*.png`** → **44 张截图被 git 跟踪**，违 LESSONS §六.4（v0.1.0 清过 2,393 个文件的旧账重演，这次量小）。
- **关键判断**：⚠️ **进过 git 历史的值，删掉当前文件里的字面量不等于撤回**——历史 commit 仍含，只能**视同已泄露**处置。
- **打算怎么做**：① 截图：`.gitignore` 本轮已改对（`.shots/*.png`）；**已跟踪的 44 张要 `git rm --cached` 才真正脱离**（git 写操作，逐次点头），或你裁定"内测截图留作 UI 对照资产"，那就把 LESSONS §六.4 改掉、别再当违规。另：旧规则失效后，根目录那张字面名 `.shots$name.png`（10-16 的 99 KB 产物）现在会以 `??` 出现在 `git status` 里——**待你定**：挪进 `.shots/`（新规则即忽略）或直接删。② IP：历史行不回改（LESSONS §六.3 不回改历史内容），今后新条目一律 `<公网IP>`；若要彻底从历史抹掉 = `git filter-repo` 重写历史，**破坏性、需单独决策**（改完所有本地克隆都得重 clone）。③ 默认口令：四处字面量改成**空值 + 读不到就让 setup 报错退出**（不再静默用弱默认登录），并核实生产 `.env` 的 `SUPERUSER_PASSWORD` 真已覆盖、该弱默认在任何环境都不再可用。
- **触发条件**：②③ 建议与 §2/§3 同批（对外开放注册前）收口；① 的 `git rm --cached` 越早越省将来的清理。
- **登记时间**：2026-10-27。

---

## 5. 私信读路径 `sessionUserId()` 门控顺序（缺陷 · 待验，别当已确认）

- **现状**：`src/lib/api/messages.ts` 七处**读路径**（L54、L127、L223、L256、L305、L373、L404）把 `const me = sessionUserId()` 写在 `await remoteBoot()` **之前**；同一文件**写路径**（L168-169、L333-334、L353-354）顺序是对的。`sessionUserId()` 读 `pocketbase.ts` 的模块级 client，而 client 只在 `pb()` 首次被调用后才存在 → 若这行恰好是该页面第一趟碰 PB 的代码，`me` 恒 null，函数直接早退返回空列表且不报错。坑本体已立规（LESSONS §四：判据 = **该接口从未出现在 network 里**，而不是"返回了空"），但登记的是「组件内门控」形态；**api 层同型形态此前无人登记**。
- **诚实边界**：`/messages` 首次进入**是否真的空列表，本轮没实测**。每页重挂载的顶栏 `useAuth → getCurrentUser` 很可能先把 client 建起来，那就属于"被旁路救场的顺序依赖"；一旦顶栏取数改了、或用户从分享链直进私信页就会现形。**所以这条是待验，不是待修的既成事实**。
- **打算怎么做**：七处统一改成先 `if (!(await remoteBoot())) return …` 再取 `me`（与写路径同款，一行换位），零 schema、零行为变更。验收按 LESSONS 判据：断言 `private_messages` 的 list 请求**出现在 network 里且带 filter**；未登录仍 200-空。
- **触发条件**：下次动 `messages.ts` 时顺手做掉；或出现「进私信页要刷第二次才有内容」的实测反馈——**别为它单开一批**。
- **登记时间**：2026-10-27。

---

## 6. CDN 免费证书续期（运维 · 有日期触发 · 两张）

- **现状与代价**：两个 CDN 加速域名的 HTTPS 都用**免费个人测试证书**（CA 新政后免费档=3 个月有效期）：`assets.lemo67.com` 2026-11-01 签发、`mods.lemo67.com` 2026-11-10 签发 ⇒ **都约 2027-02 初到期**。到期不续 = CDN HTTPS 中断 = GLB/静态资源全落证书错（主站不受影响但预拼装与改件下载链死）。
- **触发条件**：2027-01 中旬动手（留两周余量）；或收到证书服务到期提醒即做。**两域一起续**（到期日只差 9 天，分两次做等于把同一件琐事跑两遍）。
- **打算怎么做**：数字证书管理服务重申请免费 DV（DNS 自动验证），两域各一张 → CDN 控制台 → 域名管理 → HTTPS 配置 → 证书名称改选新证 → 确定；验：`curl -sI https://assets.lemo67.com/models/lm01/parts.glb` 与 `curl -sI https://mods.lemo67.com/`（后者匿名应 403——URL 鉴权在拦，证书错与 403 要分清）且 assets 二访 `X-Cache: HIT`。嫌琐事可改买一年期 DV 单域名（百元内）换周期。登记时间 2026-11-01（阶段 0 过闸时入册）；2026-11-10 并入 mods 域（M1-f 控制台闭环时）。

## 归位指针（本文不复制内容）

> 本文只收「还没动手 + 别处没有成型登记」的事。以下位置各有在册待做，**别往本文抄**（防双真相源漂移，同 LESSONS §六.1）：
>
> - 各批次「已知边界 / 本机遗留 / 延后 backlog」→ `CHANGELOG.md` 对应小节尾部（例：性能第二批 `fields` 白名单、灯箱留档、点头像进主页 B/C 类）
> - 3D 资产线（阶段表与过闸条件、散点顶点、IP/授权三选一、流道视觉风格未定、板件措辞）→ `docs/BUILD.md` §2 阶段表 + §8 未定项
> - 部署与规模阶梯（**阶段2：备案已过、反代代码就位、尚未切换上线**——六步与闸门见 DEPLOY §9；另 R2 第二介质待开通、月度恢复演练有文无执行记录、§11 迁移演练、《隐私说明》页）→ `docs/DEPLOY.md` §9–§11 + `docs/OPERATIONS.md`
> - 多 Agent 并行分工纪律 → `docs/PARALLEL.md`
> - 坑本体（不是待做，是"别再生"）→ `docs/LESSONS.md` 八章

**只在会话 memory、仓库零登记**（先列出来免得丢，下次复查时归位）：全站缺「复位视角」入口（开了平移后能把机甲推出画面、只能刷新）· `POST /api/collections/build_sessions → 400`（拼装进度存不进库，lm02 同报 = 非本次资产引入）· 35 个物体上 392 个散点顶点（撑大包围盒，导出前那步清理还没做）· 步骤重排后 localStorage 旧 `stepIndex` 序号语义漂移 · 全站零监控告警（备份到没到 OSS / 容器 healthy / SMTP 挂信全靠人工 `docker logs`）· 移动端 P1 六改与两个 UI 分叉未定调。

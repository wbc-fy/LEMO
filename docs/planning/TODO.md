# LEMO 待做清单（未开工项）

> [项目看板](https://github.com/wbc-fy/LEMO/issues/371) 汇总待核事项。§0、§1 和末尾散项见 [#369](https://github.com/wbc-fy/LEMO/issues/369)，§4、§6 见 [#368](https://github.com/wbc-fy/LEMO/issues/368)。以下为历史触发条件，开工前先核验，已标发版的条目不用再建卡。

> 只收**还没动手**的事。开工了就挪出本文，成果与验证记 [`CHANGELOG.md`](../../CHANGELOG.md)，踩到的坑记 [`LESSONS.md`](../LESSONS.md)。
> 每条写清：现状与代价 → 触发条件（什么时候必须做）→ 打算怎么做。**触发条件没到就别做**（防止为不会发生的问题上锁）。

---

## 0. 帖子详情评论区续作（前端入口已先行，后端能力待接）

> 2026-12-03 移动端按小红书排版重做评论区：地域、翻译、语音、图片、@、排序、收藏数、分享图这些入口已经出现在正确位置；没有后端能力的按钮统一给「即将上线」提示，不假装成功。**先收口 UI，等服务端契约到位再逐个点亮**。

- **现状与代价**：`comments` 无 `location` 列 → 真实评论不显示地域（本地 mock 有值可看排版）；`posts` 无 `favorites` 列 → 底栏收藏数只在本地演示帖/本机切换增量上可见；评论图片/语音/翻译/@ 只插入文本或提示；排序是前端本地排（时间/点赞+回复数）。
- **触发条件**：评论区进入真实运营（有跨地域用户、单帖评论 >200 条、需要翻译/图片评论）时逐项做，不必一次全上。
- **打算怎么做**：
  - 地域：`comments.location` 由**服务端**按请求 IP 归属地写入（禁止客户端自填），前端 `PostComment.location` 已直读容错；迁移 + pb_hooks 写入 + 隐私说明同步。
  - 收藏数：`posts.favorites` 原子计数列（红线 11：`UPDATE … SET favorites = COALESCE(favorites,0)±1`，禁读改写），收藏/取消钩子维护；前端 `Post.favorites` 已接底栏。
  - 图片/语音评论：`comments.photo` / `audio` 文件字段 + 上传链路 + 权限；前端入口与预览位已留。
  - @ 提及：用户搜索接口 → 选中写入 `mentions` → notifier 发通知；当前只把 `@` 插到光标处。
  - 翻译：接第三方/模型翻译并按评论缓存；当前按钮只提示。
  - 排序：评论 >200 条或出现热门楼中楼时改服务端排序参数（按时间/热度），前端菜单已就位。
  - 分享图：服务端/客户端生成分享卡片（当前「生成分享图」只提示）。
  - 微信 / QQ 直分享：当前抽屉里点平台 = 复制链接 + 去对应 App 粘贴兜底；要免粘贴需接微信 JS-SDK / QQ 分享（域名校验、签名、AppID），按需再做。
  - 自定义表情：现用 Unicode 表情 + `COMMENT_REACTIONS` 白名单；要贴纸化再补资源与白名单。
- **登记时间**：2026-12-03。

---

## 1. 灯箱（Lightbox）原图窗口化

- **现状**：灯箱一开，整组照片的**原图**就开始下载。实测：三图帖 = 3 条原图请求，两图藏品 = 2 条。引擎 `yet-another-react-lightbox` 会渲染相邻 slide 以备滑动，面板可见时全部命中。落点 [`src/components/ui/Lightbox.tsx`](../../src/components/ui/Lightbox.tsx)（`images` 由调用方整组传入：帖子详情 [`PostGallery.tsx`](../../src/features/feed/PostGallery.tsx)、展柜抽屉 [`ModelDetailSheet.tsx`](../../src/features/cabinet/ModelDetailSheet.tsx)）。
- **为什么先不做**：主图早已吃 1080x0、切换有预取，**日常浏览不再等原图**；灯箱是用户显式点「原图」后的动作，多下几张属于"他要才下"。真痛点要等图多且网差时才出现。
- **代价上限**：帖子最多 9 张（`uploadConfig.maxPhotos` + 迁移 1793400000）。客户端压图后单张原图通常几十至几百 KB（`compressImageFile`：webp 0.85、长边 2560、≤200KB 直通），九张全下最坏量级 = 数 MB / 帖。⚠️ 未压过的**小 PNG 截图**是反例：`thumb=1080x0` 会被服务端放大、字节可能大于原图（LESSONS §八.46③ 同源现象）。
- **触发条件（满足任一条再做）**：① 出现带 6–9 张图的真实帖子并被投诉打开慢/费流量；② 上 CDN/OSS+流量计费开始产生可观测成本；③ 弱网内测用户实测反馈。
- **打算怎么做**：给灯箱喂**窗口**而不是整组——只渲染当前 ±1 张，滑动到边界再补；保持 `index`/`onIndexChange` 对外契约不变（两消费方零 diff）。验收断言照本轮手法：切到第 N 张时"未进入窗口的原图"不出现在 `performance.getEntriesByType('resource')` 里。
- **登记时间**：2026-10-27（图片切换提速批次实测暴露，用户决定"先这样"）。

---

## 2. （11-17 已挪出）users 公开面泄漏特权字段——hidden + self/user-flags 通道已发版 f6a4359，见 CHANGELOG 清欠第一批


## 3. （11-17 已挪出）build_sessions 匿名可读——迁移 1795400000 私有化已发版 f6a4359，见 CHANGELOG 清欠第一批

---

## 4. 仓库卫生余项（11-17 大部已收口挪出，见 CHANGELOG 同日批；只剩两件归王睿）

- **已收口（11-17）**：47 张截图 `git rm -r --cached .shots` 脱跟踪（文件留磁盘）；字面名 `.shots$name.png` 核实全仓已无；超管弱默认五处字面量改空 + setup/e2e 缺失报错（生产 .env 覆盖在位零影响）；LESSONS 历史条目占位化。
- **剩①：生产超管口令轮换（王睿）**——旧默认进过 git 历史=视同已泄露；控制台/Workbench 自改强口令并同步 /opt/lemo/.env 的 SUPERUSER_PASSWORD（值不过 AI）。本地重seed/e2e 此后需 export 同值。
- **剩②：真 IP 进 git 历史是否 filter-repo 抹掉（王睿单独决策）**——破坏性（所有克隆重 clone）；默认不回改（LESSONS §六.3），今后新条目一律 `<公网IP>` 占位。
- **转告别会话**：docs/DEPLOY.md 在途文件内仍有旧默认口令字面量，归该会话收口。
- **登记时间**：2026-10-27；11-17 收口改写。

---

## 5. （11-17 已挪出）私信读路径门控顺序——七处换位完成并实测验收，见 CHANGELOG 同日 C/D 批

---

## 6. CDN 免费证书续期（运维 · 有日期触发 · 两张）

- **现状与代价**：两个 CDN 加速域名的 HTTPS 都用**免费个人测试证书**（CA 新政后免费档=3 个月有效期）：`assets.lemo67.com` 2026-11-01 签发、`mods.lemo67.com` 2026-11-10 签发 ⇒ **都约 2027-02 初到期**。到期不续 = CDN HTTPS 中断 = GLB/静态资源全落证书错（主站不受影响但预拼装与改件下载链死）。
- **触发条件**：2027-01 中旬动手（留两周余量）；或收到证书服务到期提醒即做。**两域一起续**（到期日只差 9 天，分两次做等于把同一件琐事跑两遍）。
- **打算怎么做**：数字证书管理服务重申请免费 DV（DNS 自动验证），两域各一张 → CDN 控制台 → 域名管理 → HTTPS 配置 → 证书名称改选新证 → 确定；验：`curl -sI https://assets.lemo67.com/models/lm01/parts.glb` 与 `curl -sI https://mods.lemo67.com/`（后者匿名应 403——URL 鉴权在拦，证书错与 403 要分清）且 assets 二访 `X-Cache: HIT`。嫌琐事可改买一年期 DV 单域名（百元内）换周期。登记时间 2026-11-01（阶段 0 过闸时入册）；2026-11-10 并入 mods 域（M1-f 控制台闭环时）。

## 7. （11-20 已发版）相对时间 hydration mismatch（React #418）——四处 suppressHydrationWarning，修前修后对照验过

- **实锤证据链（11-19 生产差分探针）**：ISR 缓存 HTML 与客户端 hydration 各算一次 `timeAgo()`（`src/lib/utils.ts:118` 含 `Date.now()`）；命中 load 上 SSR=「6/15/24/43/52分钟前」vs 客户端=「7/16/25/44/53分钟前」整排 +1 → React #418 抛错丢 SSR 改客户端重渲染。**画面正确、无数据损坏**，代价=console 报错+一次重渲染。
- **为何以前不炸**：老帖时间戳天粒度（「24天前」跨分钟不变）；种子帖分钟粒度戳把命中率抬到约每几次加载一次。**非种子脚本缺陷，是既有设计潜伏问题**。
- **已修（11-19 修、11-20 发版 092e9ee）**：四处加 `suppressHydrationWarning`——PostItem.tsx:42、ThreadSection.tsx:228/251、CollectionSetCard.tsx:26（第四处为代码审计同机制消费点：RSC initialSets → client SSR）。me/* 与 admin 腿登录后客户端取数、SSR 无该文本，不受影响不动。
- **对照验证**：本地陷阱法（20 行论坛帖 PATCH 成 now-90..147s 分钟粒度，按行作者 token——posts updateRule=作者或管理员，cast01 全行 PATCH 会 404）；修前 6 加载 #418=1，修后同陷阱 12 加载=0；陷阱行已收敛回策略。tsc 0、195/195。
- **发布后闸门（11-20 已过）**：生产 8 次加载 `Runtime.exceptionThrown`/console 含 418 计数=0（探针手法：textContent 全量时间串差分，innerText 不含隐藏 tab 会假阴性；同 URL Page.navigate 不重载文档，预热须带 query）。广场真实优先同批截图验过（见 CHANGELOG 种子批生产闸门条）。

## 归位指针（本文不复制内容）

> 本文只收「还没动手 + 别处没有成型登记」的事。以下位置各有在册待做，**别往本文抄**（防双真相源漂移，同 LESSONS §六.1）：
>
> - 各批次「已知边界 / 本机遗留 / 延后 backlog」→ `CHANGELOG.md` 对应小节尾部（例：性能第二批 `fields` 白名单、灯箱留档、点头像进主页 B/C 类）
> - 3D 资产线（阶段表与过闸条件、散点顶点、IP/授权三选一、流道视觉风格未定、板件措辞）→ `docs/BUILD.md` §2 阶段表 + §8 未定项
> - 运维与数据：R2 第二介质冷备待开通，月度恢复演练已有步骤，执行情况以运维记录为准。发版演练与《隐私说明》页见[部署手册](../DEPLOY.md) §10–§11，备份见[运维手册](../OPERATIONS.md) §四。
> - 多 Agent 并行分工纪律 → `docs/PARALLEL.md`
> - 坑本体（不是待做，是"别再生"）→ `docs/LESSONS.md` 八章

**只在会话 memory、仓库零登记**（先列出来免得丢，下次复查时归位）：全站缺「复位视角」入口（开了平移后能把机甲推出画面、只能刷新）· `POST /api/collections/build_sessions → 400`（拼装进度存不进库，lm02 同报 = 非本次资产引入）· 35 个物体上 392 个散点顶点（撑大包围盒，导出前那步清理还没做）· 步骤重排后 localStorage 旧 `stepIndex` 序号语义漂移 · 全站零监控告警（备份到没到 OSS / 容器 healthy / SMTP 挂信全靠人工 `docker logs`）· 移动端 P1 六改与两个 UI 分叉未定调。

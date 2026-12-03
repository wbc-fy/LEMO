# 乐模 LEMO · 成果日志

历史记录可按月份查看。[2026 年 11 月 1–19 日](docs/changelog/2026-11.md) · [2026 年 10 月](docs/changelog/2026-10.md)

## 未发布 · V3.1 指南 17 我的投稿

- 「我的投稿」加入状态筛选和作品搜索，独立展示发布状态与 3D 文件能力，补传、摆位、撤回和删除归入每条作品的更多操作。
- 投稿读取失败保留上一次成功结果并提供重试。上架与撤回携带作品版本，避免覆盖其他窗口的修改。
- 创作者中心的改件统计进入「我的投稿」对应筛选，草稿箱入口独立显示。

## 未发布 · V3.1 指南 16 发布改件

- 改件表单按作品图片、名称、简介、分类和适配、可选 3D 文件、可选店铺排列。纯图文存好图片后即可上架。
- 可在原作品补传模型文件。补传票据只绑定指定的本人作品，继续执行存储容量校验，绑定和入队在同一事务提交。
- 数据库在新增作品时统一检查每位作者的 20 件投稿上限，并发保存草稿也受约束。
- 关联店铺须归作品作者。已有作品保留现有购买入口，详情只展示已关联且启用的店铺。

## 未发布 · V3.1 指南 15 发布笔记

- 发布编辑页按图片、标题、正文、话题、分类排列。移动端保存与发布操作随输入键盘让位，草稿状态区分本机与服务器。
- 图片失败时保留表单，正文已写入则重试原笔记的图片或封面步骤。发布等待在途自动草稿写完再清理，以免草稿复活。

## 未发版（2026-12-03 · feat）—— 我的展柜：展示 / 管理两态（指南 08）

- **自己的展柜 `/cabinet` 默认「展示」态**：像公开展柜那样干净陈列——隐藏状态筛选、搜索、排序、布局切换、FAB、添加/编辑抽屉、新建收藏集与详情抽屉的编辑按钮；点头部「管理」才全部放出，再点「完成」收回。
- 全局「添加藏品」从跨页深链与同页入口打开时，自动切进实体藏品管理并打开抽屉。
- 头部换成与公开主页/公开展柜同一枚封面头（指南 08 与 10 共用），动作区 = 公开版 / 分享 / 管理；分区从「统计数字兼开关」改成**文字 tab + 下划线**，列数跟着分区数走（三个分区不再留第四个空位）。
- 自己的展柜统计改成能对上本页内容的四项：**实体藏品 / 虚拟收藏 / 收藏集 / 粉丝**（原来摆「作品 / 关注 / 获赞」那套公开展示指标，和自己展柜的内容对不上）。
- 公开展柜不受影响：恒展示态、无管理工具。
- 验证：`tsc` 0 / 354 测试 / `build` 过；390 CDP —— 展示态 `chips=0 / fab=false`、管理态 `chips=7 / fab=true`，按钮在「管理 ↔ 完成」间切换且 `aria-pressed` 同步；三列 tab 等分；`docW == vw`；无 console error。
## 未发版（2026-12-03 · feat）—— 主页/展柜 1:1 复刻概念图 + 可自选封面

- **新增 `users.cover`（迁移 1797600000）**：主页封面文件字段（5MB、mime 白名单剔 SVG、不做缩略图）；`deriveCoverUrl` 派生原图直链，`mapUserRow` 带出 `coverUrl`；API `uploadUserCover / clearUserCover`；编辑资料页新增「主页封面」选择器（预览、更换、移除，失败只影响封面本身并明确提示）。
- **公开主页 `/u/[handle]`（指南 09）1:1**：封面 → 头像压封面下缘 + 昵称/LEMO号/认证 → 简介 → 作品/粉丝/关注/获赞 → 关注·私信·展柜三颗按钮 → 设计师店铺轻量入口行 → 设计作品/笔记/喜欢 + 三档筛选。拉黑按指南收进页面末尾，不占首屏。
- **公开展柜 `/u/[handle]/cabinet`（指南 10）1:1**：同一张封面头 → 头像 + 昵称 + 关注胶囊 → 简介 → 四项统计（获赞改成帖子聚合真值，不再写 0）→ **分区文字 tab（设计作品/实体收藏/虚拟收藏/收藏集）+ 下划线**，替代原来「统计数字当开关」的写法。
- 两个页面共用 `ProfileCoverHeader`：同一张头两次实现必然漂移，抽成单一组件。
- 无封面时纯白头部（指南 09 异常边界），不画灰块不占位。
- 验证：`tsc` 0 / 354 测试 / `build` 过；390 CDP —— 两页封面 `358×156` 实载（naturalWidth>0）、统计 `2 作品 / 0 粉丝 / 0 关注 / 256 获赞`、公开展柜分区 tab 四项、`docW == vw`、无 console error；编辑资料页封面选择器在位。
## 未发版（2026-12-03 · feat）—— 主页与展柜按指南 09/10 重排

- **公开主页 `/u/[handle]`**：标签改为「设计作品 / 笔记 / 喜欢」，**设计作品排第一且为默认页**（无作品/无店铺时不渲染该 tab，自动落「笔记」，指南 09 异常边界）；设计作品下挂「全部作品 / 3D 体验 / 图文展示」筛选，判定复用 `canPreviewModPart`（与详情页、目录同一口径，不会出现"列表说有 3D、点进去没有"）。认证徽章统一为 `VerifyBadge`，不再各处自拼 `lm-badge--info`。
- **公开展柜 `/u/[handle]/cabinet`**：分区从三格扩到**四格「设计作品 / 实体藏品 / 虚拟收藏 / 收藏集」**，作品排第一且为默认分区（指南 10「公开展柜负责陈列」）；作品只陈列已上架公开件（`listModPartsPage` 口径恒 `status="published"`）；本页恒 `mode="public"`，**任何编辑工具都不出现**。
- 自己的展柜 `/cabinet` 不受影响：仍三格统计、默认实体收藏、FAB 与管理工具照旧（`worksCount` 不传即不渲染）。
- **补入口（用户反馈「找不到公开主页/公开展柜」）**：自己的展柜头加「公开版」按钮直达 /u/<handle>/cabinet（此前只有「分享」复制链接，看不见效果）；公开主页数据行的「TA 的展柜 ›」改为中性的「展柜 ›」（自己看自己主页时不再自称 TA）。
- 验证：`tsc` 0 / 354 测试 / `build` 过；390 CDP —— 主页 tabs「设计作品 2 / 笔记 9 / 喜欢 1」且作品默认选中、筛选三档在位；公开展柜五格统计（设计作品 2 · 实体 1 · 虚拟 2 · 收藏集 2 · 关注者 0）且作品面板默认 `display:block`、无 FAB；360/390/1280 三档 `docW == vw`，无 console error。

## 未发版（2026-12-03 · feat）—— 个人中心按指南 13 重排

- 结构：资料（头像/昵称进公开主页、显式「编辑资料」）→ 四项真实统计（笔记/粉丝/关注/获赞）→ 四个快捷入口（展柜/收藏/喜欢/消息）→ 创作者中心（已发布/草稿/近期浏览 + 我的笔记/草稿箱，按 `featureFlags.modPartsIndex` 门控）→ 账号与隐私 → 小乐与工具 → 退出登录。
- 统计一律服务端真值：加载中显示「—」而非 0；「近期浏览」指标未接入，显示「—」并加 aria-label 说明，不拿作品数冒充。
- 个人中心的「关注」和「粉丝」可分别打开对应列表。
- 创作者中心无作品时给「发布第一件改件」入口；草稿数为 0 时不显示数字（避免噪音）。
- 新增 `src/styles/components/me.css`（仅本页容器与入口块，复用现有 token，不改全站字号/配色）。
- 补入口：资料块下方新增「查看公开主页 ›」「查看公开展柜 ›」两条文字链接（44px 触达）。头像/昵称虽已可点，但「能点」不等于「看得出能点」——用户反馈找不到自己的公开主页。
- 修一个真 bug：`.lm-me__identity` / `.lm-me__creator` 的隐式网格列默认 `minmax(auto,auto)`，长简介会把整块顶到 426px → 实测 docW 458 横溢；改 `minmax(0,1fr)` + 子项 `min-width:0` 后 360/390/1280 三档均 `docW == vw`。
- 验证：tsc 0 / 354 测试 / build 过；390 CDP 无 console error、已水合，四统计与四入口齐全。

## 未发版（2026-12-03 · feat/ops）—— 评论/互动关系对账脚本

- 新增 `scripts/comment-integrity.mjs`（+ 纯逻辑 `scripts/lib/comment-integrity-core.mjs`）：体检评论关系列（`postRecord/partRecord`）、重复/缺失 `legacyId`、计数派生列漂移，默认 dry-run，`--json` 给机器读，`--snapshot` 支持离线快照。
- 工具只读对账，发现异常返回非零退出码。修复前先确认评论引用归属与并发计数口径。
- 背景：迁移 `1797500000` 回填关系列只认「legacyId 唯一命中」，歧义/孤儿/重复标识的历史行会留空（匿名不可见），计数列是触发器维护的派生值、手工 PATCH 后会持续漂移。
- 文档：`docs/OPERATIONS.md` 新增「十、互动关系对账」；`package.json` 加 `integrity:comments`。
- 验证：`tests/scripts/comment-integrity.test.ts` 6 条单测（关系缺失/歧义/孤儿/重复标识/计数漂移/缺 legacyId）；本地独立 PB（`:8091`）实跑——体检出 19 项，`--fix --rekey-duplicates --recount` 修复后复跑 0 问题。


## 未发版（2026-12-03 · docs）—— 互动关系加固经验入 LESSONS

- 新增「互动关系表四件套」条目，记录真库验收、绕 API 导入的校验职责，以及历史帖子标识歧义的处理。

## 未发布 · V3.1 清理与规范

- 小乐流式回复按字素清理 Emoji，保留型号、技术字符和公式，按提示词约定收口颜文字。
- 隐藏未接通的评论、设置和分享入口，移除废弃的改件点赞计数访问函数并刷新设计规范索引。

## 未发布 · V3.1 前端回归修复

- 关注流支持搜索与分类，各频道各自保留阅读状态。统一改件赞藏状态并补齐改件评论删除、举报、通知与重试。
- 中文输入法确认不触发评论发送，移动端评论操作可长按或用键盘打开。

## 未发布 · 真实 PocketBase 集成检查

- 在 PR 中启动与生产镜像同版本的临时数据库。验证全量迁移、账号权限、改件互动、通知和删除清理，保留现有检查。

## 未发布 · V3.1 后端安全与一致性

- 改件点赞与收藏计数随关系事务更新，保护 REST 写入的计数列，并回填历史计数及定时对账。
- 评论限定身份、目标和楼层，读取继承帖子或改件的可见性。兼容空目标类型的旧帖子评论。
- 分流改件与帖子通知及计数。硬删作品时清理评论和互动，用户硬删清理本人改件互动并保留历史内容。

## 已发版（2026-12-03 · feat/style）—— 首页四频道结构 + 改件详情 1:1 + 帖子详情小红书化（4d318bf，PR #37 / #39 / #40）

> 部署 v3 镜像外运（本地构建 + save/load）；三查 pocketbase ✓ / web ✓ / worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；PB `Server started` + `✓ 14 个业务集合齐备` / `✓ 设置注入`；web `Ready in 463ms`；`git HEAD` = 4d318bf，web 日志 0 error。
> 生产闸门：`/mod-parts/<id>` 200 且新结构渲染（3D/适配入口行、底栏点赞/收藏计数、评论区「共 N 条评论」、`scrollWidth == innerWidth`、无 console error、已水合）；首页四频道「发现/关注/论坛/官方」在位，实测从 y=700 点「论坛」仍停 700（不跳顶）；`/posts/p1` 与 `/cabinet` 无横向溢出。迁移已生效：`mod_parts.likeCount/favoriteCount` 可读、`mod_part_favorites` / `mod_part_likes` 集合存在。
> 上线顺序：先 PB 迁移（`1797100000`→`1797400000`）+ 钩子，再切 Web；本批 4 迁移由 entrypoint 自动执行。

- **首页结构（#37）**：渠道条扩到四频道（发现/关注/论坛/官方），关注流只读真实 follows；切频道不再把页面顶回顶部；分类改常驻横滑行并新增「其他」兜底分类（`tags` 为空、api 层反向匹配）。
- **改件详情（#39）**：按指南 05 概念图 1:1 复刻（大图 + 圆点、3D/适配入口行、授权/店铺/实例、评论区、固定互动栏）；补收藏/点赞/评论分流/计数四项后端（迁移 + 钩子，计数走原子 SQL）。
- **帖子详情（#40）**：移动端小红书化排版与评论区（`PostComment.location` / `Post.favorites` 前端先行字段）。
- 详细条目见下方两条「已发版」小节（原「待发版/未发版」在本批已落地）。

## 已发版（2026-12-03 · feat/style）—— 帖子详情移动端 1:1 小红书排版（评论区前端先行）（4d318bf，PR #40）

> 手机端按用户提供的三张小红书截图重做帖子详情与评论区；桌面 ≥960 仍保持原 B 站/贴吧语言（CSS 还原，DOM 共用）。后端未就绪的能力只做前端入口并给「即将上线」提示，全部登记在 `docs/planning/TODO.md` §0。

- **顶栏**：作者头像 36、名字 16、红描边「关注」胶囊；右侧只留小红书外发箭头。分享箭头拉起「分享至」底部抽屉——邀请好友 / 微信好友 / 朋友圈 / QQ好友 / QQ空间 + 私信好友 / 复制链接 / 生成分享图 / 举报（本人帖换成编辑、删除），移动端隐藏右上 ⋮；桌面端仍是一点复制 + ⋮ 菜单。
- **分享抽屉**：仿截图的两行圆形入口，标题居中、右上关闭、底部安全区；微信/QQ 无 SDK，点击先复制链接并提示去对应 App 粘贴；举报直接接现有 `ReportSheet`，本人帖删除复用 `deletePost` 确认流。顶栏分享键改为直立箭头 + 托盘的横平竖直图标（22px 下不糊）；抽屉改为严格 5 列网格，两行图标中心同列对齐（平台行 5 项、工具行 5 项），关闭键去掉浏览器 focus ring 与光晕。
- **主楼**：图片顶格通栏（移动端去圆角）、圆点居中；标题 20/700、正文 15、话题蓝字连排、猜你想搜 38 高；时间/浏览行保留。**猜你想搜恒常驻**：无话题退板块名，广场无话题再退「模型」，不再因空串整块消失。
- **评论区**：`共 N 条评论` + 右侧排序/筛选面板（按时间 / 按热度 / 只看楼主 / 查看赞）；顶部「有话要说，快来评论」输入卡（头像 + 语音/图片入口）；评论行头像 32、名字 14、正文 15、meta 12（时间 / 地域 / 回复 / 翻译）+ 右侧 ❤ 计数与 ☺；楼中楼改为**缩进头像行**（回复头像对齐父层文字起点，`回复 X：` 前缀），不再用灰块；移到固定列的圆点/赞列表逻辑不变。
- **互动**：点赞/表情仍走 `comment_reactions`（乐观更新 + 回滚），真实评论全功能；mock 内嵌评论也保留图标但置灰提示「演示评论暂不可用」（不再整块消失）。移动端评论的删除/举报从 ⋮ 改为**长按评论**弹出底部操作面板（小红书没有 ⋮）。
- **吸底栏**：灰胶囊「✎ 说点什么...」+ ❤/★/💬 三计数（收藏数走新增可选字段 `post.favorites`，缺省不显示数字）；展开为小红书输入面板：无边框输入、语音/图片/@/表情/更多 + 粉色发送、快捷表情条；点面板外或 Esc 收起，软键盘变量沿用 `--lemo-keyboard-inset`。
- **前端先行字段**：`PostComment.location`、`Post.favorites` 只读取、不回写；`commentSchema` / `postCommentSchema` / `postSchema` 已直读容错，后端加列即点亮。
- **验证**：独立工作树 `npx tsc --noEmit` 0；`npm test` 335/335；`next build` 成功（`/posts/[id]` 9.78 kB / 256 kB）；生产构建 `next start` + 无头 Edge CDP 40/40 通过（390×844 手机语言 / 1280×900 桌面语言，含真实评论与楼中楼数据）。断言覆盖：水合、顶栏只显外发箭头/⋮ 隐藏、关注胶囊、头像 36、标题 20、真图直角、话题蓝字行内、评论头像 32/正文 15、右侧 ❤+☺ 无 ⋯、meta 单行 28、底栏三计数与 76px 遮挡补偿、排序面板四项、分享面板三项与点外关闭、输入面板（占位/5 工具/发送禁用→可用/7 表情/无灰底/点外收起）、回复目标、长按操作面板、楼中楼 24px 头像对齐父层名字与无灰底；桌面端链条+⋮、tab 条、隐藏移动评论头/输入卡与点赞表情、楼中楼灰块行内、旧底栏文案与输入面均保持。全程 console error 与 ≥400 网络请求 0。

## 已发版（2026-12-03 · feat）—— 改件作品详情：指南 05 概念图 1:1 + 收藏/点赞/评论后端（4d318bf，PR #39）

- 结构按指南 05 重排：作者行 → 图集 → 标题/分类/适配机体/简介 → 在线 3D 体验（仅有模型文件时）→ 授权档 → 设计师店铺 → 玩家装机实例，授权与店铺一律靠后。
- **新增评论区**：改件作品页可讨论。评论与帖子评论共用 `comments` 集合，靠新列 `targetType`（`post` / `mod_part`）分流；迁移 `1797100000_comments_target` 加列 + 索引并回填存量行（一律 `post`）。帖子侧查询把空串与 `post` 一并算作帖子评论，老数据不受影响。
- 评论区只在详情页底部出现；未登录给登录入口，发布失败保留原文并提示；无评论给诚实空态（不掺演示数据）。
- 验证：`tsc` 0 / 335 测试 / `next build` 过；本地独立 PB（`:8091`）跑迁移后实测——改件页发评论成功（新行 `targetType=mod_part`、`postId=改件 id`），帖子详情评论仍 3 条正常加载（无回归）。

- **改件详情页按指南 05 概念图 1:1 复刻**（2026-12-03）：大图横滑图集（整图吸附 + 计数 + 缩略点，点击灯箱）、作者行内联关注、标题/品类/适配机体/简介、3D 体验 + 授权 + 店铺 + 装机实例，底部**固定互动栏**（收藏 / 分享 / 店铺直达）。该路由同时纳入全屏（隐藏底栏，互动栏独占底部）。
- **补齐收藏后端**：迁移 `1797200000_mod_part_favorites` 建 `mod_part_favorites`（唯一索引 ownerId+partId，规则只对本人开放）+ 钩子 `modfavorites.pb.js`（ownerId 按登录身份覆盖、只允许收藏 published 作品）；前端 `isModPartFavorite/setModPartFavorite` 乐观更新、失败回滚。实测收藏后刷新仍为「已收藏」。
- 样式：新增 `v31-work.css`（只含 `.lm-work*` / `.lm-v31-work-actions` / `.lm-v31-part-favorite` / `.lm-follow--compact` 等本页专属规则，由参考实现按选择器抽取，不含整站换皮）。
- **按概念图逐块对齐（第二轮）**：图集改成「一张大图 + 底部圆点」（去掉缩略条，4:3 满幅裁切）；「在线 3D 体验」与「适配机体」改成入口行（3D 用 next/dynamic 按需加载 three.js，不点开不进首屏 chunk）；固定互动栏改为概念图的「♡ 赞 / ☆ 收藏 / 💬 评论 + 设计师店铺主按钮」；顶栏补分享。
- **补赞的后端**：迁移 `1797300000_mod_part_likes` 建 `mod_part_likes`（唯一索引 ownerId+partId、规则只对本人）+ 钩子 `modlikes.pb.js`（ownerId 按登录身份覆盖、只允许赞 published 作品）；API 计数用 totalItems，乐观更新失败回滚。
- **排版节奏对齐概念图（第三轮，站长反馈"太拥挤、凌乱"）**：`.lm-work` 在移动端是 block（gap 不生效），区块之间实际 0 间距 → 改显式节奏：作者→图 12、图→标题 16、标题块→入口 16、其余区块 24；图集圆点与图之间 12（组件根改 grid）；信息区块内「标题→内容→说明」各 12；入口行行间发丝线。
- **站长三点修正（第四轮）**：标题下胶囊统一小号（24 高 / 12 号字 / 无描边，品类与适配同尺寸，热区用伪元素撑回 44）；授权档去掉粉色软胶囊、改「标题 + 一行说明 + 通栏次要按钮」，与页面其它区块同一排法；评论区去掉卡片外壳、标题改「共 N 条评论」+ 头像楼层项，与帖子详情评论区一致。
- **配色对齐概念图（第五轮）**：取样自概念图像素——页面底 #FFFFFF、辅助块 #F1F1EF、正文 #242424、次要 #696965、主操作 #C93845（与指南首页统一视觉同源）。只在本页作用域内换变量（.lm-work / .lm-v31-work-actions），不动全站 token；授权徽章改中性灰、圆点选中墨色、底栏白底 + 发丝线、评论发布按钮同主操作色。
- **底栏计数与动效（第六轮）**：官方认证改红（本页作用域）；点赞/收藏的计数移到图标右侧，≥1 万折成 1.1W（新增 formatWan）；点赞做「红色实心爱心 + 弹跳 + 8 粒溅射」纯 CSS 动画（prefers-reduced-motion 关闭），收藏选中图标填充黄色、无动画。计数搬进 mod_parts.likeCount / favoriteCount（迁移 1797400000 + 钩子原子增减，遵守「服务端计数一律原子 SQL」铁律）。
- **红色提亮（第七轮，站长反馈「暗沉」）**：本页主操作色 `#C93845` → **鲜红 `#E02B45`**（白字对比度 4.56:1，仍过 4.5 红线）；认证徽章 / 点赞爱心 / 底栏主按钮 / 评论发布按钮统一为这一支，徽章淡红底同步成 `rgba(224,43,69,.10)`。

## 已发版（2026-12-03 · feat/fix/style/docs）—— 首页渠道条跟手指走 + 整站底色与发现流密度 + 小乐去 emoji + 依赖安全（aeb9393，PR #29–#35）

> 发版实证：web 本地构建 1.9min、镜像外运 14s；服务器 `up -d` 后三查 pocketbase ✓ / web ✓ / worker 旧镜像经 force-recreate 收口 ✓；PB `Server started` + `✓ 14 个业务集合齐备` + `✓ 设置注入`（appURL=https://lemo67.com、备份 cron、SMTP、trustedProxy、日志留存 180 天），web `Ready in 440ms`，git HEAD `aeb9393`。生产验收：API 闸门 10/10（主域 200、http→https 308、www→主域 301、api health 200、Turnstile 空 token 400、游客帖子 200、/admin 200、外部超管登录 200、首页 api 域照片直链 200）；生产 CDP 390/1280 19/19（底色 `rgb(250,250,250)`、发现流卡片 186 / 左右 6 / 列 6 / 行 10、首屏渠道条 `visibility=hidden`、顶部上滚拉出 `dock=32`、内容下滚收回、回滚再拉出、桌面 sticky 恒显且占位 `display:none`、首页与登录页 console 0 error）；登录页无演示凭据/演示按钮，localStorage 无会话键（仅桌宠欢迎标记 `lemo.mascot.welcomed`）。

- **首页渠道条（fix，PR #29）**：
  - **收起态**：渠道条整条藏在顶栏背后（`translateY(calc(-100% - 1px))` + `visibility:hidden`，连下边线一起退进去，也不进 Tab 序），不再有 opacity 过渡，只做位移。
  - **高度减半**：移动端条高 **62 → 32px** —— 上下留白 8→4、行内标签上下 `padding` 归零、分类按钮高度收到 24；宽度保持通栏（上一版的居中窄卡按用户要求撤回，`--lemo-channelbar-w` 一并删掉）。搜索/分类展开时只按内容长高（搜索态实测 76px）。代价：标签的点击高度也跟着变矮（低于 44px 触控下限），已在验收里注明。
  - **滑出 + 推位**：新增 `.lm-channelbar-dock` 占位（仅 <960 渲染），高度跟渠道条实际高度（HomeTabs 用 ResizeObserver 量进 `--lm-cb-h`），与条本体共用 `--lemo-slide-dur` / `--lemo-slide-ease`（tokens.css 新增）—— 条滑出多高，内容就被整体往下推多少；收回时整体退回。搜索/分类展开时条高变大，占位同步长高。
  - **触发改成方向判定**：`scroll` 事件累计位移过 6px 才变向 —— `scrollY` 变小（手指往下划 / 往回看）→ 拉出；变大（手指往上划 / 继续看下面的内容）→ 收回。**一进首页（y=0）也能直接唤出**：页面已到顶、滚不动时不会再有 scroll 事件，所以另挂两条兜底 —— 往上滚（滚轮/触控板 `deltaY<-4`）或按住往下拖 12px（触摸）都直接拉出。程序化滚动（切 tab / 搜索复位的 `scrollToActivePanel`）给 500ms 抑制窗，否则刚点出来的条会被当成「往上划」立刻收掉。
  - **滚动锚定**：推位期间 `html:has(.lm-channelbar-dock){overflow-anchor:none}`（作用域限 <960 首页）。否则 Chrome/Edge 会把「上方长高」自动补回滚动量，内容纹丝不动（本地实测 scrollY 200 → 261），拉出感又退回浮层。
  - **切面板复位**：`scrollToActivePanel` 在移动端改用「顶栏 + 占位当前高度」算吸顶偏移（桌面仍用条高）—— 过渡中条高 ≠ 占位高，继续用条高会多减一份（实测取消搜索后页面停偏 33px）。「取消」搜索顺手收回渠道条。
  - **桌面 ≥960 零改动**：渠道条仍 sticky 恒显，占位 `display:none`。
  - **验证**：tsc 0 / 332 测试 / build；独立工作树 3000 生产构建 + 无头 Edge（390×844、1280×800，11/11 断言）：首屏 `visibility=hidden`、整条在顶栏背后（top −33 / 高 32.3）、占位 0、宽度 390 通栏；刚进首页（y=0）往上滚 → 直接拉出（占位 32 = 条高、面板顶 104 = 72 + 32）；往上划到 200 → 收回（占位 0）；往下划回 120 → 拉出（`translateY=0`、面板顶 −16 = 72 − 120 + 32，内容被推下去）；拉出态点「论坛」→ 面板复位后条仍在（`y=8` 时可见）；桌面 1280：sticky 恒显、宽 1265、占位 `display:none`。另加验：搜索展开时条高 76 且占位同步、分类展开 120。
- **整站底色与首页发现流密度（style）**：
  - **页面底色**：`#f5f5f5 → #fafafa`（新增 `--lemo-bg-page`，body 用它）。取值来自用户提供的 390 宽小红书截图：信息流两侧留白实测 `rgb(250,250,248)`，同一张图里纯白区域仍是 `255`（排除色偏/压缩偏移）。输入框、悬浮面、hover 仍用 `--lemo-bg`，否则白色顶栏上的搜索胶囊会消失。
  - **首页发现流密度**（用户令：照小红书的帖子排布）：左右留白 16 → **6px**、列间距 8 → **6px**、行间距 8 → **10px**，卡片宽 175 → **186px**（小红书实测同为 186）。做法是 `.lm-feed-panel` 负 margin 拉出，**只作用于发现流面板**：论坛/官方是单列图文列表，压到 6px 后右侧「回复/浏览」统计列会被裁（本地实测）；个人主页、收藏等共用 `.lm-waterfall` 的页面也不动，桌面 4/5 列不动。
  - **验证**：390 实测 `bodyBg rgb(250,250,250)`、发现流左右 6 / 列 6 / 行 10、卡片 186、`scrollW=390` 无横向溢出；论坛回到 16px 后卡片完整不裁切；桌面 1280 仍是 4 列 16/24 间距、底色同步为新灰。
- **小乐去 emoji（fix，PR #31/#33）**：小乐回复强制去 emoji，并按轮次补颜文字（e2756b8）；提示词同步改为可爱真人风、允许克制使用颜文字（3d270c7/71dbed7）。
- **依赖安全与 CI（PR #32）**：
  - 将传递依赖 cross-spawn 更新到 7.1.2，修复 Windows 批处理调用相关的安全公告 GHSA-ghv9-86vm-4v8m。
  - PR CI 使用与生产镜像一致的 Node.js 22，并使用 npm 官方源审计 Web 和 worker 生产依赖，高危及严重公告会使检查失败。
- **文档与资产存放（PR #30/#34/#35）**：
  - 更新 README 和文档索引，补齐线上入口、在途 PR 与小乐模块的代码导航。
  - 对齐域名、HTTPS、备案公示和投稿能力的上线记录，清理待办及发布日志里的过期状态。
  - 规划类文书集中到 `docs/planning/`：PLAN、TODO、EXPERIENCE-ROADMAP、METRICS、MARKET、COMMUNITY 与产品规划 Word 基线；新增目录索引，并同步修正全仓链接、指标刷新脚本路径与文档索引。
  - 归档《LEMO Agent 开发拓展计划书 V1.0》到 `docs/planning/`，目录索引补该文书的用途与执行口径。
  - 新建 `docs/design/`：归档《LEMO Brand System V1.0》（Markdown 与 Word 原件）与《LEMO UI/UX 前端设计规范 V1.0》，目录索引写清「现行 Token 以 tokens.css 为准、品牌 V1.0 仍是提案」。
  - 明确规划与设计原件、CI 产物、发布制品和线上静态资源的存放位置，在文档索引提供入口。

## 已发版（2026-12-02 · feat/fix）—— `/agent` 独立全屏任务布局 + 桌宠开关两态同字数（c5e9fde，PR #26/#27）

> 发版实证：镜像外运本地构建 1.0min + 传输 10s；三查 PB/worker 旧镜像假象经 force-recreate 收口、web ✓；PB `Server started` + `✓ 14 个业务集合齐备` + 设置注入；web `Ready in 847ms`；git HEAD `c5e9fde`。生产 390 CDP：`/agent` 水合、无站点 TopBar/BottomNav/页脚、`pageH=844`、`docScrollH=844`、内容区 636/657 可滚、头部 64px、输入栏贴底 844、按钮「收起桌宠」86px、console 0 error；外部超管登录 200、`api.lemo67.com/api/health` 200。

- **独立全屏**：`/agent` 不再叠站点 TopBar / 底部导航 / 页脚，整页锁 `100dvh`；头部（返回 / 小乐 / 桌宠 / 历史）与输入栏由 flex 固定在上下两端，只有 `.lm-agentbody` 滚动。
- **安全区与软键盘**：composer 的 `padding-bottom` 取 `max(--lemo-bottom-safe, --lemo-keyboard-inset)`，键盘弹起时输入框贴键盘上沿、不与 home indicator 的 34px 叠加；移动端历史抽屉同步让位；顶部安全区由头部 `env(safe-area-inset-top)` 处理。
- **桌面**：保留 280px 历史侧栏并拉满视口高；顺带修 `.lm-main--fullscreen` 在 ≥960px 被 `.lm-main` 的 24px 底 padding 覆盖的问题（会把 100dvh 顶出视口、整页可滚）。
- **桌宠按钮**：开=「收起桌宠」（点击关闭）、关=「唤回桌宠」（点击开启），两态均 4 字、恒 86px，`aria-label` 同步；不再出现「唤回=关闭」的反义。
- **窄屏补丁（≤375px）**：隐藏身份徽章 + 状态文字单行省略，360/375/390 头部均回到 64px（修复前 360=103、375=85）；390 以上徽章照常显示。
- **验证**：tsc 0 / 332 测试 / build；本地 360/375/390/424 与 390/424/1280 CDP 全过；生产 390 如上；气泡、15s「唤回小乐」胶囊、`/me` 入口与桌宠行为均未动。

## 已发版（2026-12-02 · fix）—— 气泡 × 与「收起」作用互换（2ee94a0，PR #24）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 1176ms`；生产 390 CDP：× `aria=收起气泡` 点击后 bubble=false / pet=true / recall=false；「收起」`aria=收起小乐` 点击后 pet=false / recall=true；对话通道未受影响。

- 气泡右上角裸 × 改为**只收起气泡**，桌宠留在原地（`aria-label=收起气泡`）。
- 气泡内「收起」按钮改为**收起桌宠**，出 15s「唤回小乐」胶囊（`aria-label=收起小乐`）。
- 其余不变：× 仍无圆圈/边框/底色，按钮仍「聊两句 / 收起」，视觉与位置不动。
- 验证：390 真实鼠标——点 × bubble=false / pet=true / recall=false；再点桌宠出气泡，点「收起」pet=false / recall=true；1440 截图；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · fix）—— 关闭 × 内置气泡 + 「收起」只收气泡（b1c631c，PR #22）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 841ms`；生产 390 CDP：旧左上角叉不存在、× 在气泡内右上角（28px 视觉 / 44px 热区、border 0 / 透明底 / 无圆角）、气泡动作「聊两句 / 收起」；点「收起」bubble=false / pet=true / recall=false；点 × pet=false / recall=true；`scrollW=390`；对话通道未受影响。

- 气泡右上角改为**裸 ×**（无圆圈/边框/底色，视觉 28px、44px 热区），并给首行留右内边距；点击仍是收起桌宠（出 15s「唤回小乐」胶囊）。
- 气泡恢复「聊两句 / 收起」双按钮：**「收起」只关闭气泡，桌宠留在原地**；「聊两句」进对话。
- 桌宠本体左上角圆叉仍不恢复；`/agent` 头部「唤回桌宠」与 `/me` 入口不变。
- 验证：390/1440 截图——× 在气泡内右上角、无圆圈；点「收起」气泡消失而桌宠还在；再点桌宠气泡复现；点 × 才收起桌宠并出唤回胶囊；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · fix）—— 桌宠关闭叉号移入气泡右下角（1fac601，PR #20）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 799ms`；生产 390 CDP：旧左上角叉不存在、点击气泡右下角 ×（32px 视觉 / 44px 热区）收起 → 左下角「唤回小乐」胶囊出现；`scrollW=390`；对话通道未受影响。

- **去掉桌宠左上角的 hover 圆叉**（`.lm-mascot__close` 及其 CSS 全删）：桌宠本体不再挂关闭按钮，点击只负责出气泡/反馈。
- **圆形 × 移到点击小乐弹出的气泡右下角**：32px 视觉、44px 热区、白底轻阴影；气泡动作只留「聊两句」，关闭统一走这个 ×。
- 关闭后仍走上一批的「15s 唤回小乐」胶囊；无行为/接口/迁移变化。
- 验证：390 视口 CDP——hover 桌宠无叉；点桌宠出气泡 → 点右下角 × 收起 → 左下角「唤回小乐」出现 → 点回恢复；/agent 头部「唤回桌宠」不受影响；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · feat）—— 移动端备案信息收进「帮助与反馈」（3a440cf，PR #18）

> 部署 v3 镜像外运（本地构建 1.4min + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；web `Ready in 753ms`、PB `Server started`、worker `ev:start`；`git HEAD` = 3a440cf。生产闸门：`/help` 200 且 HTML 含「备案信息」、线上 CSS 含 `.lm-filing--page` 与 `max-width:959px` 媒体查询；生产 CDP——390 首页 `footerDisplay=none`、`/help` 备案节 `flex` 可见且双号 + 图标 `naturalWidth=20`、标题「帮助中心」、无横向溢出；1280 `/help` 备案节 `none`、页脚 `block`。**本批纯前端无迁移**。

> 用户令：「把公安信息在移动端集成进帮助与反馈里，现在太影响观感」。2026-12-01 批挂在信息流末尾的备案行，在小红书式双列流里确实突兀——本批把它从移动端页脚搬进 `/help`。

- **移动端（< 960px）不再渲染页脚**：`.lm-footer` 加 `@media (max-width: 959px) { display: none }`；桌面端 ≥ 960px 保持原样（`.lm-page` 同宽、居中一行）。
- **新增 `/help`「帮助与反馈」页**（此前 `/me` 里该菜单项没有 href，点开只弹「功能开发中」）：常见问题 4 条（发布 / 预拼装 / 展柜 / 资料设置，每条都对应站内真实入口）、反馈 2 条（举报记录、小乐）、备案信息 1 节。纯静态服务端渲染，无登录要求、无请求，离线照常显示。
- **备案公示抽公共组件** `src/components/ui/FilingLinks.tsx`：页脚与 `/help` 共用同一份 `filingConfig` 与同一张官方图标，号码不再两处维护；样式类从 `.lm-footer__link/__icon` 改名为 `.lm-filing__link/__icon`（原命名只服务页脚，跨页复用会名不副实）。
- **桌面端 `/help` 不重复备案节**：该节挂 `.lm-only-mobile`，桌面只在页脚出现一次，避免同一屏看到两遍。
- **顶栏标题用「帮助中心」**：桌面左侧栏宽度只够 4 个汉字，5 字的「帮助与反馈」会被省略号截成「帮助与…」（实测容器 78px / 文本 85px）；菜单名与浏览器标题仍是「帮助与反馈」。
- `/me` 菜单「帮助与反馈」接上 `href="/help"`，退出「开发中」名单。
- **合规口径**：移动端两步可达（我 → 帮助与反馈 → 备案信息），桌面端页脚常驻；评审 P2 的两条底线（公安号前带官方图标、号码 ≥ 4.5:1 对比度 + 常态下划线）在 `/help` 页同样满足。
- 验证：`tsc 0 / 332 测试 / next build 通过`；CDP 390 宽——`/` 无 `.lm-footer`、`/help` 备案节 `display:flex` 可见且图标 `naturalWidth=20`、双链接 `href` 正确、`scrollW == clientW`；1280 宽——`/help` 备案节 `display:none`、页脚 `display:block` 常驻；`/me` 菜单项 `href="/help"`。**本批纯前端无迁移**。

## 已发版（2026-12-02 · fix）—— 桌宠收起后可原地唤回（f2b3f4b，PR #16）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 801ms`；生产 390 CDP：气泡「收起」→ 左下角「唤回小乐」胶囊 → 点击原地恢复并说「我回来啦！」；/agent 头部「桌宠/唤回桌宠」文字开关 off/on 与回首页显隐全过；对话通道与 SSE 配置未受影响。

- 气泡「收起」/叉号收起后，左下角出现 15s「唤回小乐」胶囊，点一下原地回来并说「我回来啦！」；错过胶囊可走 `/agent` 头部文字开关「唤回桌宠」或 `/me → 小乐与工具`。
- `/agent` 头部原无字 ✨ 改为带文字胶囊（桌宠 / 唤回桌宠），避免再次出现「找不到入口」。
- 验证：390 视口 CDP 实测 收起 → 胶囊 → 唤回、头部开关 off/on、回首页桌宠显隐；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · feat）—— 小乐 Agent 首版 + 体验改版：桌宠点按反馈 + /agent 全站语言统一（46c274b，PR #12）

> 站长口令：全面优化、agent 页面同步全站设计语言、待机点击小乐要有可爱反馈；随后「本次改动合并发版」。合并提交 `46c274b`，部署 web/pocketbase/worker 三查全 ✓；PB `Server started` + 5 个 agent 集合（guest 探测 200）+ setup `✓ 14 个业务集合齐备`；web `Ready in 429ms`；Caddy 重启后 `Valid configuration`；生产 SSE 实测：start 359ms → tool_result `125` → done 2.18s，逐条到达；`lemo67.com` `/agent` `/tools` `/mascot/*` 均 200，首页桌宠点按反馈与备案页脚正常。对话通道已开启（20/人/日、100/全站/日），演示测试数据已清理。

> 改动叠在原 PR 分支上，除一条 `lastMessageAt` 迁移外不新增后端面。

- **桌宠点按反馈**：待机点击不再直接跳 `/agent`，改为随机表情（happy/greet/answer/guide）+ 随机台词气泡 + 4 枚爱心粒子 + 小跳一下；睡梦中点醒有专属台词；气泡内「聊两句」进对话、「收起」收桌宠（触屏无 hover，关闭入口必须可达）；键盘 Enter/Space 同样触发。气泡支持左缘翻向、靠近顶部时下翻，点击/拖拽仍按 6px 判别。
- **遮挡与隐藏**：`.lm-fab` 存在时默认锚点让到 FAB 左侧（移动 68px / 桌面 56px），展柜「添加藏品」不再被桌宠盖住；`/publish/mod-part`、`/me/edit` 加入输入密集页隐藏清单；桌宠触屏关闭改走气泡动作。
- **/agent 视觉重构**：头部（头像/在线状态点/桌宠开关/历史/退出）、养成状态卡（桌面侧栏常驻 + 移动紧凑条）、欢迎态（插画 + 三个常见问题 + 工具箱）、消息流（用户红底白字、助手白卡、工具结果卡、复制/重新生成、typing dots 与流式 caret）、吸底输入（自动长高 / 2000 字 / 停止按钮）、历史（今天/昨天/7 天/30 天分组 + 搜索 + 行内重命名 + 删除二次确认 + 44px 热区 + 回答中禁用切换）。桌面 280+720 双列、移动单列抽屉，断点仍只有 960。
- **交互与数据修复**：历史按新字段 `lastMessageAt` 排序（迁移 `1796900000_agent_last_message.js`，继续对话会置顶）；「重新生成」不再重复写 user 消息、成功后替换旧 assistant、且不刷亲密度；并发槽在第一个 await 前同步预占（实测同账号并发 200/429）；额度日界改北京时间；`/api/agent/state` 增 `enabled`；额度钩子 500 不再回传内部 detail；PB 空格日期统一走 `parsePBDate`（Safari 兼容）；`/me` 增「小乐与工具」稳定入口。
- **验证**：tsc 0 / 332 测试 / build 过；隔离 PB 8095 + stub 模型 8094 + dev 3106；headless Edge 1440×900 与 390×844 双端截图自视：桌宠点按反馈（爱心 4 枚）、拖拽持久化、气泡「聊两句 / 收起」、`/cabinet` FAB 与桌宠零重叠、`/me` 入口、流式 typing/停止、工具卡 125mm、历史抽屉 Esc、重新生成前后 user=1/assistant=1、同账号并发 200/429。**未验**：真机触屏/软键盘、生产主域 SSE（沿用原 PR 发版闸门）；截图右缘浮标仍为 Edge 浏览器层注入伪影（LESSONS §2.49）。

## 同批已发版（2026-12-02 · feat）—— 小乐 Agent 首版明细（含于 46c274b，PR #12）

> 以下为首版（A/B/C 三批）实现明细，与上节体验改版同批上线；上线后对话通道已开启。

> 方案 V1.0 的 A/B/C 三批一次交付（L1 对话 + L2 工具为 P0 首版面）；D/E（站内检索/业务写操作）后续批。模型通道默认关（`LEMO_AGENT_ENABLED=false`），站长建好智谱账号填 Key 后才开放对话；桌宠与工具箱不依赖模型服务。

- **桌宠（批A）**：`src/features/mascot/`（MascotPet/MascotBubble/mascotStore）挂 RootLayout；**侧挂默认右下、指针拖拽自由摆位、位置/开关 localStorage 记忆**（`storageKeys.mascot*`）；点击/拖拽 6px 判别；8 表情状态机纯前端（待机呼吸/60s 休眠/对话联动 thinking→answer/confused）；隐藏规则=全屏路由复用 `isFullscreenRoute` + 登录页 + 软键盘（观察 `--lemo-keyboard-inset`）+ **输入密集页 /agent、/tools**（方案「不得遮挡输入框」红线）；气泡左缘自动翻向防出屏；`featureFlags.mascot` 一键回退。资产=用户四张原图切分：边缘 flood-fill 去白底保衣内白、邻格符号碎片按触边丢弃、统一 512 画布底部锚点，`public/mascot/*.webp` 首屏仅 idle 49KB（≤100KB 预算）；原图归档仓库外（git 不收 7.3MB 二进制）。
- **工具箱（批B）**：`/tools` 三卡（比例/稀释/颜色）+ `src/lib/tools/` 纯函数 Zod 校验，**Agent 与工具箱共用唯一实现**；18 条单测（含 18000÷144=125、往返闭合、非法参数拒绝）。
- **对话（批C）**：`/agent` 聊天页（SSE fetch + AbortController 停止、工具结果卡片、历史会话弹层增删、欢迎页插画）；`/api/agent/chat` SSE 七事件协议 + `/api/agent/history`；`src/lib/agent/` orchestrator（工具循环上限 3、到顶收工具定义逼总结）/registry（zod→JSON Schema 白名单、服务端重校验）/zhipu 适配器（429 不自动切付费）/context（6 轮 8K 截断）/prompts（方案 §11 原文）；`server-only` 边界包入依赖。
- **额度与隔离**：PB 迁移 `1796600000_agent_core.js` 三集合（会话/消息属主全规则隔离；账本客户端零写权）；`agent.pb.js` 终端路由事务原子 upsert + 个人日 20/全站日 100 双闸（**满额拒绝回滚不消耗实测**）；每请求独立 PB 实例带用户 token（不污染 SSR 单例）；全局并发 2/单人 1 + requestId 在途去重。
- **Caddy 修复（前置实测立线）**：主域 `encode` 对 `/api/agent/*` 绕过（v2.4.6 压缩吞 SSE >512B，同版容器 gzip/zstd 双口径复现；LESSONS §八.53）；普通内容压缩保留。
- **验证**：tsc 0 / 327 测试 / build 过；隔离 PB 8093 + stub 模型 8094 + dev 3105 端到端（start/tool_start/tool_result=125/text_delta/done 全事件实测）；自有 headless Edge 390×844 与 1440×900 双视口截图自视：默认锚点/拖拽持久化/左缘气泡翻向/点击进 /agent/发布页隐藏/工具三卡数值/流式与工具卡/历史/abort 全见。**未验**：生产主域 SSE 端到端（发版闸门）、软键盘隐藏与 reduced-motion（仅 CSS/变量消费实现）；真智谱链路已补验（见下条）。截图右缘浮标=Edge 浏览器层伪影（LESSONS §2.49）。
- **真智谱实测（站长 Key 到位后补验）**：GLM-4.7-Flash 免费档真实发起 `calculate_scale`/`convert_color` function calling、流式回答内容正确（125mm/12.5cm、RGB/HSL 全对）；**免费档服务侧不稳实测**：密集与间隔单发均出现过第二轮挂起吃满 60s、第二轮快断、首轮挂 58s 后 500、首轮即 429 四种失败模式（非本应用缺陷）。据此加**确定性兜底收尾**：第 2 轮起模型失败且已有工具结果 → 模板收尾直接给工具结果（标明连接不稳+可重试），轮内上限 15s 不让空等吃满全局 60s；首轮失败仍诚实报错+重试。兜底真模型复测命中：38.3s 拿到工具结果收尾句。编排器 3 条单测（兜底/首轮回抛/工具上限）；vitest 增 `server-only` 空替身与 `@` 别名（边界仍由 Next 编译链保证）。日额闸生产形态实测：探针号 count=20 时 400「今日提问额度已用完」且拒绝不消耗。
- **体验报障修复（站长局域网实测「发消息没反应」）**：根因=非安全上下文 `crypto.randomUUID` undefined 同步抛错早于 setState（LESSONS §2.51）；改复用 `utils.uid()` 降级。同批三硬伤：客户端 fetch 65s 总死线（防黑洞挂起致 streaming 永真、后续发送全静默）、未登录输入栏改登录 CTA 条（不再发送后才报错）、思考占位文案写明免费档排队 30–50s 预期。局域网非安全 origin 探针复测发送恢复。
- **免费池拥堵回落（站长体验报「一直额度繁忙」）**：直连智谱实证 429 code 1305 为 glm-4.7-flash 免费池共享拥堵（同 Key 同刻 glm-4-flash-250414/4.5-flash 均 200），非账号额度非本应用缺陷。加**免费→免费**回落链（方案只禁免费→付费）：4.7 撞 1305/5xx 落 `glm-4-flash-250414`（env `LEMO_AI_FALLBACK_MODEL` 可改/置空禁用）；老模型不支持 thinking 参数故按模型族条件发送。回落端到端复测 200/工具 125/首字 1.97s。
- **Agent 养成与 DeepSeek 式交互批（站长口令）**：/agent 加**退出**按钮；**养成状态卡**（当前表情素材+Lv/亲密度进度条+累计对话），心情+亲密度等级**账号同步**（PB 迁移 `1796700000_agent_preferences`，ownerId UNIQUE；chat done 服务端 +10/用工具+5 亲密度、更新 mood；`GET /api/agent/state`；等级曲线 `lib/agent/level.ts` 共享+5 单测）；**DeepSeek 式对话**：assistant 消息复制（非安全上下文回落 execCommand）+重新生成（reuseLastUser 重发末条 user）；**DeepSeek 式历史**：桌面≥960 左侧栏常驻/移动抽屉，按今天/昨天/7天内/30天内/更早分组+搜索+重命名（`PATCH /api/agent/history`）+删除+新对话。双视口截图自视：状态卡 exp15/progress0.15 账号同步实证、重命名/重生成/退出/侧栏分组全见。
- **额度管理批（站长口令）**：管理员（users.isAdmin）提问额度**无限**（钩子 bypass 个人+全局闸）；管理员可经后台「用户管理→额度」对任意用户设日额度（迁移 `1796800000_agent_quotas`，ownerId UNIQUE、dailyLimit 0=无限、规则全 ADMIN；`lib/api/admin/users.ts` list/set/deleteAgentQuota；UsersPanel 额度徽章+调整 Sheet 预设/保存/恢复默认）。实证：admin 连发 remaining=-1；设 xiaole=2 后第 3 次 400；后台徽章 无限/默认/2/日 + Sheet 截图自视。
- 依赖顺序：无跨 PR 共享文件冲突面（迁移/钩子/Caddyfile 均本 PR 独占）；合并后发版需服务器 `.env` 增 `LEMO_AGENT_ENABLED`/`LEMO_AI_API_KEY` 等（模板已入 `.env.production.example`），并跑生产 SSE 闸门。
## 已发版（2026-12-01 · feat）—— 首页渠道条滚动滑入 + 搜索上移顶栏 + 私信通知合并（852cc05，PR #8）

> 部署 v3 镜像外运（本地构建 0.9min + 传输 10s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；web `Ready in 782ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = 852cc05，web 日志 0 error。生产闸门：首页 `/messages` `/messages?tab=notif` 均 200、www 301→主域、api health 200、`/_/` 200；页面含 `lm-channelbar` / `lm-msg-badge-wrap` / `lm-footer`。生产 CDP 复核（390 宽）：首屏渠道条 `opacity 0`（不占位）→ 滚 800px 后 `translateY(0)` 且标签中心 x=195（=390/2 居中）→ `/messages` 两分类「私信 / 通知」；`cw == sw == 390`、`window.next` 已水化。**本批纯前端无迁移**。
>
> 发版时工作区被别的会话留了未跟踪文件（`.head-x/`、`.review-*`），按 §八.51 改用干净 detached worktree `E:/lemo-rel-wt` 外运（脚本的脏树闸门正是为此设的）。

- 用户令（照小红书顶部卡片）：渠道条首屏隐藏、往下滚过 96px 滑入吸顶、回顶 32px 内收起（滞回防抖）；卡片内容落在卡面上下正中心（通栏 + 上下等距 8px + 行高 44 + 横向显式居中）；搜索从渠道条右上角上移到顶栏原 ✉ 位置（点它唤出渠道条并展开输入框，行内「取消」为唯一关闭入口）；私信 + 通知合并成一枚 ✉，红点为两类未读之和，点开 `/messages` 用「私信 / 通知」两个分类切换（深链 `?tab=notif` 直达，旧 `/notifications` 路由保留）。
- 实现要点：移动端渠道条改 `position: fixed`（sticky 透明也占位）+ `translateY(-102%)/opacity 0`；`prefers-reduced-motion` 关过渡；桌面 ≥960 零改动。新增 `HomeSearchEntry.tsx`、`MessagesHub.tsx`，`HOME_SEARCH_EVENT` 收口关键词状态。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CI（PR #8）pass 53s；本地 CDP 390/1280 双端复核后 rebase 到含备案页脚的新 main，冲突仅 `CHANGELOG.md`（两条记录都保留）。

## 已发版（2026-12-01 · feat）—— 页脚备案公示（8de10d7，PR #9）

> 部署 v3 镜像外运（本地构建 1.7min + 传输 11s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；web `Ready in 682ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = 8de10d7，web 日志 0 error。生产闸门：`https://lemo67.com/` 200（含 `lm-footer` / 双号 / `/beian/gongan.png`）、`/beian/gongan.png` 200 `image/png` 19256B、CDP 390 与 1280 双宽度页脚可见、图标 `naturalWidth=20` 实载、双链接 `href` 正确、无横向溢出。**本批纯前端无迁移**。

> 用户给出公安联网备案回执代码（`黑公网安备23018402000220号`）要求挂站内；这条合规尾项在 `docs/OPERATIONS.md §8.7` 与 `docs/DEPLOY.md §9` 已挂了两个月，本次收口。

- 新增 `src/components/ui/SiteFooter.tsx`：`© 2026 乐模 LEMO` + `黑ICP备2026013430号-1`（链 `beian.miit.gov.cn`）+ `黑公网安备23018402000220号`（链 `beian.mps.gov.cn/#/query/webSearch?code=23018402000220`，与回执原文逐字一致）。
- **公安号前带官方图标**（评审 P2 补齐）：图标取自备案平台「下载中心 → 备案编号图标」（20×20 PNG），落库 `public/beian/gongan.png` 随镜像分发，不热链官方域名（官方站改版/证书异常不该让页脚变破图）。
- 号码与链接收进 `src/lib/config.ts` 新增的 `filingConfig`：组件里不硬编码号码，换主体（个人 → 企业）或换域名只改这一处；注释写明**公安号数字必须与 `code` 参数一致**，否则官方查询页查不到本站。
- 挂载点=`MainShell` 末尾（`<main>` 内、底部导航留白之上），与 `BottomNav` 共用同一个 `isFullscreenRoute` 判定：3D 工作台 / `/publish` / 帖子详情 / 私信会话**不渲染**页脚（全屏页没有合规缺口，首页与各列表页已覆盖）。
- 样式走 `globals.css` 的 `.lm-footer`：宽度与 `.lm-page` 对齐（1160px）、`meta` 12px + `--lemo-border` 分隔线；**对比度按评审 P2 修正**——说明文字 `#666`（5.2:1）、号码 `#333`（11.5:1）且常态下划线，从 2.61:1 修到过 WCAG AA 4.5:1（原「静止灰、hover 才下划线」在触屏上看不出可点，已废）。
- 验证：`tsc 0 / 315 测试 / next build 通过`；本地 `next start` + headless CDP 双宽度复核（390 / 1280）——非全屏页（`/` `/cabinet` `/me` `/login`）页脚可见、双链接 `href`/`target=_blank`/`rel=noreferrer` 正确、图标 `naturalWidth=20` 实载、实测对比度 ≥ 5.2:1、`scrollW == clientW` 无横向溢出；全屏页（`/posts/p1` `/publish` `/messages/u1`）确认无页脚、无回归。
- 与 PR #8 的 `CHANGELOG.md` 同区冲突：后合入的一方同步 `main` 后**两条记录都保留**（本批在上、渠道条批次紧随）。


## 已发版（2026-12-01 · feat）—— 全站文案精简（c918cbd，PR #6）

> 部署 v3 镜像外运（本地构建 1.9min + 传输 11s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 821ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = c918cbd，web 日志 0 error。生产闸门：首页 200、`/publish` 200、`/cabinet` 200、www 301→主域、api health 200、`/_/` 200。生产 CDP 复核（390 宽）：发布页占位符已是「标题（必填）/ 正文…（#话题 自动识别）」、尾部同步说明与分类标签说明消失、图片区只剩「或选预设封面」；`/build` 底部「数据精度说明」消失；`cw == sw == 390`。**本批纯文案无迁移**。

- 用户令：「把全站多余的 ai 感解释清除，介绍字段要简洁」。原则：**说明系统怎么实现的、讲道理的句子一律删**；只保留「用户此刻需要知道什么」的一句话。
- 删掉成段的机制解释：预拼装列表底部「数据精度说明…」、发布笔记底「发布后立即同步…后端不可达时…」与分类标签说明、底部「+」抽屉尾注（图片张数/.glb 说明）、举报抽屉「进入内容安全核查…」、添加藏品/收藏集「草稿自动保留…正式版将同步至账户云端」、3D 工作台「说明：视窗为真实 3D 场景…接入正式 glTF 资产时…」、摆位编辑器整段操作说明、展柜空态讲道理文案。
- 介绍/占位字段改短：笔记标题「填写标题，让更多人看到你（必填）」→「标题（必填）」、正文「分享你的模型故事…」→「正文…（#话题 自动识别）」、改件简介「一两句说清楚它解决了什么」→「简介（选填）」、个人简介「介绍一下自己」→「简介（选填）」。
- 状态与报错文案收紧：草稿箱两段说明、黑名单说明、举报记录说明、错误页/ErrorBox 默认 desc、改件审核中/下架说明、展柜与私信空态。
- 徽章免责声明合并成一行：「认证仅代表身份核验」。
- 合并顺序：本 PR rebase 到含展柜撤版（PR #7）的 main，冲突仅 `CHANGELOG.md`（两节都在顶部，按「文案精简在上、撤版记录在下」合并）；`PhysicalSection.tsx` 自动合并，展柜空态保留精简后的「拍照即可入库」。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CI（PR #6）pass 55s；CDP 390 复核发布页/草稿箱/展柜/预拼装/个人中心无长解释段、无横向溢出；展柜仍为撤版后版式。

## 已发版（2026-12-01 · revert）—— 撤回展柜小红书版式（6bc2c64，PR #7）

> 部署 v3 镜像外运（本地构建 1.8min + 传输 12s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 823ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = 6bc2c64，web 日志 0 error。生产闸门：首页 200、`/cabinet` 200、www 301→主域、api health 200、`/_/` 200。生产 CDP 复核（390 宽）：无 `.lm-cab-tabs`、无 `.lm-cab-stats--mob`、统计 3 个可点按钮、资料头 `border-radius: 12px`、`cw == sw == 390`、`window.next` 已水化 —— 展柜回到改版前。**本批纯前端无迁移**。

- 用户令：「把展柜改回去，这版本不行」——PR #5 的展柜改版整体撤回，回到改版前的卡片式资料头 + 统计行分区开关 + 页内 FAB。
- 撤回范围：`CabinetHeader`（资料区通栏/LEMO号行/两套统计行）、`CabinetView`（Radix Tabs 分区）、`OwnedModelCard`（`lm-cab-card` 类）、`PhysicalSection`（`lm-cab-toolbar`）、`src/styles/components/cabinet.css` 及其 `@import`。**文件全部用 `git checkout eb5a83a^` 逐字还原**，不是凭记忆重写。
- **保留**两处与版式无关的行为修复（评审过的真实缺陷，回退版式不需要连坐）：
  - 同页「+ → 添加藏品」打不开抽屉（同路径 push 不派发 hashchange）→ `CABINET_ADD_EVENT`；
  - 加载期点击丢失 → `lib/cabinetAddIntent.ts` 的 window 缓冲 + 挂载补偿。
- 桌面端本来就没改过，撤回后两端都与改版前一致。
- 排障实录：用户本地先手动删了 `components.css` 里的 `cabinet.css` import（DOM 仍是新版），导致两套统计行与 tab 同时露出；根因是「删样式层不删 DOM」——隐藏规则本来就全在那一层里。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CDP 390：无 `.lm-cab-tabs`、FAB 可见、资料头 12px 圆角卡片、网格 gap 12px、统计 3 个可点按钮；同页添加藏品仍能弹抽屉；CDP 1280 同前；无横向溢出。


## 已发版（2026-12-01 · feat）—— 展柜移动端小红书化（eb5a83a，PR #5）

> 部署 v3 镜像外运（本地构建 1.6min + 传输 12s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = eb5a83a，web 日志 0 error。生产闸门：首页 200、`/cabinet` 200、`/u/suzaku/cabinet` 200、www 301→主域、api health 200、`/_/` 200、超管外部登录 200。**本批纯前端无迁移**。生产浏览器复核（headless CDP）：**移动 390** — `lm-cab-view` 渲染、分区 tab `flex`、移动统计 `flex` 且 0 个 button、桌面统计 `none`、`cw==sw==390`、三格 tab 文案正确、`window.next` 已水化；**桌面 1280** — `tabs=none`、统计 `space-around` 且 3 个可点按钮，版式与改前一致。

- **展柜移动端按小红书风格改版（仅 <960；桌面 ≥960 保持原版式）**：资料区改白底通栏并补 `LEMO号`/两行简介；统计行移动端退化为纯展示数字流；分区切换改用**Radix Tabs**（三格等分 + 黑色指示条，键盘 ←/→ 与 aria 面板关联）；卡片网格间隙 12→8、状态 pill 收成小胶囊；筛选工具组靠右收尾；移动端隐藏页内 FAB（添加入口统一到底导「+」）。
- **同页「+ → 添加藏品」链路修通**：同路径 push 不派发 `hashchange` → 改由 `BottomNav` 直发 `CABINET_ADD_EVENT`；**加载期点击不丢** → 新增 `src/lib/cabinetAddIntent.ts`，请求写 window 单例缓冲（模块级变量在 layout/page 两个 chunk 里是两份，见 LESSONS §1.2），正文挂载时消费补开抽屉，事件命中时同步清缓冲、60s 过期。
- **样式作用域收口**：展柜版面规则挂 `.lm-cab-view` / `.lm-cab-body`，不再裸覆盖共享类 `.lm-grid-cabinet`（收藏集详情页移动端网格保持 12px）。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CI（PR #5）全绿；本地 CDP 390（含 Network 节流 2.2–2.5s 加载期点击）与 1280 双端复核。



- 用户令：「把展柜排版按小红书风格改造一遍」，按红线 12 走 PR 流程（**仅移动端**，桌面保持原样）。
- 资料区：去卡片框改白底通栏（负边距抵消页面侧距），补 `LEMO号：<handle>` 与两行简介；昵称 17/700。
- 统计行：移动端换成**纯展示**那一份（无 button、零键盘焦点），数字在上、标签在下、左对齐；桌面那份仍兼作分区开关（两条 DOM 由 `--desk/--mob` 分隔）。
- 分区切换：复用**项目 Radix Tabs**（`<Tabs panels>`），移动端三格等分 + 白底通栏，选中加粗 + 24×3 黑色指示条；键盘 ←/→ 漫游、`aria-selected`/`aria-controls`/`aria-labelledby` 与面板关联全部由 Radix 接线；桌面由 CSS 隐藏 tab 行。
- 卡片：网格间隙 12→8、正文内边距收紧、标题 13/600、状态 pill 改 shrink-wrap（原 `.lm-card__body > .lm-col` 默认 stretch 把 pill 拉成整行灰条）。
- 工具行：chips 独占一行后，搜索/排序/布局靠右收尾。
- **移动端隐藏展柜 FAB**；添加入口统一到底部导航「+」抽屉，并修好**同页**再点「添加藏品」打不开抽屉的缺陷（同路径 push 不保证派发 hashchange → 改为 BottomNav 直发 `CABINET_ADD_EVENT`，与 `/cabinet#add` 落地共用 `openAddNew`）。
- **样式作用域收口**：所有版面规则挂 `.lm-cab-view` / `.lm-cab-body`，不再裸覆盖共享类 `.lm-grid-cabinet`（收藏集详情页 `/u/<handle>/collections/<id>` 的网格间距不再被带偏）。
- **加载期点击不丢**：同页「+ → 添加藏品」在展柜正文挂载前点击会被吞（监听器还没注册）——新增 `src/lib/cabinetAddIntent.ts`：请求先记到 **window 单例**（模块级变量在 layout/page 两个 chunk 里是两份，见 LESSONS §1.2），`CabinetView` 挂载时消费缓冲补开抽屉；事件路径命中时同步清缓冲，避免重挂载又补弹一次；缓冲 60s 过期，防登录/切页后延迟弹出。
- 新增样式段 `src/styles/components/cabinet.css`（插在 feed-desktop 之前），全部移动规则写在 `max-width: 959px`。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CDP 390：同页「+→添加藏品」开抽屉、移动统计 0 个 button、Radix tab 右方向键焦点与选中态联动、`cw==sw`；CDP 1280：tabs=none、统计 row flex/space-around/3 个按钮、FAB 可见；收藏集详情页移动端网格 gap 仍 12px（仅展柜内为 8px）。

## 已发版（2026-12-01 · docs）—— 所有改动强制走「分支 + PR」流程（031aa6e，PR #4；随 eb5a83a 上线）

> 纯文档，无运行时代码/迁移；随本批 `eb5a83a` 镜像一起进生产（仓库内规则即时生效）。

- 用户令：以后所有操作一律走 Fork/PR 流程，并写进项目文档。
- `docs/CONTRIBUTING.md` 新增「强约束」段：独立工作树 → 功能分支 → 本地闸门 → push 分支 → PR → CI 绿 → 合并 → （明示后）发版；**禁止直推 `main`**、禁止在主工作树 build/删 `.next`（会污染用户 `next dev`，LESSONS §1.1）、合并与发版需用户当轮明示；所有者不能 fork 自己仓库，以同仓库分支 + PR 等价实现；合并后清理工作树。
- `CLAUDE.md` 红线 12 由「停在 git status 等授权」改写为强制 PR 流程，并在验证闸门段写明「全程在功能分支的独立工作树里跑」；收尾清单同步改为「push 分支开 PR（CI 绿）→ 汇报 PR 链接」，不直推 main。
- `AGENTS.md` 入口加一条硬性提醒；`docs/README.md` 导航行改为「提交任何改动（强制走 PR）」；`docs/PARALLEL.md` 收口段改为「收口即开 PR，合并/发版等明示」。
- 验证：本改动为纯文档，无代码/迁移变更；CI（typecheck/test/build）作为闸门。

## 已发版（2026-11-30 · feat）—— 移动端可用性 + 详情页移动端小红书化 + 评论点赞/表情（dbc4157，PR #1/#2）

> 部署 v3 镜像外运（本地构建 0.8min + 传输 9s + 远端 1.6min）；三查 pocketbase ✓、web ✓、worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 445ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = dbc4157。生产闸门：api health 200、首页 200、www 301→主域、`/_/` 200、超管外部登录 200、匿名写 `comment_reactions` 400（createRule 生效）。**本批含 schema 变更**：迁移 `1796500000_comment_reactions` 已应用（`/api/collections/comment_reactions/records` 200 = 集合存在）＋新钩子 `commentreactions.pb.js` 已加载（`/api/lemo/comment-engagement` 200）。SMTP 闭环沿用 `90e68ba` 记录，本批未重复发信。生产浏览器复核（headless CDP 390 宽）：首页无横向溢出、`window.next` 已水化、底导「+」打开「发布/上传」抽屉三行齐全；详情页白底通栏 + 移动评论头（`共 N 条评论`）+ 吸底评论栏，聚合口按预期各请求一次。

- **数据访问层按业务拆分**（PR #1）：`posts`/`modparts`/`admin`/`core` 各拆子模块，原路径保留 re-export；新增模块地图、Fork/PR 流程、PR 模板与 CI（typecheck/test/build）。
- **移动端可用性**：软键盘 `--lemo-keyboard-inset`（含缩放/焦点两条防误判）、首页公告 3 行折叠、切 tab/搜索/分区后滚动复位、触控热区补 44px、首屏图 eager + 三处路由骨架 + PB preconnect、iOS 关自动大写、FAB 末尾留白、左右安全区。
- **帖子详情页仅移动端小红书化**：白底通栏、图片限高 contain + 圆角 + 圆点（桌面恢复缩略条）、大标题/正文/连排蓝字话题、「猜你想搜」、`共 N 条评论` + 只看楼主/N 赞、作者角标与楼中楼灰块、`✎ 说点什么…` + ❤/★/💬；**桌面 ≥960 保持原 B站/贴吧语言**（白面板 + 左头像 + 双 tab + 圆角输入胶囊）。
- **评论点赞/表情互动**：新集合 `comment_reactions`（`emoji=""` 点赞、非空表情，UNIQUE(ownerId,commentId,emoji)），服务端钩子校验评论存在/归属帖子/表情白名单；聚合口按 `GROUP BY` 一次算完（`arrayOf(new DynamicModel(...))`），写入后拉单条权威计数收口；失败按键回滚、慢网快照只合并未触碰字段、同键限并发。
- **底部「+」= 发布/上传入口抽屉**：发布笔记 / 上传改件（featureFlag 门控）/ 添加藏品（`/cabinet#add` 自动开抽屉）。
- **搜索框双 × 修复**：隐藏 `type="search"` 原生清除按钮。
- 验证：`tsc --noEmit` 0；`npm test` 315/315（新增 comment-reactions 单测）；`next build` 通过；CI（PR #1/#2）全绿；生产闸门见上。

## 已发版（2026-11-30 · feat）—— 预拼装去掉顶部投稿红条（b8a5653，PR #3）

> 部署 v3 镜像外运（本地构建 0.9min + 传输 9s + 远端 1.6min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 842ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = b8a5653。生产闸门：首页 200、`/build` 200、www 301→主域、api health 200、`/_/` 200。生产浏览器复核（headless CDP 390 宽）：**红色投稿条已消失**、5 枚筛选 chip + 白卡网格完好、`window.next` 已水化、`cw == sw == 390` 无横向溢出。**本批纯前端、无迁移**，PB 未做 schema 变更（仅因 image id 变化被 force-recreate 一次）。

- 用户令「上边红色按钮（上传我的改件）影响观感」：删除 `/build` 顶部的红色投稿条（原在「全部」「改件」两档常驻）。
- 投稿入口统一保留在底部导航「+」（发布/上传抽屉 → 上传改件），不再有第二处重复入口。
- 空态文案随之改口径：「或从上方『上传我的改件』投稿」→「可用底部『+』上传投稿」；清理随之无用的 `IconPlus` / `useRouter` import。
- 排版不变（仍为小红书语言：白色胶囊搜索 + 胶囊筛选行 + 2 列白卡网格）。
- 验证：`tsc 0 / 315 测试 / build 通过`；CI（PR #3）pass；390 与 1280 宽截图确认红条消失、筛选行与网格不变、无横向溢出。

## 已发版（2026-11-30 · chore）—— 仓库整理：文档索引、更新日志归档与后端实验目录（f24858b）

> 部署 v3 镜像外运（本地构建 0.9min + 传输 10s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 811ms`，PB `✓ 14 个业务集合齐备`/`✓ 设置注入`，worker `ev:start`。生产闸门：api health 200、首页 200、www 301、`/_/` 200、超管外部登录 200。**本批无运行时代码与 schema 变更**，SMTP 闭环沿用 `90e68ba` 发版记录，未重复发信。

- 将 Java + MySQL + 可选 Redis 备选框架放入 `experiments/backend-lab-r2`，补充启动、对照复跑和证据归档说明；Docker 上下文忽略该目录，实验产物由嵌套 `.gitignore` 排除。
- 新增 `docs/README.md` 与 `scripts/README.md` 导航，README/HANDOFF/LESSONS 接入锚点与入口；10 月和 11 月早期更新记录归档到 `docs/changelog/`，96 个既有小节全部保留，只调整了相对链接。
- 验证：`npx tsc --noEmit` 通过；`npm test` 312/312；`next build` 通过（31 个静态页生成）。

## 已发版（2026-11-30 · feat）—— 互动账号隔离与加工任务字段权限（90e68ba）

> 部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈）、HEAD 对齐 `90e68ba`、迁移 1796400002 已应用（`upload_jobs.listRule` = 加工集合）、setup ✓ 14 集合。生产闸门：① api health 200 ② 超管外部登录 200 ③ SMTP 闭环 200/204/200/204 ④ 匿名 `job-status` 401 / 演示账号 200、web 日志 0 error；首页 200、www 301、`/_/` 200。论坛字段投影默认关闭，本批未开。

- 点赞、收藏和待同步操作按账号分区。异步写入持有发起账号的身份，换号后不会把操作写入另一个账号；账号切换后从服务端重拉。旧版无归属的本地互动记录留在原键，升级后以服务端账号数据重建。
- PocketBase 仅向加工身份和超管开放原始任务。作者和站内管理员经摘要接口读取授权范围内的数据，个人统计只查本人。加工状态接口和迁移放在同一发版批次，回滚时同步恢复规则和调用方。
- 论坛列表字段投影（默认关闭，`NEXT_PUBLIC_LEMO_FORUM_PROJECTION=1` 开启）：`getPostsPaged` 与作者批查只取卡片字段。本地页面验收：SSR HTML 95,330→87,753B（-7.9%），论坛续页浏览器接收 26,703→16,992B（-36.4%），封面/头像/详情链接逐项一致；续页显示稳态无可重复改善。

## 已发版（2026-11-25 · feat）—— 管理员「内容」页签：预拼装展示层 CMS + 改件/机体编辑（515b949/aaedda9）

> 部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐 aaedda9、迁移 1796400000/01 应用（build_models 公开读 3 行实锤）、setup ✓ 14 集合。生产闸门：① api health 200 ② 超管外部登录 200 ③ SMTP 闭环 200/204/200/204（**推广期口径**：1795600000 摘 verified 子句→未验证登录 200 预期，DEPLOY 闸门③文案同批修） ④ 匿名抽查 5/5；本批生产腿：防越权对照 400/404/404 + admin 200 六项、管理面产品路径 14/14（封面直链 api.lemo67.com、ISR 60s 传播、复原零残留）、verify-m1 ALL GREEN；生产四帧亲验（桌面卡面/移动卡面/管理编辑器/首页）。探针号/kit/会话全清（204×4）。
> 本地隔离探针（E 盘副本独立 build + 临时 PB 8093 + next 3105，不碰主树 .next 与 :3000 别会话 dev）：tsc 0 / 单测 307/307 / build 0；CDP desktop 17/18 + mobile 3/3（单 FAIL 为探针与 ISR reload 抢帧，现帧独立复断 4/4）；双端六截图亲验。

- **/admin 第十二页签「内容」**：预拼装型号 / 改件 / 机体索引三区块；挂载即拉全量、区块切换保编辑态（display 切换同 visited 教义）；错误 toast 真因（管理端不静默）。
- **预拼装展示层 CMS**（王睿定：展示层而非全量迁库）：新表 build_models（迁移 1796400001 + 种子 lm01/02/03）只存封面/文字/角标/排版行开关；234 分件几何仍走 Blender 管线代码。build.ts 远程行覆盖展示字段、离线/读失败回落 mock；封面 url 由 photo 文件字段派生 640x0 不入库（posts 教义）。
- **型号编辑器**：封面真图上传/移除（复用 uploadPhoto/applyPhotoEdit）+ CoverFocusPicker 取景；名称/系列/品类/难度/精度/零件/步骤/预计时长/来源说明可改；layout 双行开关由 ModelCard 消费（undefined=显示、显式 false 才隐藏，卡片骨架不变）。
- **改件管理编辑**（mod_parts isAdmin 兜底分支既有，零迁移）：标题/简介/适配文/门类/授权档/取景；效果图增删 + **点图设封面=移到首位**（PhotoEdit 新增 reorder 纯重排路径，core.applyPhotoEdit kept fetch-blob 重传；不传 reorder 既有调用方零回归）。
- **机体索引开闸**（迁移 179640000 kits 写规则 isAdmin）：新增/编辑名称/厂商/等级/比例/简介；同名 UNIQUE 撞车转可读错误。
- **自捉缺陷修**：改件重排保存后 hook 基线未重置 → 后续纯文字保存误判纯重排重传 kept；图片提交成功后 photo.init 重置基线（LESSONS 2.46）；复验实锤：重排落库改名一次、随后纯文字保存文件名零变化。
- **已知边界**：/build ISR 60s（既有 A 案）管理员改动卡面最迟 60s 可见；内容面板无并发修订提示（同既有 admin 面板口径）；kits 删除未开（链接表孤儿行裁决留待）。
- **新坑入 LESSONS**：2.44 ISR 探针等过期+reload、2.45 跨常驻面板点按钮 checkVisibility、2.46 状态机提交后重置基线、2.47 闸门期望值对当期迁移（推广期 authRule）+bash UID readonly、2.48 headless Edge window-size 偶发失效→Emulation 强制视口。

## 已发版（2026-11-24 · fix）—— 桌面卡面 :active 晕开退役（5c765d5，王睿桌面灰圆报障）

> 部署 v3 外运三查全 ✓（pb/worker 自愈常态）、HEAD 对齐、启动段无 ERR。生产桌面鼠标探针 3/3（按住 150ms :active 在但灰罩 opacity 0、抬手无残留、按钮仍 0.98+变深）。

- 根因：卡面晕开规则挂 `:active` 不分指针类型——鼠标 mousedown 起晕、click 导航截断留灰半圆（touch hook 只管触摸，管不到 :active）。
- 修：卡面规则只认 touch hook 属性标（[data-lm-pressed]/[data-lm-tap]），摘 :active；桌面卡面无按压晕开（B站 web 语言）；按钮 :active 收缩变深保留（正常 web 反馈）。
- 验证：tsc 0 / 单测 307/307 / build 0；桌面鼠标探针 3/3（按住 150ms :active 在但 opacity 0、抬手无残留、按钮仍 0.98+变深）；触摸回归 10/10 不回归。

## 已发版（2026-11-24 · feat）—— 帖子详情页 B站排版（ad62ea5 + fafed83，王睿参考图批）

> 部署 v3 外运三查全 ✓、HEAD 对齐 fafed83、启动段无 ERR。生产探针 10/10（顶栏+游客见关注/双tab计数与服务端一致/楼号退役/meta行/灰盒/底栏簇/点赞相对初态翻转/赞列表行数=赞数/桌面双吸顶56px/console 清洁）；移动+桌面截图亲验。
> **补修 fafed83**：平移 PostActions 时漏游客语义（旧互动条游客可见赞/收藏、B站参考图游客底栏有计数）→ 计数簇常驻、登录引导同行共存；生产探针 P6 抓出（游客态簇 null）。

- **作者中心吸顶顶栏**（PostHead）：返回+头像/名字+关注（follows 既有通道；本人帖不渲染）+分享+⋮菜单（本人管理/他人举报，PostManage/ReportSheet 平移）；旧「帖子详情」TopBar 退役。
- **评论/赞双 tab**（吸顶于顶栏下）：评论 N（含楼中楼，旧 bar 同口径）/ 赞 N；只看楼主 chip 留 tab 行右端；**楼号退役**、楼主徽章保留（B站 UP 标语义）。
- **赞 tab = 赞者列表**（LikersPanel）：user_interactions 读规则本就公开（1792343522 只收紧写删，生产 guest 200 实锤）→ 零迁移；getPostLikers = like 行 + users in-filter 富化（overlayAuthors 先例）；空态诚实。
- **评论卡 B站语言**：头像左+内容右（两端同构，桌面贴吧竖栏退役）；meta 行时间+回复左/删除举报右；楼中楼灰盒预览 2 条+「共 N 条回复」展开。
- **吸底栏计数簇**：输入胶囊+评论数跳转+收藏+喜欢（PostActions 点赞/收藏平移，组件退役删除）；分享/举报移顶栏。
- **验证**：tsc 0 / 单测 307/307 / build 0；CDP 15/15（顶栏/双tab/楼号退役/meta行/预览展开/底栏点赞相对初态翻转/赞列表/只看楼主/他人帖关注/桌面双吸顶）；移动评论區+桌面新加载帧截图亲验（切视口空白=重绘伪影，hit-test/新加载帧判真）。

## 已发版（2026-11-24 · fix）—— 卡面按压时机：拖动不亮、快 tap 不留半圆（2325d34）

> 部署 v3 外运三查全 ✓（pocketbase/worker ✗→force-recreate 自愈常态）、HEAD 对齐 2325d34、启动段无 ERR。生产探针 10/10（拖动不亮×2、长按晕开×3、快 tap 满罩×2、按钮立即、导航返回无残留、console 清洁）；生产满罩帧截图亲验（整卡淡暗无灰圆）。

- 卡面（.lm-note/.lm-card）down 只挂候选+90ms 定时器：移动 >8px 全程不亮（修拖动闪灰）；按住超 90ms 才亮、晕开保留。
- 快 tap（up 时没亮过）→ 满罩瞬现（data-lm-tap 跳过晕开）120ms 后摘属性 140ms 淡出；导航截断时是整卡淡暗不是灰半圆。按钮等非卡面保持 down 立即反馈。
- tap 规则双标齐挂与按下态同特异性、源序在后取胜（首版单标 (0,3,1) 输给按下态 (0,4,1)，晕开仍赢=半圆复现，探针抓出后修）。
- 验证：tsc 0 / 单测 307/307 / build 0；CDP 10/10（拖动不亮×2、长按晕开×3、快 tap 满罩×2、按钮立即、导航返回无残留、console 清洁）；满罩帧截图亲验。

## 已发版（2026-11-24 · fix）—— 本机副本封面回刷（d3cc757，王睿手机报障）

> 部署 v3 外运三查全 ✓（pocketbase/worker ✗→force-recreate 自愈常态）、HEAD 对齐 d3cc757、启动段无 ERR。生产验收 5/5：生产 origin 种坏 url 副本（模拟报障手机，纯客户端）→ 对账自愈回刷 api.lemo67.com 直链 → 首页卡真图 nw640 → 桌面同卡真图 → console 清洁；截图亲验；探针副本已清。

- **症状**：作者本机首页卡落粉色相机占位、详情有图；仅"发过该帖的设备"复现（新 profile 探针不复现）。
- **根因**：首页流合并本地副本优先（dedupe 保留靠前），副本 covers 的派生 url 陈旧/空时卡落占位；对账只回刷计数不回刷封面。
- **修**：reconcileLocalPosts 投影补 `id,collectionId,collectionName,photo,covers`，活行经 withPostPhoto 现派生三档直链回刷副本（顺带联动服务端改封面/多图）；**派生 url 为空绝不回刷**（宁保旧值不覆空）。
- **过程中自捉一缺陷**：首版回刷投影漏 id → PB fields 不自动带 id → getURL 静默回空串 → 回刷把副本好 url 覆写成空；SDK 对照实测（缺 id/缺 collection 均回 "" 不 throw）后补 id + 空值护栏。
- **验证**：tsc 0 / 单测 307/307 / build 0；CDP 端到端 6/6：发布→副本 url 非空→首页卡真图→**人为改坏副本 url 重挂载自愈**→桌面同卡真图→console 清洁；双端截图亲验。
- **探针残留记实**：六轮探针各发一条同名帖入本地演示库（非去重缺陷）；栈重置即清。

## 已发版（2026-11-24 · fix）—— 改件封面/展示名/首图取景（cce5666）

> 闸门：tsc 0 / 单测 307/307 / build 0；本地 CDP 9/9 × 双窗口。部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐 cce5666、启动段无 ERR；迁移 1796300000 生产列探针 200（coverFocus 在）；生产探针 5/5 + 双端截图亲验（移动不滚动帧/桌面：两改件卡封面真图 nw640、作者名=text 非「设计师」）；worker 顺带加工菲尼克斯件 ev:done。
> headless 口径记实：columns 瀑布流**程序化滚动后**截图封面空白=重绘伪影（hit-test 中心=IMG、不滚动帧正常），非产品缺陷；桌面 grid 不受影响。

- **改件列表封面不显示修**：PB fields 投影只回请求列+id，丢 collectionId/collectionName 致 getURL 派生不出直链、封面全落渐变；CARD_FIELDS 补系统列（详情全行故此前正常）。
- **作者展示名空串回落 handle**：11-17 起昵称选填，留空账户 name="" 被显示成「设计师」/空名；modparts 富化、posts overlayAuthors、发帖/评论写入口统一 `name || handle`；注册表单形态不动。影响面含新用户名下的帖子/评论（读时覆盖联动历史行）。
- **改件上传首图取景**：mod_parts 加 coverFocus json 列（迁移 1796300000，[x%,y%] 同 posts cover.focus）；抽 CoverFocusPicker 共享组件（双比例预览+水平/垂直滑杆），改件投稿/续编页接入、帖子页换用同组件；列表卡 Cover 消费 objectPosition。
- **验证**：tsc 0 / 单测 307/307（+6 取景容错）/ build 0；本地 CDP 9/9 × 双窗口（空昵称显示 suzaku / 恢复显示朱雀流）；帖详情空快照→handle 端到端实锤；取景读回 [0,100]、键盘动滑杆预览联动、选图才给取景器；双端截图亲验（封面裁剪底部=focus 消费视觉实锤）。
- **探针口径纠偏记实（均非产品缺陷）**：curl 中文 argv GBK 损坏（§八.24 复踩，改 UTF-8 文件体）；/build 改件卡水合后客户端拉取（curl HTML 断言必空）；详情 URL 走 legacyId；getURL 路径段=collectionId；headless 截图"伪影"实为测试图内容（hit-test 三件套判真，LESSONS §二新条）。

## 已发版（2026-11-23 · feat）—— 按压反馈重设计（d93897b）

> 闸门：tsc 0 / 单测 301/301 / build exit 0；本地 headless Edge CDP 13/13 + 截图亲验。部署 v3 外运三查全 ✓（pocketbase/worker ✗→force-recreate 自愈常态）、HEAD 对齐 d93897b、启动段无 ERR；生产探针 14/14（视口 5 图零破图、按压计算值+截图亲验、reduced-motion、滑动取消、console 清洁）；guest list 200 / PB health 200。
- 按钮按下时轻微收缩、色调变深；论坛帖子行、发现流笔记和模型卡片从中心扩散半透明灰色，松手淡出。系统开启减少动态效果时保留明暗反馈。
- **探针口径两纠（均非缺陷）**：① reduced-motion 下过渡读数 `1e-05s` 而非 `0s` = globals.css 全局 `.01ms !important` 钳位，行为即瞬时无动画；② 生产「破图」FAIL = 3Mbps 出口大图 800ms 未下完 + 折叠下 lazy（直链 curl 200/557KB 实证），改滚入视口后相交 img 25s 轮询断言。

## 已发版（2026-11-23 · fix）—— 审查六修 + drill 判据校正（25f5de9 / c8c6077 / 59ea8cc）

> 静态审查六发现（点名三 P1 + drill P1 + 两 P2）逐条核实为真并修。部署三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、启动段无 ERR；回归电池 65/65；生产取证 8/8 四截图亲眼看；drill 服务器实跑 integrity=ok、清单 27 条 0 缺、storageFrom=oss-backup、REAL_EXIT=0、零残留。脏树属并行会话在途文件 → 干净 worktree 外运（§八.51）。
- **P1 私信补拉跳段**：旧逻辑页码+游标同时推进（250 积压第二轮取第 2 页直读 201–250）。改纯函数 `drainBackfill`：恒取第 1 页、filter 游标之后、局部游标按行连续推进，与实时事件推进的共享游标分离、收尾取较新者。回归 4 例：250 积压三批取齐顺序连续、补拉期间注入新消息不漏不重、无游标不补拉、单批即停。
- **P1 跨设备旧表单覆盖**：旧逻辑提交时重读 existing.updated 当基线=把别设备新修改当自己基线。改**打开编辑器时捕获基线**（baseUpdated 读取端派生不入库；三类型+五读取映射+三保存 threading）。隔离验收：设备 B 保存后 A 旧表单 400、重开新基线 200、旧内容未落库；收藏集同款。**残留边界**：钩子校验与 save 间毫秒级并发窗非原子（真原子需 SQL 级条件更新），登记不声称。
- **P1 店主恢复运营停用**：PB 规则层做不到字段级限制 → shopsguard 钩子：非超管非管理员 status/ownerId 不可改（400 中文文案）、店铺资料可自维、创建强制 active。验收：店主恢复停用 400／改资料 200／转移归属 400／管理员恢复 200／创建带 disabled 被盖回。
- **P1 drill 证明不了异地备份**：storage 改从 **OSS 备份桶 rclone 恢复**（backup 容器持配置；失败即演练失败、不回落生产卷）；对账升级为**恢复库 DB 五表全量文件引用清单**逐条查恢复 storage 存在性（多图数组/单值两态）+ sqlite integrity_check + 直链抽查；失败非零退出（实跑 REAL_EXIT=1 实测；管道 `$?` 取 tail 退出码的量具伪影已纠）。
- **drill 判据校正（c8c6077，生产实跑实锤）**：计数对照「备份 vs 当前生产」在备份后有合法增删时必不等（并行会话清测试号致 mod_parts 4→1）→ 降为**信息性 delta + NOTE**；过闸判据=可恢复性（integrity+清单+直链+快照写）。
- **P2 同状态覆盖举报结论**：prev=resolved 再提 resolved 且 resultNote 变化 → 落 `action=amend` 审计痕（修改人+前后结论）；跨状态仍 400。验收：amend 痕前后结论真、同结论不落痕。
- **P2 认领自报审批态**：非超管创建强制 pending+清空 handleNote；批准前核对组织当前归属（已被他人认领 → 400 不续链，throw 不再被 catch 吞）。
- **OpsPanel 渲染 drill 新字段**（integrity/清单/storageFrom）+ 计数差预期解释（59ea8cc）；METRICS 台账同步刷新（全局转化口径 100% 1/1，系生产测试号清理后实数）。
- **验收**：301 单测 / tsc 0 / 隔离验收腿 17/17 / build exit 0；回归 65/65；生产取证 8/8。
- **环境记实**：本链前本地 Docker Desktop daemon 停（v3 外运前置），启动并等就绪（本地可逆服务启动）；本地 8090 演示 PB 已停，build 静态生成走 mock 回落 exit 0，生产不受影响。

## 已发版（2026-11-23 · feat/fix）—— ROADMAP 批 3/4：B4 统计汇总 + B5 一致性 + B6 治理审计 + B7 观测恢复（7062670，脚本修 84340e1…5cb27ef）

> 部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、启动段判读无 ERR；迁移功能探针（clientToken filter 200、report_audit/ops_snapshots 表在、私密集游客不可读）；observe.sh 与 recovery-drill.sh 服务器实跑（凭据只 source 在服务器 shell，回显与落库只有计数）。
- **B4**：`/api/lemo/mod-stats` 服务端按作者/作品/日期区间汇总（UTC 自然日、累计日人次、earliestDay 统计起始日、本人恒只读自己/管理员代读）；看板区间 chips（7/30/全历史）+ 口径标注 + 「同期投稿转化」与全历史「上传→发布」口径分开 + 读取失败重试态。
- **B5**：`messages/send` 客户端 clientToken + 服务端去重（双击/超时重发只一条）+ 拉黑双向镜像；重连按 (created,id) 游标稳定序补拉（online+45s 对账）；ChatPane 失败重试复用同 token；互动 pending 账每次 boot 写穿 + boot 对账以账号真值为准（跨设备取消后各入口一致）；**collection_sets 规则修两真缺陷（旧 updateRule=任意登录用户可改他人集、私密集公开可读）**；cabinetrev 版本基线钩子（陈旧基线 400「别的设备保存过」）。
- **B6**：report_audit 内部证据分离表（仅管理员）+ filed/resolved 双痕（处置人/时间/前后状态）+ 双管理员同处一条冲突闸 400 + 举报者只见 resultNote 结论；shops 失效停用（作品详情仍可访问）；org_claims 人工认领（同组织同人 pending 去重→批准 claimedBy 落位）；后台店铺外链/组织认领页签。
- **B7**：ops_snapshots + observe.sh 四类观测（队列最老等待/各步结果/三容器资源/源站按域流量/备份最新/CDN 证书与回源）+ recovery-drill.sh 隔离恢复（DB 备份 + storage 只读拷贝 → 一次性容器 → 计数对照 + 文件引用可达）+ 后台运维观测页签。
- **页面收口**：login returnTo 回原站内任务（只收本站相对路径防开放重定向）、编辑资料部分成功语义（文字已保存/头像失败分开告知）、我的帖子管理行+更多菜单（动作失败保留原显示）、404 返回来源+首页双出口。
- **验收**：286 单测 / tsc / build；隔离 API 对账 25/25；UI 腿 12/12 四截图亲眼看；跨设备对账腿 4/4；发版后回归电池 65/65；生产取证 10/10 四截图亲眼看（运维观测真痕+演练刚刚+看板诚实零+双端列表）。
- **验证期修五真缺陷**：ReportsPanel 筛选竞态（晚到空响应盖掉行列表，seq 闸）、pending 账挂一次性迁移 loop（MIGRATION_KEY 置位后离线登记永远留本地）、PB 0.40 after-create 钩子 e.auth 恒 null、required 文本拒空串（filed 痕 handlerId）、filed 痕在 create request 阶段 id 未分配（移 AfterCreateSuccess）。
- **脚本生产实跑修（同批验证 loop）**：.env 带空格值 sh source 不容忍→sed 只取超管两变量；caddy 访问日志在容器卷→docker exec 取；宿主无 unzip→PB 镜像解包；PB 原生备份只含 DB→storage 只读拷贝补文件引用；photo 多图数组单值 sed 失配 + `photo!=""` 命中空数组行→`photo:length>0` 取首元素；trap 早注册（解包/拷贝阶段失败也清目录）。
- **演练实数**：backup pb_backup_acme_20261122162934.zip、4–5s、计数对照 mod_parts 4/4 / posts 312/312 / users 38/38 / jobs 4/4、fileRefOk=true。**观测实数（容量证据）**：api 域源站 20000 reqs/466MB vs www 17155/80MB（API 与文件流量占主导）；三容器内存 151/48/47MiB（上限 384/512MiB 余量足）；CDN 证书 assets 2027-01 / static 2027-02 / api 2027-01 到期。
- **探针债**：隔离库随目录删；impersonate token 服务器临时文件用后即删；drill 临时目录 trap 清理零残留。

## 已发版（2026-11-23 · feat）—— ROADMAP 批 2：B3 索引搜索公开读 + 找作品看作品页群（41f20b9）

> v3 外运三查全 ✓（worker 自愈常态）；迁移功能探针 titleHistory filter 200（缺列会 400）；回归 65/65 + 生产腿 8/8 + 三截图亲眼看。
- **B3**：listModPartsPage 服务端分页摘要（filter / `-created,id` 稳定排序 / fields 列投影 / 按页富化作者与机体，退役全目录+全 users 表读）；titleHistory 旧名搜索（钩子改名追加留最近 8 条）；getModPartPublic 详情单行取全量；sitemap 翻页破 200 上限；4 条按需索引（status+created / authorId+status / 链接表双向）。
- **页群**：ModelList 客户端分页+加载更多跨页去重+返回保持（筛选态+已加载页+滚动位 sessionStorage）；体验浮层开前按需取全量；详情/作者页单行与服务端按作者筛选；续编机体多选落链接表（fitText 自填文本原样保留）；搭车队列 succeeded 行 stageLabel 收敛「加工完成」。
- **同批流量对照**（worktree 9769584 vs 41f20b9，同源未压缩冷缓存 8s 同口径）：1,454,394 → 346,867 字节（**-76.1%**）；生产压缩冷缓存 303,082（批 0 基线 1,119,183 系批 1 前且压缩状态口径存疑=只作参考）。归因只写已验结构（目录出 RSC、客户端 fields 取数、play-url 按需）；入口 chunk 磁盘字节改后略大，1.1MB 差在 prefetch 等二次加载、chunk 级构成未解剖=不声称。
- **验证期修四真缺陷（返回保持链）**：StrictMode 模拟卸载以初始空态覆盖好快照（loadingRef 同步守卫）、Next 路由归零事件污染滚动记录（点链接那一刻冻结）、rAF 早于 commit 被短页夹住（commit 后补滚）、快照不可信输入未 sanitize。
- **验收**：254 单测 / tsc / build；隔离 PB 20/20；浏览器腿 16/16；生产 8/8；探针零残留。

## 已发版（2026-11-23 · feat/fix）—— ROADMAP 批 1：B1 续编 UI 腿 + B2 加工摘要与运营重试 + 摆位三动作（369ea8f / 23d278f / 9769584）

> 批 1「后端先兼容旧前端再放开新入口」收口段。三次部署（批本体 / latch 修 / 水合修），三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、pb/web/worker 启动日志判读无 ERR。
- **B1 UI 腿**：投稿页 `?draftId=` 续编模式（预填 + rev 回传 + 效果图 keep/remove/add + 不碰 GLB + 补图后 rev 同步防同 tab 假冲突）；/me/parts 续编入口、作品与加工双状态分行、hidden 原因与可用操作（含续编）。
- **B2**：job-status 服务端映射路由（error 原文与对象键不出服务端）+ job-retry 去重闸路由（failed 专用、同 part+inputKey 活跃即拒）+ /admin 第八页签「加工队列」（重试按钮仅 failed 行）；契约测试 11 条。
- **摆位页**：保存摆位 / 恢复摆位（回最后一次成功保存）/ 复位视角（只回相机）三动作区分 + 未保存离开守卫（站内 confirm + beforeunload）+ 保存防重复。
- **两个真缺陷（生产闸门抓出、对照实锤定位）**：① phase latch——首跑 getOne 404 锁死 forbidden、二跑成功不复位；② **AsyncAuthStore 水合异步**——首挂载 effect 里 authStore.token 尚空 → getOne/play-url 走游客 404（SDK getOne 404 / 同 URL 手动 Bearer 200 / performance responseStatus 抓包三重证）；修 = `persistedToken()` 直读落盘（persistedUserId 同款教义）+ 摆位读写显式 Bearer fetch + play-url/job-status 兜底。
- **验收闸门 65/65（截图亲眼看）**：四变更面（续编模式 / 双状态行 / 摆位编辑器 / 加工队列）+ 匿名双端；真实注册闭环、提权五连、B1 rev 三态/下架块/续编 UI/效果图三态、摆位真上传腿（最小合法 GLB + ticket + PostObject）三动作 + 守卫取消腿、/admin 重试入队；m1 生产腿 ALL GREEN；预闸 tsc 0 / 235 测试 / build 0。
- **批 0 桌面基线（发版前窗口采）**：六页 TTFB 32–161ms、请求字节、console 0、八截图；真机腿标待测归王睿。
- **探针债**：测试号/草稿/任务行/OSS 对象自建自删全 204（含按 probe.glb 特征清孤儿任务）；impersonate token 只进脚本变量、服务器临时文件用后即删。
- **残留润色（搭批 2）**：加工队列 succeeded 行 stageLabel 显「校验中」，应按 status 收敛「加工完成」；摆位真机取景腿归真机验收。

## 已发版（2026-11-23 · feat/fix）—— B1 续编契约 + D1 管理员写通道（6a30ba8 / bb234cd）

> ROADMAP 批 1「后端先兼容旧前端」段。部署两次：6a30ba8 与 bb234cd 各一次 v3 外运，三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、pb `Server started`+✓14 集合+✓设置注入、web Ready、worker ev:start；rev 迁移以功能探针实锤（游客读 mod_parts 带 rev 列；PB 0.40 启动日志不逐条打迁移）。
- **B1 续编契约**：迁移 1795800000 加 rev；hook 条件更新（stale rev 400 中文文案、钩子自增、不带 rev 的旧前端 PATCH 自然通过）+ hidden 禁作者再上架（余字段仍可编辑）；api 三件套 getMyModPart / updateModPartFields / updateModPartPhotos（复用 applyPhotoEdit 的 keep/remove/add 三路径）。隔离临时 PB 探针 12/12 + 生产腿 rev 三态/下架块全绿。
- **D1 管理员写通道**：hidden 字段在 API 层剥离非超管写入（判别实锤：超管写生效、admin 写 official 生效而同请求 isAdmin 被丢、规则层仍真）→ `POST /api/lemo/set-user-flag`（e.auth 实时判 admin + app.save 直写、白名单五键、他集合身份 401）；admin.ts 指认/封禁改走通道；契约测试 9 条。生产腿指认回读/撤权 403/封禁解封全绿。
- **bb234cd 更正记实**：该笔 commit message 声称「JSVM 日期列写空」系误诊——当时 46/47 的唯一 FAIL 是闸门回读 sed 不认带引号字符串的假阳性。对照实验（隔离 PB 跑 6a30ba8 旧钩子 vs 新钩子同探针）证旧钩子空格形日期落库正确（PB save 自动归一 .000Z），旧版唯一缺口=非法日期不拒。bb234cd 实际收益=非法日期 400 + 显式归一（防御性加固）。已推历史不改，于此更正；回读改 grep -o + cut 并以已知值自证后才重跑。
- **验收闸门 48/48（截图亲眼看）**：真实注册闭环 A/B（Turnstile headless 拒 render、headed 解题）、提权①②④⑤、B1 生产腿、D1 封禁/解封、匿名首页/登录/详情双端+投稿页 console 0、无演示按钮/明文凭据；m1 生产腿容器网络内 ALL GREEN；预闸 tsc 0 / 224 测试 / build 0。
- **探针债**：测试号/草稿/**任务行**自建自删全 204（任务行比草稿活得久是分母真相源设计，探针必须自清；上一轮遗留 failed 孤儿任务 q09xw4ylf2zuz5e 已手工清 204）。

## 已发版（2026-11-22 · 五批连发）—— 触摸反馈/投稿流程/模型预览 + 直传 MIME + 安全加固 + 分步发版工具 + 导航文档（07d57db…a21472e）

> 部署时序：并行会话 ~15:30 已部署一次（按 commit 分段镜像 tag `lemo-web:a21472e`/`lemo-pb-release:3a0a68b` 与容器 Up 时长实证）；本会话 22:25 deploy v3 外运 recreate 复核（docs 批不进镜像、上下文与 a21472e 同），三查 pb✓ web✓ worker✗→force-recreate✓（§八.42 自愈常态），远端 HEAD=92bbd85，pb `Server started`+✓14 集合+✓设置注入、web `Ready in 488ms`、worker 新容器 ev:start 队列空闲。
- **投稿、封面构图与改件预览（a21472e）**：模型投稿展示文件格式、大小、效果图缩略图和实际上传阶段；失败保留表单，可从已完成的步骤继续，草稿已保存时可单独补图或直接进入摆位。发帖和编辑支持同时预览手机与桌面封面裁切、调整构图焦点；沿用现有封面 JSON，旧作品默认居中。改件详情与体验浮层加载时展示实装图，按设备提示操作，旋转、平移或缩放后可回到作者的初始摆位视角。
- **点击与触摸反馈（a21472e）**：常用按钮和筛选标签按下时加深并显示内阴影，发现流与预拼装的卡片封面随按压变暗，底部导航图标按下时轻微收缩。松手恢复，开启「减少动态效果」后导航仅以明暗反馈。普通链接恢复系统触摸高亮。
- **修复改件直传 403（065dd5f）**：浏览器按票据设置上传文件分段的 MIME，同时保留本地文件名与原始字节。增加 GLB 无类型、STL 被识别为通用二进制的回归测试。
- **安全与可靠性（3a0a68b）**：为模型上传增加原子预留、OSS PostObject 大小限制、过期未绑定对象回收。签名与回写校验对象归属，历史产物键按成功任务核对。注册验证移入 PocketBase 创建请求链，worker 切换独立加工身份。清理自作品删除或换源起保留 30 天，查询失败和删除失败均保留重试。STL 和 GLB 共用实际体积检查。个人展柜全量分页，远端非 404 查询错误向上抛出。部署核对镜像与远端提交；PocketBase 安装包锁定摘要；Next.js 与 PostCSS 升级。真实临时库验收命令为 `node scripts/verify-storage-guards.mjs`；生产构建后加 `--web` 可联验 Next.js 签票与播放，使用隔离配置，不访问 OSS。
- **发布工具（b6e8844）**：修正断点串用、完成后空跑、远端状态未知仍部署、推送前分支校验、写探针请求正文及报告证据。增加隔离子进程回归测试，覆盖 Git、SSH、HTTP 和中断续跑。
- **文档（07d57db）**：更新 README 的产品定位、运行架构和本地开发入口；AGENTS 保持规则索引，工作守则补充认证历史口径，LESSONS 增加任务导航。[交接指南](docs/HANDOFF.md)记录工作区基线、验证证据和下一步的填写方式。
- **验收闸门（本会话发版后实测 37/38，六截图亲眼看）**：health 200、超管外部登录 200（凭据留服务器 shell 只回显码）、Turnstile 空 token 400/假 token 403、游客 mod_parts 与 sensitive_words 200 空集、upload_reservations 游客 200 空集（owner 分支）、processing_workers 403；**真实注册闭环 A/B**（Turnstile 对 headless 静默拒 render、respLen 恒 0，headed 才解题——闸门脚本已记 GATE_HEADED 开关）+ 提权①自挂 official 回滚/②注册注入三特权全 false/④删他人帖 404/⑤授撤链与撤权后旧 token 降级（②⑤回读走超管读 hidden 字段）；匿名首页/登录/改件详情双端 + 投稿页 console 0 error、无演示按钮/明文凭据、游客 localStorage 空；测试号自建自删 204 零残留。
- **挂账 D1（既有缺陷，11-17 hidden 迁移引入，非本批代码）**：PB hidden 字段在 API 层剥离非超管写入 → `/admin` 指认其他管理员与封禁静默无效（200 不落库）。判别实锤：超管写 isAdmin 生效、admin 写 official 生效而同请求 isAdmin 被丢弃。王睿拍板修法=钩子 `POST /api/lemo/set-user-flag` 管理员写通道（e.auth 实时判 admin + app.save 直写绕剥离，白名单五键）；已写 + 契约测试 9 条、全量 224/224，**搭 B1 批发版**，上线后闸门补指认/封禁回读腿。
- **探针债**：本会话测试号全清（204）；users 表 06:51Z 的 `text` 号疑并行会话探针遗留，非本会话造、未碰。

## 已发版（2026-11-20 · fix）—— 帖内外点赞数一致性：乐观双重计数消除 + 本机副本计数回刷（98377ee）

> 王睿报障「点赞数在贴内外看起来不一致」（详情 ❤2 / 首页同帖 ❤1）；生产只读探针实锤互动表真值 1、服务端 posts.likes=1 始终正确，错在前端展示层两缺陷叠加；「把这两处都修掉」授权。
- **缺陷① 乐观 +1 双重计数**：服务端 likes 已含本机赞（interactions.pb.js 原子 ±1），NoteCard/PostActions 却按 localStorage liked 无条件再 +1 → 刷新后恒多 1。修：展示改「权威基线 + 未确认乐观增量」（api/interactions.ts 会话内存 likeBase/likeDelta）——toggle 记增量，写穿成功（syncInteraction 改返回布尔）后回拉该帖 likes 落地、清零增量、广播 lemo:interactions；连点用序号 + 按帖串行链防 create/delete 网络乱序。事件名沉底 config.ts 防 api↔lib 循环 import。
- **缺陷② 本机副本快照覆盖服务端计数**：发布副本 likes=0 快照被首页合并去重保留靠前者，服务端真值丢弃。修：reconcileLocalPosts 顺带取 likes/views/repliesCount 回写副本（只改计数不动内容）；**写回时重读当前存储按 id 合并**，防对账网络窗口吞掉期间新发帖/编辑（自查抓出的竞态）。
- **验证（本地 8091 空库补 demo 夹具 + 3100 baked + CDP 截图亲眼看）**：tsc 0、195/195、build 0；详情赞 0→1 刷新仍 1（修前 2）、取消归零刷新仍 0、快速连点后 UI=服务端=互动行三处全 0；本机副本 likes 0→对账回刷 1、卡片=详情=喜欢列表三处同值 1 红；SPA 导航帖内外即时一致；两张截图亲眼看（首页双卡 ❤1 红 / 详情 B ❤1 红）。
- **残留口径（设计内/既有，未扩scope）**：首页 ISR 60s 整页刷新撞窗短暂旧值（A 案已拍板取舍，SPA 内基线 map 已桥接）；跨设备赞回灌无同 tab 广播 → 心形颜色滞后一拍（计数不受影响，既有 gap，一行可修待点头）。
- **生产闸门（11-20 发版后实测，截图亲眼看）**：脏树（别会话三在途文件）走干净 worktree 外运，三查全 ✓（pb/worker ✗→force-recreate 自愈常态）、HEAD=98377ee、health/首页/详情三 200、超管外部登录 200（凭据留服务器 shell 只回显码）；已审骨架填本批断言 CDP 闸门 **15/15**（匿名面 console 0/无自动登录/无明文凭据；详情首读=1 刷新仍=1，修前线上=2；副本 0→回刷 1；卡片=详情；取消赞归零）；**探针自建自删零残留**（互动 204/账号 204/帖 likes 归 0）；两生产截图亲眼看（首页顶卡 ❤1=详情 ❤1 红、原报障帖卡片 ❤1 真值）。SMTP 闭环本批未重跑（注册/认证面零改动，11-17 闭环仍有效）。in-app 面板视口 0×0 时截图走已审骨架 copy-fill 正路（%TEMP% 副本填断言+Page.captureScreenshot）。
- **探针债**：本地 8091 探针帖 probe-like-a/b 当日已清（204×2 零残留）、生产探针当日自清理；8091 补建的 demo@lemo.local 标准夹具留栈（local-up.ps1 配套）；库内 12 条早前清栈遗留孤儿帖（users 空、非本会话造）未碰，待清栈口令一起确认。

## 已发版（2026-11-20 · feat）—— 社区种子内容：24 标识演示账号 + 300 种子帖 + 真实帖优先排序 + #418 修复（092e9ee/559a60f）

> 王睿令「帮我造几十个用户与几百个帖子丰富社区」；形态裁定=标识 cast + 真实导入（不做仿真实社区的假活性）；改件开源许可证裁定=仅 CC0/CC-BY/CC-BY-SA；**11-19 点头生产导入、S2 搁置**。
- **scripts/seed-community.mjs（新增，本批提交）**：BASE 走 argv（默认本地 8091）；24 个 cast（handle `castseed01..24`、昵称「演示·X」、bio 明示「平台演示账号…非真实用户」）；300 帖六池（制作交流/涂装/模型讨论/求助问答/堆积收藏/发现展柜），标题=套件×工艺交错防模板连排；**likes/views/回复全 0，不造假活性**；发现帖 featured=true 进 plaza；legacyId `seedcast-NNN` 幂等去重可重跑；**时间策略（11-19 王睿令：真实帖先显示、种子做基底）=探本环境最老真实帖 T0，种子=T0-1h..3d 伪散列，重跑对存量帖 PATCH 收敛（本地/生产各 300 已收敛）**；**凭据键按环境隔离**（`handle@host`，本地/生产同 handle 不同口令互不覆盖，旧扁平键自动迁移）。
- **排序语义改（代码侧，本批发版生效）**：广场真分页/广场回落/论坛回落/论坛「最新发布」四处 sort 由 `-created` 改 `-time`（posts.ts）。根因实测：`created` 是 autodate 系统字段，**create/PATCH 外部值均被静默忽略**（探针双证），数据侧无法背锅排序；真实帖优先只能靠 time 承载。真实帖 time≈created，存量内容顺序实质不变；hot 序走回复数种子 0 天然真实优先；主页/相关帖两处 -created 非社区 feed 排序不动。
- **凭据卫生**：cast 每号随机口令存 `backend/.seed-cast-creds.json`（gitignore；48 键=24 本地+24 生产，只验键名+长度 24 不读值）；本地超管存 `backend/.seed-local-superuser.json`（gitignore）；**生产导入不需要超管口令**（cast 走公开注册+密码登录，posts createRule 仅要求登录、featured 无管理员守卫、pb_hooks 无服务端 Turnstile）。
- **本地验证（8091 + 3100 baked + CDP 截图亲眼看）**：发现 1280 四列 grid / 390 双列瀑布流首屏即新种子帖（40 条全见）、论坛 1280 列表时间 18 分钟前→2 小时交错、演示·标识与 0 赞 0 回复 0 浏览全在；详情页/cast 主页早前已验（excerpt 全文渲染、楼主徽标）。
- **生产导入（11-19 王睿点头后执行）**：cast 24 + posts 300 全建；匿名探针 300 帖/40 featured/24 账号、样帖 likes/views/comments=0；**四张生产截图亲眼看**（发现 1280 首屏全种子帖+既有防骗公告、论坛 1280 既有置顶帖+种子帖 2/11/20/39 分钟交错、详情 seedcast-000 全文+楼主徽标+诚实空回复态、发现 390 公告下种子卡）。回退路径在册：cast 自删帖（deleteRule=any auth）+自删号（deleteRule=self），不需超管。
- **新发现既有缺陷已修（代码侧，本批发版生效）**：相对时间 hydration mismatch（React #418）——ISR HTML 与 hydration 各算一次 timeAgo 跨分钟边界文本差 +1，差分探针当场抓获；种子分钟粒度戳抬高命中率。**四处 suppressHydrationWarning**（PostItem:42 / ThreadSection:228,251 / CollectionSetCard:26，第四处代码审计同机制）；**陷阱法对照验过：修前 6 加载 1 次 → 修后同陷阱 12 加载 0 次**；详见 TODO §7。
- **S2 开源改件 sourcing 搁置（11-19 王睿裁定）**：三轮路线失败（Printables/Thingiverse/Cults 抓取被挡、GitHub 噪声）零可验干净许可证文件；改件索引方向不受影响（用户自助上传通道已在）。
- **验证**：重跑幂等（重置 300→重建 300→收敛 300×2 环境）、tsc 0、195/195、本地截图亲眼看（发现首屏两行真实帖含真实赞数+广告位、第三行起种子基底；论坛真实帖在先）、生产论坛截图亲眼看（置顶+真实用户帖在先、种子沉底）；栈收尾 Edge 按 PID 杀+临时脚本删；created 探针孤儿行超管自删 204 零残留。
- **生产闸门（11-20 发版后实测，截图亲眼看）**：worktree 外运三查全 ✓（pb/web force-recreate 自愈常态）、HEAD=559a60f、api/health 与首页双 200；**8 次加载 #418=0**；发现 1280 首屏两行真实帖（真实赞数）、第三行起种子基底；论坛 1280 置顶+真实帖在先；发现 390 首行真实帖+底导正常。

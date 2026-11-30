# 乐模 LEMO · 成果日志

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

## 已发版（2026-11-17 · feat）—— 推广期注册形态：停邮箱验证 / 邮箱选填 / 用户名+密码注册 / 找回提示（248219c）

> 王睿令：推广期暂停邮箱验证、保留人机验证、用户选填邮箱、用户名加密码即可注册、提示填写邮箱可进行账号找回。
- **迁移 1795600000（可逆）**：authRule 去 verified 子句、**保留封禁子句**；email required=false；passwordAuth.identityFields=["email","handle"]——**handle 偏唯一索引被 PB 接受（8091 实测，文档口径仅说单列 UNIQUE）**。down 完整还原验证门槛（推广期结束可回滚）。
- **探针矩阵（8091）**：无邮箱建号 200 / handle 登录 200 / 带邮箱建号 200 / email 登录 200 / request-password-reset 204 / 双探针自删 204 零残留。
- **前端**：loginFormSchema identity 双通道（email 或 handle 正则）；registerFormSchema email 选填（空串放行、非空必须有效）；register() 建号后**自动登录**（废 verificationSent / requestVerification / resendVerification / SentView 第三视图）；登录 label「邮箱 / 用户名」；注册视图用户名前置、邮箱（选填）placeholder「填写邮箱可进行账号找回」、昵称 placeholder 统一「用户名」；403 文案改封禁单因；**Turnstile 不动**（仍只挂注册视图，服务端判定权不变）。
- **测试 194→195**：登录双通道例改写 + 邮箱选填新例。
- **UI E2E（本地 3100 baked 8091 + CDP）**：无邮箱填表注册 → 直跳 /me 登录态 → 自删 204 → 删后 handle 登录 400；四张截图亲眼看（登录视图 1280 / 注册视图 1280+390 / 注册后 /me）；站点 console 零报错（仅 profile 扩展噪声）。
- **诚实边界**：生产发版前仍是旧门槛；发版后存量未验证账号立即可登录（authRule 放开，预期内）；无邮箱账号无法密码找回（产品取舍，表单已提示）。
- **验证**：tsc 0、195/195、迁移探针矩阵、UI E2E 全绿。**生产（11-17 发版后实测）**：三查全 ✓（worker force-recreate 自愈常态）、HEAD=248219c；无邮箱建号 200（迁移已应用）/ handle 登录 200 / self-flags verified=false 可登录 / 自删 204 / 匿名 404 零残留；注册/登录新形态双端三截图亲眼看（390 Turnstile 控件真实渲染）、站点 console 零报错。

## 已发版（2026-11-17 · chore/security）—— 仓库卫生收口批：截图脱跟踪 + 超管默认字面量改空 + name-400 查证结论（248219c）

> 王睿 11-17 拍板：截图 git rm --cached 脱跟踪、字面名 PNG 挪 .shots/；「旧账都做了」授权清剩余旧账。
- **截图脱跟踪**：`git rm -r --cached .shots` 实脱 **47 张**（TODO 记 44 为旧数；文件留磁盘）；.gitignore 规则本就修对（`.shots/*.png`）。字面名 `.shots$name.png` 全仓 find 核实**已不存在**（早前会话已清），决策记「核实已无」。
- **超管默认字面量改空 + 缺失报错**：setup.mjs / backend/Dockerfile / .env.example / docker-compose.yml×2 五处弱默认改空值；setup 缺失即报错 exit 1（**实测 NODE_EXIT=1**，首版测量误取 head 退出码已纠）；worker e2e-local/e2e-oss 改读 SUPERUSER_PASSWORD env 缺失报错；LESSONS 历史条目字面量占位化。**生产零影响**：.env 覆盖在位（只验键名+长度 20，值不读）；带 env 成功路径生产 entrypoint 已实证（本会话部署日志 upsert+登录 ✓）。**本地影响**：重seed/e2e 需自 export SUPERUSER_PASSWORD（轮换前=旧默认，视同已泄露待轮换）；local-up.ps1 不走 setup 零影响。compose config 校验 exit 0。
- **name-400 查证结论：无通用缺陷**。8090/8091 两库中性值+probe/测试用户/admin 全 200；guard 代码 400 分支仅「改值命中敏感词」触发（设计内）；原 400 body 未留无法归因 → 挂账翻「查证无缺陷」，复发先抓 body。
- **注册闭环/邮件实发两闸门翻绿（11-17 晚实测）**：首探被 email 唯一约束挡（a55881838@163.com 已是生产存量账号）；未验证号无法登录→无法自删→占位邮箱方案否掉；王睿给新收件箱 a55581838@163.com 后全闭环：create 200 → request-verification 204（SMTP 接收）→ 验证前登录 403（门槛在拦）→ **他收件箱实收并点链接** → 登录 200 → self-flags verified=true/isAdmin=false → 自删 204 → 匿名读 404，**零残留**；探针凭据临时文件已删。
- **待王睿**：生产超管轮换（公开默认视同已泄露）、SALT 自写、管理员腿 snippet、新收件邮箱。DEPLOY.md 内字面量属别会话在途文件，不碰、转告。
- **验证**：node --check×3、compose config 0、setup 缺失报错 exit 1、tsc 0、194/194。

## 已发版（2026-11-17 · fix/chore）—— C/D 组：messages 读路径门控顺序 + deploy 闸文案 worktree 化 + 承重假设查证（bf114a6）

> 王睿令「继续推进 C/D 组」。纯代码+查证批，无 schema 变更。
- **messages.ts 七处读路径换位**（getConversations/getMessages/getUnreadCount/subscribeMessages/subscribeInbox/getMyBlocks/getMyBlockOn）：先 `await remoteBoot()` 再 `sessionUserId()`，与写路径同款（TODO §5 收口挪出）。**验收实测**（本地 3100 新构建 + CDP network 断言）：登录腿 private_messages list 两请求均带 filter、状态 200/204；匿名腿 **0 请求** + LoginPrompt 诚实空态（截图亲眼看）。测量两坑记实：① 同 URL navigate 不重载文档（匿名腿必须强制新文档）；② 本地 `lemo.auth.choice` 未设时 ensureSession 自动登演示（匿名腿须置 `out`；该自动登录仅本地后端开放、生产门控关，非缺陷）。
- **deploy.mjs 两处外运闸文案**：去掉 --server-build 推荐（2C2G 已废 §八.50③），改干净 worktree 外运指引（§八.51）；node --check 过。
- **C 组承重假设查证**（纯查证不写码）：PLAN §7 两行翻篇——无「改件索引+预览/拼装」垂直竞品（相邻=通用 STL 库/淘宝付费 STL/gunplacorps 收藏库/万代补件）；搜索下载需求真实且付费但精确查询形态仍假设。证据链接见本批汇报。
- **C 组生产三闸门**：realtime 广播只读腿已立（SSE `PB_CONNECT` 实测）；**注册闭环/邮件实发两闸门待王睿点头**（副作用=生产建探针账号+发一封验证邮件，验完删）。
- **M2 过闸指标**（体验完成率/首屏 P95）继续等生产真实数据，本轮不动。
- **验证**：tsc 0、194/194；messages 验收断言如上；deploy 语法过。**生产（11-17 发版后实测）**：三查全 ✓（pb/worker 旧镜像假象 force-recreate 自愈常态）、PB 新容器引导全 ✓ 无 ERR、HEAD=bf114a6；HTML 22 引用落 static 域、新 webpack chunk CDN 200→二次 HIT；匿名 /messages 双端 LoginPrompt 诚实空态 + 首页回归截图三张亲眼看、站点 console 零报错。

## 已发版（2026-11-17 · feat/security）—— 旧账清欠第一批：B 案 static CDN 接线 + build_sessions 私有化 + users 特权字段 hidden（f6a4359）

> 王睿令「性能选a,另外几个也依次做了」→ A/B/C/D 四组依次清欠，本批=A 组代码侧 + B 组首项。
- **B 案接线（_next/static 上 CDN）**：next.config `assetPrefix` 读**新键** `NEXT_PUBLIC_ASSET_PREFIX`（不复用 NEXT_PUBLIC_ASSETS_BASE——那是模型 GLB 基址且服务器已有值，复用会误启用）；deploy.mjs 转发该键 + Dockerfile ARG/ENV。**落点改 static.lemo67.com 新域**（assets 域回源 OSS、无按路径回源能力，11-17 控制台判定）；同日控制台闭环：源站 lemo67.com:443 + 回源协议 HTTPS + 回源 HOST/SNI 均 lemo67.com（**SNI 默认跟加速域名=502 根因**，LESSONS §9.7），DNS 通配收显式 static。实测 200+二次 HIT、CDN↔源站 sha256 一致、CSS 覆盖；源站 immutable 365d CDN 默认跟随→缓存规则可省。服务器 .env 11-17 设值，本批发版生效。
- **build_sessions 私有化（TODO §3）**：迁移 1795400000 幂等收紧 list/view 到 `ownerId = @request.auth.id`（照 notifications 先例，down 还原）。探针：有存量行时匿名 list=0 items、本人未过滤=过滤=1（他人行不泄）；前端读路径本就带 ownerId 过滤零破坏。诚实边界：本地第二账号断言未跑（种子超管口令未知），匿名+本人+行归属三件已实锤。
- **users 特权字段 hidden + 只读通道（TODO §2）**：迁移 1795500000 四字段 hidden=true（PB 0.40 无 hiddenRule，types.d.ts 实测）；新钩子 userflags.pb.js 两路由 self-flags（本人）/user-flags?ids=（管理员≤50）；消费方改线 getCurrentUser overlay / checkAdmin / listUsersPaged 批量 overlay / subscribeSelfBan 改「realtime 事件触发 + self-flags 取真值」。探针实锤：匿名 self-flags 401、本人 200 真值、非管理员 user-flags 403、匿名 REST 零漏、**realtime CREATE 事件 payload 零 isAdmin（hidden 对 realtime 同样生效）**。写路径不受伤：bio PATCH 200；封禁写只送 isBanned/bannedUntil 同形态安全。**诚实缺口**：管理员腿+提权六连本地无管理员身份可跑（guard 无超管豁免、种子管理员口令未知）→ 待生产用他浏览器控制台snippet（只回布尔不回 token）或开放注册前补；**新发现待查**：users name PATCH 恒 400 而 bio 200（字段级钩子疑似 moderation 抛错，与 hidden 无因果证据），登记 TODO 待查；本地遗留 rt-probe 种子行（deleteRule 非本人可删，404）。
- **控制台侧状态**（他开车）：① B 案 static 新域 11-17 闭环（见上）；② C 案升配 11-16 否（预算不足）；③ LEMO_EVENT_SALT 自生成自写 .env 仍待他（值不过 AI）。
- **验证**：tsc 0、194/194、带/不带前缀双构建干净；8091 重启迁移生效探针如上。**生产（11-17 发版后实测）**：三查全 ✓（worker 旧镜像假象 force-recreate 自愈，§八.42 常态）；HTML 22 处引用落 static 域、0 自域残留；新 chunk CDN 200→二次 HIT 且 CDN↔源站 sha256 一致；匿名 users 响应零特权字段、self-flags 401、build_sessions 匿名 0 行；六张双端截图亲眼看（首页/预拼装/改件详情 ×390/1280）块面系统/3D 预览/底导完整，站点 console 零报错（仅 profile 扩展噪声）。

## 已发版（2026-11-16 · fix）—— 移动端发现流卡片统一尺寸（废 ID 哈希错落比例）

> 王睿附手机截图报「移动端首页发现里每个帖子大小不一不整齐」。
- **根因**：NoteCard 旧设计按帖 ID 稳定哈希在 3:4/1:1/4:5/16:9 四比例挑封面「制造错落」，移动端横竖封面混排、卡高随图走；columns 瀑布流又按列序排布，观感散乱。
- **修法**：封面恒 4:5（桌面 ≥960 仍由 feed-desktop.css 覆盖 16:9，B 站语言不动）；标题固定两行盒（min-height:2.9em，桌面归零保持原样）；`.lm-waterfall` columns 改等宽 grid（2 列→768 三列→960 四列→1440 五列），行序即时间序。广告顶插不在流内、消费方全 NoteCard，改法无旁伤。
- **验证**：CDP 三视口——390 两列 8 卡卡高单值 304（全等）、800 三列全等 389、1440 五列 16:9 不变；移动/桌面截图亲验整齐行与角标保留。tsc 0、194/194、build 干净。
- **发版**：2f45af4 干净 worktree 外运（本地构建+传输约 2min、服务器秒级换容器）；三查 PB/worker 初✗→force-recreate 复核✓、web✓、Ready 877ms、worker ev:start；生产 390 视口 6 卡卡高单值 304+4:5 封面截图亲验、1440 五列 16:9 零回归；首页 200 0.45s。

## 已发版（2026-11-16 · feat）—— 桌面顶栏三区对称：搜索绝对居中（参考 B 站）

> 王睿附 B 站首页截图令「参考哔哩哔哩搜索居中,和其他板块摆放,要求整齐对称」。
- **结构**：TopBar 改三区 wrapper（左=返回/标识+主导航文字链；中=HeaderSearch 独立导出挂中栏；右=页面操作+投稿/头像），spacer 退役。桌面 ≥960 `grid: minmax(0,1fr)|minmax(0,380px)|minmax(0,1fr)`（≥1280 中栏 560）——搜索光轴恒等于客户区光轴，左右 1fr 等分对称；移动回落 flex 现状不变。
- **渠道条**：桌面发现/论坛/官方标签回居中（覆盖旧「左对齐」决定），与顶栏搜索同光轴；分类开关仍左端 44 预留位。
- **窄桌面不挤**：960–1279 导航收紧（gap2/padding8/副名「乐模」收起）+ 导航/投稿/头像全 nowrap+flex:none（实测 1000 宽导航折行、960 宽投稿折行两缺陷当场修）；≥1280 恢复呼吸档。
- **验证**：CDP 四视口量——1440 搜索 cx713=客户区中心(1425/2，与全站居中内容同轴)、1000 cx493、960 cx473 且左组 251≈右组 241 对称、导航/投稿单行高 34、无重叠；移动 390 搜索隐藏/标签居中不变。四视口截图亲验。tsc 0、194/194、build 干净。
- **发版**：209be1e 外运（干净 worktree 法，本地构建 1.1min+传输 10s）；生产首页截图亲验搜索 cx713=clientCx713、左右组对称。

## 已发版（2026-11-16 · fix）——  chip 行边缘渐隐条件化（热帖选中色块被吃角）

> 王睿报「切换到热帖时色块显示不全」（放大截图：黑色胶囊右缘渐隐成灰白）。
- **根因**：`.lm-chip-row` 无条件右缘 mask 渐隐（移动端横滚暗示），桌面排序行不溢出也照渐隐 → 末个 chip（热帖）选中色块被吃 14px；行外精华按钮不受影响故对比明显。
- **修法**：ChipRow 量 scrollWidth/scrollLeft（scroll 监听 + ResizeObserver）真溢出才挂 `--fade-left/--fade-right`（双边组合 gradient）；CSS 三态修饰符替代无条件 mask。滚动暗示 affordance 保留且更准（左滚后左缘也渐隐）。
- **验证**：桌面排序行 overflow=0 → maskImage=none，热帖全黑锐边 clip 截图亲验；移动板块行 overflow=150 → fade-right 保留截图亲验。tsc 0、194/194、build 干净。LESSONS §2.43 立条。
- **发版**：209be1e 外运；生产论坛热帖选中态截图亲验全黑无吃角、sortMask=none。

## 已发版（2026-11-16 · fix）—— 论坛 PC 切换板块/排序/精华排版跳变（双根因）

> 王睿报「pc端在论坛切换模块和帖子状态时,会出现页面排版一直变化」。
- **根因①（列宽随内容跳）**：`.lm-home-constrain{max-width:820;margin:0 auto}` 是 `.lm-col`（flex column）的子项——交叉轴 auto margin 取消 stretch，宽度取 fit-content：实测 10 帖 572 / 3 帖 565 / 空态 508 三档跳。补 `width:100%` 后恒定 820 居中。
- **根因②（滚动条进出 15px 跳）**：html `scrollbar-gutter:stable` 计算值生效但 Edge 157 短页仍丢槽（html 定高 805px 非典型滚动容器），长页 clientW 1425 / 短页 1440 → 居中列 x 426→430→459 连跳。改 `html{overflow-y:scroll}` 常驻经典滚动条（移动端覆盖式无副作用）。
- **验证**：CDP 逐状态量（全部/作品/精华/骨架中间态）clientW 恒 1425、forumX 恒 303、forumW 恒 820；桌面全帖与精华空态截图同轴亲验；移动 390 宽论坛无副作用。tsc 0、194/194、build 干净。LESSONS §2.42 立条（判据：量 innerWidth-clientWidth 与居中列 rect，别只看 gutter 计算值）。
- **发版**：209be1e 外运；生产论坛 forumX=303/forumW=820 复量+截图亲验。

## 已发版（2026-11-16 · feat/fix）—— 改件详情块面体系 + 适配自填/设计师身份重点展示

> 王睿两轮令：①「页面没有整齐感、左右没分块、色块混乱」→ 整页统一白面板块面；②「简介给的位置要多、适配机体卡片换简介、适配做小标签、上传可自填适配、分类标签居中、重点展示设计师头像+名称」。
- **块面体系**（media.css `lm-moddetail` 族重写）：英雄面板 + 左效果图/右预览对称媒体块 + 左简介/右授权对称信息面板；块内三段「标题栏(白+发丝线)/灰底舞台(左 contain 图与右透明 canvas 同底 245)/底注(margin-top:auto 钉块底)」；≥960 双栏 minmax(0,1fr)+stretch。CDP 数值实锤：双媒体块 672×465 顶线对齐、双信息面板 672×204 对齐、标题栏/底注逐行对齐。
- **英雄区**：设计师 40px 头像（AvatarLink 唯一实现）+加粗名称+认证徽标置顶；标题跟随；meta 行=授权徽标+分类 chip+适配小标签（新 `.lm-tag`，非交互无热区）。**分类标签不居中根因**：`.lm-chip` 无 display/align-items，挂 Link 时 inline-block 32px 盒文本顶格 → 补 inline-flex 居中（button/a 两形态统一，全站 chip 同受益）。
- **简介升格**：左信息卡由「适配机体」换「简介」（`.lm-moddetail__body--intro` 内边距抬档 + 1.9 行高 + pre-line）；适配退为英雄区小标签（≤6 枚）。
- **fitText 字段 11 站**：迁移 1795300000 幂等加列（text max120）；types/schemas(textOpt)/mock 梯度值/catalog mapper/上传表单自填输入（替代旧机体库 picker，listKitsForPicker 与链接表写环退役）/卡片 meta 与 ModelList 搜索优先 fitText、空回落旧 kitIds 拼名（只读兼容不写回）。
- **作者头像富化**：core 导出 `deriveAvatarCover`（mapUserRow 同款双轨单源重构），catalog 作者富化加 authorAvatar；头像直链恒走 pbPublic 消费面教义。
- **验证**：tsc 0、194/194、build 干净；8091 重启迁移生效，REST 探针 fitText 建/读/删 roundtrip OK（探针草稿已删）；本地 3100 桌面+移动+上传表单（注入演示会话）三截图亲验：头像名称置顶、chip 居中、小标签、简介卡、自填栏均在位。
- **发版**：209be1e 外运（干净 worktree 法绕别会话在途文件外运闸；server-build 回退曾致 2C2G 全机饥饿 36min+用户控制台重启，违反 §八.50③ 已废路径，教训与 worktree 外运法记 LESSONS §八.51）；三查 PB✓ web✓ worker✗→force-recreate✓、web Ready 301ms、worker ev:start；**生产公开读 fitText 键已在**（旧行 ""=迁移落库）、pieceCount=1 仍在；探针全 200（首页 0.46s/详情 0.30s/投稿 0.15s/build 0.85s ISR 冷）；生产详情截图亲验块面 672×465 双块+头像+官方认证+简介卡。

## 已发版（2026-11-16 · fix）—— 改件卡圆角失效（inline 盒不裁切根因）

> 王睿报「改件卡片边缘怎么没有圆角处理像其他一样」。
- **根因**：`.lm-card` 的 radius+overflow 只对块容器生效；型号卡 Link 是直接 flex item 被 blockify 故圆角正常，改件卡 Link 外多包一层 relative div（承体验按钮）→ Link 保持 `display:inline` → overflow/radius 不裁切 → 方角，且 flex:1 无效连带等高失效（LESSONS §2.41）。
- **修法**：ModPartBuildCard 承按钮中间层改 `display:flex;flexDirection:column;flex:1`，Link 回 flex item 被 blockify——圆角+网格等高一次修好；不改全局 CSS。
- **验证**：CDP 实测 display 由 inline→block、卡高 500→533（等高恢复）；角部 scale=3 clip 截图由方变圆；整列表截图改件卡与型号卡同款 12px 圆角+等高。
- **发版**：1bcb677 镜像外运（HEAD 2f0381b）；三查全 ✓、web Ready 687ms；生产 /build 200。

## 已发版（2026-11-16 · feat）—— 改件 PC 展示优化：详情左图右模型 + 卡片 meta 换改件语义

> 王睿令「改件 PC 端展示优化：左侧放图片右侧放模型预览；改件卡片与其他一样，把装备数量等换成改件数量/适配名称/设计师姓名等」。卡片 meta 经确认取四项：设计师姓名/适配名称/改件分件数/效果图数。
- **详情双栏**：新增 `.lm-moddetail__media`（media.css），移动堆叠沿用旧序、≥960 双栏左效果图右 3D 预览（复用主断点 960，minmax(0,1fr) 防撑破）；详情页把 ModPartPhotos+在线预览包进该容器。**二次令（同日）**：左右等高（align-items:stretch）+ 手机横排比例（两媒体盒同 16:9，详情内 .lm-modviewer 覆盖 4:3→16:9）+ 图片全貌（ModPartPhotos 主图 fit=contain 不裁、eager 当帧，与帖子 PostGallery 同语义；gallery/缩略/灯箱三档逻辑本就同帖子）。
- **卡片 meta**：ModPartBuildCard 去品类、改显 设计师/适配/分件数/效果图（分件数仅 >0 显示）。
- **整页精炼（11-16 王睿令「加载前端 skill 按你的想法优化、与网站整体风格相符」）**：取 frontend-design 的层级/留白/意图性精神、落在 LEMO 既有语言内（不引 webfont/深色/新范式）。英雄区前置（标题+授权/品类/作者+简介 lead 段）→ 等高媒体双栏 → 信息双栏（左适配/实例、右授权/去哪买）；授权档做成 lm-panel CTA（下载按钮+诚实注记同框）；新增 .lm-moddetail__lead/__info/__col/__license 全用 token。桌面/移动两端截图亲眼看协调。
- **分件数数据链**（不破坏 worker「只写 upload_jobs」教义）：upload_jobs.pieces（1795100000）+ mod_parts.pieceCount（1795200000）两幂等迁移；process.mjs piecesOf=场景顶层含几何节点数（与 PartInspect 同口径，不用 listMeshes 因 dedup 会合并）；worker succeed 记 pieces（STL=1）+ idle 有界回填存量（backfill=true 仅守护进程，每轮限 1 件）；钩子职责六扩为 succeeded 时同批回写 processedKey+pieceCount（STL 无 outputKey 也写分件数）；types/schemas/catalog 接 pieceCount。
- **验证**：tsc 0、194/194（钩子断言更新+补 pieceCount=234 回写断言、STL pieces=1 断言）；headless Edge 1440 宽实测双栏 cols=669.5px×2、左 x16 右 x710，截图亲眼看左图右模型；移动 718 宽单列堆叠；卡片 meta DOM 断言含设计师/适配/效果图、无品类。**二次令实测**：两列总高均 438、左图盒与右模型盒均 670×377（ratio 1.78=16:9）、img objectFit=contain，带效果图件截图亲眼看竖图完整不裁、左右等高。分件数本地 worker 未跑暂隐，生产回填后显（发版后验）。
- **发版**：cacb344 镜像外运（HEAD 2f0381b）；三查全 ✓、worker ev:start + **ev:backfill-pieces 在跑**、PB 钩子日志「改件 fsahnfrn8gvmmhp 产物键/分件数已回写」；**生产公开读 pieceCount=1 实锤回填落库**；探针全 200（首页 0.28s / 详情 0.27s / /build 部署首 hit 0.56s 为 ISR 冷启）。

## 已发版（2026-11-16 · fix）—— 首页选中 tab「发现」字发虚（合成粗体根因）

> 王睿报「首页发现这个字样模糊」（附截图：选中「发现」糊、邻 tab 清晰）。
- **根因**：字体栈里 PingFang SC 已安装优先命中，而 PingFang 字重只到 Semibold(600)、无 700 面 → 选中态 700 触发浏览器合成粗体（faux bold），小字号 CJK 发虚；未选中 500 真面清晰。计算样式无 transform/filter/shadow，排除布局/滤镜因素；canvas 拉丁字宽指纹实证 PingFang 安装且被命中（LESSONS §2.40）。
- **修法**：`.lm-tab--active` 加 `font-synthesis-weight: none` → 700 回落最近真面（PingFang=Semibold / YaHei=Bold），边缘锐利；字重 500→600 + 颜色加深仍满足「选中态不得只靠颜色」红线。后台/关注页签共用 `.lm-tab--active` 同受益。
- **验证**：对照实验 inline 强制 synthesis none 截元素图由糊变锐；落 CSS 重建后计算样式 fontSynthesisWeight=none 生效。修复前后元素截图对比在案。
- **发版**：75e5cc7 镜像外运（HEAD 2f0381b）；三查全 ✓；生产首页 200、warm TTFB 0.28s。

## 已发版（2026-11-15 · feat）—— 预拼装配色：一键恢复原色 + 命名改色方案保存/套用

> 王睿令「预拼装加个一键恢复原色功能，和可以把一套改色方案保存的功能」。既有逐件改色/逐件恢复保留，本批加整模型级与方案级。
- **store 扩**（partColors.ts）：`clearAll()` 整模型清覆盖表（渲染层逐件 copy 回 baseColor）；`schemes` 命名方案库 + `saveScheme/applyScheme/deleteScheme`。方案与当前覆盖表**分键存**（新增 storageKeys.buildColorSchemes），清覆盖表不动方案库；沿用按型号 localStorage 先例（不写穿 build_sessions、无迁移）。
- **UI**（WorkbenchDrawer 工具面板新增「配色」节）：一键恢复原色（无改色时禁用）+ 方案名输入+保存当前方案（空表禁存）+ 方案列表（件数/套用/删除）。订阅 zustand 与既有面板同先例，无 props 钻取。
- **验证**：tsc 0、194/194、build 干净；本地工作台闭环实测：改色 15 件→存「测试红」→一键恢复=「当前无改色」→套用=「清 15 件」；截图亲眼看工具面板配色节与 3D 改色生效。测试 localStorage 已清。
- **发版**：d9342e4 镜像外运（HEAD ef18b73）；三查 worker 首判 ✗ 自动 force-recreate 复核 ✓、PB/web ✓、worker ev:start 在位、web Ready 362ms。生产 /build/lm01 0.19s / 上传页 0.15s（首页//build 部署后首 hit 0.55/0.75s 为 ISR 冷启，warm 回落）。

## 已发版（2026-11-15 · feat）—— 改件/品牌品类轴加「机娘」分区（全站同步）

> 王睿令「改件品牌加机娘分区，全网站相关逻辑加上相关分类」。
- **单一真相源**：config.buildConfig.categories 加「机娘」（插于高达/机甲后）。预拼装改件/品牌两面板筛选、上传页品类 chip、深链 ?cat 校验（ModelList knownCat）全部派生自该轴——一处加、全站生效；filter.ts 为值无关纯函数无需改逻辑。
- **值表同步**：mod_parts.category select 幂等补「机娘」（迁移 1795000000，append 守卫同 1794900000）。写入端加值而值表不加 = 首跑 400 潜雷（LESSONS §八 select 值表纪律）。
- **不动的面**：feed 轴 postCategories 本就含机娘（标签别名 机娘/机甲娘）；kits 无 category 列、品牌型号为 mock（Phase 2 迁 CMS），机娘品牌内容待真实/CMS 数据，分区先立起来。
- **验证**：tsc 0、194/194、build 干净；本地上传选「机娘」建行 200（值表接受实锤）+ 跳摆位编辑器；预拼装改件/品牌面板 DOM 断言含机娘 chip。面板视口隐藏未能截图，以 DOM+网络实证（不冒充看过画面）。
- **发版**：3fd2350 镜像外运（HEAD ef18b73）；**生产 mod_parts.category 值表实测含「机娘」**（服务器侧只读探针，1795000000 落库实锤）；三查全 ✓（worker 自愈）。

## 已发版（2026-11-15 · feat）—— 展示方式两选项（虚拟模特/直接展示）+ 多分件爆炸/隐藏

> 王睿令「上传改件时提供两个选项，虚拟模特或者直接展示；虚拟模特先用原来那一套方块积木感；对于多分件模型要有爆炸视图和可见性修改，可以暂时隐藏零件」。爆炸/隐藏放哪些面王睿拍：**三面都给·临时不存**。本批取代同日的「取消模糊形体」批（改为可选而非强制/全取消）。
- **两选项**：新增 DisplayModeField（直接展示=none / 虚拟模特=mech/human/vehicle 再挑三形体），上传页+摆位编辑器共用；复用 displayBody 列（1794800000）**无新迁移**。恢复 23bc687 方块版 displayBodies（王睿指定「原来那一套方块积木感」）。
- **多分件检视 PartInspect**：ModelScene 增 onLoaded 出口；collectParts 取场景顶层含几何子节点，≥2 才出控件（单件不打扰）；爆炸滑杆沿「零件中心−整体中心」径向平移（幅度按整体包围盒归一）+ 零件眼开关（node.visible）；**纯客户端临时态**关页复位、不写库；三消费面（条目页/体验浮层/摆位编辑器）共用；清单限高 220 滚动（实测整机套件 234 件）。
- **验证**：tsc 0、194/194、build 干净；本地 3100 截图亲眼看：爆炸 100% 零件径向散开、隐藏 30 件生效（按钮转「显示」）、方块灰模特在件后、234 件清单可滚；上传页两选项联动（默认直接展示，点虚拟模特出三形体、默认机甲人型）。
- **发版**：472fcc5 镜像外运（HEAD 4447ba1）；PB/worker 三查首判 ✗ 自动 force-recreate 复核 ✓、新容器日志干净、worker ev:start 在位（期间还加工了一笔真实上传 ev:done）、web Ready 803ms。生产探针全 200：首页 warm 0.32–0.42s / /build 0.17s / 条目页 0.21s / 上传页 0.19s。

## 已发版（2026-11-15 · chore）—— 取消模糊形体，预览单纯展示改件（同日被上一批取代）

> 王睿令「把模糊形体取消吧，单纯展示改件」：三消费面（条目页预览/体验浮层/摆位编辑器）移除 DisplayBody 渲染，上传页与编辑器的「展示形体」选择项摘除；displayBodies.tsx 删除（git 历史 e0703d8 可找回）。
- **留列不做破坏性迁移**：mod_parts.displayBody select 列（1794800000）与行契约（types/schemas/mapper）保留存历史选择；建草稿不再写该列、编辑器保存不再 PATCH 它。要 drop 列另等王睿点头。
- **取景变化**：FitToView 包围盒只含件（原先形体+件合并盒），件更撑满画面；meta 行/脚注「形体参照」措辞同步摘。
- **验证**：tsc 0、194/194、build 干净；本地 3100 截图亲眼看：条目页只剩件、无灰影无地影圆盘、meta 行无「形体参照」；上传页字段列表无「展示形体」。编辑器与 ModPartStage 同核；面板会话名下无投稿、走既有非本人件门控，编辑器画面验被此挡（如实报，不冒充验过）。
- **发版**：e218bb1 镜像外运（HEAD ff19c11）；PB/worker 三查首判 ✗ 自动 force-recreate 复核 ✓（§八.42 自愈路径）、新容器日志干净、worker ev:start 在位、web Ready 799ms。生产探针全 200：首页 warm 0.24–0.29s / /build 0.13s / 条目页 0.20s。

## 已发版（2026-11-15 · fix）—— 返回按钮历史优先：从哪进来回哪去

> 王睿报「从我的进入某些页面返回会进入首页，这不遵守逻辑」。旧实现一律 Link backHref（默认 "/"），从 /build 进条目页返回也回首页；显式 backHref 覆盖历史的中间版同样反人类（/me 进 stats 返回被送去 /me/parts）。
- **改法**：TopBar 返回改 button——有站内历史（history.length>1）一律 router.back()；backHref 降级为新标签直落无历史时的兜底落点。兜底归位：我的投稿/编辑资料/我的数据 → /me（与兄弟页同款）。
- **验证**：tsc 0；面板实测两路径——我的→我的数据→返回=/me；预拼装→改件条目页→返回=/build。
- **发版**：1b3070c 镜像外运（HEAD 36939fb，三查全 ✓）；返回是客户端行为，生产同包即生效，两路径以面板实测为准。

## 已发版（2026-11-15 · chore）—— 展示形体比例升级（旋体轮廓+胶囊四肢）

> 王睿「太积木了，要比例形体美感」：躯干/骨盆改 LatheGeometry 连续轮廓、四肢改两点胶囊+球形关节（全身无 box）；人型 8 头身/机甲 6.5 头身 landmark 表；人型对立式平衡（骨盆斜 3°、肩线反向 2.5°、头微侧）。高度契约不变（总高 ≈1.54、胸位 ≈1.12–1.15，历史摆位不挪位）。
- **方向裁定（同日）**：王睿「把这次形体修改全部回退，我自己搞定模型」→ 程序化形体的再迭代（合并几何/Fresnel 边缘虚化尝试）已全撤，**形体模型后续由王睿自己提供**；本批只保留比例升级这一版。
- **验证**：tsc 0、194/194、build 干净；本地 3100 同源包跑着。
- **发版**：e0703d8 镜像外运（HEAD 36939fb，三查全 ✓）；回退后本地截图亲眼看：形体腿+地影在件后正常渲染、无 shader 残留。

## 已发版（2026-11-15 · STL）—— 上传与展示支持 .stl（不加工直播原始件）

> 王睿令「上传与展示需要支持 stl 文件」；两决策拍板：**STL 不加工直播原始件**（worker 见 .stl 键只 head 记字节进配额账、不取字节，stage=skipped 结案）+ **同 32MB 闸**（内存实测依据不变）。
- **契约层**：签发路由按扩展名定值 Content-Type（.glb=model/gltf-binary / .stl=model/stl，参与预签名）；键扩展名服务端定值（buildModKey）；表单 accept/正则/文案三处同步（「.stl 纯几何无材质，平台不加工」）。
- **展示层**：glbScene 的 GlbScene 更名 ModelScene 并按 pathname 扩展名分支——.stl 走 STLLoader + 中性哑光灰材质（法线缺失补算）；条目页/体验浮层/摆位编辑器三消费面同核生效；展示档下载在无加工档时 honest 回落「下载原始件（未加工）」标签（processedKey 进 ModPart 契约）。
- **顺带收潜雷**：worker sweep 自 11-11 起写 stage="swept"，但建表迁移值表只有四值——首跑必 400 的潜雷（生产尚未跑到未爆）；迁移 1794900000 幂等补 "swept"/"skipped" 两值同批收口。
- **验证**：tsc 0；194/194（+1 STL skip 用例：get 一次不调/setStage 不进/succeed 带 skipped+真实 head 字节）；verify-m1 **全新库 ALL GREEN**（1794900000 从零路径）；本地 E2E 真二进制 STL（12 三角立方）票据 ct=model/stl → PUT 200 → 建行 → 截图亲眼看：条目页立方探针中性灰渲染+机甲形体腿地影、编辑器 1200 同件胸位摆位。
- **发版**：cd0521b 镜像外运（HEAD 36939fb）；三查全 ✓、PB healthy+14 集合、web Ready 820ms、worker ev:start（内网 transport）。**生产 stage 值表实测含 swept/skipped**（服务器侧只读探针，1794900000 落库实锤）。生产 warm TTFB 首页 0.17–0.36s / /build 0.11–0.12s（ISR 生效）。

## 已发版（2026-11-14 · chore）—— 改件预览操作契约对齐预拼装（中键拖视角）

> 王睿令：「改件的预览页面预览逻辑要跟预拼装一样，按中键可以拖动视角」。ModPartStage（条目页预览+体验浮层共用核）与 PlacementEditor 的 OrbitControls 换与 Viewport3D 逐字同款：左键旋转 / 中键(按住滚轮)拖动=平移 / 右键平移 / 滚轮缩放；MIDDLE 默认 DOLLY 改 PAN（Viewport3D 头注记的坑直接复用契约）。
- **验证**：tsc 0、build 干净、本地 3100 条目页 200；中键按住拖需真鼠标，王睿本地/面板自验（自动化点不出中键按住拖，不冒充验过）。
- **发版**：5018b75 镜像外运（worker 旧镜像 ✗ 自动 force-recreate 收口 ✓、ev:start 在位）；生产探针 /build / 200、/mod-parts 308 重定向如预期。

## 已发版（2026-11-14 · perf）—— 首页//build ISR 60s（修正式端首屏卡 2s）

> 王睿报「正式端打开首页与预拼装卡 2s」。排查实测：2s = 动态 RSC 在 2C2G 慢核每请求现渲染（静息 0.3–0.5s，burst 时 PSI cpu some avg10=72 放大）+ 首访 ~400kB gzip 爬 3Mbps 出口（≈+1s）；PB 磁盘 IO / 爬虫 / caddy 压缩均有反证排除。王睿拍 A 案：ISR 先上。
- **改动**：首页与 /build `revalidate=60`；/build 深链 ?cat&lib 服务端 searchParams 改 ModelList 挂载读 URL（两段 dispatch 过 pick-category 守卫）；**pocketbase.ts 健康探测 `cache:"no-store"` → `next:{revalidate:60}`——就是一个 no-store 把两条路由钉成动态**（SDK 默认 fetch 不钉，构建表实证）。
- **验证**：构建表两路由翻 ○ + revalidate 1m；本地 warm TTFB 5–8ms（改前 20–50ms，生产改前 300–500ms+压力浮动）；深链回归面板实证落档正确；tsc 0。
- **代价明写**：新帖/新型号/新改件最多迟 60s 上首页与 /build；深链缓存命中时一帧默认视图再切档。首访 chunk 字节腿（~1s）未动，B 案（static 上 CDN）留作下一批。
- **发版**：0897e23 镜像外运（worker 旧镜像 ✗ 自动 force-recreate 收口 ✓）；生产实测 warm TTFB 0.7–1.15s → **0.32–0.49s**、cold（每 60s 窗口首发）0.76–1.08s、一例 total 2.7s 出口抖动；**残留两段明写不装**：每请求 ~0.3s 盒子自身 TLS+caddy 开销（慢性 CPU 压力域，C 案升核才消）、首访 chunk ~1s（B 案）。

## 已发版（2026-11-14 · 展示形体）—— 模糊形体参照取代通用支架（displayBody）

> 王睿：「支架作用基本为 0，高达改件要有个模糊高达形体，机娘改件要有人型形体」。两决策拍板：**新字段设计师选**（mod_parts.displayBody = mech/human/vehicle/none，迁移 1794800000）+ **形体完全取代支架**（圆盘/杆/环退役，DisplayStand.tsx 删除）。
- **形体**：displayBodies.tsx 程序化三形体（机甲=块面宽肩 / 人型=纤细+裙锥 / 载具=车体+四轮），低面数 + 半透明哑光灰 + 地面接触影＝「模糊参照」语义；机甲不碰商标特征（无 V 字天线/面罩），PLAN §2 决策11 的绕开 IP 思路延续、零资产管线。
- **接线**：ModPartStage 加 body prop（浮层/条目页/编辑器共用）；摆位编辑器加「展示形体」ChipRow 与保存 PATCH；上传表单加同款 ChipRow（默认无，设计师 opt-in）；参照高度沿用 STAND.ringY（默认摆位 1.2 ≈ 胸位）。
- **自踩雷如实记**：modPartRowSchema 没同步加 displayBody → zod 静默剥列，体验浮层无形体且**无任何报错**（编辑器直读 PB 行反而正常，两消费面症状不一致才定位到）；LESSONS §3.7。
- **验证**：tsc 0；verify-m1 **全新库 ALL GREEN**（1794800000 从零路径同批应用）；截图亲眼看：体验浮层人型/机甲两形体（半透明腿+地影在件后）、编辑器 1200（形体 ChipRow + 机甲腿清晰）。
- **发版**：11-14 与 fix2 同链上线（23bc687/ed87223）；三查 worker 旧镜像 ✗ 自动 force-recreate 收口 ✓（首跑 fetch failed 是与 PB 重建竞态，retry 与 recreate 后 ev:start 均在位）；生产探针 /build /publish/mod-part / mod_parts 游客 list 全 200、PB 启动日志零 panic/ERR = 新迁移应用无抛。

## 已发版（2026-11-13 · fix2）—— 上传入口可见 + 表单线条风（王睿「双端没看见上传按钮」「排版清新一点」）

- **入口**：/build「全部」档也显示「上传我的改件（投稿）」（原仅「改件」档，双端默认视图都看不见）；/publish 笔记页加「改件上传」chip 链（中央红色 + 落点原是死胡同）。
- **表单**：TopBar 那枚不起眼的「存为草稿」撤下 → 表单尾全宽主按钮「上传改件」+ 草稿去向说明行（移动端拇指热区）；整表收进**单个 lm-panel 白组 + 组内发丝线**（设置页线条语言），补 .lm-form-group 一个 padding 类（值全 Token）。
- **验证**：tsc 0、build 过、截图 390/1200 亲眼看；空表单按钮 disabled / 填完启用 / 点击落摆位页全链 E2E 复验。

## 已发版（2026-11-13 · fix）—— /build 首屏 three.js 拆按需chunk（移动端卡半秒）

> 王睿报「手机端点进预拼装卡半秒」。chunkdiff 实证：M2-a 的 `ModelList` 静态 import 浮层，把 three.js 三块 raw 924KB + R3F/drei 两块拖进 /build 首屏（桌面无感、移动 CPU 付账）。改 `next/dynamic(ssr:false)` 按需拉：首屏额外chunk 6 块 ~1.01MB → 1 块 21KB；回点「体验」证浮层 dialog+canvas 照常。手法记 LESSONS §1.13。
- **发版**：a1df5cb 镜像外运；三查 pocketbase/worker 旧镜像 ✗ 均自动 force-recreate 收口 ✓（worker 首跑 timeout 是与 PB 重建竞态，restart 策略自愈后 ev:start 在位）；生产 chunkdiff 复测 = 额外 1 块页面块、three 指纹 0 命中；游客 list 探针 200。

## 已发版（2026-11-13 · M2 上手体验与装机关系图）—— 体验浮层 + 展柜改件标签 + 条目页反向展

> PLAN §M2 三决策王睿拍板：工作台新视图模式（**落地为 /build 全屏体验浮层**）/ 关系链接表 / **≥3s 或一次交互为完成**。改件从"只能看条目"变成"一键上手转一圈"，且玩家装机关系双向可见。
- **体验形态（M2-a）**：`ModPartStage` 自 `ModPartViewer` 抽出（渲染核单一真相：processed→original 取链 / clampPlacement / 取景合并包围盒 / onInteract 回调）；`ModPartExperience` 全屏浮层（role=dialog、z-80、含 safe-area）挂 /build「全部」改件卡——按钮仅 `glbKey` 存在时渲染、与 Link 兄弟节点不嵌套交互元素；体验态恒显支架（摆位形态即产品形态）。信标两段：进浮层 `experience_open`、完成 `experience`（≥3s 或一次指针交互，done ref 只报一次）。
- **装机标签（M2-b）**：新集合 `owned_model_parts`（ownedModelId+modPartId+note≤200，三元唯一索引防重；所有权走 relation 规则 `ownedModelId.ownerId = @request.auth.id`，不写钩子复刻）；展柜 AddItemSheet「用了哪些改件」块 = 搜索 + chips 多选≤20 + 备注，保存后 diff-sync（keep/del/create），**同步失败不挡主保存**、toast 诚实告知可后补。
- **反向展（M2-c）**：改件条目页「玩家装机实例」段 = 反查公开展柜标签行（owner 链 /u/handle + 展柜入口），脚注口径明写「标签由玩家自己挂，平台不核验实物」。
- **看板接新 kind**：迁移 1794600000 给两事件表加 experience_open/experience；与 jump/download 同走 D2 去重账本 + COALESCE 自增；/me/stats 每改件加「体验完成 X / 打开 Y（完成率 Z%）」行。
- **验证**：tsc 0；193/193（+1 体验 kinds 契约）；verify-m1 **30/30 全新临时库**（体验两段 200 对 + 游客挂标签 400/401/403/404）；截图三张亲眼看（浮层 390/1200 模型+支架齐、条目页装机实例行+口径脚注）。种子/桶对象/临时库/profile 全清。
- **自踩雷如实记**：`getModPartInstances` 初版带 `demoLocal()` 短路——本地演示登录态下反向展**恒空**（首拍截图 13 缺段是此 bug 不是数据问题）；标签是玩家真实行为数据，离线就该空，短路已删。
- **CORS 补记**：presigned 直连腿是浏览器↔OSS，Origin = **页面 origin** 而非 API origin——本地验端口 3100 需桶 CORS 单独加行（独立新建规则、旧四条不动零回归；探针自证 3100 回显 / 3000 不变 / 预检放 content-type）。见 LESSONS §9.6。
- **发版**：11-13 deploy 镜像外运（worker 三查旧镜像 ✗ → 脚本自动 force-recreate 收口 ✓）；生产游客探针全绿：owned_model_parts 游客 list 200（迁移落地、公读口径不变）、mod-events 假 kind 400 / experience_open 不存在 part 404（新 kind 生效且仍先查可见性）、magnitude partId 200 空桶冷启动藏、/build 200。

## 已发版（2026-11-11 · M1-h 数据看板）—— D2/D3 落地 + 配额 20 件/640MB + 删行 30 天清扫

> 王睿拍板两件产品口径：配额 **20 件 + 640MB**、删行后原始件 **留 30 天 + 本批做清扫**。D2/D3 用 10-31 已批细化执行。
- **存储**：`mod_event_days`（日聚合 persons/total）+ `mod_event_seen`（去重账本），迁移 1794500000；UNIQUE 是权威道、自增走 SQL COALESCE（P0-3 教义）；去重身份 = 钩子侧 realIP+UA+link+kind+日+盐 的 sha256 截断——**原始 IP 不落库**，客户端传什么都影响不到人次口径；authorId 冗余进两表 = 权限隔离靠 listRule 本人||超管，不靠前端。
- **路由**：`events.pb.js` = POST /api/lemo/mod-events（计数）+ GET /api/lemo/mod-magnitude（D3 量级桶 10+/100+/1000+，**真值不出这个口**）+ cron 03:23 清 2 天前 seen（与 counters 17 3 / lifecycle 41 3 错峰）。
- **消费面**：详情页下载按钮三档（online 无按钮 / display=加工件 / original=原始件，取链复用 M1-f play-url）+ 小店外链跳转信标（keepalive fire-and-forget，丢了可接受）；`/me/stats` 看板（转化率=已发布/传过文件、按改件人次+次数、三档分布）；/me 菜单加「我的数据」。
- **配额双闸**：签发路由 + create 钩子（与 glbKey 前缀守卫同款两道），超限 400 带数字文案；容量按 succeeded 任务 originalBytes 保守合计（换件重传旧件也计入，宁多勿少）。
- **清扫**：worker 每日 sweep——任务行 updated 早于 30 天且改件行已不存在 → 删原始+产物两对象、**任务行保留**（转化率分母）、stage=swept 防重扫；撤稿/下架（行还在）不碰字节。孤儿键（行在但 glbKey 被换走的旧键）明写不在本 pass（要键↔行对账，成本另议）。
- **验证**：tsc 0；192/192（+20：events 钩子契约 10 / sweep 6 / 配额 4）；verify-m1 **27/27 全新临时库**（事件四连：首写 persons=1、复写 deduped 人次不涨次数涨、draft 游客 404、量级 <10 藏）；事件路由真库实测首写/复写数字对齐；截图四张亲眼看（看板未登录门控 390 / 登录态 390 / 1200 / 详情页下载按钮）。种子与临时库全清。
- **自踩两雷如实记**（LESSONS §八.51/52）：PB 的 required number 按 IsZero 判空（首写 persons=0 被拒 cannot be blank → 改非 required + COALESCE 兜底）；REST 探针 POST 不带 Content-Type 时 PB 不解析 body（400 缺参，极易误诊成钩子缺陷）。

## 已发版（2026-11-11 · M1-g 摆位编辑器）—— 通用展示支架 + transform 存储 + 两端编辑器

> PLAN §2 决策11 落地：抽象形体支架绕开 IP（程序化生成、零资产管线），设计师上传后自摆位、transform 存 `mod_parts.placement`（json 列，迁移 1794400000）。操作形态按王睿定：七根滑杆 + 数值直读、两端同形态；入口 = 上传成功下一站（可跳过）+ 我的投稿每行「摆位」按钮。
- **存储**：json 列不建新集合（一对一关系不为单行造 join）；`standV` 进存储备支架几何换代；脏值三道防线 = zod `.optional().catch(undefined)`（行不消失）→ 消费端 `clampPlacement`（场景不崩）→ 滑杆边界（UI 不飘）。
- **消费面**：详情页播放器有 placement 时上支架 + 按 transform 渲染、取景按合并包围盒；无 placement 走存量无支架形态（老行零影响）。编辑器与播放器共用 glbScene.tsx（加载器/取景单一真相）。
- **验证**：tsc 0；172/172（+9 摆位契约：schema 兜底/clamp 边界/角度弧度往返）；verify-m1 **23/23 在全新临时库**（含摆位四连：作者写/存读回合/非作者 404/游客可读；顺带验了迁移从零路径——并抓到我自己把 JSVM 字段类写成 `JsonField`（真名 `JSONField`，先例 1792343518））；两端截图亲眼看：详情页支架态 390（meta「支架摆位」）、编辑器 390/1200（七滑杆读回存值 Y1.20/转34°/×0.90、未改动时保存键禁用）。
- **明写未证**：浏览器内"登录会话→保存按钮→PATCH 200"这一像素没拿到——CDP 会话注入与合成栈表单登录（curl 同凭据 200、浏览器表单 400）均为环境artifact（LESSONS §2.39）；写链路由 HTTP 层作者 PATCH 23/23 与浏览器层滑杆→state→PATCH 发起两段分别实证。种子全清（任务/行/用户/对象 204），临时库与 profile 已删。
- ⚠ 旁证发现：本机 `backend/pb_data` 被发现有动过痕迹（003/1794300800 的生效缺失、迁移行却在）——疑似并行会话所为，未擅自修复，闸门改走全新临时库；王睿知情后可自行对齐该库。

## 已发版（2026-11-11 · M1 全链 + worker 生产起跑）—— b6fe2aa…f89e936 六笔上线

> 王睿令「两项全做」：发版整链 + 服务器 .env 三键（KEY 行经点头由我 ssh stdin 管道送入，值未进对话）。本地 Docker 恢复后走镜像外运默认路径，两轮 deploy 三查全 ✓。
- **上线内容**：M1 上传通道地基 / M1-e 上传闭环 / 钩子契约测试 / M1-f 在线预览链路 + 审查收口 17 项 / caddy 崩溃循环修复 / mem_limit 首测收紧。
- **worker 生产起跑**：`COMPOSE_PROFILES=proxy,worker` 开启，ev:start 走**内网 endpoint**（③ 云端实测已过：公网签名打内网 host = 404 NoSuchKey，签名被接受）；空闲 RSS 27.8MiB/512MiB。
- **cdn_auth 生产生效**：三键在位（`CDN_MODS_AUTH_KEY` 32 字符核验）；生产边缘复测三连绿（签名 200 + `x-oss-cdn-auth: success` + ACAO *、换 key 首试 HIT、匿名 403）。
- **mem_limit 首测收紧**（11-11 stats）：PB 512→384（空闲 52–78MiB）、backup 128→96（0.44MiB）、web 768→512（57–63MiB）；worker 512 是 10.7× 输入的实测依据不动。
- **未竟（明写不装）**：① play-url→cdn_auth 的**生产全链**待第一笔真实上传实证（生产库暂无带 glbKey 的行）——各段已单独验：路由降级形状（400/404 诚实）、边缘三方一致 + HIT、内网签名；② 生产 verify-m1 未跑（本地无生产超管凭据），以游客探针替代（列表 200、upload_jobs 集合存在 = 迁移已应用）；③ 本地 `%TEMP%\mods-cdn-key.txt` 已冗余，建议王睿删除。

## 待发版（2026-11-11 · 生产恢复）—— caddy 无效配置崩溃循环修复；压缩今日才真正上线

> 实例重启后 caddy 崩溃循环、全站 000。根因：`flush_interval` 是 reverse_proxy 专属子指令，98f6a6f（11-01）把它写进 encode 块 = 任何 caddy 2.x 解析必败；生产 caddy 自 10-28 没被重建（Caddyfile 是 ro 挂载、文件变化不触发 recreate），老进程内存持旧配置，该行从未生效；11-10 deploy 把新文件 pull 上盘、11-11 重启强制重解析即炸。修复 = 摘掉该行（1322f2c）+ 单容器 recreate 应急修边。
> **更正**：11-01「HTML -82%」非生产实测（生产当时无压缩），与 LESSONS §9.5 同族假阳性；11-11 修后生产首测真数字 = 65289→10695 字节 = **-83.6%**（gzip）。同日实例因服务器构建饥饿 21 小时被王睿控制台重启（LESSONS §八.50：单构建饥饿超 70 分钟即判死亡）。M1 批次代码仍在待发布状态（web 镜像构建路径待本地 Docker 恢复）。

## 待发版（2026-11-10 · M1-f 控制台侧 + 回写钩子）—— mods.lemo67.com 私有桶 CDN 闭环，cdn_auth 定案

> 王睿按判定表在控制台逐项配置，验收探针由我跑（脚本在 %TEMP%、跑完即删；凭据与 URL query 全程未打印）。**cdn_auth 定案**：它胜过 presigned 的唯一理由——跨用户可缓存——被探针实证成立。代码留 `LEMO_MOD_DELIVERY=cdn_auth|presigned` 切换口，接线完成前默认 presigned。

- **控制台配置清单**：加速域名 `mods.lemo67.com`（大文件下载 / 源站 OSS 域名 `lemo-mods-hb2` / 回源端口 443 + 回源协议 HTTPS）；CNAME + 免费 DV 证书；**私有 Bucket 回源授权 = 同账号回源**（STS 自动轮转、仅只读授权、不新增永久凭据）；URL 鉴权 Type A（主 KEY 32 位、有效时间 3600s 与 `readExpiresSec` 对齐、备 KEY 留空）；缓存过期 `/` 目录 1 个月；修改出站响应头 `Access-Control-Allow-Origin: *`。**参数过滤刻意不配**：控制台文档写明鉴权通过后 CDN 去掉鉴权参数、用原始 URL 生成缓存键——跨用户共享缓存是 URL 鉴权原生行为。
- **探针三连实测**：匿名 GET 403；签名 GET 200 且头块含 `x-oss-cdn-auth: success`（=回源授权在干活）与 `access-control-allow-origin: *`（全貌核对）；换 `auth_key` 再 GET **首试即 `HIT TCP_MEM_HIT`**（=跨用户缓存成立，`x-swift-cachetime: 2592000` 佐证缓存规则生效）。探针对象用完 DELETE（204）。
- **两处误判如实纠**：① 曾把匿名 403 判成"E 在拦人"，实际当时 URL 鉴权未设置，403 来自私有桶拒匿名回源；② 探针脚本初版把 Unix 时间戳写进 OSS V1 Authorization 签名串、却发 HTTP Date 头 → 必 403 SignatureDoesNotMatch，改成两处同一 Date 串。H 首跑也缺（头块全貌无 ACAO）→ 复核配置重跑绿。
- **list 403 不是故障**：RAM 策略刻意不给 ListObjects（M1-c 定案），业务链路从不列桶。
- **代码侧第一半**：迁移 `1794300800` 给 mod_parts 加 `processedKey`（text 选填）；`modparts.pb.js` 职责六 `onRecordAfterUpdateSuccess×upload_jobs`：任务 succeeded 时把 outputKey 盖到父行 processedKey（游客读不到任务行、web 容器无超管凭据，回写只能在钩子；worker 业务行写权仍为零）。
- **代码侧第二半**：`src/lib/modDelivery.ts`（Type A 签名器 + 开关回落矩阵：cdn_auth 缺凭据自动落回 presigned）+ `/api/mod-parts/play-url` 路由（可见性**委托 PB 规则**：Bearer 原样转交 records/:id，规则改了路由不用改；降级四档 400/401/404/503 可区分）+ `ModPartViewer`（手动 GLTFLoader 换显式 onError 出口——Suspense 只接挂起不接失败；DRACO 解码器自托管 `/draco/`，drei 默认 gstatic 国内不可达；加工件加载失败自动回落原始件再试一次）+ 条目页接线 + media.css `.lm-modviewer`；compose web 透传三键 + `.env.example` 占位符。
- **验证**：tsc 0 错；163/163（+14：签名冻结向量与开关矩阵 8、职责六钩子 6）；verify-m1 **19/19**（新增职责六三连；修我自己一处断言顺序 bug——清理先删了证人任务行再断言"任务行保留"）；真浏览器两端截图：加工件（DRACO）在 390/1200 均满框渲染、坏 processedKey 行**实测自动回落原始件**；唯一控制台异常经 url 归属为 Edge 扩展 content script（环境噪音，LESSONS §2.38）。种子全清：两改件行/两任务行/探针用户/桶内五对象，探针用户剩 0。
- **债登记**：mods 域免费证书同 3 个月（2026-11-10 签发，约 2027-02 初到期），并入 TODO §6 与 assets 域一起续。

## 待发版（2026-11-07 · M1 审查收口）—— 全量自审 19 项：接通入队、真体积闸门、规则前置、两端画面验过

> 起因是王睿令「现在重新审查一下新业务的所有代码改动」。审查按鲁棒性/模块化/可读性 + 红线 + 项目规则三面全读（4 迁移、钩子、oss.ts、签发路由、写路径、worker 六文件、两页面、compose/deploy 差异），出 19 项缺陷清单；本批修掉其中可修的 17 项，2 项归他拍板（见下「未修」）。**修完不是"看过没问题"，是每条都配了会红的闸门**：新增 21 条测试（128→149）、verify-m1 加 8 条断言、两条关键闸门做了变异自证（把实现改坏 → 测试当场红）。

- **A1 接通入队（最重的一条）**：此前**没有任何代码建 `upload_jobs` 行**——它的 createRule=null（仅超管），浏览器建不了，worker 只 PATCH 不 CREATE ⇒ 设计师传完文件后 worker 永远空转、M1-f 无产物可播，整条加工链在生产上是死的。落点 = `modparts.pb.js` 新增 `onRecordAfterCreateSuccess`：`e.app.save(new Record(upload_jobs))` 直写绕开规则（lifecycle.pb.js:50 写 notifications 同款权限路径，本仓既有先例），只给「`mod-parts/` 前缀 + 有主」的键入队（运营/种子行的 `lm01/parts.glb` 不在业务桶里，入队只会造注定 failed 的任务）。真库实测 16/16（本地 `backend/pb_data`）：建行即一条 pending 任务、字段全对、无键/异前缀不入队。
- **A2 真体积闸门**：签发侧校验的只是客户端**自报**的 size，而预签名 PUT 限制不了对象实际大小（V1 签名串不含 Content-Length，`x-oss-content-length-range` 只对 PostObject 有效）⇒ 桶里可能躺着远超 32MB 的对象。worker 新增 `transport.head()`（OSS 签 HEAD / 本地 statSync），**先问体积再取字节**；`tests/worker/pipeline-gate.test.ts` 断言"超限时 `get` 一次都没被调用"，并做了变异自证。
- **B1 规则补 `@request.auth.id != ''` 前置**（迁移 `1793770004`，幂等）：LESSONS §八:462 记过的坑——单写 `authorId = @request.auth.id` 对匿名解析成空串普通过滤而非 403。当前打不穿（authorId required:true，API 建不出空值行），所以是纪律收口不是补活漏洞；前置只加在"本人"那一支，**不动** `status = "published"` 那一支（否则游客整表 403，M0 目录当场死）——这条用真库游客探针验过：加前置后游客 list 仍 200 且看得到 published 行。
- **A3/A5/A6/B2 前端四处**：`/me/parts` 删除补 `window.confirm`（全仓 7 处不可逆操作的既有惯例，此前单击即删）；提交成功改跳 `/me/parts`（此前跳 `/build`，与"缺的部分回我的投稿补"三处文案矛盾）；`/publish/mod-part` 未登录不给表单（此前匿名能填完 30MB 表单才在提交时吃 401）；`/me/parts` 删掉重复拉取（每次进页两遍列表请求 → 一遍，网络计数实测）。
- **A4 开关承诺兑现**：`featureFlags.modPartsUpload` 此前只有签发路由一处消费，config 注释却承诺"上传表单不再出现"。现在两个页面都判它：关掉 = 表单与两个"去上传"入口消失，列表与发布/撤回照旧（开关只管"能不能传新文件"）。
- **B7 级联清理（带一处刻意不删）**：删改件行级联清 `mod_part_kits`（父行没了链接行就是永久孤儿）；**`upload_jobs` 刻意保留**——它是 PLAN §6「上传→发布转化率」的分母真相源，删父行就抹掉"传了又撤稿"这段供给数据。桶里的对象也不删（撤稿后留多久是运营口径，归 M1-h）。
- **其余**：`putGlbToOss` 超时从票据到期时刻推出（不另拍数字，过期后 OSS 必 403，再等只是让用户看转圈）；写路径错误按 statusCode 分档给中文（PB 原文是英文，且会给 BadRequestError 自动补尾点，不能按文案匹配）；`modPartRowSchema` 两个枚举补 `.catch` 兜到**最保守档**（license→online、status→draft，防将来加枚举值忘同步导致整行静默消失）；`mainLoop` 的 idle 计数随成功复位（否则有界自检提前退出）；transport-local 读写两侧各自夹沙箱（此前 put 不校验越界）；三份注释与代码漂移修正（process.mjs 头注列了并不存在的 simplify、putExpiresSec 注释还写着 100MB、transport-oss 恒真条件）。
- **C5 两份 V1 签名实现的一致性闸门**：`src/lib/oss.ts` 与 `worker/transport-oss.mjs` 是有意分叉（worker 独立镜像不装 Next 依赖），"两处一起改"此前只靠注释纪律；新增 `tests/worker/oss-signature.test.ts` 4 条，冻结时钟比对签名字面量，变异自证会红。
- **未修（归王睿拍板，明写不装）**：① **费用面配额**——登录用户可无限索取票据、无限往自己前缀 PUT（预签名 PUT 无大小闸、路由无频控），桶里字节数没有上限；这是产品口径（每人几件/几 GB），我不拍数字。② **`modGlbConfig.readExpiresSec` 保留**——全仓零消费，本仓先例是删死配置，但 M1-f 下一步就消费它，删了再加重来一遍。
- **验证**：`tsc --noEmit` 0 错；`npm test` 149/149（+21）；worker e2e-local 12 断言全绿（4.35MB→0.64MB / 234 网格 / rss 142MB）；真库探针 16/16（本地 `backend/pb_data`，点名不混库）；构建通过；**两端画面亲眼看**：未登录闸门两页 ×390/1200（LAN-IP 重建一次才拍得到——本地栈 `isLocalBackend()=true` 会演示自动登录，匿名支路在本机永远走不到）、已登录表单与列表 ×390/1200。截图在 `%TEMP%\lemo-m1fix-shots\` 与 `%TEMP%\lemo-m1fix-login\`。

## 待发版（2026-11-04 · M1-a/M1-b）—— 改件自助通道开闸：任务表 + 写权限 + 服务端身份守卫

> 王睿令「设计师入驻要等功能完善后」→ 入驻后置、M1 直接开工（PLAN §5）。本批只做 M1 的**后端地基**：谁能写、写到哪张表、身份由谁说了算。上传通道（presign）与 worker 在下一批。

- **M1-a `upload_jobs` 任务表**（迁移 `1793770000`）：worker 的队列与进度真相源。`status`（pending/running/succeeded/failed）**驱动领取**、`stage`（download/optimize/upload/verify）**只给用户看进度**，两列分开是为让扫描索引不被展示层牵着走；`inputKey/outputKey` 是 **OSS 对象键 text，不是文件字段**（大文件不进 pb_data 硬约束，同 `mod_parts.glbKey`）；`originalBytes/optimizedBytes` 让「rclone 备份体积不变」这条过闸项日常可读，不必进容器 du。写 = null（仅 worker 的超管身份），读 = `ownerId = @request.auth.id || isAdmin` → 设计师查得到自己跑到第几步，但没人能自己把 failed 改成 succeeded。单 worker 前提下不做 CAS，第二只 worker 上线前必须改原子领取（注释留痕）。
- **M1-b `mod_parts` 开写**（迁移 `1793770001`）：`status` 枚举加 **draft**（不复用 hidden——hidden 语义是运营下架，混一列就读不出「上传→发布转化率」）；`createRule` 从 null 放到 `@request.auth.id != ''`（王睿决策 1「设计师不设上传门槛」，**official 是信任徽章不是闸门，没拿它挡上传**）；update/delete = 本人 + isAdmin；list/view 加本人分支（draft 只对自己和管理员可见）。
- **新增 `pb_hooks/modparts.pb.js`（本批真正的安全件）**：规则放宽后，`authorId` 只是客户端可自带的 text 字段——**规则决定谁能写，不决定他声称自己是谁**，缺这一层等于开放冒名投稿。钩子做两件事：create 非超管一律盖成 `@request.auth.id`；update 非超管一律回滚成 `original()` 的 authorId（改值续行不报错，与 guard 职责三 handle 同款；**连 isAdmin 也回滚，超管是身份重建的唯一逃生口**）。事件占用按铁律② grep 实证：Create/Update Request 此前只被 users（guard）与 posts/comments/private_messages（moderation）占，mod_parts 全仓零注册。
- **读路径收口**：`getModPartCatalog()` 的 mod_parts 查询从空 filter 改成显式 `status="published"`——RSC 侧 `pb()` 本就是匿名客户端、规则会拦，但把口径写死在 SQL 上，浏览器端带会话的调用也不会把草稿混进预拼装改件库。types/schemas 枚举同步加 draft（红线4：枚举映射只写 schemas.ts 一处）。
- **自查（写完即审，抓到两处）**：① `tests/hooks/modparts.test.ts` 初稿把 `describe` 的第一个实参写成裸标识符 `modparts_registration` → 不会报错但整组测试直接崩，跑一遍才抓到；② 探针初稿断言「非作者 PATCH 应 403」，实际 PB 对**不可见行**返回 **404**（红线10 早已写明 400/404 一并当拒绝），是我的断言错、不是代码错，改断言后 17/17 全绿。另记一条待 M1-c 的硬活：`glbKey` 必须落在申请人自己的 OSS 前缀下，否则登录用户可把键指向他人对象、借签名通道读走原始文件——现在写没有依据（键布局还没定），已作为第二条职责注进钩子文件头。
- **M1-c 直传通道（签发侧）**：新增 [src/lib/oss.ts](src/lib/oss.ts)（OSS **V1 预签名**原语：一次 HMAC-SHA1 取 base64，无派生链、可肉眼核对；官方推荐位是 V4，若哪天拒收 V1，替换点集中在本文件两个函数内，路由与客户端契约不变）+ [src/app/api/mod-parts/upload-ticket/route.ts](src/app/api/mod-parts/upload-ticket/route.ts)（`POST` 签发限时 15 分钟的 PUT URL）+ `modGlbConfig`（100MB 上限、`model/gltf-binary` 定值、前缀 `mod-parts`）+ `featureFlags.modPartsUpload`（一键回退只管"能不能传新文件"，不动已入库条目）+ compose web 五行运行时 env + 两份 `.env.*.example` 占位符。
  - **身份链是这块的要害**：route handler 里没有会话（`sessionUserId()` 是浏览器侧读 localStorage 的函数，服务端那份 `pb()` 单例故意不带用户 token 防 SSR 互踩），所以浏览器带自己的 PB token 来、**本路由把它转交 PocketBase `auth-refresh` 验真，uid 只取 PB 响应里的 `record.id`**。客户端在请求体里塞 `uid`/`key` 都不影响落点（探针实测）。降级三档可区分：503=没配凭据或 PB 不可达、401=登录问题、400=文件不对/超限——绝不把服务端故障报成用户过错（turnstile 那次 500 的同款教训）。
  - **钩子职责二落地**：`modparts.pb.js` 加 glbKey 前缀守卫（非超管写的键必须落在 `mod-parts/<本人uid>/`，空值放行给草稿，越界 **400 拒绝而非静默清空**——静默清空会把服务端判定伪装成 UI 故障；拒绝分支 throw 不 next = §八.20 例外）。前缀字面量与 `modGlbConfig.keyPrefix` 两处同步（JSVM 不能 import 前端常量）。
- **王睿侧控制台（进行中）**：新桶 `lemo-mods-hb2`（**私有**——公共读桶里前缀藏不住东西，D1「仅在线体验」会形同虚设）、华北2、LRS、版本控制关、阻止公共访问开；RAM 用户 `lemo-mods-app` 只编程访问；策略三 Action（PutObject/GetObject/DeleteObject）限 `mod-parts/*`，**故意不给 ListObjects**（§9.1 那条"桶不属于你"的 403 就是预检查没授权）；CORS 四 origin。
  ⚠ 我给的第一份可复制 env 块**自带了行尾注释**（下一条消息才说别加行尾注释），照抄后本地 `.env` 出现 `"值"\r` + `# 注释` 混进值里，已在内存里规范化重写（AK/SK 全程未打印）。教训：**给复制模板时注释必须独占一行，且别在同一轮里先给带注释的模板再讲别用注释**。
- **M1-d 第一批：先量再写（worker 代码还没写，先拿到定参数需要的数）**。新建 `worker/`（独立 `package.json`，依赖 `@gltf-transform/*` v4.5.1 + `draco3dgltf` + `meshoptimizer`，**不进根 web 构建上下文**——`.dockerignore` 加了 `worker/`，否则 `COPY . .` 会因它变动重跑 ~24 分钟 next build）。
  - **实测（真件 `public/models/lm01/parts.glb` 4.35MB / 234 网格 / 10.5 万三角）**：`weld+dedup+prune+resample` 只省 **1.7%**（4.56→4.48MB，150ms）——**体积大头不在这里**；`draco(edgebreaker)` 一刀砍到 **0.64MB = 输入的 14.7%**，132ms。⇒ v1 参数集定为"近无损链 + DRACO，**不做 simplify**"（simplify 会改几何，而设计师卖的就是几何）。
  - **内存实测**（`worker/mem-probe.mjs`，`--expose-gc` 逐遍跑）：启动常驻 RSS **68MB**，单遍处理峰值 114MB ⇒ 工作集 ≈ 46MB / 4.35MB ≈ **10.7× 输入**；跑 2/4/8 遍峰值 146/180/183MB（不累加，是常驻+一份工作集）。
  - **由此把 `modGlbConfig.maxBytes` 从 100MB 收到 32MB**：按 10.7× 估，32MB → ~410MB（给 worker 计划中的 512MB 上限留 ~100MB），而**原本写的 100MB → ~1.1GB，这台 2C2G（实测空闲 ~654MB）必被 OOM 杀**。这是本轮唯一改动了产品口径的地方，且是测量逼出来的，不是偏好。
  - **compose 三个服务首次带上 `mem_limit`**（pocketbase 512m / backup 128m / web 768m；worker 的 512m+`cpus: 1.0` 随它的服务块一起下批）。定位写死在注释里：**上限不是配额**，相加 > 物理内存是有意的——目标是"越界者被杀并重启"（响亮的局部故障），而不是像 copyto 预检查那次把整机吃干；真实占用要上服务器 `docker stats --no-stream` 再收紧。
  - **一次失败探针如实记下**：想合成大文件测标度（`scale-probe.mjs`，把 234 网格复制 N 份）被 `prune()` 把无节点引用的副本全删了，"输入 MB"那列没真长起来 ⇒ **该探针结论作废**，改用逐遍重复法测出上面那组数。顺带三条 v4 API 事实：`Document.merge` 已移到 functions 的 `mergeDocuments`、跨文档合并会留下多 buffer（GLB 要求 0–1 buffer 直接写不出）、DRACO/meshopt 在 v4 是 `draco()`/`meshopt()` 变换函数且 `simplify()` 需先 `registerDependencies` 注册 meshoptimizer。
- **M1-d 第二批：worker 服务本体落地（选 (a) 方案：32MB 上限先上）**。新文件全部在 `worker/`：`pb.mjs`（超管登录 + FIFO 领取 + stage 回写 + **启动自愈**：把上次崩溃留下的 running 退回 pending，否则任务会永远显示"处理中"）、`transport-oss.mjs`（服务端到服务端，内网 endpoint 优先）、`transport-local.mjs`（同形接口，只给自检）、`process.mjs`（v1 阶段表 = weld+dedup+prune+resample+**draco**，`PIPELINE_VERSION` 进产物键名 `*.processed.v1.glb`，新旧参数产物天然并存）、`index.mjs`（`runOnce` + `mainLoop`，串行一次一件；两个上界 `maxJobs`/`maxIdlePasses` 是给自检留的接缝不是业务开关）、`e2e-local.mjs`（15 条断言）、`Dockerfile`（node:22-alpine + 非 root + 无 syntax 指令 + `ARG NPM_REGISTRY` 备国内构建）。compose 加 `worker` 服务但 **`profiles: ["worker"]` 门控**（默认 `up -d` 不带它，开法 `COMPOSE_PROFILES=proxy,worker`），`cpus: "1.0"` + `mem_limit: 512m`；根 `package.json` 加 `worker:e2e` / `worker:bench`。
  - **端到端自检（本地 PB + 真 GLB，不依赖桶）全绿**：4.35MB 件 586ms 跑完 → 0.64MB（14.7%）、**网格数仍是 234**（加工不许丢件）、产物可回读且再跑一遍链不炸；坏键件 → `failed` 且 error 有内容；僵尸 `running` 回收后仍跑完（attempts=2）；无任务时不空转；任务表清干净。**RSS 127MB → 第二件 167MB**，与第一批"常驻+一份工作集"的判读一致。
  - **worker 只写 `upload_jobs`、不碰 `mod_parts`**：产物键由播放端（M1-f）按 partId 取最新一条 succeeded 的任务来选。这样后台进程不需要业务行写权，也动不到设计师的草稿。
  - **一处自己抓到的死循环**：`mainLoop` 初版在"无任务且 `stopAfter` 未到"时永不返回，自检脚本挂住 420s 被我停掉——守护进程空转是对的，但测试路径必须有退出条件，故改成 `maxIdlePasses`。同时把领取排序从 `-created`（最新优先）纠成 `created`（**FIFO**，先投稿的先处理）。
  - **仍未验（明写）**：① 镜像从未构建过（本机 Docker 起不来），`npm ci` 在服务器/国内源能不能成是未知数；② `deploy.mjs` 的三查循环还没加 worker（加了才会确认它活着）；③ 内网 endpoint 复用公网签名那条推导仍未在云端实测（transport-oss.mjs 头注标了）；④ 桶授权仍 403，OSS transport 一行没跑过——**授权修好后第一件事就是把 transport-local 换成 transport-oss 复跑同一套断言**。
- **四步收尾的复查（11-04 同日）**：
  - **② 镜像构建——构建前静态查清了三件事**：(a) `sharp` 是**硬依赖**（`@gltf-transform/functions → ndarray-pixels → sharp`，不是可选，所以 `--omit=optional` 甩不掉）；(b) 但 `package-lock.json` 里**全平台二进制齐全**（`@img/sharp-linuxmusl-x64` + `sharp-libvips-linuxmusl-x64` 都在，共 28 条 sharp/@img 条目），`npm ci` 会按 `os/cpu/libc` 自动选对的那份 ⇒ **Dockerfile 保持 `npm ci --omit=dev`，不必退化成 `npm install`**（这条一度被我判成构建期地雷，查证后作废）；(c) 三个 @gltf-transform 包只有自己的 `build` 脚本、**没有 `prepare`/`postinstall` 生命周期**，npm 不会在容器里触发编译。**仍未验**：真的 `docker build`（本机 Docker 起不来，进程都没拉起）。
  - **③ deploy 门控——谓词已本地实测**：`docker compose config --services` 不需要守护进程，四种取值实测结果 = 空 / `proxy` → 不列 worker；`worker` / `proxy,worker` → 列出。**结论：worker 的构建与三查不该写死进发版脚本**，应该用同一条谓词门控（`docker compose config --services | grep -qx worker`），否则没开 profile 的每次发版都会去撞 npm 源并把发版判失败。补丁待王睿点头再动 `deploy.mjs`（改发版链单独确认，红线12）。
  - **①/④ 仍卡在同一处**：桶的 RAM 授权 403 未解 ⇒ 换 `transport-oss` 复跑与"内网 endpoint 复用公网签名"的实测都做不了；且 ④ 天生只能在 **VPS 内**测（内网域名在公网不可达），要跑得在服务器上执行一次自检脚本——属于"上生产动手"，同样单独点头。
- **11-04 晚间复验（Docker 起来 + RAM 授权生效后）**：
  - **第②步验完**：`docker compose build worker` 成功（`Image lemo-worker Built`），并在 **musl/alpine 容器内真跑通加工链**——`node --input-type=module` 读挂载的 4.35MB 真件 → 670KB / 14.7% / 网格 234 / RSS 140MB，证明 sharp 的 `linuxmusl` 预编译二进制与 draco wasm 都加载正常（Node v22.23.3）。
  - **第①步验完**：新增 `worker/e2e-oss.mjs`，**真桶端到端 13 断言 ALL GREEN**——原始件 4.35MB 签 PUT 上桶（482ms）→ 建 pending → worker 领取/拉取/加工/回传/回写 `succeeded`（853ms）→ **从桶里把产物读回来**（字节与库里 `optimizedBytes` 逐位一致、网格 234 不丢）→ 两个对象签名 DELETE 204、任务表零残留。`e2e-local` 那套 15 断言同时仍全绿（两条路径共用同一 `mainLoop`）。
  - **M1-c 复打**：路由链断言全绿（含把"超 100MB"那条同步到新的 32MB 口径）、CORS 预检头块形态正确、匿名 GET 403（桶私有）、篡改签名 403、带前缀列举 403（最小权限收窄生效）；**鉴别探针从 `AccessDenied` 变成 `NoSuchKey`** = RAM 授权确实落地。一处 FAIL 是上一轮中断残留的探针账号，非代码缺陷，已清。
  - **新坑（端口归属，已入 §五/§二 判读习惯）**：Docker Desktop 起来后自动拉起 `lemo-web-1` 并绑 **`127.0.0.1:3000`**，而 `next dev` 绑的是 `0.0.0.0:3000`——**更精确的绑定赢**，所以打 `127.0.0.1:3000` 拿到的是 22 小时前的旧镜像（新路由 404），症状酷似"路由没注册"。判据=`netstat` 看两个 PID + `Get-CimInstance` 认进程名（一个是 `com.docker.backend.exe`、一个是 `node.exe`），别急着重启服务或改代码。本轮改用 `-p 3100` 绕开，未动容器。
- **M1 收尾（11-04 深夜）：容器库追平 + 闸门脚本化**。Docker 起来后重建 `pocketbase` 镜像（PB 二进制下载层已缓存 ⇒ 秒建），容器库这才应用 M1-a/M1-b 两条迁移。**顺手抓到一个真分叉**：容器库的 `idx_mod_parts_category` **仍然缺失**——那个库当年应用的是带 `indexes.push()` 缺陷的版本，记在 `_migrations` 里不会重跑，改旧文件对它无效。补 **`1793770002_ensure_mod_parts_category_index.js`**（幂等"确保存在"：有则不动、无则建出），两种形态都实测：缺的库（容器卷）跑完索引出现；已有的库（`backend/pb_data`）跑完**仍只有 1 条、不重复不报错**。三库（本地库 / 容器卷 / 生产首发）从此收敛到同一 schema。
- **新增 `npm run verify:m1`**（[scripts/verify-m1.mjs](scripts/verify-m1.mjs)）：M1 后端闸门 22 条断言，覆盖 schema 三态 + 身份守卫（冒名盖回 / authorId 改不动 / glbKey 越前缀 400）+ 可见性（draft 只本人、published 游客可见、非作者 404）+ 任务表写权限，自建自删探针账号与行、跑完零残留。**发版后要在生产用同一条命令复验**（`LEMO_PROBE_PB=https://api.lemo67.com LEMO_PROBE_EMAIL=… LEMO_PROBE_PASSWORD=… npm run verify:m1`；本地默认从 compose 的 `${VAR:-回落}` 取超管，凭据不打印）。本轮对容器库跑 = **22/22 ALL GREEN**。
- **抓到一条既有缺陷（非本轮引入，未修）**：容器日志 `✗ 设置注入失败：backups.cron … Strconv.Atoi: parsing "\"17\": invalid syntax"`——compose 默认值写成 `BACKUP_CRON: ${BACKUP_CRON:-"17 3 * * *"}`，**回落值里的字面双引号被原样传进 PB**，PB 原生自动备份设置注入 400（生产 .env 显式给了无引号值，所以线上不受影响；本地这条一直静默失败）。修法待定：去掉默认值里的引号，或在 setup.mjs 侧剥引号——等王睿点头再动（不在 M1 面上）。
- **验证**：迁移四条顺序应用（含此前只在一次性空库容器里验过的 `1793686400`，这次 `idx_mod_parts_category` 真实建出，原文打印核对）；schema 读回 16 项断言 ALL GREEN（**select 的 `values` 与 `indexes` 同法：读成普通数组→整体赋回→save，代理赋值实测生效**）；REST 越权探针 17/17（冒名投稿被盖回本人、作者改不动归属、draft 游客/他人不可见本人可见、published 后游客可见、任务表写 403、任务只进本人列表、清理后无残留）；`npm test` **117/117**（钩子契约 14 例，含前缀守卫 7 例）；`tsc --noEmit` 0 错；`docker compose config` 校验通过（新 env 行缩进正确），`docker compose --profile worker config` 亦通过（worker 服务定义合法、mem_limit 解析成字节数）。
- **M1-c 探针（真桶、真签名，2026-11-04）**：路由侧 **12 条全绿**——无 token 401 / 假 token 401（不是 500）/ 非 .glb 400 / 超 100MB 400 且文案带数字 / 坏请求体 400 / 正常 200 且键落在 `mod-parts/<本人uid>/` / 请求体塞 `uid`+`key` 改不动落点 / 有效期实测 801–900 秒。云端侧：**CORS 预检原始头块形态全对**（`access-control-allow-origin: http://localhost:3000` 精确回显、methods `GET, PUT, HEAD`、allow-headers `content-type`、expose `ETag`、max-age 600、200）——按 §9.5 判据看的是头块全貌不是子串；**匿名 GET 403** 证明桶确实私有；**签名被改 403**、**带前缀列举 403** 证明最小权限收窄生效。**未过的一条**：签名 PUT 真桶 → `403 AccessDenied "You have no right to access this object because of bucket acl"`。鉴别探针（对不存在对象签 GET）同样 403 AccessDenied 而非 `SignatureDoesNotMatch`/`InvalidAccessKeyId`/`NoSuchKey` ⇒ **AK 存在、签名算法正确、桶名解析正确，缺的是 RAM 授权落地**。待王睿侧核对四项（按可能性排序）：① 策略是否真的**绑定到 `lemo-mods-app` 这个用户**；② 用的 AK 是不是那个新用户的（不是备份用的 lemo1）；③ 策略**默认版本**是否新那版（§9.2 实测踩过两次）；④ `Resource` 里的桶名/前缀拼写。
- **验证缺口（明写）**：① **直传闭环没走完**——签名 PUT 被 RAM 授权挡在 403（四项待核见上条），对象从未真落桶，因此"读回字节一致""删后 GET 404"两条也没验到；授权落地后复打。② `presignGet` 注释里"V1 签名不含 host ⇒ 公网签的 URL 换内网主机名仍成立"是**算法推导、未实测**，只能在 VPS 内验，已当 TODO 写进代码注释。③ UI 端到端未验：Docker Desktop 这次没能由我拉起（`cmd /c start` 后进程未出现），且容器栈的 PB 库还没应用本批两条迁移——compose 用命名卷，与 `backend/pb_data` 是两个库（LESSONS §八 新增条）。④ 生产首发会顺序应用迁移，无历史缺口。另两处坑入 LESSONS：§八（两个本地库 + 不可见行的 PATCH 返 404）、§四（select `values` 与 indexes 同法可改 + 放宽 createRule 必配身份守卫钩子）。

- **M1-e 第二段已完成（同日续）：「我的投稿」`/me/parts`**（[src/app/me/parts/page.tsx](src/app/me/parts/page.tsx)）+ `deleteModPart` + `/me` 菜单行（`modPartsIndex` 门控）+ shot-routes 路由表 16→17。**真登录流程跑通并截图看过**：headless 浏览器走 app 自己的登录表单（原生 value setter + input 事件喂 React，再 `button.click()`）→ 跳 `/me` 且菜单出现「我的投稿」→ 列表页两条行状态文案/授权档/有无模型文件/效果图数/时间全对，按钮按状态给（draft→发布上架、published→撤回为草稿）→ **真点一次「发布上架」**：卡片就地翻转，服务端复查 `status=published`、游客列表当场多出一条。
- **这一段抓到并修掉一个真缺陷**：`/me/parts` 是静态预渲染（`○`），我最初在**渲染期同步读 `pb().authStore`** 判登录 → **SSR 把"未登录"烘进 HTML**，已登录也显示「请先登录」。改成 effect 里 `persistedUserId()`（直读 localStorage，首挂载就有值；`sessionUserId()` 在水合前恒 null，pocketbase.ts:237 注释在案）+ 三态渲染（null=正在读取）。另一次"仍是请先登录"是**我的测试脚手架错**（手工写的会话形状缺 `record`、键前缀没核对），换成真登录才见真相——**假会话造出的假阴性差点被我当成代码没问题**。
- 探针账号与两条改件行已全删（游客条数复查回到 1）；`next start`/headless Edge/profile 与临时件已清，:3100/:9222 空闲。

## 待发版（2026-11-04 · M1-e 第一段）—— 设计师上传表单 `/publish/mod-part` 跑通



- **新路由 `/publish/mod-part`**（[src/app/publish/mod-part/page.tsx](src/app/publish/mod-part/page.tsx)）：选 .glb（≤32MB 当场拦、非 .glb 当场拒）→ 权属三句 + 显式勾选（决策 4，不勾不能提交）→ 授权三档默认「仅在线体验」且把"别人能拿到什么"写在标签下（D1）→ 标题/简介/品类 → 适配机体多选（真数据，`listKitsForPicker()`）→ 效果图 ≤6 张。提交顺序 = 票据 → 直传 OSS → 建 draft → 效果图 → 机体链接，**失败不回滚已成功的部分**，toast 说清缺哪块、回哪儿补。
- **写路径落在 [src/lib/api/modparts.ts](src/lib/api/modparts.ts)**：`requestGlbTicket / putGlbToOss / createModPartDraft / attachModPartPhotos / listMyModParts / setModPartStatus`。**刻意不做 mock 回落**——上传每一步都要真后端，假成功比拒绝更坏。`authorId` 一律不写（服务端钩子盖）。
- **M1-e 后端配套（e1）**：迁移 `1793770003` 放开 `mod_part_kits` 写规则到登录用户 + 钩子职责三（**这张表没有 authorId，归属必须查父行**：create 查新 partId、update 新旧两个都查、delete 查该行；父行查不到也拒）。⚠ 我第一版把判定写成顶层函数 `ownsPart()`，正是 LESSONS §八.8「顶层函数在 handler 里 ReferenceError、mock 整文件求值测不出来」——改成三个 handler 各自内联，并加一条**源码级断言**（顶层不得出现函数定义）把这条路堵死。
- **两处自查抓到**：① 品类 chip 里同时出现「不选」和「全部」——`buildConfig.categories` 本身含「全部」（筛选行语义），投稿表单要过滤掉；**看截图才发现的，代码 review 时没抓到**。② `useToast()` 返回 `{ show }` 不是函数，写成 `toast(...)` 直接 14 个 TS 错。
- **验证**：`verify:m1` 扩到 **30 条断言全绿**（新增机体归属四条拒绝路径 + 游客可读链接）；钩子契约测试 14 → **25 例**；`npm test` **128/128**；`tsc` 0 错；**删掉 `.next` 从零重跑 `npm run build` ✓**（第一次构建时 3100 上残留 dev 子进程没杀干净 = 红线1 的 dev/build 共存，结果不算数，已杀 PID 后重跑）；截图两端我自己看过（390 与 1200，`lemo-shots-m1e2/`）。shot-routes 路由表 15 → 16。
- **本段未完成（明说）**：**「我的投稿」界面没做**——`listMyModParts` / `setModPartStatus` 两个 API 已就位，但设计师现在**存了 draft 却没有地方点"发布"**，等于上传闭环缺最后一环。这一段做完之前 M1-e 不算完成，也不该发版给真实设计师用。另：效果图走的是原生多选一次性提交（展柜同款 `MultiPhotoPicker` 要接 `usePhotoEditState` 且改件没有"封面"语义，留到投稿界面一起做）；表单在浏览器里的整笔点击流未实测（各段分别验过：路由 12 断言、REST 30 断言、云端 13 断言）。



## 待发版（2026-11-01 · M0-a + M0-b）—— 改件索引：四实体 schema + 列表/条目/主页三视图

> PLAN v2 §5 的 M0 前两件事；数据由运营手工灌入（录入界面在 M1），第一位设计师入驻 = M0 第三件事（王睿侧）。

- **M0-a schema+契约**：迁移 `1793600000` 建 `kits`（只存事实零 3D 文件）/ `mod_parts`（glbKey=OSS 对象键不进 pb_data；效果图 FileField 与 posts 同款三档；hidden 行游客侧由 list 规则拦）/ `mod_part_kits`（text-ID 链接表+唯一索引，本仓不用 RelationField 的约定延续）/ `shops`（platform select + url，M0 无计数列）。types/schemas(严格枚举)/config(三档 meta+渐变池+`featureFlags.modPartsIndex`)/api(`getModPartCatalog()` 一次拉全目录读端 join，mod_parts 豁免 withId 保 join 键——两处决策均文件头注留痕)/mock(3+3+2 梯度演示值) 全落。
- **M0-b UI**：`/mod-parts` 列表（RSC 全量→client 本地过滤：SearchInput + 机体 ChipRow + 授权 ChipRow + `.lm-note` 瀑布流卡白嫖桌面覆盖层）；`/mod-parts/[id]` 条目页（React.cache 去重 + generateMetadata + lm-gallery 三档画廊/灯箱只吃 urlFull + 适配机体 chip 深链回列表 `?kit=` + 去哪买外链面板 + 授权档说明含 §3-2 技术真相三句）；`u/[handle]` 条件第三 tab「改件」（小店外链+改件卡，无数据不出 tab）；首页官方面板顶部入口卡 + `/me` 菜单行（均 flag 门控）。**全站首例 `<a target="_blank">`，rel="noopener noreferrer" 断言过**。shot-routes 路由表 13→15。
- **验证（本地，发版后须生产复验）**：tsc 0 错；87/87 用例；`next build` ✓；本地迁移应用（四集合游客 list 200、14 闸门文案未动）；截图 60 张两端各看过（列表 390/1200、详情 1200、主页 tab 在位）；结构断言：改件 tab 面板双店双件、外链 rel 正确、首页入口卡在官方面板且全站唯一。**已知边界**：mock 值仅离线演示；flag 回退=翻一行重构建（编译期常量，与既有 flag 同款）；改件 tab 无 `?tab=` 深链（未设计不进）。

## 待发版（2026-11-03 · M0-c/M0-d）—— 改件并入预拼装「全部」+ 改件品类轴 + 上传投稿占位入口

> 王睿令：改件门类分在预拼装「全部」分类里、沿用预拼装卡片设计、预拼装页加上传投稿入口；`/mod-parts` 列表页退役（308 → /build），条目页保留（外链/sitemap 稳定）。

- 预拼装 `/build`：「全部」= 改件卡（新主打排前，`ModPartBuildCard` 与 ModelCard 同视觉语言：角标=授权档、meta=设计师/适配机体/效果图数）+ 型号卡混排；搜索同时命中改件；`?kit=<id>` 深链打开改件库并按适配机体收窄（条目页"适配机体"chip 的落点，改档走改件分类面板）。
- **筛选行终形（11-03 王睿第七轮定稿，修正第五/六轮两处理解偏差）**：`[全部] [改件] [品牌] [看过] [我的收藏]` 五枚并列、四枚模块互斥。**「全部」有两层且含义不同**——顶层那枚 = 两库全部内容混排（并总清两库细分档）；改件/品牌面板里那枚「全部」= **本库的全部**（只清本库档，不回混排）。**细分档只筛选、不顶替库名**：chip 恒显示「改件」/「品牌」，选完档**面板自行收回**、画面回到该库；再点该库 chip = 重开面板（高亮停在当前档＝非颜色信号）。两库的档**各自独立记忆**（切库不清对方）。改件与品牌共用同一根品类轴（高达/机甲、手办/雕像、军事、汽车、原创），改件不再按机体分档；「看过」= 本机有拼装存档的型号（由「我的」更名）；上传入口只在改件模块内；不带数量括号与小图标。
- **改件品类字段上数据面（第七轮，走 §四 11 站）**：`mod_parts.category`（select 单值、选填，未标行只进「全部」）——迁移 `1793686400_mod_parts_category.js`（幂等 add + 回滚 removeByName）；types/schemas/api 组装/mock 梯度值/卡片 meta/条目页「分类」chip 全链打通。**枚举值两处同步**：迁移 values ↔ `buildConfig.categories`。条目页「适配机体」退回纯信息展示（不再是 `/build?kit=` 链接），深链改 `/build?cat=<品类>&lib=改件`。⚠ 本地实证：`pb_migrations` 是**烤进镜像**不是 bind mount，加完迁移必须 `docker compose build pocketbase` 再 up（只 restart 不会应用，字段静默不存在）。
- **筛选状态机抽成纯函数 + 上锁**（`src/features/build/filter.ts` + `tests/build/filter.test.ts` 14 例）：第四轮三个缺陷全部出自"chip 各自 set 多变量、谁在看哪库没有唯一真相"，故把 reducer 与 `modelsVisible/partsVisible` 判定搬出组件，UI 只 dispatch；单测覆盖"任何组合下型号列表都在""改件只在型号专属档让位""面板互斥""深链不锁空库"四条不变量。
- 上传投稿入口：改件库内 soft 通栏按钮（第四轮起只随改件库出现），点击 toast「通道即将开放」占位（M1 做真上传）；**入口只随 flag 显隐、不随索引空隐藏**（第一个投稿从这里来）。
- **代码自查（11-03 应王睿令，修三缺陷 + 收口）**：① 「我的/我的收藏」曾把库静默切到品牌 → 改件库内点它两库全空成死路；② 分类面板 `items.length > 1` 才渲染 → 库内无分类时点 chip 零反馈且没有复位落点；③ `?kit=` 未知机体只校验 flag 就锁进空改件库，改为校验 id 真实存在；④ 复位逻辑三处重复收成一个 `resetToAll`、`showUpload` 更名 `modPartsOn`（它管的是整个改件域不是按钮）、去掉必填 props 上的 `?? []` 假防御。第五轮起：状态机整体搬进 `filter.ts` 纯函数 + 13 例单测（原 ①② 类缺陷由不变量测试上锁：四枚互斥、面板只在两库档存在、深链未知值不锁档）。坑入 LESSONS §2.33。
- 回收：首页官方面板入口卡与 /me 菜单行删除（预拼装底导即入口）；sitemap 去列表 URL 留条目；flag 注释更新回退语义。
- 修出一个真 bug（本地实证）：PB 文件字段回数组 `[]`，`modPartRowSchema` 曾以 textOpt 声明 `effectPhotos` → 整行被 parseRows 静默丢 → 改件卡死活不出现；修法=文件列不进 schema（postSchema 先例），坑入 LESSONS §四。
- 验证：tsc 0 错 · 87/87 · 本地 PB 灌真实验证行走通全链（kit/part/link/shop 建→join→条目页分节全渲染→外联小店面板→308 重定向→mock id 诚实 404），截图两端目验后验证行已删、栈已撤。
- **验证收口（11-03 第七轮 + 自查轮 + 语义修正轮，全绿）**：tsc 0 错 · 单测 **103/103**（`filter.ts` 16 例不变量，含"跨库投递被拒""面板全部=本库全部""切库独立记忆""panel 只在两库档为真"）· `next build` ✓ · `verify:3d` 11/12（水口徽标既有常态）· **E2E 三轮**：互斥矩阵 26/26、第七轮语义 14/14、修正复验 11/11（chip 不被档名顶替 / 选完档面板自收 / 面板「全部」= 本库全部不回混排 / 顶层「全部」总清 / 切库各自记住上次的档 / 连点「看过」回全部 / console 0 error）· 迁移在本地 PB 实读回五值枚举 + 演示行已回填 `高达/机甲`。
- **自查第二轮（11-03 应王睿令「每次写完代码自查一遍」，五处收口）**：① reducer 会接受**跨库投递**（品牌面板发改件档）→ 产出 `view=改件` 却带品牌档的自相矛盾状态，加"只认当前模块自己面板"守卫 + 单测；② 迁移注释写"加索引"而代码没加，且 `collection.indexes.push()` 在 PB 是活视图代理**不生效** → 改 `1792343520` 先例的"读成普通数组 → 整体赋回"写法；③ 条目页深链硬编码 `"改件"` 字符串 → 改 import `PARTS` 常量（filter.ts 无 React 依赖，RSC 可安全引用）；④ `initialFilter` 的 JSDoc 参数取值域写的是英文 `"parts"|"brand"`，与实际枚举（改件/品牌）不符 → 修正；⑤ 死路风险复核：flag=false 时 `view` 能否落到 PARTS？chip 不渲染 + `partsEnabled=false` 已拦 → 判定为不会发生，只补注释不上锁（防"给不会发生的问题上锁"）。
- **自查第三轮（语义修正后，抓到一处状态泄漏）**：`pick-view` 对已选中的「看过」「我的收藏」再点一次会走"开/收面板"分支，把 `panel` 在无面板的档上置真（UI 靠 `view` 兜住才没露馅，但状态机自己说谎）→ 改为型号专属档再点 = 回顶层「全部」，并补两条单测（含不变量"panel 为真时 view 必是改件/品牌"）。另核：跨库投递守卫、`activeCat` 单一读态入口、`CATEGORY_ITEMS` 提到模块级只算一次、无新增定时器/请求/资源面。

- **验证缺口（明写不装）**：本地 PB 库缺 `idx_mod_parts_category` 索引——该迁移在本地已标记应用过、编辑同文件不会重跑，且 0.40 无 `/api/db-queries` 可改 `_migrations`。索引正确性改由**一次性空库容器**验证（字段 + 四条索引全部建出）；生产首次发版会走全新应用、索引会建出。本地 M0 量级（1 行）无索引不影响结果。




## 已发布（2026-11-01 · `98f6a6f` + `90ae0fe` + `b992243` + `a5a6c50`）—— 中期规划 v2 收口 + 阶段 0 基建过闸（压缩 / CDN / GLB 指针）

> 三层叙事收口：第一层产品方针（改件=预拼装新主打、设计师自传+看板+外链、效果图自拍、支架摆位、机体自选、展柜标签）、第二层技术结论（OSS/CDN/管线/看板）、第三层执行清单（阶段 0/M0–M4）。真相源 `docs/PLAN.md` v2；D1–D4 按建议定案（王睿保留后期修改权）。

- **阶段 0 四项全绿（生产实测）**：① 桶 ACL 收回公共读（匿名 PUT 403 / GET 200）；② CDN `assets.lemo67.com`（大文件下载档、仅内地）回源 OSS 桶 `lemo-assets-hb2`——首访 MISS / 二访 `TCP_MEM_HIT`、ETag 与桶 md5 一致、**4 并发合计 30.7 MB/s**（VPS 基线 0.43 MB/s）；③ 主域压缩 `encode zstd gzip { flush_interval -1 }`（api 块不动保 SSE）——HTML **57,034→10,036 B（-82%）**、SSE 首字节 0.123s 不受影响；④ GLB 指针 `NEXT_PUBLIC_ASSETS_BASE` 内联生效——浏览器 resource timing 实测 GLB host=assets 域、**66–75ms**，工作台整页画面亲眼验过（shot-routes 52 张 + 生产同构镜像）。
- **外运构建链扩四键**：deploy.mjs 取键正则与 build-arg、Dockerfile ARG/ENV、compose web build args 同步补 `NEXT_PUBLIC_ASSETS_BASE`（`b992243`）；**compose args 子键缩进坑**——插成 `build:` 同级键被服务器 compose 校验拒（DEPLOY_EXIT=93），归位 8 空格 + 本地先过 `docker compose config` 再提交（`a5a6c50`）。
- **10-31 前置试验（OSS 直链）**：单拉 9.64s/0.47MB/s → **0.36s/12.8MB/s（27×）**、4 并发合计 13.25 MB/s、md5 三处一致——"下载流量不过 VPS"从推断变实证；该结论是阶段 0 的立项依据。
- **RAM 策略事故闭环（含两次自我误诊撤回）**：403 文案 `The bucket you access does not belong to you` = 权限不足伪装；真凶 = **rclone copyto 的预检查请求被隐式拒后中止，PutObject 根本没发出**——备份链全程健康（当晚同步 Copied 22.9 MB 新 zip）；管线上传一律 `copy` 目录形。坑入 LESSONS §九 四条 + CLAUDE.md 红线 13。
- **搭车**：`90ae0fe` = 另一会话的回收站 cron 修复（`RETENTION_DAYS` 移进 handler 体内，PB 隔离作用域第三种形态：顶层 const 同样 ReferenceError），经用户当轮点头单独成提交以满足外运干净工作区前置。
- **验证与清理**：三查双 ✓ ×三轮发版；冒烟三发 200；本地栈临时起验后 down、headless 实例与 profile 已清。**已知边界**：HTML/JS/API 仍走 VPS 3 Mbps（压缩缓解、天花板仍在）；CDN 免费证书 3 个月有效期 → 续期任务入 TODO §6（约 2027-02 初）；私有桶+签名 URL 形态留 M1。

## 已发布（2026-10-28 · `f05ba85` + `bf5c19a` + `2f6b10d`）—— 阶段2 域名 + ICP 备案 + HTTPS 切换上线，并收口公网直连

> 用户口述需求原话「lemo67.com 我的域名 icp 备案下来了，如何让域名指向我的网站」。
> 备案是全站基建的总堵头（CDN / OSS 国内节点 / 微信 / 支付宝 / 短信的共同前置），2026-10-28 解除。
> **先纠正一个概念：备案 ≠ 解析。** 备案只解决"80/443 允许对外"；域名可用还要 DNS A 记录 + 云防火墙放行 + 反代接住，三件事各自独立、缺一各样症状。

- **分流定稿 = 子域名，不是同域路径**（推翻 `docs/DEPLOY.md` §9 旧预告）。旧预告写 `handle /api/* → pocketbase:8090`，而仓里 Next 自己有 [/api/turnstile/verify](src/app/api/turnstile/verify/route.ts) —— 照它做会把**注册的人机验证静默转给 PocketBase**，且前端按状态码分叉后会显示成「请先完成人机验证」，把排查方向带去查 Turnstile 而不是查反代。现：`lemo67.com` → `web:3000`（主域下所有路径归 Next，一条路径规则都不写）、`api.lemo67.com` → `pocketbase:8090`、`www` 301 归主域。子域由主域备案覆盖，不需单独备案。
- **反代 = Caddy，用 compose `profiles: ["proxy"]` 门控**。生产启用 = 服务器 `.env` 里 `COMPOSE_PROFILES=proxy`；本机不带该值则 caddy 完全不参与 `up/down`（实测 `docker compose config` 里 caddy 出现 **0 次**，开发形态零污染）。`deploy.mjs` 读同一份 `.env`，**脚本零改动**就能带上它。证书落命名卷 `caddy_data`/`caddy_config` → 「永不 `down -v`」纪律的范围从 `pb_data` 一个卷扩到四个。
- **trustedProxy 按 PB 0.40 的真实形状注入**（`settings.trustedProxy` 早已不是早期版本的 CIDR 字符串，而是 `{headers: string[], useLeftmostIP: boolean}`，`backend/pb_data/types.d.ts:14046` 查证）。env 驱动：`TRUSTED_PROXY_HEADERS=X-Forwarded-For` → setup.mjs 步骤5 注入，空值整段跳过（本机零影响）。**`useLeftmostIP` 写死 `false`** —— Caddy 在 XFF 末尾追加它看到的对端，最右端才是真实访客；取最左端等于信任客户端自填的头。
- **⚠️ 上一条欠的安全账，本批用 `2f6b10d` 还清**：compose 两处 `ports:` 加前缀 `${HOST_BIND:-127.0.0.1}` → 公网 `:3000`/`:8090` 一律拒绝，入口只剩 caddy 的 80/443。**不收口 = 绕过反代直打 8090 就能自填 XFF 伪造匿名浏览去重键**（帖+日+IP 三键）。做成变量而非写死，是因为 LESSONS §八.41 那条"本机复现生产破图"的配方要求浏览器用 LAN IP 打文件直链；默认值方向 fail-safe——不设 = 安全。
- **`.dockerignore` 必须同步排除 `proxy/`**：web 镜像 Dockerfile 是 `COPY . .`，漏写的症状不是报错而是"改一行 Caddyfile 白送一次全量 next build"（§1.8 同源教训）。Caddyfile 由 compose 以宿主目录 bind mount 进容器，本来就不该进镜像。
- **Caddyfile 刻意不写 `encode`**：PB realtime 走 SSE（`/api/realtime`，`ThreadSection` 楼层 append 与 `BanKickListener` 都订阅），压缩会把事件流攒进缓冲区且**零报错**。Go 的 `httputil.ReverseProxy` 对 `text/event-stream` 本就逐块直 flush，不需要 `flush_interval`。
- **deploy.mjs 两处 ssh 探针加固**（切换当晚一次瞬时抖动白跑一整轮发版换来的）：`sshOnce` 加 `tries` 参数（2s/4s 退避，同步等待用 `Atomics.wait`——脚本全程 `spawnSync` 串行，异步 sleep 在这些位置用不上），只给**点火前的只读探针**用：读 `NEXT_PUBLIC_*` 那发失败=整轮作废（本批真踩），**续接探测那发失败更危险**——返回 null 会被判成"远端空闲"而重复点火，正是 §八.39 双镜像并行饿死整机的成因；现在探测三发全灭直接 `exit 2` 拒绝点火，绝不猜"空闲"。点火那一发**故意不加** tries（重发才真会重复构建；失败后重跑脚本会由探测逻辑自愈）。
- **验证（全部生产实测，非推理）**：
  - 切换前闸门：`caddy validate` 在服务器上跑 `Valid configuration`（这是本批唯一没在本地实跑过的东西，本机 Docker 当时没起）；`nslookup` 三条 A 记录生效；防火墙 80/443 用**对照法**量的——`8888`（未放行）= 8 秒超时丢包，`80/443` = 2.1 秒**拒绝连接**（RST 进得来、只是没进程监听），两种形状可区分。
  - 跨源可达：打生产 8090 的 OPTIONS 预检回 `Access-Control-Allow-Origin: *` + 全方法，PB SDK 走 localStorage 的 Bearer token 不用 cookie → **子域名方案不需动 CORS 配置**（这条在定方案阶段是假设，发版前实测掉了）。
  - 域名侧：`https://lemo67.com/` 200、`http://` 308→https、`www` 301→主域、`api/health` 200（不带 `-k` 走真证书校验）、`/_/` 200、人机验证空 token **400** / 假 token **403**（分流正确 + 容器到得了 Cloudflare）。
  - **照片直链**（§八.41 那条教义在换域名后的必验闸门）：首页 HTML 里 **54 处**全指 `https://api.lemo67.com/api/files/…`，残留旧 IP **0 处**；抽一条实打 = 200 / `image/webp` / 103KB。收口端口后复测仍 54 处，逐条同量法。
  - **真实 IP 四发对照**（证明 trustedProxy 真的生效，而不是"数字变了"）：我的 IP `6→7`；同 IP 重打不变（去重生效）；**伪造 `X-Forwarded-For: 8.8.8.8` 不变**（取最右端生效，头伪造无效）；从服务器用 `--resolve …:443:127.0.0.1` 这一源再 `7→8`。最后一发才是判据——若 trustedProxy 没生效，前两发与这发会全部折叠成同一个 caddy 容器 IP，`7→8` 那一步就不可能涨。
  - SSE 通道：`/api/realtime` 首字节 **0.100s**、`content-type=text/event-stream`、立刻收到 `PB_CONNECT` + clientId → 反代没缓冲事件流。
  - 视觉：无头 Edge 出图 1280 与 390 两幅，三张真实照片加载正常、无图卡正确回落线描占位、公告横幅与点赞数在位，console 0 条；收口端口后重拍与收口前一致。
  - 收口后宿主监听面 `ss` 实证：`127.0.0.1:3000`、`127.0.0.1:8090`，`0.0.0.0`/`[::]` 上只有 80/443；服务器本机 `curl 127.0.0.1:8090/api/health` = 200（自检路没断）。
  - 发版日志判读：三查两行全 ✓、`Server started at`、`✓ 14 个业务集合齐备`、`✓ 设置注入：appURL=https://lemo67.com · … · trustedProxy=X-Forwarded-For(取最右端)`、`Ready in`。
  - **资源账**（2C2G 加第四个服务的真实代价，`docker stats` 实测）：caddy **21.66 MiB / 1.25%**；整机 1736MB 里 used 930MB、**avail 621MB**；load 0.02。加得起。
- **⚠️ 三条未验，别当已完成**：① **真实注册闭环** —— Turnstile 的 hostname 白名单只有"从新域名发出的 token"才会触发校验，上面那发 400/403 证明不了它（挂了的症状是「请先完成人机验证」，CF 后台会写 hostname 不匹配）。② **验证邮件实发** —— `appURL=https://lemo67.com` 已由 setup 日志直出，但没实发一封；跑闭环要超管凭据。③ **realtime 真实广播** —— 只证了通道不被缓冲，没做"两个浏览器 A 发评论 B 即刻见"。
- **现场事实两条（排查时会用）**：① **LE 签发会卡在"出境"**：`http-01` 应答全部成功（反证 80 对外可达 + 分流正确），但服务器**出站**访问 `acme-v02.api.letsencrypt.org` 反复 `TLS handshake timeout` / `http2: timeout awaiting response headers`，finalize 与下载链拿不到 → 症状"解析对、80 通、https 就是没证书"，与配置错长得一模一样；`docker compose restart caddy` 催一轮立刻签成（Caddy 本会 60s 自动重试、最长 30 天）。② **ZeroSSL 备援已废**：日志里 `HTTP 422: caddy_legacy_user_removed (code 2977)` 是 ZeroSSL 停掉了给 Caddy 的 legacy EAB，属外部事实不是本地错，实际只有 LE 一条路。
- **还挂着**：公安备案（ICP 下来 30 天内，beian.mps.gov.cn）+ 页脚挂 ICP/公安双号；云控制台那两条 3000/8090 入方向规则建议删掉做纵深防御（代码层已自己站得住，那是"哪天 `HOST_BIND` 被误设也进不来"的第二道）；`/_/` 想再收紧就在 Caddyfile 的 api 块加 `@admin path /_/*` + `remote_ip`。
- **文档同步**：`docs/DEPLOY.md` §1 编排图 / §3 环境变量表与反代注意 / §7.3 上线闸门 / §7.4 双地址表 / §8 运营手册入口 / **§9 整节从"预告"重写为六步落地 + 七条闸门** / §9.3 收口记为已做；`docs/OPERATIONS.md` §一 资产表 / §三 闸门 / §五 安全面 / §七 症状表 / §八 换成上线后的事实；`docs/LESSONS.md` §八 新增「上域名反代四坑」、§五.16 新增「判 CRLF 的可靠姿势与未展开变量同族坑」。

### 本批自己踩的两个方法错（都写进了 LESSONS，这里留个索引）

- **`cat -A | grep -c '\^M'` 判 CRLF 会假阳性**：GNU grep 的 BRE 对 `\^` 语义未定义，那次数出"15 处 CR"实际两侧 CR 字节数都是 **0**。可靠判据三条：`tr -cd '\r' < f | wc -c`（字节计数）、`grep -n $'\r' f`（行号）、`git ls-files --eol`（仓库级）。§五.11 教的 `cat -A` 是给人眼看行尾 `$` 的，接进 `grep -c` 就是拿它当量具。
- **`grep -c` 数的是行数不是次数**：收口后复测照片直链，`grep -c` 报"1"差点让我报成从 54 退化到 1 —— 首页 HTML 基本是一整行。换回 `grep -o | wc -l` 才是 54。**前后对比必须同量法**，否则自己造假警报（同族：§八.45②「断言空过」）。


## 未发布（2026-10-27 · 第二批）—— 通知已读游标上服务端（换设备不再重报未读）

> 用户口述需求原话「现在每换一个设备消息就会重新弹出，给出解决方案」。病根是批次14 铃铛徽标的「已读基线」落在 localStorage（`lemo.notifications.seen.<uid>`）——换设备=本机无基线=把全部历史通知当新未读重报，这条代价当时就登记在注释里，现在兑现。

- **落点选择（一次改判）**：原定 `users.notificationsReadAt`，核查后否掉——`users` 的 list/view 是**公开读**（迁移 1792343522 `up` 段刻意放开，官方主页按 handle 查人 + 评论作者名覆盖都依赖它），挂上去等于公开"任意用户上次看消息的时间"。改为新集合 **`user_prefs`**（迁移 1793500000）：`ownerId` + `notifReadAt` + UNIQUE(ownerId)，list/view/create/update/delete 全 = `登录 && ownerId=本人`。客户端可直接写（不动 `guard.pb.js` 特权回滚名单，本表字段无任何权限语义），`notifications` 行依旧只有钩子能写。
- **双写降级**：`markNotifsSeen()` 先同步写本机兜底（徽标当场归零，不等网络）、再写服务端游标；`getNewNotifCount()` **游标优先取服务端**，读不到才回落本机值，两处都没有才"数全部"。⚠️ 明确不把服务端游标写回 localStorage 当缓存——缓存正是这次的病根（另一设备置的已读在本机看不见）。
- **游标格式沿用实测纪律**：存 PB 空格形 UTC 串（`YYYY-MM-DD HH:mm:ss`），与 `notifications.created` 的过滤界同型——`pbDateTime` 注释里那张四值表证明其它写法全是 HTTP 200 但静默少算。UNIQUE(ownerId) 是"懒建 + 之后更新"的幂等前置：没有它，两端并发首写会留下多行、读到哪一行不确定（= 徽标忽亮忽灭）。
- **顺带登记的安全项（本轮未修，见 [`docs/TODO.md`](docs/TODO.md) §2）**：核查权限面时发现 `GET /api/collections/users/records` 匿名返回 `isAdmin/isBanned/bannedUntil/verified`，本机实测读出 `admin1 → isAdmin:true`，即**管理员 handle 可被任何人枚举**（email 没漏，`emailVisibility=false` 生效）。不能简单打 `hidden=true`：PB 对非超管一律隐藏，而后台准入正依赖客户端读本人 `isAdmin`（`api/admin.ts` 头注 L16），需要先给"本人"开一条能取自己特权位的通道。用户决定先记账不动。
- **验证**（本机 dev PB；dev 服务与 PB 进程均需重启才让新迁移生效——`migrate up` 改的是 DB，跑着的 serve 有 schema 缓存）：
  - 数据层七连：重启日志直出 `[migrate user_prefs] user_prefs 就绪`；匿名 list = **0 行**（200-空，§八.26 语义）；本人首查无行→懒建→读回 `2026-10-27 09:00:00`；同 ownerId 二次 create 被 UNIQUE 拒（400 `validation_not_unique`）且仍只 1 行；游标界生效（全量 8 / 游标后 0）。
  - **换设备验收（就是用户报的那条）**：suzaku 首页徽标 8 → 进 `/notifications` 置游标（服务端游标推进 + 本机兜底同值）→ 回首页徽标消失 → **删掉全部 `lemo.*` 键（只留会话两把）模拟新设备并重载**：首页确实发出一条 `user_prefs` 游标读 + 一条计数读，徽标**仍不亮**、铃铛 aria 回到「消息通知」（旧行为这里是 8）。
  - `tsc --noEmit` ✓ / `npm test` 87 ✓ / build 未跑（dev 占 .next，红线 1）。
- **上线后的一次性现象（不是 bug）**：已有用户各设备的服务端游标行还不存在，第一次进首页会按"数全部"报一次真未读（本机旧基线不再权威）；进一次消息页后写入游标，此后所有设备一致。
- **资源账**：首页每次挂载 +1 条 `user_prefs` 单行读（走 UNIQUE 索引，per-page=1 不取正文）；徽标岛屿的重挂载/防抖策略不变。
- **发版**：本批含新迁移，**必须发版**才生效（`pocketbase serve` 启动时自动应用）；上线后打一发游客 `user_prefs` list 探针（期望 200-空）。


## 未发布（2026-10-27）—— 图片切换提速 + 所有主图右上角「查看原图」

> 用户口述需求原话「目前帖子/展柜内切换照片新照片加载慢，所有照片在右上角增加查看原图功能，新照片默认加载压缩过的」。三件事都落在**展示侧**，零迁移、零新列、零钩子。

- **主图不再 lazy**：`Cover` 新增 `eager`（默认 false → 列表卡/头像零回归），主视口图 `loading="eager"` + `fetchpriority="high"`。此前主图也吃 `loading="lazy"`，当帧要看的内容被排进交集之后。
- **展示档预取**（`src/lib/image.ts` 新增 `preloadPhotoTiers`）：帖子详情与展柜详情抽屉进入即预取**相邻两张** 1080x0；用户**真的翻过一张**（`engagedRef`，换藏品时重置）才补齐其余。**原图永不预取**——灯箱仍是全站唯一原图出口，替访客预取九张原图等于凭空多下几 MB。
- **右上角「查看原图」角标**（新组件 `components/ui/PhotoOriginalAction.tsx` + `lightbox.css` 的 `.lm-photo-frame` / `.lm-photo-zoom`）：帖子单图、帖子多图、展柜详情抽屉三处主图统一挂上；`stopPropagation` 保证点角标不会二次触发整图 onClick；无障碍名带序号（「查看第 N 张原图」）。**没有真实照片（预设渐变封面）不给这个入口**——没原图可看就不摆按钮。三档纪律里「默认压缩、原图按需」此前只靠点整张图发现，看不见等于没这个功能，这是本条的动机。
- **实测数据**（本机 dev PB，临时造三图帖 + 两图藏品，验完删；面板 `innerWidth=430`）：
  - 挂载即预取：三张 1080x0 全部进入 resource timing，而缩略条 640x0 **一条都没发**（在视口外，lazy 正常省流）；`full`（原图）请求数 **0**。
  - 切换成本：点缩略图后主图换源，两条新条目的 `transferSize=0 / encodedBodySize=0 / duration=3–4ms` → 命中缓存，零下载。
  - 原图按需：点角标开灯箱之后才出现 `full` 请求（此前恒 0）。
  - 不伸缩回归：主图框高 447px 在三张不同比例图（780×1688 / 1280×900 / 1280×~900）之间切换**恒定不变**；1280 同源 iframe 内 511×638 恒定、`scrollWidth==clientWidth` 无横向溢出。
  - 角标几何：58×44（触控下限 44 ✓），距框上/右各 8px（space-2），完整落在图片框内；字号走 `--lemo-fs-meta`、圆角走 pill Token。
- **新登记的成本（本轮未改，实测暴露）**：灯箱一开，图集**所有**原图都会发起请求（三图帖 = 3 条 full，两图藏品 = 2 条）。这是 YARL 的邻接渲染 + 面板可见性叠加所致，属既有行为（多图批次上线时还没这个观测手段）。九张原图一次性下载在弱网下是真开销，要治得给灯箱做窗口化——留待你定优先级。
- **闸门**：`tsc --noEmit` ✓ / `npm test` 87 测 ✓ / `npm run build` 未跑（dev 占 .next，红线 1）。
- **顺带查出的环境事故（不是代码 bug，但值得记）**：验证时发现 `:8090` 被另一会话 12:40 起的探针容器 `lemoprobe-pocketbase-1` 占着，其镜像构建于 2026-10-23、**不含 `1793400000`**，于是 `posts.photo` 在该后端仍是单文件——产品三步写传三张会被**静默截断成一张**（P-I4.3b 现场复现），昨天的测试帖与展柜行也"看起来消失了"。经用户同意：`docker stop lemoprobe-pocketbase-1`（容器与 volume `lemoprobe_pb_data` 保留，`docker start` 即回；`unless-stopped` 策略下不会被 Docker Desktop 再自动带起）+ 起本机 `pocketbase.exe serve`（`backend/pb_data`，迁移齐全，13 条帖的 `photo` 全部是数组、`shot_e2e_mvox901a` 两图完好）。**教训：本机排障第一步应该是 `netstat -ano | grep :8090` 确认谁在服务，别把"数据消失"当产品 bug 查**——CLI 管道报错只说明 context 指向 Docker Desktop，不代表引擎没在跑。


## 未发布（2026-10-26 · 第二批）—— 发帖自动草稿：不明原因退出不再吃掉写过的字

> 用户口述需求原话「用户在发帖子的时候，遇到不明原因退出，自动存到草稿箱里」。四项定调（选择式提问）：**本机快照 + 服务器草稿双写 / 文字进草稿、图片不保并当场说明 / 进发布页自动回填 + 顶部一条提示 / 草稿箱同一列表按 modNote 有无区分文案**。零新增集合、零新列（复用迁移 1793132800 的 `status=draft`），零钩子改动。

- **两层兜底各防各的事故**（`featureFlags.postDraftAutosave` 一键全关）：① 本机快照——字段变化防抖 **1.5s** 写 `lemo.post.draft.<uid>`（`storageKeys.postDraftPrefix`）。这一层存在的原因是 `pagehide` 在崩溃/杀进程时**经常不触发**，只靠"退出时保存"= 恰恰在最需要的时候失灵。② 服务器草稿行——停止输入 **20s** 且内容指纹变了才 upsert 一行 `status=draft`（进「草稿箱」，跨设备可见）；`pagehide` 再尽力补一脚（那趟 fetch 大概率被掐，本机那份一定落得住）。
- **数据链**：`core.serializeDraftPost`（= serializePost + `status:'draft'`，与 `serializeNewPost` 只差状态）；`posts.saveDraftPost` 三条守门语义——查无行→建行 / 已有行且 draft→只更新正文列（body 不带 status，计数同 `savePost` 剥离）/ **已有行但不是 draft → 整笔跳过**（编辑线上帖时半截内容绝不能被自动贴上去）；`isDraftOnServer` 供恢复时探路；`dropServerDraft` 复用作者硬删。快照字段一律防御性收窄（草稿箱表单草稿同款），标题正文全空当无草稿。
- **图片明确不进草稿**：File 进不了 localStorage，九张 dataURL 顶穿 ~5MB 配额等于**整份写失败**，所以只保文字，恢复提示与落盘状态行两处都写清「图片不在草稿里，需重选」。
- **「发布」不走后门**：自动草稿点发布 = 新建 `status=published` 行 + 删掉影子草稿，而不是原地把 draft 改成 published——`moderation` R6 只放行 `draft→pending`（防自恢复/跳过复审），服务端策略不为便利让路。探针实证这条前提（见下）。因此编辑态里自动草稿的按钮/标题改成「发布 / 继续草稿」，而被管理员退回的稿件（有 modNote）仍是「保存 + 草稿箱重新发布」那条复审通道，两件事不混。
- **幽灵草稿防线**：提交一开始就置 `draftBlockedRef` 并作废待发定时器——否则发布成功后那发延迟的 20s 写会把刚删掉的影子草稿再 upsert 回来。失败回落：没落地就恢复自动保存，用户接着改的内容仍然受保护。
- **身份收口（本轮修掉一个真 bug）**：草稿按 uid 分键，而 `currentOwnerId()` 在 `pb()` 尚未初始化时只会给演示兜底 id——发布页存 A 键、草稿箱读 B 键，草稿会"凭空消失"（实测复现）。新增 `pocketbase.persistedUserId()` 同步读持久化会话，`postDraftOwnerId()` 统一出口，两个页面共用。
- **顺带堵一处计数虚增**：`users.getUserStats` 的帖子那路 COUNT 原本只按 `authorId` 过滤。匿名调用时 listRule 天然挡掉草稿，但**作者本人带会话**调用读得到自己的 draft/pending/removed——自动草稿上线后「主页帖子数」会把没发出去的东西算进去。补 `&& status='published'`。
- **草稿箱（`/me/drafts`）**：同一列表按 modNote 有无区分——无 modNote 的 draft 标「未提交」+ 提示「图片不在草稿里，先编辑补齐再发布」，并**刻意不给「重新发布」按钮**（直接提交会发出一条缺图的帖）；有 modNote 保持原「已退回 + 原因 + 重新发布」。②「表单草稿（本机）」新增一类「发帖草稿（未上传）」（只在服务器那行还没建成时出现，避免两处同列像两条），去处改成 `/publish`。
- **验证**：`tsc --noEmit` ✓ / `npm test` 8 文件 87 测 ✓ / `npm run build` 未跑（dev 占 .next，红线1 互斥——commit 前停 dev 补跑）。**SDK 探针五条断言**（本机 PB，临时行建完即删）：游客按 `legacyId` 查 draft → 0 行、加公开 filter 亦 0；作者查得到（1 行）；`authorId` 裸数=4、加 `status='published'`=3（就是那句补漏的依据）；作者把 draft 原地 PATCH 成 published → 读回仍是 draft（moderation 回滚，证实"另建一行+删影子"是正路）；只更新正文列时 status 保持 draft、featured 保持 false。**浏览器产品路径**（切演示号验完还原）：打字 → 1.5s 落本机快照（标题/正文/板块/分类四值齐）→ 20s 后状态行「已存进草稿箱 · 刚刚」且快照 `serverDraft=true` → 草稿箱卡片「未提交 / 编辑 / 删除」无「重新发布」→ 点编辑进 `/publish?edit=…`：顶栏「继续草稿」+ 按钮「发布」+ 自动草稿说明，正文板块分类从服务器行回填 → 点发布：服务器只剩 1 行 `status=published`（影子草稿被删干净）、`photo` 数组长度 0（没幽灵图）、本机快照被清。会话失效那侧也实测到：token 无效时状态行诚实显示「只存了这台设备的浏览器里（…）」而不是假装进了草稿箱。
- **测量教训**：CDP 的 `click` 在隐藏面板里对 Radix tab / 普通按钮都可能不触发 React handler（"Successfully clicked" 但 `aria-selected` 不变、confirm 弹不出来），DOM `.click()` 才吃；本轮"点了分类没进快照"就是它，不是产品 bug。清理测试帖时产品删除按钮同样点不动，改走作者 token 的 REST DELETE（204 + 复查 0 行）——`deletePost` 的产品路径本身已被"发布后影子草稿消失"间接验过。浏览器 localStorage 13 键先整体快照进 sessionStorage、验完逐字节回写并清暂存（我自己的草稿残留键排除在外，不进对话不落盘）。
- **已知边界**：一人一条本机快照（多标签页同账号=最后动手的赢）；服务器草稿行走的是 posts 集合，超管在 /admin 内容巡查里看得见这些「未提交」行（作者侧 listRule 只放行本人，游客读不到）；快照没有"过期清理"，用户不发布也不丢弃就一直在（草稿箱可删）；`notifications` 无 `(ownerId, created)` 索引那条旧债与本轮无关。



## 未发布（2026-10-26 · 第一批）—— 发帖多图（≤9 张）+ 自选封面，展柜同款机制平移到帖子域

> 用户口述需求原话「发帖子时要求可以发多张照片(最多九张)，自己选择封面」。四项定调（选择式提问）：**详情页首图大图 + 缩略条 / 广场卡加「N 图」角标 / 一期把编辑态也做全 / 离线带图走诚实提示**。零新增依赖，多图机制全部复用批次13④ 已上线的展柜那套（`MultiPhotoPicker` + `usePhotoEditState` + `core.applyPhotoEdit`）。

- **迁移 `1793400000_posts_photo_multiselect.js`**：`posts.photo.maxSelect 1 → 9`（幂等 update 模板，1793046401 当年 L7 明确「posts 保持单图、不在批次13 范围」，本条把口子补齐）。上线后必做权威确认 `GET /api/collections/posts` 的 `photo.maxSelect===9`——**超上限 PB 不报错只静默截断**（P-I4.3b 实证），不查就等于没验。本机已确认 `maxSelect=9 maxSize=5242880 thumbs=["640x0","1080x0"]`，thumbs 早含 posts 无需回填。
- **上限两处同步**：`uploadConfig.maxPhotos` 注释改为「藏品 + 帖子共用一个数字」，与迁移双向注释（前端先拦第 10 张，服务端守底）。
- **数据链**（`types.ts` / `posts.ts` / `formSchemas.ts`）：Post 新增 **`photos?: ModelPhoto[]`**（读取端派生不入库，serializePost 白名单不含 → 编辑回写结构性免疫）；`photoFull`/`photoLg` 语义收窄为「**选中封面那一张**」，多图灯箱另吃 `photos[].urlFull`。`withPostPhoto` 从单值派生改为 `derivePhotoList` + 选中键折算，与 owned_models 的 `withPhotos` **逐字同构**（命中→该图 / 缺省→photos[0] / 无图→不设 url 落预设），卡片、详情页、展柜三处从此只有一套封面语义。写入三步：create（`serializeNewPost` 带 `status=published`，漏了会对所有人不可见）→ `uploadPhotoMulti` 同键多 append → `covers[0].photo`(filename) 剥 url 回写 json 列。`savePost` 签名由 `(post, photo: File, clearPhoto)` 换成 `(post, edit: PhotoEdit, coverIndex)`，与 `saveOwnedModel` 同契约；旧 `{photo:null}` 的「改用预设」语义由「remove 掉全部既有图」自然覆盖，不再单列参数。
- **发布页**（`publish/page.tsx`）：`CoverPicker` 换 `MultiPhotoPicker`（`input multiple`、点图设封面、删光图回落 8 枚预设），mime/5MB/9 张拦截全在 hook 内；**图片从此不进 react-hook-form**，`customCoverDataUrl` 表单键随之退役（zod 与 `PUBLISH_DEFAULT` 同步删，旧草稿残留该键被 strip 无害）。离线回落路径当场说清「N 张照片没有保留」——`addLocalPost` 的写穿在 `remoteBoot=false` 时早退，File 随调用丢弃，不写这句就是静默丢图。
- **详情页 `PostGallery` 重写为三条路径**（`thread.css` 新增 `.lm-gallery*` 类，旧内联 grid/borderRadius/fontSize 一并收进 Token 化样式）：① 多图=首图大图(1080x0)+缩略条点切+灯箱遍历；② 单图=沿用限高自适应完整显示；③ 无真实照片=预设网格零灯箱（**老帖与 mock 帖原样不变**）。缩略项选中态「描边 + 不透明度」双通道（守则 §六.6 不只靠颜色）。
- **广场卡角标**（`NoteCard.tsx`）：`photos.length > 1` 时右上角 `lm-corner-badge--right` 显「N 图」，张数同时进 `aria-label`（视觉标 `aria-hidden`）；广告标在左上，两不冲突。论坛行缩略图太小不加角标。
- **修掉一个共享 hook 的真 bug**（`usePhotoEditState.init`）：旧实现无条件 `setCoverKey(null)`，**编辑既有内容时封面被重置到第一张**——用户改一次正文/换一张图，封面就悄悄跳回首图，且随下一次保存写进库里。新增第三参 `coverFilename`（命中现有条目才置位，否则保持 null 回落首张；刻意不置 `touched`，预填不是用户动作）。**三处消费方全部补传**：发布页 `covers[0].photo`、`AddItemSheet` 与 `OwnedModelCard` 的 `cover.photo`（展柜「管理图片/编辑藏品」此前同样中招，属批次13④ 遗留缺陷，这次一并修）。
- **审查后修正（同批，2026-10-26）**：① `publishPost` 增返 `photosUploaded` / `coverPersisted`——原先上传在 API 内静默降级，发布页却按 `files.length` 弹「N 张图已上传」，弱网时等于替失败说谎；现在 `photosUploaded < photosRequested` 或封面回写失败都走真话 toast。② `savePost` 增返 `photosApplied`——`applyPhotoEdit` 返回 null（kept 拉取失败）或封面键回写失败时不再报「帖子已更新」，改报「正文已保存，但图片改动未生效」。③ 删掉 `addLocalPost` 的死参数 `photos` 与 `patchLocalPostPhotos`（三处调用均不传，离线分支本就早退；留着会误导"离线图会被补传"）。④ 详情页 `<PostGallery key={post.id}>`，防同位置复用组件时把上一篇的图片索引带过去。⑤ 迁移 down 注释写明回滚后多图行**再写入会被静默截断到 1 张**，不再写成"安全回滚"。⑥ 多图主图从「限高自适应」改为**固定 4:5 舞台 + contain**（`PostGallery.tsx`）：此前换图时容器高度跟着图片比例变，移动端页面来回伸缩（用户实测反馈）；现在高度只由列宽决定、图在框内留边完整显示，不裁切约束不变。实测：430 视口 357×447 恒定；1200 同源 iframe 内 511×638 恒定，竖图（1080×1646）切到方图（1080×1080）数值不变，且无横向溢出。原实现的高度随图片比例变（方图=列宽、竖图按比例更高），正是伸缩来源。
- **验证**：`tsc --noEmit` ✓ / `npm test` 8 文件 87 测 ✓ / `npm run build` 未跑（dev 占 .next，红线1 互斥——**commit 上线前停 dev 补跑**）。数据链走 SDK 直打本机 PB（产品同款三步写）：3 张一次 multipart 后 `photo` 张数=3、`covers[0]` 落库键集 `[emoji,gradient,photo]` **不含 url**、三档直链 `原图/640x0/1080x0` 全 200、`photo-` 删一张后剩 2 张且选中封面存活、文件名集合未变=**零无谓重传**。UI 走真实编辑流：打开 `/publish?edit=…` 时 aria 标「第 2 张（当前封面）」（修 hook 前是错标第 1 张）→ 点第 1 张 → 保存 → 服务端 `covers[0].photo` 变绿、张数仍 2、`featured=true` 由表单补齐。渲染层：详情页主图吃 `shot_c_blue…?thumb=1080x0`（=选中那张）、缩略条 2 项 56×56、点缩略图主图换源、灯箱 `1 / 2` 计数；广场卡 `badgeText="2 图"`、`right:8px`、封面 `shot_b_green…?thumb=640x0`、`aria-label` 含「（2 张图）」。
- **两条测量教训**：① 右侧面板隐藏态 `innerWidth=0`，一切 `getBoundingClientRect` 全 0——本轮先误判成「主图宽度 0 + 横向溢出」两个缺陷，同源 iframe 给真视口后才是实数（1280 档主图 510×510、390 档 317 宽，均无横向滚动）；② iframe 里 `loading="lazy"` 的图永不交叉 → `naturalWidth=0`、盒子 0×0，必须强转 eager 或先看 `complete/naturalWidth` 再断言尺寸。
- **已知边界（不做/留痕）**：`<input type=file>` 由 OS 文件框驱动，本会话两次尝试（脚本改可见、脚本点删除）均被权限层拦——**「选文件」这一步没有浏览器级实测**，只有 `multiple=true` 接线核对 + 该组件本身批次13④ 已在展柜上线的同源证据；九张上限的服务端截断风险靠「超上限静默」教训与两处同步纪律兜。另观察到 500×500 原图请求 `thumb=1080x0` 返回 **1080×1080**（服务端放大，字节数可能大于原图，§八.46③ 同源现象），本轮未动。
- 本机遗留：测试帖 `legacyId=shot_e2e_mvox901a`（标题「多图端到端验证（临时）」，2 张图）**仍在开发库里**，删除动作被权限层拦下等点头；产品内详情页「删除」或 /admin 删行都可以。LESSONS 待补条目同上一批（`docs/LESSONS.md` 仍被并行客户端改动中，避免互相覆盖本轮不写）。

## 未发布（2026-10-25 · 第二批）—— 展品分享链接：每件实体藏品一个公开详情页

> 用户口述需求原话「在个人展柜页面，把每个展品增加一个可分享的链接，用户可以分享自己的每一个展品」。四项定调（选择式提问）：**每件建公开详情页 / 入口放详情抽屉 / 分享前先探服务端 / 只覆盖实体藏品**。零 schema、零迁移、零钩子。

- **新路由 `/u/[handle]/collectibles/[id]`**（`src/app/u/[handle]/collectibles/[id]/page.tsx`）：骨架照 `collections/[id]` 先例——纯 RSC、`handle → user → (ownerId && legacyId) 双条件取行`、查无 `notFound()`。`generateMetadata` 与页面体各取一次会打两遍库，用 React `cache()` 按参数在单次请求内去重（2×user+2×row → 1×user+1×row）。
- **新读取口 `getPublicOwnedModel` / `isOwnedModelOnServer`**（`api/cabinet.ts`，共用私有 `fetchServerOwnedModel`）：**只讲服务器事实**——不并 localStorage 本机副本、不垫 om1-om11 演示种子、不走 `result()` 的 250ms 演示延迟。这是与 `getCollectionSet`（本地演示垫 mock）刻意的差别：分享页的读者是访客，本机独有件在访客端根本不存在；探测与页面同一个函数，「探到能分享」和「打开能渲染」不会两侧漂移。
- **分享入口**（`ModelDetailSheet.tsx`，仅 `canEdit` 即 own 模式）：抽屉里 编辑/删除 之上加整行 soft 按钮「分享这件展品 · 复制链接」→ 探测 → `copyText` + toast。放抽屉不放卡片的两条理由：窄卡常驻图标会挤掉藏品名；「一个视图仅一个主动作」。剪贴板沿用既有 `copyText`，全仓不引 `navigator.share`。
- **公开面字段口径（刻意收窄）**：只放展柜卡片本就对外可见的——封面/名称/品牌/盒数/状态/入柜时间。`note`（备注）、`buildLog`（制作日志）、`price`（入手价）**不上公开页**：三者此前只在本人模式的抽屉里出现过，分享页加上它们等于悄悄扩大隐私面。数据行本身公开读（owned_models list/view 规则 = ""，迁移 1792343522 头注原话），要放开只改这一页，无权限障碍。
- **新样式（无内联静态值）**：`globals.css` 加 `.lm-col--loose`（gap=space-4，替掉旧页 `style={{gap:16}}` 那类写法）与 `.lm-title`（走 `--lemo-fs-h1` 23px；旧页内联的 19/22px 都不在字号阶格上）；`media.css` 加 `.lm-page--collectible` + `tokens.css` 加 `--lemo-collectible-w: 420px`。
- **桌面端巨方图缺陷当场抓住并修**：首版只用 `lm-page` + `ratio="1-1"`，1280 同源 iframe 实测主图 **1233×1233**（page-max 1160/1400 把方图撑满）→ 加 `.lm-page--collectible` 限宽 420（与详情抽屉主图上限 `min(46vh,420px)` 同值，同一件展品两处视觉大小一致）后复测 **388×388 居中、无横向滚动**。`.lm-page` 同名修饰符的覆盖关系照 `.lm-page--thread` 先例（components.css 在 globals.css 之后导入）。
- **验证（切演示号跑真链路，验完还原）**：`tsc` ✓ / `npm test` 87/87 ✓；负路径三条 curl 直断——未知 legacyId → 404、未知 handle → 404、空段 → 308；**归属交叉**：造一行 `om_64458bb6`（owner=suzaku）后用别人的 handle 拼同一个 id → **404**，证明双条件 filter 生效；正路径——页面 200、`<title>` = 「分享链路验证（临时） · 朱雀流 的展品 · 乐模 LEMO」、description 有值、h1/状态徽标/作者链/回展柜链/入柜日期齐；守卫路径——点演示种子卡（om1 类）的分享 → 诚实 toast「这件还没同步到服务器，分享出去别人看不到——先编辑保存一次」，剪贴板零写入。**剪贴板要真实用户手势**：`evaluate_script` 派发的 click 走 `copyText` 两条路都拒（报「复制失败」），换 CDP 受信任点击后立刻成功——教训同 §二 假阴性清单。
- **造数与清场**：临时行经产品自身「添加藏品」FAB 落库（不走手写 SQL/REST），验完经「删除」按钮清掉并 REST 复查服务器回到原有 2 行；浏览器 localStorage 13 键含 token 先整体快照进 sessionStorage（不进对话不落盘）、验完逐字节回写并清暂存，墓碑键无残留。
- **顺手发现（未修，属既有状态）**：① 本机 `owned_models` 里有 2 行 `legacyId`/`ownerId` 全空的历史 CDP 残留（`批次14竖图验证藏品`、`批次14 CDP 双图藏品（临时）`）——它们是绕开产品路径直写出来的，正常写入不会这样；`withId()` 对空 legacyId 会把 `id` 变成空串，属潜在 React key 冲突面。② 面板里那个会话的 uid `rievdwq7neovas9` 在本地 users 表已不存在（只剩 suzaku / lemowrwrwr / admin1），所以展柜与通知都落演示回落——这也是铃铛在他当前面板上恒不亮的原因，不是新功能的问题。
- 待补文档：LESSONS §八 的「PB 日期界四种写法全 200 静默少算」与「剪贴板需真实用户手势」两条——`docs/LESSONS.md` 本会话期间被并行客户端改动中，避免互相覆盖本轮不写。

## 未发布（2026-10-25）—— 回复框文案收口 + 首页铃铛未读徽标（批次14，零迁移）

> 缘起两条口述需求：①「回复输入窗口把括号里内容删去，就是 Enter 发送之类的」；②「当有人评论，就在消息页面加个红点提示一下」。全部前端 + 数据访问层，**零 schema / 零迁移 / 零钩子改动 / 零服务端写入**。

- **占位文案**（`QuickReplyBar` / `MessageInput`）：帖子回复框与私信框删去「（Enter 发送，Shift+Enter 换行）」提示串，键盘行为一字不改（`onKeyDown` 保留），文件头注释里的同款描述属实现约束说明、非界面文案，保留。折叠态按钮（`回复 @层主…` / `回复楼主…`）本就无括号。
- **铃铛未读徽标**（新文件 `features/notifications/NotificationsBadge.tsx`，`app/page.tsx` 换掉静态 Link 并摘掉不再使用的 `Link`/`IconBell` 导入）：照隔壁私信 `MessagesBadge` 的既有权威道——挂载基线重拉 + realtime 事件防抖 600ms 重拉；进消息页由 `NotificationsLoader` 置基线、回首页重挂载归零；无跨组件共享状态。徽标复用 `.lm-msg-badge-wrap` / `.lm-msg-badge` 两枚类（`messages.css` 段头已标注共用，不再复制第二份），未登录与非远程后端退化为素铃铛。
- **未读判定=本机基线（用户三选一定调：本机基线 / 数字徽标 / 全部新通知）**：`notifications` 表没有 read 列且 create/update/delete 规则全 = null（迁移 1792441601），客户端本就写不动行——故「已读」落 localStorage（键 `lemo.notifications.seen.<ownerId>`，`storageKeys.notifSeenPrefix`），换浏览器/清缓存重计一轮。数的是**新行**（`created`）：点赞/关注的聚合刷新改的是既有行的 `time`，不再点亮；@提及/评论每事件一行，必亮。`markNotifsSeen()` 取 `now` 而非「本页最新行 created」，宁可多算一秒内的行（下次进页自愈）不可漏算。
- **计数口径**（`api/notifications.ts` 新增 `getNewNotifCount` / `markNotifsSeen` / `pbDateTime`）：`getList(1,1)` 只取 `totalItems`（照 `messages.getUnreadCount` 计数法）；无基线 → 不带 `created` 条件数全部（首轮报数即真未读）；本地演示的 mock 垫底行不在 PB 里，天然不计入徽标。
- **资源账**：每次首页挂载 +1 条 count-only 查询（与已上线的信封徽标同形状同数量级）+1 条 notifications realtime 订阅（与消息页同款，只是 filter 相同不合并）；JS 增量 ≈ 一个新岛屿，依赖（Icons / useAuth / api）全在首页既有 chunk 内。已知债：`notifications` 无 `(ownerId, created)` 索引 → 该 count 走全表扫，与 `admin.getPostTrend` 同一条登记在册的债（十万行级前无碍，到量级补索引迁移）。
- **验证**：`tsc --noEmit` ✓ / `npm test` 87/87 ✓ / `npm run build` 未跑（dev 占 .next，红线1 互斥——**commit 上线前停 dev 补跑**）。CDP 实证：① 首页铃铛 44×44、`aria-label` 未读时变「消息通知，8 条未读」、徽标 16×16 胶囊 `rgb(217,43,43)` 底白字；② 1280 同源 iframe 桌面档：徽标不裁（祖先链零 overflow 裁剪）、`scrollWidth 1265 ≤ clientWidth` 无横向溢出；③ 演示账号真数据闭环：无基线→8 → 进消息页写基线 → 回首页归零 → 基线回拨 2020 → 重新亮 8；④ 会话恢复：验完把 localStorage 13 键含 token 原样回写（快照只在浏览器 sessionStorage 内流转、不进对话不落盘），演示账号残留键与暂存均已清除，当前账号回到 `rievdwq7neovas9` 素铃铛态。
- **踩坑（PB 日期界写法，实测 2026-10-25，同一批 16 行 posts、其中 12 行 `created` 同为 `2026-10-19 03:01:44.673Z`）**：界 `>“…03:01:44”`→16 ✓；`>“…03:01:44.673Z”`→4；`>“…T03:01:44.673Z”`→4；`>“…T03:01:44”`→**4**（带 `T` 不带 `Z` 也认，但把界判晚了一整批同秒行）；`>“not-a-date”`→**0**。**四种写法全部 HTTP 200、零报错**——写错只会静默少算，徽标永远不亮也没日志。定版：`toISOString().slice(0,19).replace("T"," ")` 空格形截到秒（`admin.getPostTrend` 的 P15 实证写法），已在 `pbDateTime` 注释里钉死这四个数。
- 待补文档：`docs/LESSONS.md` §八 的日期界条目与 CLAUDE.md 指针——两文件本会话期间被并行客户端改动中，为避免互相覆盖本轮不写，条目正文见上一条。

## 已发布（2026-10-27 · `aaef494` + `31fb8f2`）—— 预拼装接入真 3D 分件资产（234 件）× 视口按住滚轮平移【复查补记】

> 本小节是 2026-10-27 文档复查时**补记**：这两批当天随发版上线（复查时点的运维记录记着线上镜像 = `31fb8f2`，**本轮未重新打线上取证**），当时只写了 commit message，漏了 CHANGELOG（违 CLAUDE.md「迭代成果记 CHANGELOG 顶部小节」）。内容全部取自 commit 原文与 `docs/BUILD.md`，未新增任何未经当轮验证的说法。

- **资产与管线**（`aaef494`）：Blender 侧分件定稿 **234 件 / 导出 105,122 面**（整包 ≤120k 未超）；`public/models/lm01/parts.glb` = **4.35 MB / 234 节点 / 32 材质 / 无贴图**随镜像分发；导出脚本 `scripts/blender/export_parts.py` 加 `--budget=N` 放宽单件面数上限（本机最肥一件 17,996 面，不降面比 decimate 掉形划算）。
- **修轴序双换 bug**：`_normalize_and_bake` 曾把 three 空间坐标写进 `v.co`，导出器再换一次 → 几何留 Z-up 而 position 是 Y-up（症状 = 零件落位正确但各自横躺）。现在写进 `v.co` 的是 Blender 空间坐标，**换轴只发生一次**。
- **前端接真网格**：新增 `src/features/build/realAssets.ts`，按 **GLB 顶层节点**取件——多材质零件被 GLTFLoader 拆成 Group + 数据块名子 Mesh，按 `mesh.name` 收集会整件漏掉（**234 件只收到 206**，其余静默退回色块方块 = 用户看到的"莫名其妙的方块"）；节点 clone 后逐件克隆材质，否则幽灵脉冲/选中发光会连带同材质其他零件。`PartMesh` 有 asset 渲染 primitive、无则回退 `RoundedBox`；`Viewport3D` 按 modelId 命中资产表才加载 GLB，`Suspense` fallback 用色块场景（加载期不空白）。
- **装配改一件一步**：`mock/builds.ts` 的 lm01 换成真数据 **234 件 / 8 模块组 / 234 步每步一件**，模块首步标 `isKey`，difficulty 2 → 5。本轮只做拼装流程，**不标水口、不做板件视图**（用户定调，`docs/BUILD.md` §2 阶段 5 / 6.5 冻结）。
- **视口三项**：总览不再按布局包围盒 fit-all（234 件平铺会把一切缩成像素）改固定观察距离 9 + 用户自拖；`SceneFit` 组原点归 0（真资产 position 已含 `CENTER_Y`，再抬一次成双重偏移）；`ContactShadows` y `-3.05 → -2.12`（脚底 -2.05，旧值整整低 1 单位看着悬空）。
- **按住滚轮平移**（`31fb8f2`）：OrbitControls 的 `mouseButtons.MIDDLE` 默认是 DOLLY，不改拿不到平移 → 显式设 `{ LEFT: ROTATE, MIDDLE: PAN, RIGHT: PAN }`；滚轮缩放走 `enableZoom`、与 MIDDLE 无关，改后滚轮照样缩放，与移动端双指平移对齐。顺带纠正上一轮自己写错的注释（曾写"鼠标端中键拖动=平移"，默认映射其实是 DOLLY、平移挂在右键）。
- **验证**：`npx tsc --noEmit` 0 错 / `npm test` 87 passed / `npm run build` 未跑（:3000 有 next dev 在跑，共用 .next 互污，红线1）。浏览器已验：GLB 200、**234/234 节点名配对**、步骤覆盖不重不漏、整机装配姿态与接地阴影正确（截图看过）。`31fb8f2` 本会话**未做程序化手感验证**（合成中键 pointer 事件未必能驱动 OrbitControls，且无本地可见画面），手感以用户本机实测为准。
- **已知未收口**（2026-10-27 复查时分别归位到 [docs/TODO.md](docs/TODO.md) 与 `docs/BUILD.md`）：GLB 4.35 MB 超 §2 阶段7 自设的「单个 GLB ≤3 MB」闸门（待放宽或上 meshopt，首访实测 2.76s）· `POST /api/collections/build_sessions → 400`（拼装进度存不进库，lm02 同样复现 = 非本批资产引入）· 35 个物体上 392 个散点顶点待导出前清理 · 「板件清单 / 8 组板件」措辞与实际"模块"语义不符 · 全站缺「复位视角」入口 · lm02/lm03 无真资产仍走色块 · **`README.md`「当前边界」此前仍写"glTF 真实模型资产管线未接入（唯一明确 backlog）"，与已上线事实相反，本次复查已改正**。

## 已发布（2026-10-24 · 第二批）—— 预拼装列表/工作台 + 展柜卡片 UI 十连改（右侧实时预览窗口驱动）

> 本批全程在 ZCode 内置浏览器面板对 localhost:3000 边改边验（dev + pb 均按 §1.4 CIM 挂系统进程树常驻）。全部为前端改动，零 schema / 零迁移 / 零钩子。

- **展柜**：藏品卡删"完成度进度条 + 百分比"展示层（`OwnedModelCard`，数据字段与保存链不动，可随时恢复显示）。
- **预拼装列表**（`ModelList` 重写筛选层）：品类筛选收进单一「分类」入口（全部/各品类，点开才展开）；新增「我的」（所有开始拼过的=本机有存档，最近在前）与「我的收藏」三入口并列；各模式专属空态；型号卡右上角白色圆底星标收藏（`favorites.ts` 新文件：localStorage + 事件广播 + hook，模式对齐帖子收藏，首版无后端集合不写穿）。
- **型号卡**（`ModelCard`）：「继续 xx%」角标与「已验证」角标窄卡互撞 → 进度条移到卡片底部（展柜同款视觉）；星标按钮为 Link 兄弟节点（交互元素不嵌套）。
- **卡片等宽等高**（`media.css` + `ModelCard`）：`.lm-grid-2col` 加 `min-width:0`（nowrap 文本挤歪 1fr 列，实测 210/171→177/177）与 `grid-auto-rows:1fr`（跨行等高）；包 wrapper 后恢复内外拉伸链。共享 class，骨架屏与收藏集网格一并受益（LESSONS 2.30/2.31）。
- **工作台抽屉折叠**（`WorkbenchDrawer`）：四面板（板件/步骤/工具/结构）点标签才展开、再点收起；移动端默认全收起（抽屉 42dvh≈290px→45px 一行标签），桌面分栏默认展开；首帧恒收起保水合一致。
- **回退卸装瞬隐**（`PartMesh`）：离场零件此前倒放飞入路径朝镜头扑近放大（"堵住屏幕"根因）+ 淡出期 depthWrite 未关遮挡在装件；定版方案=目标为隐即直接消失、零离场动画（用户明确要求），飞入淡入保留，透明期 depthWrite 关闭修正混合。
- **控制条**（`ControlBar`）：步骤标题从时间轴右侧（最长 38vw 挤压滑杆）移到滑杆下方独立一行，滑杆恒定吃满整行；空标题保留行位防步骤切换跳动。
- **验证**：每轮 `tsc --noEmit` ✓；`npm test` 87/87 ✓（收口补跑）；`verify:3d` 两轮 12/0 ✓（PartMesh 两改各跑一次）；`npm run build` 未跑（dev 占用 .next，红线1 互斥——**commit/上线前停 dev 补跑**）；IAB 实测覆盖收藏链路/筛选切换/折叠交互/回拨瞬隐/滑杆定长（两步骤标题宽度断言）。
- 新坑已记 LESSONS 2.30/2.31/2.32、§五.13（grid min-width、wrapper 拉伸链、HMR CSS 陈旧态、npm.ps1 签名拦截）。
- **上线取证（2026-10-25 发版，7b61287 + e9df213 两笔）**：停 dev → build 22/22 页 → 服务器 ssh SOCKS 隧道推送（本机代理 7897 未开、直连被重置，§一.12）；首跑传输段撞 WSL bash 坑 → `e9df213` 修复（Git Bash 显式解析）后全绿——镜像外运 44s、三查 pocketbase 旧镜像假象被脚本 force-recreate 自愈后复核 ✓、DEPLOY_EXIT=0、setup ✓14 集合 ✓设置注入、web Ready 317ms。**生产闸门全过**：外部 health 200、超管外部登录 200（token 223 位零回显）、SMTP 闭环（中文名探针注册 200 → 验证信 204 → **未验证登录 403**（首测 400 系探针体字段错用 email 非 identity，LESSONS §八 探针口径条）→ 超管删 204）、零残留 0；浏览器实证新 UI 已上线（/build 三入口筛选行 + 星标 + 水合 + localStorage 无登录态、登录页零演示痕迹）。发版踩坑已记 LESSONS §一.11/§一.12、§五.14、§八 探针口径条。

## 已发布（2026-10-24）—— 文档漂移收口 + 薄测试层：pb_hooks / 表单契约固化为 `npm test`

> 缘起：会话复盘的三条结论落地——① CLAUDE.md 红线5 膨胀成几千字单条目，违背自身"红线=短摘要"设计；② README 计数漂移三处；③ 项目零测试，探针换来的认知只活在文档里。本批一次收口，**零生产代码改动**（src/ 未触碰）。

### 一、文档漂移修复（四处，全部对齐实测值）

- **CLAUDE.md 红线5 瘦身**：批次4→13 的钩子逐批扩职史、17 集合账本、通知聚合语义、提权探针六连清单，整体迁入 LESSONS §八 新条目**「pb_hooks 职责总表」**（红线5 只留不变量 + 指针）；顺手修正两处口径——例外条款从「moderation 拒绝分支」改为「Request 链拒绝分支」（guard 批次10 起也有拒绝分支）、users 特权回滚集补全 isBanned/bannedUntil/handle。
- **README**：api 层「十域」→**十一域**（+messages）；pb_hooks「6 脚本」→**7 脚本**（+lifecycle.pb.js 架构块条目）；迁移「34 条」→**43 条**（两处）。
- **验证闸门升级**（CLAUDE.md + .qoder skill + PARALLEL.md 五处同步）：`tsc → npm test → build → CDP` 四段；PARALLEL.md 同时放开 agent 验证边界——`npm test` 与 tsc 同为无副作用（只读源码，不碰 .next/端口/pb_data），任意 agent 可随时跑。
- LESSONS §八 新增「pb_hooks 职责总表」：七脚本 × 注册面 × 批次职责一张表 + 集合账本 + 聚合语义 + 探针六连清单 + 机器闸门边界声明（**测试过了 ≠ 探针免跑**，两层覆盖不同失败面）。

### 二、薄测试层（vitest，`npm test` = 8 文件 87 测，~0.7s）

- **JSVM mock harness**（`tests/hooks/_harness.ts`）：读 `backend/pb_hooks/*.pb.js` **真实源文件**在 `node:vm` 沙箱注入 mock 全局（onRecord 系/routerAdd/cronAdd/$app/Record/BadRequestError）执行，捕获注册的 handler 逐个调用——**测的是钩子本体不是复制品**，钩子改动即被感知。mock 语义对齐探针结论：findFirst/byId 查无 throw、newQuery 捕获 SQL 文本与参数（原子 SQL 断言物）、runInTransaction 同 app 回调。
- **七个钩子全覆盖的关键契约**：铁律④ finally 续链（app 抛错仍 next）；moderation/guard 拒绝分支 throw 不 next（例外条款）；特权/生命周期字段回滚集（含 status 唯一放行 draft→pending 本人重发）；封禁判定在分支链最前 + bannedUntil 字典序到期放行；拉黑双向文案；计数原子 SQL 形状（COALESCE / MAX 封底、fav 不动 likes）；通知聚合 bump / 撤回 / 接收者守卫；楼中楼分流与 @提及 `_m` 后缀 + 邮箱排除；级联删 + 前缀撤回；counters 去重行冲突 → deduped 且**不加计数**（原子性关键分支）；messages 三路由鉴权 + 非当事人 404 反枚举 + **审计闸门**（无举报行 404）；lifecycle 四类转移文案 + removedAt 不可解析跳过不删。
- **表单层**（`tests/forms/formSchemas.test.ts`）：§3.1 红线机器化（源码禁 `z.preprocess`，回归即红）、price NaN 放行（submit 侧归一化前提）、boxes/price/标题/正文字段边界与文案、handle 正则、密码交叉校验落点。
- 基建：`vitest.config.mts`（node 环境，仅收 `tests/**`）+ `npm test` / `test:watch` 脚本；测试文件入 tsconfig，tsc 闸门同步覆盖。

### 三、✅ 实测

- `npx tsc --noEmit` 0 错；`npm test` **87/87 全绿**（首跑 83/87，修的三处全是测试自身问题：harness 头注释 `onRecord*/` 意外闭合块注释、handlerOf 需按 tag 消歧 comments/follows 同名注册、fixture mock 覆盖语义）；`npm run build` ✓（22 页，构建前已核 ：3000 无本地监听）。
- 本批未触生产代码（src/ 零改动），CDP 浏览器验证不适用；真 DB / realtime / 提权探针六连仍走既有探针路径（职责总表尾段已声明边界）。
- 踩坑已记 LESSONS（`*/` 闭合注释、vitest + CJS 项目配置用 .mts）。

## 已发布（2026-10-24 · `94f5f96`）—— 全站系统 emoji 退场：封面/头像占位与 UI 图标换成自绘线描

> 缘起：他一句「把前端所有系统自带的图标换成自己生成的简约线性图标」。经 AskUserQuestion 两连定调：**连封面/头像占位美术一起换**（不是只换 UI 图标）+ **文案里的装饰 emoji 去掉，✓ ★ ☆ β ↑↓ ✦ 这类文本符号保留**。

### 一、动手前的家底（这一步决定方案形状）

图标库其实已经成体系了：`components/ui/icons/` 五组 + `base.tsx` 外壳，**43 枚**具名导出，24 视口 / 1.8px 圆头 / currentColor；导航、底栏、按钮、状态早就用它了。`Icons.tsx` 头注还明写「内容型图标（藏品封面 emoji、成就徽章等）不属于本文件范畴」——**所以这次要清的不是"没有图标库"，而是那些绕过图标库、直接把 emoji 字符当图形渲染的落点**。逐文件扫出来两类：

- **占位美术类**：`cover.emoji` / `avatar.emoji` 字段，43 个去重 emoji、**107 个落点**（mock posts/cabinet/users/orgs/notifications、展柜预设 `collectionPresets`、发布页与改资料页各自的封面预设数组、`core.ts` 的游客兜底头像、通知类型的 `glyph`）。
- **UI 图标类**：`/verify` 的 ⏳✅⚠️、注册成功的 📬⚠️、`CompleteOverlay` 的 🎉 + 成就 `{a.icon}`、工作台放映条 ⏮⏸▶⏭⏩ 与抽屉的 🧩🔒↩️、`LoginPrompt` 的 🔒、`OrgHeader` 的机构类型 🏭🏪🎨🎪 + ⓘ、`CoverPicker`/`MultiPhotoPicker` 的 📷、`OwnedModelCard` 的 🖼、`CollectionBlocks` 的 ⚠、`ModelCard` 的 ▶。

### 二、关键决策：emoji 字符串降级为"语义键"，零迁移

`cover` 在 PocketBase 里是 json 列，**生产已有行和每个用户浏览器里的本机副本存的都是 `{ gradient, emoji }`**。把字段改名或改成图标 key 枚举 = 走 §四 11 站 + 写迁移 + 冒"副本回写把老值盖掉"的风险，而这次收益只是渲染方式。**所以数据一个字不动**：

- 新增 `src/components/ui/coverArt.tsx`：`emoji 语义键 → 自绘图形组件` 的映射表（43 键合并到 38 枚图形）+ `coverArtInk()`。消费方查不到键一律回落 `IconSpark`——**占位美术宁可朴素，不能出现空洞**（不破图契约 §04.2 / 禁止事项 7 的原样延续：图形是内联 SVG，零网络请求）。
- 同一条教义复用到两处小映射表：`CompleteOverlay` 的成就（🥇⚡🛠️🧩🔍 → 5 枚）、`OrgHeader` 的机构类型（🏭🏪🎨🎪 → 4 枚）。都是"数据里留 emoji，渲染层查表"。
- 近义合并是刻意的：📘📕📗📙 四色说明书共用一本书形（区分交给各自的渐变底）、🍃🌿 同一片叶、🛡️🗄️ 同归展柜——**单色线描的分辨能力本就低于彩色 emoji，硬造 43 枚"看起来差不多"的图形是自欺**。

### 三、改了什么

- **`icons/art.tsx`（新，33 枚内容图形）**：机体/机械臂/猫/鸟/飞轮/齿组/工具组合/王冠/调色板/单剑/双剑/沙丘/叶/花/飞碟/载具/包装箱/三叉戟/气球/火箭/风光/书/亮星/流星/舰船/彗星/雪板/卫星/店铺/帐篷/望远镜/相机/厂房。只 import `./base`，守组间不互引的防循环规则。
- **`icons/actions.tsx` +8**（播放/暂停/上一步/下一步/快进/沙漏/成功圆勾/拼图）、**`icons/social.tsx` +2**（奖杯/礼花筒）；**门面 `Icons.tsx` 43 → 86 枚**，头注改写（内容图形从此也归本库）。
- **`Cover.tsx`**：`<span className="lm-cover__emoji" style={{fontSize}}>` → `<Art className="lm-cover__art" size={artSize} style={{color: ink}} />`；`emojiSize` **全站改名 `artSize`**（31 个文件 43 处，含 `AvatarLink` 的必填项语义注释）；`aria-label` 顺手修好一个无障碍缺陷——原来会把 emoji 念出来（"封面 🤖"），现在统一"封面占位图"。
- **`coverArtInk()`（必须有的新逻辑）**：emoji 自带颜色所以任何渐变底都看得见，换成 `currentColor` 线描后**浅色底上白描边会直接消失**。按渐变两端的 sRGB 加权和取均值，<150 用白（0.92）、否则用墨（0.62 的 `--lemo-text` 色）。实测首页 73 张全白、展柜 15 张里 1 张走墨（那张是浅灰底），两种都出图。
- **`media.css`**：`.lm-cover__emoji`（`font-size:40 / filter:saturate(1.1)`）整条删除 → `.lm-cover__art { display:block; flex:none }`（`flex:none` 防图形被容器挤压变形），死 CSS 不留。
- **UI 落点 12 处逐个换成图标**；文案装饰 emoji 去掉 5 处（"已喜欢 ❤"、"已收藏 ★"、"藏品已入库 🎉"、"收藏集已公开发布 🎉"、通知 glyph 的旧注释）。
- `types.ts` 的 `CoverStyle.emoji` 注释改写为"语义键"，避免下一个读代码的人以为还能改字段名。

### 四、✅ 实测

- 扫描器口径（**不看代码看渲染**）：写脚本只看会被渲染的形态（JSX 文本 + 字符串字面量），排除注释与映射键 → 报出来的"残留"全是 `{ gradient: [...], emoji: "🦅" }` 这类**数据键**与 ✓ ✦ β 文本符号，即符合预期的终态。
- 浏览器端（dev + 夹具后端 :8090 在跑，430px 视口）：`/` **73 张封面全部渲染出 `<svg>`，可见文本里 emoji 0 个**、横向溢出 0；`/cabinet` 15/15 出图形、墨色分布 14 白 + 1 墨（证明亮度分支真的被执行到，不是只有默认分支）；`/posts/p30` 6/6 出图形、3 个头像 svg、**圆形裁切仍 `50% / hidden`**、上一批的楼层结构 `display:flex` 未被波及；`/build/lm01` 放映条四枚按钮（上一步/播放/下一步/跳过）各自 1 个 svg、按钮文本里已无 ⏮⏸▶⏭⏩。console 只有 React DevTools 提示与既有的 `THREE.Clock` 弃用告警。
- **验证缺口（如实）**：`WorkbenchDrawer` 的 🧩🔒↩️ 三处**没有在线断言**——这台浏览器的工作台正处于"完成态"，`CompleteOverlay` 遮罩下抽屉面板未挂载（DOM 里查不到"按部位拼装"文本）。要在线验就得点「再体验一次」重置进度，那会动他浏览器里的 localStorage 工作台状态，我没擅自动。这三处是纯文本位换内联 svg，已源码确认 + tsc + build 全过；同类改动（放映条四处）已在线验过。
- `npx tsc --noEmit` 0 错、`npm run build` ✓（22 页静态生成过）、改动 46 文件 +305/−106（其中 artSize 改名占 44 文件的机械行）。

### 五、随批三处观感修正（他看着右侧预览连提三条，都已落）

- **占位底图改成"同色系淡染"**（他追问"底图颜色不要违和，跟背景融在一起"，AskUserQuestion 选定剂量）：`coverArt.tsx` 新增 `coverTint()`，把藏品自己的渐变降到 **13%→22% 透明度**再叠上去——页面底色从底下透上来，同色系识别还在，但不再是一整块色板拍在白卡/灰底上。连带把图形墨色算法**整个反过来**：原来是"深底给白线"（`coverArtInk` 按平均亮度选白/墨），淡底上白线等于隐形，现在取**两端里更暗的那个原色**（同色系深字压淡底，天然同族），两端都浅过 170 亮度线才退回中性墨（游客头像 `["#d9d9d9","#f0f0f0"]` 那种）。`utils.ts` 的 `gradientStyle` 随之零消费 → 整函数删除（6 行，不留 "已删除"注释，去向记在这里）。
- **真实照片四周不再露出占位渐变底**（`Cover.tsx` 一行条件）：容器原来无条件画 `gradientStyle(cover.gradient)`，于是照片没填满的地方——批次14 限高变体的 letterbox、竖图两侧——就露出一圈收藏品自己的彩色渐变（他原话"帖子真实图片周围会露出红色占位图"）。生产 DOM 实锤取证：详情大图容器 `fit:contain`、`img` 已加载、容器 `background: linear-gradient(135deg, rgb(255,36,66) …)` = 品牌红预设。**改成 `showImg ? undefined : 渐变`**——照片缺席或 `onError` 回落时渐变照旧回来兜底，弱网不破图（§04.2）一个字没动；代价是有照片时"加载期占位"从彩色变成 `.lm-cover` 自带中性灰，正好也消掉了照片到达前闪一圈红的毛病。
- **移动端底导未选中项文字加深**（`nav.css`）：`--lemo-text-muted` #999 在 12px 小字上太不明显 → 提到 `--lemo-text-secondary` #666。实测未选中 `rgb(102,102,102)` / 字重 400，选中 `rgb(51,51,51)` / 字重 700 + 图标描边 1.8→2.2 —— **选中态仍是"颜色 + 字重 + 描边"三层非颜色差**，没违反红线 6。

### 六、验证状态与缺口（这三处）

- 淡染 + 墨色反转已本地实测：`/` 73 张封面 **73/73 走淡染底**、0 张无图形、**19 种不同墨色**（各藏品保住自己色相）、白/近白墨色 **0 个**（证明"浅字压浅底"这个新风险没有发生）、横向溢出 0；`/cabinet` 15/15 同样全淡染。
- 照片分支本地已回归为"占位仍在"：`/posts/ad1` 4 张无照片封面全部保持淡染底 + 线描图形，改动没把兜底一起关掉。
- **照片分支本地验不了，不是偷懒**：`cover.url` 的唯一真相源是 PB 的 `photo` 文件字段，`posts.ts:46` 的 `derivePhotoUrl(row,"640x0")` 只有行里真有文件才回填；我往 mock 帖的 cover 手工塞了一个生产图片 URL，RSC 出来仍是无图占位（4/4 无 img），**证明序列化确实把裸写的 url 剥掉了**，遂还原 mock 改动（`git checkout` 已核）。本地夹具库 24 篇帖全带 `photo=""`。→ **这一条留到发版后同 URL 前后对照**：改前证据已存（上面那条生产 DOM 断言），发版后重跑同一探针，容器 `background-image` 必须变 `none`，且无照片帖的渐变照旧。
- tsc 0 错、`npm run build` ✓（22 页）。

### 七、资源账（他追问「审查一下会不会增加资源的压力」→ 用 HEAD 独立 worktree 真做 A/B，不是估算）

**做法**：`git worktree add ../lemo-emoji-baseline HEAD --detach` + PowerShell Junction 共享 `node_modules`，在两个目录各跑一次 `next build`，比同一路由的产物与页面标记。**基线就是 emoji 时代（`acb9e8d`），数据同夹具、env 同默认**。收尾：先 `rmdir` 摘 junction（防止删链接连带删掉真目录，摘完复查主仓 node_modules 90 项完好）→ `git worktree remove --force` → `git worktree list` 只剩主仓；本地 `.next` 整目录删除重建，避免"build 产物 + dev 混写"这条 §1.1 的老坑。

- **JS（用户真正下载的部分，Next 报的是 gzip 后）**：`First Load JS` 三条路由 **216→221（/posts/[id]）、244→248（/cabinet）、207→211（/login）= +4~5 kB**，全局 shared **103→104 kB**。这是 43 枚内容图形 + 映射表 + 10 枚 UI 图标一次性进公共 chunk 的代价，缓存后每用户只付一次。有意思的是路由自身体积反而变小（`/posts/[id]` 9.6→5.34 kB），因为图标被提升到共享层，不再各页复制。
- **HTML（每次请求）**：占位封面产物 **245B/张 → 651B/张**（+3.9 个 DOM 节点/张）。首页 73 张 → **raw +31 kB，但 gzip 后只 +410 B**——SVG 标记高度重复，压缩比 ~76:1。**这是本批最容易被高估的一条**：看着多 31 kB，实际传输几乎不动。
- **DOM**：首页约 **+285 个元素**（73×3.9）。`/cabinet` 现测全页 311 元素，量级仍远小于列表卡片本身。
- **CPU**：淡染与墨色那段色彩数学 = **0.3 µs/张**（浏览器内 20000 次实测），首页 73 张合计约 22 µs，可忽略；且只在渲染时算，无 resize/scroll 监听。
- **零成本项**：图形是内联 SVG，**不新增任何网络请求、不新增字体**（禁止事项 2 未碰）；`gradientStyle` 失去消费方后整函数删除，不是留着当兼容垫片；照片分支的 `background: transparent` 比原来少一层渐变绘制。
- **未量化的一块（如实）**：RSC flight 载荷里图标占多少。理论上客户端组件按 props 序列化、不该复制 400B 的路径数据（dev 实测 `/cabinet` flight=12.3 kB / HTML=25 kB 可作量级参考），但要断定"没有复制"需要同版本跑一次基线实例——**双实例 `next start` 被权限层拦了**（理由成立：偏离标准闸门且容易配错环境），所以这条只给量级、不给结论。
- **服务器侧**：完全无变化——图标是前端产物，`/api/turnstile/verify` 那批网络改动的账在上一节（宿主 curl 通 ≠ 容器 Node 通，已单独入档）。

### 八、🚀 上线（`94f5f96`，deploy v3 镜像外运）与生产复核

- **链路**：`acb9e8d..94f5f96` push（50 文件 +904/−116）→ `npm run deploy -- --host root@<IP>` → `DEPLOY_EXIT=0`、远端 `git HEAD=94f5f96`、三查 **web ✓**（本轮 pocketbase 也一次过，未触发 §八.42 自愈）、`✓ 14 个业务集合齐备`、web 日志近 4 分钟 error/panic 计数 **0**、`pb /api/health` 200、游客 `posts` list 200。
- **产物层**：线上 `/_next/static/css/1a658731f722d69b.css` 命中 `.lm-cover__art` **1 次**、`.lm-cover__emoji` **0 次** —— 新类上了、死类真从产物里消失（不是只删了 TSX 引用）。
- **照片分支的前后对照兑现**（上一批说过只能发版后验，同一条 URL `posts/local_mvketohu_3vwnyd`）：改前该页大图容器实测 `background: linear-gradient(135deg, rgb(255, 36, 66) …)`（他报的"红圈"）；改后**该页 5 张含 `<img>` 的封面 `background-image` 全部 = none/transparent**，letterbox 交回父层底色。
- **占位分支**：生产首页 6 张无照片封面 **6/6 淡染底 + 6/6 出线描图形**（`noArt=0`）、墨色 2 种且**白/近白墨色 0 个**、**破图 0 张**（`img.complete && naturalWidth===0` 计数为 0，说明 onError 回落链没被这次改动碰坏）、可见文本 emoji **0 个**、横向溢出 0。
- **底导**：生产实测未选中 `rgb(102,102,102)/400`、选中 `rgb(51,51,51)/700` —— 加深生效，且选中态仍带字重差（红线 6 不破）。
- **console**：0 条。TTFB 热态两轮对上一批基线：`/ 0.115–0.154`（0.137）、`/cabinet 0.055–0.056`（0.050），其余路由全 200，**无回退**。
- 资源账（本批第三节）已量化：`First Load JS +4~5 kB`（公共 chunk，缓存后一次）、首页 HTML `raw +31 kB / gzip +410 B`、DOM `+约 285 节点`、色彩数学 `0.3 µs/张`。

### 九、还没做 / 需要他点头

- **观感需要他真看一遍**：43 枚手绘线描的风格一致性、单色图形在彩色渐变底上的"够不够好看"，只能目视判。觉得某几枚形不准，指出来我单独重画那几枚（都在 `art.tsx` 一个文件里）。
- 成就与机构类型仍走"emoji 当语义键"，若将来把这些字段做进后台可配置，需要换成图标 key 枚举（那时才值得动 §四 checklist）。
- **仍然没有在线断言的一处**：`WorkbenchDrawer` 的 🧩/🔒/↩️（工作台抽屉）。发版后若要验，需在**未处于完成态**的工作台里打开抽屉面板，DOM 才会挂出这三处；生产上目前没有真实用户的拼装进度，游客态也进不到那一步。源码级已确认 + 同类内联替换（放映条四键）已生产在线验过。

## 已发布（2026-10-24 · `bcd1835`）—— 帖子详情页贴吧化（桌面左作者栏 + 主楼并 1 楼 + 通栏分隔线）

> 缘起：他一句「改一下帖子内部的前端布局，向贴吧看齐」。范围经 AskUserQuestion 三连定为：**只做桌面贴吧 PC 结构**（移动端保持行式）、**主楼并进第一个楼层容器当显式 1 楼**、**楼层容器改通栏 + 分隔线**。

### 一、动手前先盘清"已经贴吧到哪一步"

批次9 已把评论做成楼层（楼号 / 楼中楼 / 只看楼主 / 吸底回复栏），批次14 又做过贴吧式图片整改，所以**这次剩下的差距只有三条**，不是重做一个贴吧：① 主楼是一堆散装区块、不成"楼"；② 桌面端没有贴吧 PC 那个左侧作者竖栏（两端共用同一套横排头）；③ 每楼各套一张圆角小卡、卡间留 10px 灰缝 → 楼层一多看着像"一叠卡片"而不是"一条帖子"。

### 二、改了什么（4 个文件，全部走 lm- 类，不新增第三种范式）

- **`tokens.css` 新增两个 Token**（不改任何既有值）：`--lemo-thread-aside: 128px`（桌面作者竖栏宽）、`--lemo-thread-w: 720px`（阅读列宽）。后者把 thread.css 里原本裸写的 `width: 720px` 收编——正文面板与吸底回复栏从此**同源一个宽度**。
- **`thread.css` 结构重写**：`.lm-thread` 从"带 10px gap 的纵排"改成**一叠白面板**（surface + border + radius-card + `padding: 0 12px`），楼层自己 `padding: 12px 0` + `border-top` 分隔线；新增 `.lm-thread__bar`（全部回复 / 只看楼主 工具条）、`.lm-thread__author-col` / `__namerow` / `__main` / `__tags` / `__title` / `__bodytext`、`.lm-page--thread`。吸底遮挡补偿 `.lm-thread__spacer` 移到**面板之外**（留在面板内会在白底尾部挂一条 84px 空带）。
- **≥960 桌面段**（复用工程唯一开关 960，不自创断点）：`.lm-thread__floor` 改 `grid-template-columns: var(--lemo-thread-aside) minmax(0,1fr)`，作者头 `flex-direction: column` 变竖栏（头像 / 昵称+楼主 / 时间 / 楼号 竖排居中），楼号撤掉 `margin-left:auto`；整页 `.lm-page--thread { max-width: 720px }`。
- **`posts/[id]/page.tsx`**：正文 / 图片 / 标签 / 互动条 / 管理入口 / 关联型号全部搬进 `<article class="lm-thread__floor">`，作为 **children 交给 ThreadSection**，与回复楼同构；页头只剩「板块+广告标识」与标题。顺手收掉四处内联静态值：标题 `fontSize:21 / fontWeight:800`（都不在阶格）→ `--lemo-fs-h1` + 700；标签行 `gap:6` → `.lm-thread__tags` 走 `space-2`；正文 `lineHeight:1.8` 内联 → `.lm-thread__bodytext`；`lm-page lm-col` + `gap:16` → `.lm-page--thread`。作者名那层 `span[style] + Link[color:inherit]` 也换成 `.lm-thread__author`，成链与降级两分支从此同一条样式。
- **`ThreadSection.tsx`**：加 `children` 槽（主楼），根节点从 `<section class="lm-thread">` 改成双层 `.lm-thread-wrap > section.lm-thread`；楼层内容收进 `.lm-thread__main`。**楼号逻辑一行未动**——回复楼仍 `index+2`，因为第 1 楼现在由主楼显式占用，语义与改前一致。

### 三、✅ 实测（两端各验，桌面端用 §2.27 的同源 iframe 法）

- **移动 430px 真视口**：楼层 `[1楼, 2楼, 3楼]`（p30）/ `[1楼…4楼]`（p1）= 主楼并进成 1 楼生效；面板 `rgb(255,255,255)` + 12px 圆角 + `padding-left:12px`；`.lm-thread__floor` computed `display:flex`、作者头 `flex-direction:row`（**桌面结构没串到移动端**）；标题 23px/700；页宽 415 未受 720 约束；横向溢出 **0px**；楼层头像 2px 外扩热区仍命中链接本身（AvatarLink 的 44 契约没被重排弄坏）。
- **桌面 1280px（同源 iframe，`innerWidth=1280` → 媒体查询真激活）**：`.lm-thread__floor` computed `display:grid`、`grid-template-columns: 128px 510.67px`；作者头 `column` + `align-items:center`、实测宽 **128px**、头像在竖栏内居中（偏差 <3px）；楼号归位左栏（距面板左缘 71px）；整页 **720px** 居中，面板 688、吸底回复栏 720，**三者中线差 0px**（改前是"正文 1160 宽、回复框 720 居中"两套宽度打架）；关联型号卡 511px 恰等内容列宽、不出格；横向溢出 **0px**。
- **分隔线逐条 computed 断言**：`borderTopWidth = [0px, 0.667px, 0.667px]`（1 楼贴面板上边不再叠线，回复楼之间各一条）+ 工具条自带一条。**这里第一次写错**：用 `.lm-thread__floor + .lm-thread__floor` 时回复区第一条实测 **0px**——主楼与 2 楼之间隔着工具条，相邻兄弟选择器失配 → 改「全给 border-top + `:first-child` 摘掉」（坑档 §2.28）。
- **只看楼主在桌面竖栏下实测可用**：点工具条 chip，楼层 3 → 1（只剩 1 楼）、楼号数组回到 `["1楼"]`；主楼属楼主，过滤后保留，符合贴吧语义。
- **楼中楼右列落位**：夹具库没有子回复（23 条 seed 评论 `parentId` 全空），于是在探针 iframe 内按同一套 class 注入一个 `.lm-thread__sub` 测几何：`left` 与 `.lm-thread__main` 完全相同（偏移 0px）、宽 511 = 内容列宽 → 楼中楼整体待在右列不越栏。**注入节点验完已 remove，夹具数据一条未动。**
- `npx tsc --noEmit` 0 错、`npm run build` 通过（`/posts/[id]` 9.58 kB，与改前 9.59 kB 持平，没塞新依赖）。

### 四、明确出范围 / 待他点头

- **移动端刻意没动**（他选的就是"只做桌面贴吧 PC 结构"）：作者头仍是横排行式，这本身也是贴吧 App 自己的形态。
- **观感未经真宽屏目视**：§2.27 的 iframe 法只证明结构与几何，宽屏下竖栏够不够宽、留白舒不舒服要他在 ≥960 窗口看一眼；`--lemo-thread-aside` / `--lemo-thread-w` 都是单点 Token，一句话就能调。
- 贴吧有而本次**没做**：楼层分页 / 楼层电梯 / 作者等级与发帖数 / 全部楼层引用。楼层电梯与"下一页"要先有服务端楼号分页（当前回复是一次性全量拉取），属另起一批。
- **详情页「本帖关联的可预拼装型号」这张卡 = 演示残留，经他定调原样留着**（复核本批时发现，不是本批引入）：
  - 出处：卡片文字在 **Initial commit `30a54a7`**，取数函数 `getBuildModelDetail` 在 `32a549d`（v0.2.0）。本批只把它从页面散装区搬进 1 楼内容列，`src/lib/` 一行未改。
  - 数据源是前端 mock 常量 `mockBuildModels`（`findBuildModel`），**不是**后端 `owned_models` 集合；格子看着像图其实是 `cover:{gradient:["#1e3a8a","#60a5fa"],emoji:"🤖"}` 的**无图兜底**（`.lm-cover` 弱网不破图契约），LM-01 压根没有 `photo` 字段。
  - 关键事实：**发布页没有关联型号的入口**（`grep linkedModel src/app/publish/page.tsx` 为空），序列化通道虽有（`core.ts:539` 白名单带 `linkedModelId`）但没人能填 → **真实用户发的帖永远不会出现这张卡，只有 mock 种子帖会亮**。
  - 他的裁定原话「留着演示就够了」= **不摘、不接真**。将来再看到"这张卡是不是 bug"，这条是终点，别重复排查；真要接真属 §四 11 站 checklist 级（types→schemas→formSchemas→发布页控件→迁移→mock 同步），另起一批。
- 本批已上线（见下节）。

### 五、🚀 上线（`bcd1835`，deploy v3 镜像外运）与生产复核

- **发版前置插曲**：本机 Docker Desktop 没在跑 → deploy 预检直接 `✗ 本地 Docker 守护进程未运行` 拦住（这也顺手解释了 `:8090` 夹具库为何掉了：daemon 停着，不是容器被删）。启动后 `lemoprobe-pocketbase` 按 restart 策略自己回来了，夹具卷没丢、health 200。
- **链路**：`41c3af9..bcd1835` push → `npm run deploy -- --host root@<IP>` → `DEPLOY_EXIT=0`；远端 `git HEAD=bcd1835`、web `✓ Ready in 336ms`、`✓ 14 个业务集合齐备`；三查 **web ✓**、**pocketbase ✗→脚本自愈 ✓**（§八.42 旧镜像假象第五次复发，`--force-recreate` 复核通过）。
- **产物层（CSS 是这批的唯一真相）**：线上 `/_next/static/css/dccf2d343b385a24.css` 命中 `.lm-page--thread`×2、`--lemo-thread-aside`×2、`.lm-thread__bar`×2、`.lm-thread__floor`×4、`.lm-thread__title`×1，且两条关键规则原文都在：`.lm-thread__floor:first-child{border-top:none}` 与 `grid-template-columns:var(--lemo-thread-aside) minmax(0,1fr)` → **移动端基础规则与 ≥960 覆盖层都烧进产物了**。
- **生产移动端（430 真视口，`/posts/local_mvketohu_3vwnyd`）**：水合 ✓、楼层 `[1楼,2楼,3楼]`、面板 `rgb(255,255,255)` + 0.667px 边框、`.lm-thread__floor` computed `display:flex` 且作者头 `flex-direction:row`（**桌面结构没串到移动端**）、分隔线 `[0px, 0.667px, 0.667px]`、标题 23px/700、页宽 415、横向溢出 **0px**；`<img>` 全部 host=`60.205.4.163:8090` 且 `naturalWidth>0`（192/1080 档）、**破图 0 张**——§八.41 那条消费面契约没被这次重排碰坏。
- **生产桌面端（同源 iframe 1280）**：`display:grid`、`grid-template-columns: 128px 510.67px`、作者头 `column` 实测宽 **128px** 且头像在竖栏内居中（偏差<3px）、页 **720** / 面板 688、**面板·页面·吸底回复栏三者中线同为 632px**、横向溢出 **0px**。探针 iframe 验完已 remove。
- **回归**：`/ /login /cabinet /posts /publish /u/suzaku /messages /notifications` 全 200；PB 游客 `posts` list 200（规则求值正常）；web 容器近 6 分钟日志 error/panic 计数 **0**；load 0.05。热态 TTFB 两轮对照改前基线：`/ 0.097–0.146`（基线 0.137）、`/cabinet 0.048`（0.050）、`/posts 0.096–0.102`（0.103）——**无变慢**。**注意**：发版后第一轮 `/` 曾测到 0.189s，是容器刚重建的冷态，按 §2.26 的教训必须补热态轮次再下结论。

## 已发布（2026-10-24 · `874346c`）—— Turnstile 只留注册一处 + 修「显示已通过却注册不了」

> 缘起：他两条指令——「Cloudflare 人机验证只要注册页面有就可以了，其他的删了」+「现在用户注册时下方显示已经通过人机验证，但是却无法注册，点击注册会弹请通过人机验证，解决一下」。

### 一、Bug 定位：控件显示"已通过"是真通过，弹"请先完成人机验证"是假指控

- **生产容器日志直出真凶**：`TypeError: fetch failed … [cause]: [AggregateError: ] { code: 'ETIMEDOUT' }`，栈指 `/api/turnstile/v0/siteverify` 那次 `await fetch`。该调用**没包 try/catch** → 抛错 = Next **500** → 前端 `if (!v.ok)` 一律弹「请先完成人机验证」。**服务端到 CF 的路不通，被写成"你没解题"**。
- **为什么"已通过"却是这样**：客户端出题走访问者浏览器（能到 CF），校验走服务端；两边不成对，所以"✓ 已通过"与"注册失败"能同时为真。
- **为什么服务端到不了 CF**（逐层量化，全部在容器内实测）：`challenges.cloudflare.com` 解析给 2 条 A + 2 条 AAAA；容器**没有 IPv6 出口**（`ENETUNREACH`），而 IPv4 TCP 握手实测 **261–307ms**，Node happy-eyeballs 给"单个地址"的默认判死线是 **250ms** → 每次都卡在换下一个地址、四个地址全灭。宿主机 `curl` 却 0.84s 正常拿到 405——**宿主通 ≠ 容器通**（这个差别差点把结论带偏）。
- **A/B 定量（同容器同 dummy secret 各 12 发）**：默认 250ms → **12/12 `ETIMEDOUT`**（每发 ~510ms）；`setDefaultAutoSelectFamilyAttemptTimeout(2000)` → **0/12 失败**（每发 ~330ms）。修法就是 route.ts 顶部那一行。
- **密钥配错这条路已经排除**：在服务器上 `awk` 取 secret 直接喂 curl、只回显 CF 的 error-codes（值不出网络不出对话）→ `invalid-input-response` 而非 `invalid-input-secret` = **sitekey/secret 是配对的真值**。三形态（`invalid-input-secret` 配错 / `already-seen-response` 复用 / fetch 抛错链路断）从此在日志里可一眼区分。

### 二、第二个同症状坑：CF 的 token 是一次性的

`siteverify` 校验过一次之后，同一 token 再打 → `already-seen-response` → 403 → 又是那句「请先完成人机验证」。典型链：**句柄撞车 → 改完句柄再点注册 → 永远出不去**（控件不会自己重新出题，屏幕上还挂着"✓ 已通过"）。与第一个坑症状一字不差，只修网络会留下一半。

### 三、改了什么

- **`src/app/api/turnstile/verify/route.ts`**：① 模块级 `setDefaultAutoSelectFamilyAttemptTimeout(2000)`（注释带 12/12 vs 0/12 这组数字）；② CF 调用包 `try/catch` + `AbortSignal.timeout(8000)`，链路失败回**可识别的 502**，不再裸抛成 500；③ `res.json()` 加 `.catch` 兜非 JSON；④ CF 的 `error-codes` **只 `console.warn` 进服务端日志、不进响应体**（不给探测者区分"密钥错"与"token 过期"的面）；⑤ 日志抓 cause 的 `code / errors[*].code / message` 三路（undici 抛 AggregateError，死因不在 `err` 本身；`AbortSignal` 的 TimeoutError 又没有 cause，故留 name+message 兜底）。
- **`src/components/ui/Turnstile.tsx`**：加 `resetKey` prop（父组件自增 → React `key` 变化 → 控件卸载重挂 → CF 重新出题带回新 token）；顺手删掉那个从来没用的 `useRef`（原 `ref` 拿到实例却不做任何事）。
- **`src/app/login/page.tsx`**：**注册**表单每次发 `/verify` 前就把 token 读进局部量、清空 state、`tsRound+1` 重挂（宁可在"新题还没出"时吃一次 400，也不复用死 token）；文案按状态码分叉——**4xx = 「请先完成人机验证」，5xx = 「人机验证服务暂时不可达，请稍后重试」**；**登录表单摘掉控件与 `/verify` 调用**。
- **`src/app/publish/page.tsx`**：摘掉控件、`tsToken` state、`/verify` 调用与 import；`isEdit ? null : <>…</>` 收缩成只留那句说明文案。发帖前置本来就是"必须登录"，滥写风险由 `pb_hooks` 的封禁/敏感词拦（已在服务端）。
- **文档口径同步**（改 UI 之外必须动的四处）：`CLAUDE.md` 红线 11② 从"三处"改"仅注册一处"并补两条硬约束（siteverify 必须包 try/catch + 放宽判死线；token 一次性必须重挂）；`docs/OPERATIONS.md` Turnstile 节加**假 token 探针**（403=容器能到 CF，502=到不了）；`docs/DEPLOY.md` env 表、`.env.production.example` 注释、`README.md` 两处批次描述。LESSONS 新增两节（happy-eyeballs 判死线 / token 一次性）。

### 四、并发审查（他令「仔细审查自己的代码逻辑，有没有并发错误」→ 抓到 2 项、修 2 项、排除 3 项）

- **① 注册提交没有防重入守卫（真缺陷，已修，A/B 实跑定量）**：`<Button loading={isSubmitting}>` 看着"提交中会禁用"，但 `disabled` 要等下一次 render 才落到 DOM，**同一 tick 的二连点照样进两次 `onSubmit`**。把守卫临时删掉复测：`/api/turnstile/verify` 计数 **2 次**；加回守卫后三连点仍 **1 次**。后果被一次性 token 放大成最难查的那种：并发两次送**同一个** token → 第二次 `already-seen-response` → 403 → 弹「请先完成人机验证」，而账号**第一次就已经建成功**，用户再试只会收到「该邮箱已被注册」，全程像站点在骗人。修法照抄仓内既有范式（`publish/page.tsx:116` 的 `busyRef`），不新造轮子。
- **② 卸载后的 CF 回调能写脏 token（隐患，已修）**：本批为了修一次性 token 而"每次提交都重挂控件"，于是**每一次注册都会走一遍卸载**——CF 的 `callback` 由它自己排队，可能在 `turnstile.remove()` 之后才落地，把已经被 `/verify` 消费掉的旧 token 写回 `tsToken`，正好盖掉新控件刚拿到的好 token。`Turnstile.tsx` 加 `aliveRef`（effect 内写 true、cleanup 写 false，兼容 StrictMode 的挂载-卸载-再挂载）+ `emit()` 门控，**只有当前挂着的那只控件能写父状态**。
- **③ 排除：`setDefaultAutoSelectFamilyAttemptTimeout(2000)` 是进程级全局可变状态**——并发面正好被"模块级、赋常量"这一形态消掉：**若写成"每次请求 set 完再还原"，A 的还原就会落在 B 的连接中途**，那是真竞态。现在的形态重复 import 幂等、无读写交错。代价（已在注释里写明）：本进程所有出站连接的换地址窗口一起放宽到 2s，含 RSC 拉 PocketBase；但 PB 走容器网 IPv4 单地址、微秒级握手，走不到这条线。
- **④ 排除：`resetKey` 自增与 `await` 的交错**——`setTsToken("")`/`setTsRound(n+1)` 都在第一个 `await` 之前同步发出，token 已先存进局部量，重挂与请求互不干扰；新控件的 `onSuccess` 只可能晚于清空，不存在"旧值覆盖新值"的时序。
- **⑤ 排除：路由侧无共享可变状态**（secret 每请求读 env、每请求独立 `AbortSignal`），并发请求互不影响；PB `users.email/handle` 的 UNIQUE 约束本来就是"两个并发建号"的服务端兜底，客户端守卫只是把误伤降到一次。
- **⑥ 记录未修（低危、非本批引入）**：登录页「邮箱未验证？重发验证邮件」是 `LinkButton`，`resending` 只换文案不换可点 → 连点会发多封邮件。要收口得给 `LinkButton` 补 `disabled` 形态，属另一件事，未擅自动。

### 五、资源账（他问「改动会不会增加资源压力变卡」→ 全部实测，不靠推理）

**结论：不会。首页与所有浏览路径一行新代码都不执行**（`/api/turnstile/verify` 只有点注册才打；控件只有注册视图才挂载）。逐项算：

- **服务端热路径没被碰**：容器内 `dns.resolve` 实测 `pocketbase` = **A 1 条 / AAAA ENODATA**（单地址、压根没有换地址这回事），双地址的只有 `challenges.cloudflare.com`（A 2 + AAAA 2）。所以"判死线 250ms→2000ms"这个全局放宽**只作用于注册那一次 CF 出站**，RSC 拉 PocketBase 的链路一个字节都没变。
- **CF 那一次的实际耗时**：放宽后单次 siteverify 实测 **330ms–1.2s**（正常响应）；对照旧状态 = 每发 ~510ms 然后 **100% 失败**。也就是"以前是必然多花 0.5s 再报错"，现在是花 0.3–1.2s 拿到成功。
- **超时不是变长而是变短**：旧代码那句 `await fetch` **没有 signal**，CF 应答慢/挂住时吃到 undici 的默认长窗口（`headersTimeout`/`bodyTimeout` 默认都是 300s 量级）；现在 `AbortSignal.timeout(8000)` 封顶，且"无路由"形态实测 **26–60ms 就返回 502**（`ENETUNREACH`/拒连都是即时错误，不等 2s）。并发最坏情况=一次注册持有一个 socket 最多 8s，而注册本身被人机题限速，量级不可能堆起来。
- **出站调用总量是下降的**：登录与发帖不再打 `/verify`，`/login` 页面连 CF 脚本都不加载（实测：注册视图 CF 资源条目 7 条 → **切回登录视图增量 0 条** → 再切回注册 +1 条）。旧实现是登录/注册/发帖三处都要付这份脚本 + 一只控件。
- **重挂控件会不会累积泄漏（本批唯一新增的客户端动作）——不会**：连点 5 次注册，`#cf-turnstile` 容器恒 **1**、`input[name=cf-turnstile-response]` 恒 **1**、全页节点 127→128（多的是那条错误文案）后**保持平**、`usedJSHeapSize` 54→54MB **持平**。结构上也堵死了：`key` 变化让 React 连容器子树一起销毁，库自己的 effect cleanup 又调 `window.turnstile.remove(id)`。代价如实说：**每次重挂多 1 发 CF 请求**（只发生在注册页、只发生在点提交之后）。
- **防重入守卫是减压的**：实测它把同 tick 二连点的 2 发 `/verify` + 2 次建号压回 1 发 1 次。
- **生产基线（改前，供发版后同 URL 对照）**：`load 0.08`、web 容器 `cpu 0.00% / 92.7MiB`、可用内存 643MB；TTFB 直连 curl `/=0.162s /login=0.054s /cabinet=0.076s /posts/=0.111s`。

### 六、✅ 实测

- **路由四态**（本地 dev 挂 CF **公开测试密钥**=非凭据，可进对话）：空 token → **400 缺少验证码**；任意 token（always-pass 测试 secret）→ **200**，真打一次 CF 往返 0.77s；坏 JSON body → **400**；链路不通 → **502** 且日志出码——两种形态分别验：URL 指死端口 → `bad port`；指不可路由 IP → `ENETUNREACH / connect ENETUNREACH 240.0.0.1:443`（临时改 URL 取证后已还原，`grep` 确认常量是原值）。
- **控件只在注册**：`/login` 登录视图 `iframe=0`、无 `min-height:65` 容器；点「立即注册」后 CF `api.js` 起来、`input[name=cf-turnstile-response]` 出 token（测试 sitekey 给 `XXXX.DUMMY.TOKEN.XXXX`）；`/publish` DOM 里 `turnstile` **零匹配**（含 iframe 与文案）。
- **一次性 token 重挂实测**（不是推理）：填表 → 句柄填已占用的 `suzaku` → 提交 → 报错「该句柄已被占用」且 widget id 由 `cf-chl-widget-v8v51` 变成 `…0jh01` = **确实重新出题**；改唯一句柄再点 → 进「注册成功，请验证邮箱」第三视图。
- **闸门顺序**：`npx tsc --noEmit` 0 错 → 杀掉 dev（按 CommandLine 验身份，确认是 `next\dist\bin\next dev` 那条链才杀）→ `npm run build` 通过 → 之后重开 dev 复跑浏览器取证。
- **夹具残留（诚实报）**：这轮在**临时探针库**（compose project `lemoprobe`，:8090）里真建了一个账号 `ts_smoke_24` / `ts-smoke@example.invalid`，未验证所以登不进；`docker compose -p lemoprobe down -v` 连库一起消失，我没有替它删行。

### 七、🚀 上线（`874346c`，deploy v3 镜像外运）与生产复核

- **链路**：commit `874346c` → push `43e31f1..874346c` → `npm run deploy -- --host root@<IP>`；`DEPLOY_EXIT=0`、远端 `git HEAD=874346c`、web `✓ Ready in 310ms`；三查 **web ✓**、**pocketbase ✗→自愈 ✓**（§八.42 旧镜像假象第四次复发，脚本 `--force-recreate` 复核通过）、`✓ 14 个业务集合齐备`、无 ERR/panic。sitekey 与 secret 都没动，纯代码发版。
- **改前后同一条探针的对称反转**（这就是本批的验收断言）：`/api/turnstile/verify` 带假 token —— **改前 500**（`docker logs` 里 `TypeError: fetch failed … ETIMEDOUT`）→ **改后 403**（1.17s 首发 / 0.41s 热）；空 token 仍 **400**=闸门在。新容器日志最近 3 分钟 `fetch failed`/`ETIMEDOUT` 计数 **0**，并出现新格式 `[turnstile] 校验失败 http=200 error-codes=invalid-input-response`（顺带证实 CF 的失败响应是 **HTTP 200 + success:false**，所以路由必须按 `data.success` 判、不能按状态码判）。
- **产物层（证明线上跑的就是这份代码，不看 HEAD）**：`/_next/static/chunks/app/login/page-2323ec8d5dcdfd22.js` 命中本批新文案「人机验证服务暂时不可达」；同一 chunk 内 `api/turnstile/verify` 出现次数 **2 → 1**（登录提交路径已不调用）；`/publish` 页面引用的**全部 chunk 里 `turnstile` 零命中**（发帖闸门连代码一起不存在）。
- **生产真控件端到端（不建号的做法）**：`/login` 登录视图 `cf-turnstile-response` **不存在**；切到注册视图控件自解，拿到**真 token 837 字符**；用已占用句柄 `suzaku` 提交 → **恰好 1 发 `/verify`** → 错误是「该句柄已被占用」而**不是**「请先完成人机验证」= 校验真的过了、请求真的到了 PB；提交后控件 id 由 `…cmsdh` 变成 `…r86sm` = **重挂在生产生效**。`gate-check@example.invalid` 全程未落库（create 被句柄冲突拒绝）。
- **回归与资源复核**：`/publish` 水合 ✓、标题字段与「发布」按钮在、板块 chip 正常、console 0 条；`posts` 游客 list 200（规则求值正常）。TTFB 三轮热态对照改前基线：`/ 0.137–0.138s`（基线 0.162）、`/login 0.050–0.058`（0.054）、`/cabinet 0.050–0.052`（0.076）、`/posts 0.103–0.114`（0.111）——**没有一条变慢**；服务器 load 0.17（我自己在 curl 它）、web 容器 `cpu 0.01% / 75.3MiB`（改前 92.7MiB）、可用内存 664MB。

### 八、还没做 / 需要他点头

- 登录与发帖从此**不受人机验证保护**（按他的要求）：撞库与刷帖的回退手段只剩 PB `authRule` + 邮箱验证 + 后台封禁 + moderation 钩子。若之后要恢复，`/api/turnstile/verify` 与 `Turnstile` 组件都还在，两处各接回三行即可。
- `PB /_/` 后台登录仍无验证码（历史边界，未变）。

## 已发布（2026-10-24 · `34b9a6b`）—— 点头像进主页（A 类 4 处；B/C 类留档待做）

> 缘起：用户要「在任何页面点击一个人的头像，都能进到 TA 的主页」。范围经 AskUserQuestion 定为**只做 A 类**（最稳、零回归风险），B 类（卡片内头像）与 C 类（通知列表）明确留下。

- **动手前先做全站穷举侦察**（Explore 只读扫 14 处人头像落点，排除 16 处 `Cover` 用于藏品/广告/机构封面的非人物头像）。结论把问题分成三档，**关键判据不是"有没有头像"，而是"头像是不是已经在一个 `<a>` 里面"**：
  - **A 类｜独立渲染 → 直接套 Link（本批 4 处）**：帖子详情作者头像、评论区楼层头像、展柜头部头像、黑名单列表头像。
  - **B 类｜已在卡片链接内（3 处，本批不做）**：论坛列表行 `PostItem`、首页笔记卡 `NoteCard`、私信会话列表 `ConversationList`——整行/整卡本身就是 `<Link href="/posts/…">`。**`<a>` 里不能再嵌 `<a>`，也不能放 `<button>`**（非法 HTML，浏览器会重排 DOM 把内层顶出来）。正解是把头像**拆成外层链接的兄弟节点**（两个平级真链接），代价是卡片 DOM 重排 + 瀑布流 hover/尺寸两端回归 → 用户选择这轮不动。
  - **C 类｜拿不到 handle（1 处，本批不做）**：通知列表操作者头像。`AppNotification` 只有 `actorName/actorAvatar/actorId`，**没有 `actorHandle`**；要动 types → zod（否则解析器静默丢字段）→ 服务端钩子写 handle → mock 补字段，属"新增字段"级改动且改钩子必须重建 pocketbase 容器 → 建议另起一批。
  - **已存在、当范本抄的 2 处**：私信会话头 `ChatPane.tsx:211`、关注/粉丝列表 `FollowLists.tsx:36`（都是"头像+名字同链"的 `inner` 三元写法）。
  - **刻意不动的 2 处本人头像**：顶栏头像→`/me`、`/me` 页头像→`/me/edit`（批次10 的既有设计，不是缺陷）。`/u/[handle]` 页自己的头像也**不加链**（点了是本页，价值为零）。
- **改法与三处必须守住的约束**（都写进了代码注释）：
  1. **有 handle 才成链**，无 handle 保持不可点的原样。`post.authorHandle` **不入库**，只在远程模式由 `overlayAuthors` 回填（`serializePost` 白名单里根本没有这一列）→ mock 帖与离线态拿不到；硬链出去就是 `/u/undefined` 坏链。四处全部沿用各文件既有的"名字行同款降级"。
  2. **`<a>` 上固定 width/height 不生效**（inline 元素），必须 `display:block`。所以 `thread.css` 的 `.lm-thread__avatar` 补了 `display: block`（该值对原来的 `<div>` 无影响），另两处用内联样式带上 `display:"block"`。**不补这一条的症状是"头像塌成一条"**，且只在有 handle 那条分支出现——mock/演示态看不到，极易漏检。
  3. **头像一旦成链，容器上的 `aria-hidden` 必须摘掉**（`aria-hidden` 子树里不能有可聚焦元素：读屏会跳过它，Tab 却能停上去）。四处里 `me/blocks` 原来就带 `aria-hidden`，已按"成链分支不写 aria-hidden、只有降级分支保留"处理。同时补 `aria-label="查看 X 的主页"`，与 `ChatPane` 既有文案一致。
- **✅ 实测（本地 lemoprobe 夹具 + dev，逐处取证）**：
  - `/posts/p30`：作者头像 = `<a href="/u/mecha-friend">` 40×40 `display:block` 带 aria-label；两个评论楼层头像 = `<a href="/u/suzaku">` 32×32；页内 `/u/` 链共 4 条（头像 3 + 名字 1），**0 条含 `undefined` 或 `#` 的坏链**。
  - **降级分支实测**（不是推理）：`/posts/p9` 作者 `authorId="u5"` 是 mock 身份、库里无行 → 头像保持 `<div>`、页内 `/u/` 链接数 **0**、无坏链。
  - `/u/mecha-friend/cabinet`（他人）：头像 `<a href="/u/mecha-friend">` 56×56，同卡「私信 + 分享」两按钮不受影响；`/cabinet`（本人）：头像链到 `/u/suzaku`（与 `/me` 菜单「我的公开主页」同落点），**「私信」仍不渲染**——上一批的 isSelf 门控没被这次改动碰坏。
  - `/me/blocks`：为造这一处数据临时建了一条拉黑行（验完删除，`user_blocks` 回到 0 行、私信 5 行未受影响、账号仍 2 个）；页面里头像与名字是两条独立 `/u/mecha-friend` 链接，头像 `aria-hidden=null`，且 **`[aria-hidden]` 内含可聚焦元素的计数 = 0**。
  - `npx tsc --noEmit` 0 错、`npm run build` 通过；上述取证全部发生在改代码之后（浏览器跑的是 dev 版，build 之后未重跑浏览器，按闸门顺序视为同一份源码）。
- **明确出范围（下次要接上就从这条清单开始）**：B 类 3 处（`PostItem.tsx:39` / `NoteCard.tsx:66` + 同卡 `covers[0] ?? authorAvatar` 的兜底封面即头像 `NoteCard.tsx:60` / `ConversationList.tsx:30`，另注意 `feed-desktop.css:40-42` 桌面端 `.lm-note__avatar{display:none}`——桌面根本没有头像可点，只能点作者名）；C 类 1 处通知（`NotificationsLoader.tsx:115-119`，还叠加"有 postId 在 Link 内、无 postId 不在"的双形态）；`admin/UsersPanel.tsx:226` 后台头像（工具页，未纳入"任何页面"）。

### 同日复审收口（他令「重新审查有没有代码漏洞/鲁棒性/红线/模块化」→ 抓出 4 项，全部已改）

- **① 触控热区不达 44px（真缺陷，红线级）**：新头像链接是 32×32（评论楼层）与 40×40（详情/黑名单），低于 `--lemo-touch-min`。项目 2026-10-21 的裁定是"视觉不动 + `::before` 撑热区"，但**这三处撑不了**：容器为了圆形裁切带 `overflow:hidden`，伪元素伸出盒外的部分会被自己裁掉（LESSONS 早记过这条）。**解法是把裁切职责换人**：`.lm-cover` 本来就自带 `overflow:hidden`，给它补 `border-radius:50%` 即可成圆，外层容器于是**可以不再裁切** → `::before` 撑热区成立。热区量用 `inset: min(0px, calc((var(--avatar-size) - var(--lemo-touch-min)) / 2))`：**只在不足 44 时外扩**（32→−6px、40→−2px），已达标的（展柜 56）算出 0 不外扩，否则会去抢旁边按钮的点击。
  - **实测（elementFromPoint，不是看代码）**：32px 头像 `::before inset=-6px`，盒子外 3px 的点命中链接本身；**名字链接（x=71）仍归自己**（头像热区右缘 67，留 4px）；40px 头像 `inset=-2px`、伪元素实测 44×44；56px 头像 `inset=0px`，盒子外 1px 命中的是卡片、私信按钮照常可点。圆形没丢：`.lm-avatar` 与内层 `.lm-cover` 的 computed `border-radius` 均为 50%，`.lm-cover` 仍 `overflow:hidden`。
  - **热区只给链接态**：`a.lm-avatar::before`——降级的占位 `<span>` 是纯装饰（身份由旁边名字承载），让它也外扩只会白吃邻接元素边缘的指针事件。实测占位分支 computed `::before.content = none`。
- **② 同一个三元写了 4 遍 → 抽 `components/ui/AvatarLink.tsx`**：handle 门控、圆形、44 热区、`aria-label` 文案、降级占位**五件事全站只写一处**（组件无 hook，**刻意不加 `"use client"`**，帖子详情那个服务端组件也能直接用）。`emojiSize` 设为**必填**：`Cover` 的默认值是 40，套进 32px 头像会撑破，必填比给个"看起来合理"的默认值安全。四个落点改为传 `size/emojiSize`，删掉 `AUTHOR_AVATAR_BOX`、`OWNER_AVATAR_BOX` 两个模块常量与 blocks 页两份内联样式（**顺手把内联静态值收回 CSS**，符合守则"静态值写成 lm- 类"）。
  - 已有的两处"头像+名字同链"（`FollowLists`、`ChatPane`）**刻意不迁**：它们链的是整行/整块资料头，不是头像单点，与 `AvatarLink` 不是同一个形状，硬套反而要多一层。
- **③ 死 CSS 清掉**：`.lm-thread__avatar` 整条删除（规则搬进 `.lm-avatar`，含无头像时的 `background: var(--lemo-bg)` 空圈占位），thread.css 留一行指路注释。全仓 grep 确认零残留引用。
- **④ 顺手收掉已上线那批（`9322f04`）复审时抓到的三处小瑕疵**：分类按钮的 `aria-controls` **只在展开时挂**（收起后 `#lm-channelbar-cats` 不存在，指向不存在的 id 是无效 ARIA 引用；实测收起=null、展开=有值）；删掉改口后留下的多余别名 `const catRowOpen = catOpen`；首页推广位 `AdCard` 的隐藏条件补 `&& !category`（原来只看 `keyword`——选了分类还挂一条无关推广，看着像筛选没生效；当前 `plazaAds=false` 无实害，属一致性收口）。
- **⑤ 复审补验的唯一未走过分支**：把 `user_blocks.blockedId` 指向不存在的 id → `/me/blocks` 回落「用户 zzzzzz」+ 头像为不可点 `<span aria-hidden>`、`[aria-hidden]` 内可聚焦元素 **0**、零 `/u/` 链接；同页另一行真人 → `<a>` + aria-label + 头像与名字两条链接。验完两行脏数据都删（`user_blocks` 回 0、私信 5 行、24 篇 published 未受影响）。
- **⑥ 复审中改掉的自己的错**：`CabinetHeader` 新增过一处 `gap: 6`（**6 不在间距阶格** 4/8/12/16/24/32/40 上，守则明写不许新增）→ 改 `var(--lemo-space-2)`，实测 computed `gap=8px`、动作组 157×36、卡片不溢出；`avatarBox` 原写在 render 体内（每次渲染新建对象）→ 已随 ② 一并消失。
- **⑦ 一条写进 LESSONS 的事实被复审核出是错的**：§八.48 原写「`users` 是**唯一**没有 legacyId 的集合」。逐集合拉 fields 实测：有 legacyId 的 **8 个**全是内容/展示型（posts/comments/notifications/orgs/ad_slots/展柜三件套），没有的 **10 个**（users/follows/user_interactions/private_messages/user_blocks/post_views/build_sessions/reports/sensitive_words/announcements）全是关系/行为/配置型。已改正，并把判据从"记清单"换成"记分界线"。**元教训：别把单次探针的结论写成"唯一/全部/从不"这类全称判断——要么穷举，要么别写全称。**
- **复审结论（查过没问题的部分）**：安全——无 `dangerouslySetInnerHTML`、分类 filter 值全部来自 config 白名单再经 `q()` 转义（用户输入进不了 filter）、`href` 由 React 转义（handle 再脏最坏 404，不可注入）、无新增外链、`backend/` 一行未改（夹具全在 gitignore 的 pb_data 卷里，**发版不会带上线**）；红线——zod preprocess 未碰、§四 十一站 checklist 不适用（复用 tags，types/schemas/迁移全未动）、无钩子/迁移改动故不需重建 pocketbase、杀进程前按 CommandLine 验身份；守则——未新增断点、未引入第三种样式范式、选中态不只靠颜色、新增开关按钮守住 44×44；鲁棒性——`categoryFilter`/`matchCategory` 对未知 key/空 tags/undefined 分类安全返回，`INITIAL_KEY` 段数已同步（4→5），真分页与离线回落同语义且本机副本也过客户端过滤，发布页标签上限 5→6 实测一个话题不丢、编辑态别名反推实测（机甲娘→机娘）。`npx tsc --noEmit` 0 错、`npm run build` 通过、全程 0 条 ≥400。
- **一处解释不了的观测（不编理由，但有了新的嫌疑对象）**：删临时拉黑行时 DELETE 曾返回 **404 但列表已是 0 行**；同类操作在复审这轮正常返回 **204**（两次终态都对）。成因未查明。**发版复核时发现本机所有 Python/浏览器流量都走代理 `127.0.0.1:7897`（见下条与 LESSONS §2.26），这个 404 很可能同样是代理发的而非 PB**——但两次都走同一条路径却结果不同，所以仍不下结论；若再现，先用 curl 直连同 URL 复核。

### 🚀 上线（`34b9a6b`，deploy v3 外运，构建 1.0min）与生产复核

- **闸门**：三查两行全 ✓（pocketbase 又是"旧镜像假象"→ 脚本自愈 `--force-recreate` 后复核 ✓，§八.42 第三次重演）；web 镜像 15:46 新建；远端 `git HEAD=34b9a6b`；`Server started`／`✓ 14 个业务集合齐备`／`Ready in 315ms` 齐；`DEPLOY_EXIT=0`，无 ERR/panic。
- **产物级取证**（比看 HEAD 硬）：线上下发的 `/_next/static/css/c7dc3047a204cc0b.css` 里 `.lm-avatar{…width:var(--avatar-size)…}`、`a.lm-avatar:before{inset:min(0px,calc((var(--avatar-size) - var(--lemo-touch-min)) / 2))}`、`.lm-avatar .lm-cover{border-radius:50%}` 三条全在，**死规则 `.lm-thread__avatar` 0 命中**（确实随包清掉了）。
- **功能实测（生产，浏览器 profile 里存着 `LEMO/test` 真实登录态，正好两种身份都验到）**：
  - `/posts/local_mvketohu_3vwnyd`：作者头像 = `<a href="/u/1919810">` + aria-label「查看 LEMO/test 的主页」，40×40、`::before inset=-2px`（热区 44）、外层 `overflow:visible`、两层 `border-radius:50%`；**这个账号用的是真实照片头像**，等于顺带验了"裁切职责交给 `.lm-cover`"在真图路径上没破。盒外 1px 命中链接本身。
  - `/u/suzaku/cabinet`（**他人**展柜）：「私信 + 分享」两枚都在（74×36），头像 56×56 链到 `/u/suzaku`、`inset=0px`（达标不外扩）、盒外 1px 命中的是卡片不抢按钮；点「私信」→ `/messages/9dbxdzdv1d5tjko`，会话头解析出「🦅 朱雀流 / LEMO号：suzaku」+ 输入框与发送键 —— **线上也证实了 users 的对外 id 就是 PB 行 id**（§八.48 那条结论的生产佐证）。**没有发消息**：那是两个真实账号之间的可见数据，不在授权范围。
  - `/u/1919810/cabinet`（**本人**展柜，当前登录身份就是它）：**只有「分享」没有「私信」** —— isSelf 门控在生产按设计生效（这一处本来差点被我当成"私信按钮丢了"的缺陷，查了 `localStorage['lemo.pb.auth']` 才确认是自己看自己）。
  - `/u/suzaku`：主页头像**仍不是链接**（本人/资料页自指，刻意不做），关注/私信/拉黑三枚齐全，全页零 `undefined`/`#` 坏链。
  - 首页：分类按钮 44×44 在左端预留位、三档 chip 正常，选「机甲」→ 发现流空态文案正确渲染、**收起后仍保留筛选**（按钮文字「机甲」、`aria-controls` 收起时为 null）；生产那 1 篇帖子无标签，故两档皆空——**用"切回全部能看到它"做正向对照**，不看"筛出了内容"。
- **⚠️ 复核中抓到的重要测量陷阱（已记 LESSONS §2.26，并撤回我先前两个错误归因）**：浏览器里那条 PB 查询 `duration=5062ms`、Python 直打 0.6–6s、外加一次 `/?_rsc=` **502**，看着像"新 filter 拖垮查询 + 服务端在抖"。**全是假的**：本机跑着代理 `127.0.0.1:7897`，**Python urllib 与 Chromium 都走它，而 Git Bash 的 curl 故意不认大写 `HTTP_PROXY`**；curl 直连 `/api/health`（50 字节零查询）= **37–47ms**，服务器 `uptime` load **0.04**、三容器 CPU **0%**、可用内存 654MB、备份侧车 12 小时前就同步完（`Next sync in 86400s`）、磁盘 46%。那个 502 极可能也是代理发的（curl 直连同 URL 九次全 200）。**我先前说的"502 是容器重建窗口期的瞬态"是猜测，撤回。**
  - 纪律固化：**测延迟只用 curl 直连且同工具同口径**；判"服务器慢还是链路慢"先打 `/api/health`；看到 4xx/5xx 先确认是谁发的（curl 复核 + 服务器只读快照）。浏览器只用来数**请求条数**与断言行为，不用来判快慢。
  - **不影响既有结论**：性能第一批（`2e1ac70`）的 TTFB 新旧对照全程 curl，有效。

## 已发布（2026-10-24 · `34b9a6b`，与上节同一个 commit）—— 他人展柜页加「私信」入口（复用 DMButton，含一次自查纠错）

> 缘起：用户提「我需要用户在浏览他人主页时，可以私信选项」。**先查现状再动手**：`/u/[handle]` 批次12 起就有「关注/私信/拉黑」三个按钮，线上实拍也确认渲染正常——所以缺的不是主页，而是别的落点。把"能落到某个人"的页面全查了一遍：公开展柜 `/u/<handle>/cabinet`（主页右端「TA 的展柜 ›」的落点）**只有名字和统计，一个动作按钮都没有**；收藏集详情、帖子详情页也都没有直接入口。AskUserQuestion 让他定范围，**选了「只补展柜页」**。

- **改动只有一处**：`CabinetHeader.tsx` 的动作位从单枚「分享」变成一个 `gap:6` 的动作组（`DMButton` + 分享）。**不写新组件、不加新文案、不动 api 层**——`DMButton` 自带三态门控（`isSelf` / `featureFlags.privateMessages=false` / 未登录跳 `/login` / 后端不可达 toast 提示），而本卡被自己的展柜（`/cabinet`，mode=own）与他人展柜（mode=public）**共用**，靠它自身的 isSelf 就能在本人页隐身，**刻意没有在 CabinetHeader 里再判一次 `mode`**（双份判据迟早漂移，同 §六.1 双真相源纪律）。
- **✅ 实测（本地 lemoprobe PB + dev，身份=demo 朱雀流）**：
  - 他人展柜头部按钮 = `私信 + 分享`（各 36px 高，`--sm` 档与主页同款），430px 视口下卡片 `scrollWidth == clientWidth` **不溢出**；
  - 自己的 `/cabinet` = **只有「分享」**，私信不渲染（isSelf 门控生效，不需要 mode 分支）；
  - **真实账号全链路**：本地库里只 1 个真实用户，为验链路用超管建了第二个真实账号（`机娘师傅 / mecha-friend`，密码由脚本 `secrets` 生成、零回显）→ 进它的展柜点私信 → `/messages/avgk7ubl0ml4q67`，会话头渲染出 **头像 + 机娘师傅 + LEMO号 + 可点回主页的 Link** → 输入并发送一条 → 气泡出现且标"刚刚" → **`location.reload()` 后消息仍在**（真落库）→ 全程 **0 条 ≥400 请求**。
  - `npx tsc --noEmit` 0 错。
- **⚠️ 自查纠错：我把一条既有经验错误地推广到 `users` 集合**（已记 LESSONS §八.48）。从他人主页点私信会跳 `/messages/u5`，而 `users/records/u5` 返回 404、会话头只剩"私信"两字——我据此判定这是"legacyId 被当 PB 行 id 用"的既有缺陷（§八.15 同族），动手给 `getPeerProfile` 加了"先按 legacyId 查、再按行 id 兜"。**探针当场证伪**：`users` 按 `legacyId=` 过滤是 **400，字段根本不存在**（对外 id 就是行 id，`getOne` 本来就是正确读法）；而 `喵匠/u5` 只活在 `src/lib/mock` 里，**本地库压根没有这行**——那个 404 是"查无此人"的正确降级，ChatPane 头注早写明 `peer=null 回落 id 前缀`。**已全部撤销**（`messages.ts` 现在与改前逐字一致，只多了一段把这个结论钉住的注释），改为"建一个真实账号再验"的正路。**元教训：本地是 mock 与远程混跑的混合态，任何"查不到"要先分诊成 mock 垫底嫌疑，再谈是不是缺陷。**
  - **⚠️ 二次纠错（复审时抓到自己）**：上面这段第一版还写了「users 是**唯一**没有 legacyId 的集合」——**也是假的**。逐集合拉 fields 实测：有 legacyId 的 8 个全是内容/展示型（posts/comments/notifications/orgs/ad_slots/展柜三件套），没有的 **10 个**（users/follows/user_interactions/private_messages/user_blocks/post_views/build_sessions/reports/sensitive_words/announcements）全是关系/行为/配置型。**正确的判据是这条分界线，不是"谁唯一"**（详见 LESSONS §八.48 已改正版）。教训：把一次探针的结论写成"唯一/全部/从不"这类全称判断之前，要么穷举要么别写全称。
- **明确出范围**：帖子详情页作者行、收藏集详情页仍无直接私信入口（他没选）；`/u/[handle]` 主页的原有三按钮不动。

## 已发布（2026-10-23）—— 首页分类筛选：渠道条「分类」三档 + 发布页一键打标（**复用 tags 列，零迁移**）

> 缘起：用户要「最上方增加一个筛选机制，三种类型：机娘 / 机甲 / 其他；点开分类标出现三个选项，选完之后发现、论坛、官方只显示该分类下的内容」。第二轮定调：**复用发帖标签**——作者发帖时加标签，加了就能被筛出来；不加也行，因为筛选可以不开（「全部」就是不过滤）。四项建议经「全部执行」采纳：① 先探针再写代码；② 发布页加一键分类标签（否则自由标签命中率太稀）；③ **砍掉「其他」档**（没人会主动打 `#其他`，三档改成 全部/机娘/机甲，UI 形态不变）；④ 官方面板不参与。

- **为什么不加字段**：`tags` 已经端到端通了——json 列在原始迁移 `1792229127` 里就有、`serializePost` 白名单含它（`core.ts:535`）、zod 也认（`schemas.ts:295`）。而"不加标签的帖子在开筛选时不出现、但筛选默认关着"这个语义，正好绕开了新增字段必带的存量回填与默认值难题。**本批不写迁移、不改 types、不动后台。**
- **探针先行（三轮，本地 lemoprobe 容器，结论进 LESSONS §八）**：`tags="机甲"` **恒 0 命中**（json 列上 `=` 比的是整列值，不是元素）；裸 `tags~"机甲"` **把「机甲娘」一起吃掉**（3 命中 vs 应有的 2）；只有 **`tags~'"机甲"'`**（LIKE 模式带上 JSON 的双引号）是元素级精确匹配。仓内 `q()` 生成的转义形 `tags~"\"机甲\""` 与单引号形**实测等价**（同 total 同命中集）→ 实现走 `q()`，不手写引号。附带：`%`/`_` 当值传进去是 0 命中而非全集（通配符不泄漏）、`tags~'""'` 也是 0 命中。这也**结掉了批次11 留下的"未探针实证不猜"降级注记**（`getPostsPaged` 头注已改写：关键词搜索仍不带 tags 维度，因为那是子串语义、会改变既有搜索行为，属独立决定）。
- **`src/lib/config.ts`**：新增 `postCategories = [{key:"机娘",tags:["机娘","机甲娘"]},{key:"机甲",tags:["机甲"]}]` + `PostCategoryKey` 类型。**tags 是别名数组不是单值**——作者最可能打的写法是「机甲娘」，只做单值精确匹配时最常见写法两个分类都不命中，筛选看着像坏了。**写入端只落规范值（别名表首项），读取端宽容全部别名** → 将来改别名表不用回改历史数据。
- **`src/lib/api/posts.ts`**：`categoryFilter(key)`（包内）按 key 查白名单拼 `(tags~q('"a"') || tags~q('"b"'))`，未知 key 返回空串＝不筛（用户输入进不了 filter 串）；`matchCategory(post,key)`（导出）是它的客户端等价，`includes` 精确比对。**两条路径必须同语义**，否则离线与联网看到的不是同一个集合。`getPostsPaged` / `getPlazaFeedPaged` 各加 `category` 入参：真分页路径 push filter，回落路径（离线/demoLocal/开关关）走 `matchCategory`。
- **渠道条 UI（`HomeTabs.tsx` + `nav.css`）**：左端一枚 44×44 图标按钮（`IconSliders`，与右端搜索按钮对称落在 `__row` 的 `padding-inline: 44px` 预留位内 → **居中标签光轴不位移**，实测按钮 x=16..60、首位标签 x=138，无重叠），点开是三档 chip 行（全部/机娘/机甲，`.lm-chip` 32px，选中态黑底加粗＝不只靠颜色）。**没有新造 popover 组件、没有加依赖**：仓里只有 Radix dialog/tabs/toast，而"按钮切换第二行"正是同文件里搜索框已有的语法。
  - **收起后筛选保留，可见性由按钮上的分类名承担**（首版是"收起即清除"，用户验收后改口，详见本节末「⚠️ 首版收口后用户反馈一条行为缺陷」）：chip 行开合与 `category` 完全解耦（`catRowOpen = catOpen`），收起时按钮从 44×44 图标长成一枚带分类名的胶囊（`<IconSliders/> 机甲`），**文字＝非颜色状态信号**（红线），`aria-label` 两态（「分类筛选」/「当前分类：机甲，点开可更改」）。只有显式点「全部」chip 才清掉筛选。**这里刻意不跟搜索框的"收起即清空"走同一条教义**——搜索框收起后不留任何痕迹，而分类按钮收起后仍显示当前档位，"看不见却生效"的前提不成立。

- **⚠️ 首版收口后用户反馈一条行为缺陷（同日二次改）**：第一版把「收起 chip 行」与「清除筛选」绑在一起（`catRowOpen = catOpen || category !== ""` + 开关按钮在有筛选时兼作「清除并收起」），理由是照搬搜索框"不留看不见却生效的筛选"。用户验收时明确指出这不是他要的：**"选完之后把它关掉，又变成全部了。我要记住选项，需要改再点开再选。"**
  - **改法**：解耦 + 让状态自己可见（见上条）。**教训**：把另一处的既有教义当默认前提，等于替用户做了他没做的决定——搜索框那条规则成立是因为它收起后**什么都不剩**，而分类按钮本就能带文字标签，前提不同就不该照抄。**先问"可见性由谁承担"，再决定要不要清除**。
  - 顺带新增的约束：分类名限 **2–4 字**（`nav.css` 同处按 320px 窄屏算过余量：按钮右缘 x≈78、首位标签热区左缘 x≈91），将来要加长名字得先改成 chip 行常驻方案。
  - **✅ 二次实测（demo 身份，收起态逐项）**：收起后论坛仍 3 条 `[local_d86aca04, p4, p6]`、按钮文字「机甲」、aria-label「当前分类：机甲，点开可更改」；切到官方 → 控件与 chip 行都不渲染（组织卡 5 张正常）；切回论坛 → 文字与 3 条都在（**筛选跨面板保留**）；显式点「全部」→ 回到 12 条、按钮文字清空。按钮 44×44 高、宽 62、x=16..78 与首位标签 x=138 无重叠（含 8px 热区余量），标签字号 13px（`--lemo-fs-aux`）。
  - **官方面板整个控件不渲染**（它列的是 Organization，没有 tags 概念）——而不是渲染一个点了没反应的按钮。绝对定位在预留位内，隐藏不推移居中标签。
  - **不持久化到 localStorage（本批未改，仍是当次浏览意图）**：收起 chip 行会保留筛选，但**刷新页面/重新进站会回到「全部」**。用户这次说的是"关掉别再变全部"，这条已满足；刷新后要不要也记住属另一档决定，**待他定**（若要做，成本是 `config.storageKeys` 加一键 + `useState` 初值读它 + 处理"官方面板不参与"的例外）。
  - **两端都显示**：桌面媒体查询里 `display:none` 的是搜索开关（桌面走顶栏搜索框），分类在桌面同样是唯一入口。产物级取证：CSSOM 枚举确认 `.lm-channelbar__cat-btn` **只在顶层规则**、不在 `(min-width:960px)` 分支里，而对照组 `.lm-channelbar__search-btn` 确实在（编译后 `.next/static/css/app/layout.css` 同样确认）。
- **两个 loader（`ForumFeedLoader` / `PlazaFeedLoader`）**：`category` 进 props → 进 queryKey/query → 切档重拉第 1 页；**本机副本也要过一遍 `matchCategory`**（副本不经 PB，服务端只管远程行）；`ForumFeedLoader` 的 `INITIAL_KEY` 从四段扩成五段（`全部|lastReply|||`，段数改动必须同步竖线数，否则首屏命中判定永久失效＝每次进首页多发一次与 RSC 首屏相同的请求）。
- **空态文案分面板写**：广场先被 `featured=true` 收窄再叠分类，空是常态而非故障（探针实测 6 → 1，机娘档 6 → **0**）→ 文案「「机娘」分类下还没有精选笔记，切回「全部」可看全部内容」；论坛档则告诉作者怎么让帖子进来「发帖时选上这个分类标签就会出现」。
- **发布页（`publish/page.tsx`）**：「分类标签（可选）」chip 行（不分类/机娘/机甲）+ 一句说明后果的 hint。**刻意做成组件 state 而不是 react-hook-form 字段**——它最终落成 tags 数组的一项，进 form 就要动 formSchemas/zod（红线：禁 `z.preprocess`），收益为零。`mergeCategoryTags` 把规范值排在正文 `#话题` 前面，**上限随分类放宽一格（5 → 6）**：5 个是作者的话题预算，系统加的分类不该占它，否则正文打满 5 个话题时第 5 个被静默挤掉（作者看不出少了什么）。编辑态由 `categoryOfTags` 从已有标签**反推** chip 初值（含别名命中），否则编辑一次就把分类丢了。
- **✅ 验证（本地 lemoprobe PB :8090 + 指向它的 dev，两套身份各验一遍）**：
  - **夹具期望集合先用 API 层同口径查询预计算并断言 9 条全过**（别名命中 / 多标签双命中 / 前缀不吞并 ×2 / 无标签帖只在全部 / 发现·机娘为空 / 发现·机甲=p4 / 两类均为全部子集），再拿浏览器实测逐一比对。
  - **服务端真分页路径（游客身份，`lemo.auth.choice='out'` → `demoLocal()` 为假）**：发现·机甲 `[p4]`、论坛·机甲 `[p4,p6]`（p1「机娘」与 p10「机甲娘」**都没被吞进来**）、论坛·机娘 `[p1,p10,p6]`（**p10 靠别名命中**）、发现·机娘 空态文案正确、全部档 论坛 10 / 发现 6 与期望集合逐一相符（且真分页路径**不垫 mock**）。实际发出的 filter 抓包核对：`status='published' && isAd!=true && (tags~"\"机娘\"" || tags~"\"机甲娘\"")`。
  - **回落路径（demo 身份 → `demoLocal()` 为真）**：点分类后**没有任何 `tags~` 请求**（证明走的是客户端 `matchCategory`），机甲 `[p4,p6]`、机娘 `[p1,p10,p6]`，逐条回读 DB 标签确认精确含该分类。
  - **闭环**：发布页选「机甲」+ 正文两个 `#话题` → DB 落 `tags:["机甲","旧化","验收"]`（规范值在前）；再选「机娘」+ 正文打满 5 个话题 → `["机娘","话题一"…"话题五"]` **6 个一个没丢**；两条新帖随后分别出现在 机甲 / 机娘 档下，且**互不串档**。编辑预填：自己的「机甲」帖 → chip 预填机甲；标签为「机甲娘」的帖 → chip 预填**机娘**（别名反推）。
  - **开关与面板切换（改口后的行为）**：收起 chip 行 → 筛选保留（论坛仍 3 条、按钮文字「机甲」）；切到官方 → 控件与 chip 行都不渲染（组织卡 5 张正常）；切回论坛 → 文字与 3 条都在（跨面板保留）；显式点「全部」→ 回到 12 条、按钮文字清空。首版"有筛选时点开关＝清除并收起"的四态断言随首版一起作废。
  - **体检**：水合正常、console 只有 React DevTools 提示、**0 条 ≥400 请求**、无 Next 错误对话框；`npx tsc --noEmit` 0 错、`npm run build` 通过（改完 5→6 上限后重跑）。
- **⚠️ 自查纠错 / 已知验证缺口**：
  - **同一批踩两次「轮询抢跑」假阴性**（已记 LESSONS §2.24）：点 chip 后立刻读面板读到上一档结果、同步读 `classList` 读到未激活态——React 提交前有一帧旧条目仍在且骨架屏未挂，退出条件"有内容 && 无骨架屏"首轮即命中。对策是**断言"变化"而不是"存在"**（比对基线集合 / 等网络增量 / 二次读）。两次都差点误报成缺陷。
  - **真 ≥960 桌面视口没实测到**：内置浏览器视口固定在 ~430，拿不到宽屏。桌面侧改用**产物级取证**（CSSOM 规则归属 + 编译后 CSS）+ 几何推算（按钮在左端 44px 预留位内，宽屏只会更宽松）。这是取证口径的替代，不是等价实测。
  - **本地首屏与客户端续查不同源**：RSC 首屏在本地恒 `demoLocal()=true` 走回落路径（会垫 mock，发现面板首屏 8 条含 p1/p6），客户端真分页只出 DB 行（6 条）。这是既有教义不是本批引入，但**做集合断言时必须先确认这一屏是哪条路径产的**，否则数目对不上会误判。
- **🚀 上线（`9322f04`，deploy v3 外运）**：三查两行全 ✓（pocketbase 首判"跑旧镜像"→ 脚本自愈 `--force-recreate` 后复核 ✓，§八.42 既定行为）；web 镜像构建于当日 12:50，远端 `git HEAD=9322f04`。**线上取证**：`curl http://<IP>:3000/` 的 HTML 里命中新类名 `lm-channelbar__cat-btn`；线上 PB 匿名打分类 filter（游客身份、纯 `\uXXXX` 构造避 argv 编码坑）**200 且语法被接受**；生产页面真点一遍——控件渲染、三档 chip、`tags~` 请求实发 2 条（游客＝服务端真分页路径在生产生效）、选「机甲」后收起按钮仍显示「机甲」（62×44，与首位标签 x=138 无重叠）、0 条 ≥400 请求。
  - **线上内容量决定了这次验收只能走正向对照**：published posts = **1 条且 tags 为空** → 机娘/机甲两档必然都是空态。所以断言写成「切回全部能看到那 1 条 `/posts/local_mvketohu_3vwnyd`」＋「两档各自空态文案正确」，**不看"筛出了内容"**。内容长起来之后这个功能的可见性才真正成立（与性能第二批同一个触发条件）。
- **明确出范围**：① 关键词搜索仍不带 tags 维度（子串语义，会改变既有搜索行为，需独立决定）；② 分类筛选只作用于首页发现/论坛两面板，`/me/posts`、`/u/[handle]`、收藏/喜欢、后台巡查都不受影响；③ 贴吧模式（板块实体化）仍另起一批；④ 分类值目前只有两档，加档只需在 `postCategories` 加一行（匹配语义由 api 层统一保证）；⑤ **刷新/重新进站不记住上次分类**（收起 chip 行会保留，跨刷新不会）——用户这次要的是"关掉别再变全部"，已满足；要不要连刷新也记住待他定（成本：`storageKeys` 加一键 + `useState` 初值读它 + 处理官方面板不参与这个例外）。

## 未发布（2026-10-23）—— 性能第一批：拆掉「每次路由切换白发 6 条统计查询」+ 清掉生产路径上的 250ms 人为延迟

> 缘起：用户报「网页版切换还是会卡，有没有办法压缩数据流」。**先量后改**，量的结果把提问的前提推翻了——路由切换 `/` → `/build` 总传输只有 **0.8 KB**、长任务 **0 个**，这不是带宽问题，压缩数据流治不了它。
- **实测基线（生产，改前）**：路由切换 URL 变化 **689ms**；切换瞬间齐发 **6 条 count 查询**（follows×2 / posts / owned_models / virtual_collectibles / collection_sets，各 72–104ms）；各路由 TTFB `/build` `/cabinet` `/me` `/login` = 47–78ms、`/` = 103–157ms、静态 chunk 基线 54–74ms，而 **`/posts/<不存在的id>` = 349 / 810 / 493ms**（慢 5–10 倍且方差极大）
- **真因①：统计查询挂错了地方**。调用链 `TopBar → TopNav → useAuth → getCurrentUser → mapRecordToUser → getUserStats`（6 条并发 count）。而 **`TopBar` 是每页各自渲染的**（`root layout` 里只有 `BottomNav`）→ 每次路由切换 TopNav 重挂载、useAuth 重跑 → **每切一页白发 6 个请求**。最讽刺的是 `TopNav` 通篇只用 `user.avatar` 一个字段（`TopNav.tsx:104`），**六个计数一个都不显示**。这 6 条还全打在 `:8090`，与 feed 图片抢同一个 HTTP/1.1 六连接池（连接池挤占是机制推断，未单独量排队时间）。且只有登录用户会触发——用户本人正是登录的管理员，所以他有感、游客无感
- **修法：统计改成「谁展示谁去取」**。`mapRecordToUser` 不再拉 stats（返回 `EMPTY_STATS`，函数随之变同步）；三个真实消费点各自显式取——`getUserByHandle`（`/u/[handle]`、公开展柜、收藏集页，展示关注/粉丝）在本文件内补齐；`/me`（关注/粉丝/笔记三个数）页面自己调 `getUserStats`，未取到时数字位显示 `—` 而不是 `0`（0 的语义是"真的没有"，不能拿来当加载态）；`/cabinet` 的 `CabinetHeader` **只展示「关注者」一项**，故新增 `getFollowerCount()` 只发 **1 条**而不是 6 条。**刻意不做缓存**：缓存就要配失效时机（发帖/关注后），换来的只是把"该付的查询"挪个位置，不如让展示页各付各的
- **真因②：`mockReturn` 的 250ms 睡进了生产路径**。`mockReturn()` 无条件 `await delay(apiConfig.mockLatencyMs=250)`，而 `result(data, remote)` 才是"远程模式不加人为延迟"的那个。`posts.getPostById` 的**未命中兜底**用了 `mockReturn` 而不是 `result` → 每个不存在/已删帖子的详情页白等 250ms，这就是 `/posts/*` 那 350–810ms 的来源。同类还有 `cabinet.getCollectionSet` 的本机副本命中分支
- **修法**：两处改 `result(…, remote)`（离线时仍保留延迟，演示手感不变）；`build.ts` 三个静态目录函数改用新增的 `core.mockClone`——**只深拷贝不睡**（深拷贝必须留，否则消费方一改返回值就污染全局 mock 源）
- **✅ 实测（本地独立 PB + 指向它的构建，demo 账号真实登录态）**：
  - **路由切换 PB 查询 6 → 0**（只剩 1 条 `/api/realtime` 订阅，7ms）；`/cabinet` **9 → 4**（3 条展柜数据 + 1 条 `getFollowerCount`）；`/me` 6 → 6（它本来就要展示这 6 个数，属应付）
  - **`/build/lm01`（ƒ 动态工作台页）TTFB：生产旧代码 318 / 324 / 330ms → 本地新代码 8–12ms**，同一探针对照，省下的正是那 250ms
  - **`/posts/<不存在>`：生产旧代码 393ms → 本地新代码 14–25ms**
  - **回归**：`/me` 数据行渲染 `关注 0 粉丝 0 喜欢·收藏 0 笔记 2`（笔记 2 是本地库真数据，证明 stats 管线通、不是 EMPTY_STATS 兜底）；另造一条真实关注行后 `/cabinet` 的 `CabinetHeader` 显示 **关注者=1**、`/u/suzaku` 显示 **粉丝 1** —— 两条路径都端到端验到非零真值，不是"看起来没坏"
  - `npx tsc --noEmit` 0 错、`npm run build` 通过；本地 PB 容器与数据卷 `down -v` 已清
- **⚠️ 自查纠错两条（上一轮口头方案里说错的）**：
  - 我曾说「`/build` 每次进都白等 250ms」——**错**。`/build` 在 build 输出里是 **○ 静态预渲染**，`getBuildModels()` 在 `next build` 时就跑完了，那 250ms 是**构建期**付的一次性成本（生产 `/build` TTFB 58ms ≈ 纯 RTT，无延迟）。真正每次请求都睡的是 **`/build/[modelId]`（ƒ 动态）**。判断一处延迟是不是用户付的，先看 build 输出里该路由是 ○ 还是 ƒ
  - 我曾把「`no-store` 导致每次切换重跑 RSC」列为最可能的卡因——**数据不支持**。服务端渲染只比静态基线多 50–90ms（`/` 103–157ms vs chunk 54–74ms）。ISR `revalidate` 因此**降级**为"内容量上来后再议"，且它有代价：会给上一批刚修的"已删帖不残留"再叠一层几十秒延迟窗口
- **性能对照的同口径纪律**：localhost 的 177ms 与生产的 689ms **不可直接相比**（RTT ~1ms vs ~55ms），拿它当"加速 3.9 倍"是错的。跨环境能比的是**请求条数**这类结构性指标（6 → 0），毫秒数只能同环境新旧对照（本批 `/build/lm01` 与 `/posts/*` 两组就是这么测的）

### 延后 backlog · 性能第二批：给列表查询加 `fields` 白名单（**字节优化，不是体感优化**，用户 2026-10-23 定调"以后做"）

- **为什么值得做**：posts 单行 32 列、**44% 的字节是卡片渲染用不到的列**（最大头是 `comments` 93–277 B/行——评论自批次3 起已独立成集合，这列是历史遗留却每次列表都整列拖着走；其次 `excerpt`/`linkedSetIds`/`adLabel`/`removedAt`/`modNote`/`status`）。全仓 31 处查询**只有 1 处**用了 `fields`（`posts.ts:542` 的对账查询）。实测：一次首页 feed **11.7KB → 5.9KB，省 50%**。且 PocketBase **完全不压缩**——带 `Accept-Encoding: gzip, br` 也无 `Content-Encoding`，这些字节是裸着过网的
- **为什么现在不做**：路由切换实测只搬 **0.8KB**，这批对"切换卡"**没有感知收益**；而基线本来就小，做完也**无法用体感验收**（只能验"字节数降了"）。价值在内容量上来之后、或真·低带宽移动网络用户上。单独成批以免与本批归因混淆
- **触发条件（满足任一即做）**：① 线上 posts 行数上百；② 出现真实移动弱网用户反馈；③ 备案下来上 Caddy gzip + HTTP/2（那时"不压缩"这条前提变了，需重量一次基线再决定还要不要做）
- **落点清单（做的时候照这个改，别重新侦察）**：
  - 6 处 posts 列表查询：`src/lib/api/posts.ts` 的 `getPosts` / `getPostsPaged` / `getPlazaFeed` / `getPlazaFeedPaged` / `getPostsByAuthor` / `getPostsByIds`（另 `getMyPostsByStatus` 走草稿箱，需带 `status`）
  - 1 处 users 批量查询：`src/lib/api/core.ts:382` `overlayAuthors`（只需 `id,name,avatar,handle`）
  - 原语 `core.ts:115 listRows(collection, filter, sort)` 目前**不吃 fields 参数**——要么给它加第 4 个可选参数，要么这几处绕开原语直接 `getList`。加参数更省事但要顺手确认另外两处调用方（`build_sessions` / `user_interactions`）不受影响
- **白名单必须包含（漏一个就是线上破图/断链）**：`legacyId`（`withId` 靠它拼前端 id，漏了整条数据在前端变成无 id）、`photo`（封面 URL 由它派生，漏了所有卡片破图走 emoji 兜底——**不会报错，只会静默变丑**，是最容易漏检的一项）、`board`/`title`/`coverStyle`/`authorName`/`authorAvatar`/`authorHandle`/`likes`/`isAd`/`featured`/`created`
- **回归面（7 个列表界面，逐个看一眼卡片与封面）**：首页发现流、论坛、广场（含广告位）、我的收藏、我的喜欢、个人主页 `/u/[handle]`、后台巡查。**验收口径 = 字节数 + 每个界面封面图仍在**，不是"看起来没坏"
- **仍受堵头压制**：Caddy 反代理上 gzip + HTTP/2 是字节数最大的一刀，但 h2 需要 TLS → 撞备案（P0-1）。web 侧 HTML/JS 本来就已 gzip（25.7KB→7.4KB）且静态 chunk `immutable` 一年，图片已有 `loading="lazy"` + `decoding="async"`（批次13③），这三处都不是瓶颈

## 未发布（2026-10-23）—— 首页两处收口：摘掉「继续拼装」+ 渠道条去横线并降一号

> 缘起：用户两条口头要求——「把首页继续拼装的提醒删了」「在首页，发现论坛官方、还有搜索这一行，底下不要有横线，小一点」。
- **继续拼装**：`HomeTabs.tsx` 移除 `<ContinueBuildBar />` 及其 import；组件文件 `src/features/feed/ContinueBuildBar.tsx` **整个删除**（`grep -rn ContinueBuildBar src/` 确认移除后零消费者，留文件就是死代码；要找回在 git 历史里）。顺带把 `OverviewPanel.tsx` 头注里对它的先例引用改成不指向已删文件的「视觉+文字并行」。**入口没被砍掉**：底部导航「预拼装」与 `/build`、`/build/[modelId]` 全部原样在，删的只是首页那条提醒
- **渠道条（发现/论坛/官方 + 搜索这一行）**，四处 `nav.css`：
  - 去掉 `border-bottom`。**为什么敢去**：顶栏 `.lm-topbar` 自己有一条下边线（`nav.css:11`），渠道条再来一条就把标签行夹在两道横线中间；渠道条白底（`--lemo-surface`）与页面灰底本身已有分界，线是重复信息。**实测确认顶栏那条线仍在**（computed `0.667px`），所以"整页没有边界"的担心不成立
  - **选中态只靠字**：`.lm-channelbar .lm-tab--active::after { content: none }` 摘掉「发现」字底下那根 20×3 黑色指示条（用户第二轮明确指定的是这根短条，不是全宽线）。**仍满足红线「选中态不得只靠颜色」**——字重 500 → 700 是非颜色信号，颜色再加深一层（实测 `fontWeight=700 / color=rgb(51,51,51)` vs 非选中 `500 / rgb(102,102,102)`）。作用域刻意限定：后台页签与关注列表共用 `.lm-tab--active::after`，那里标签多、横向排布紧，指示条是主要定位线索，不能跟着一起摘（**产物级验证**：编译后 CSS 里全局那条 `content:""…width:20px;height:3px` 原样在，新增的只有 `.lm-channelbar .lm-tab--active:after{content:none}`）
  - `.lm-channelbar__inner` 下内距 `10px → var(--lemo-space-2)` 8px：**10px 本来就不在间距阶格上**（4/8/12/16/24/32/40），属于"改动经过就顺手收"的那类，同时整行更紧凑
  - `.lm-channelbar .lm-tab { font-size: var(--lemo-fs-body) }`（17 → 15）。**刻意用作用域选择器而不是 `.lm-tabs--sm` 修饰符**：后台页签与关注列表共用 `.lm-tab`，全局改字号会串台（上一批加过又删掉的 `--sm` 修饰符就是同一处）。**触控热区一个像素没动**：`.lm-tab::before` 仍左右各扩 8px，搜索按钮仍是 44×44
- **两端同规则**：这三条都不在任何媒体查询里，移动端与 ≥960 桌面同样生效——"小一点"是对这一行本身的诉求，不是按断点分叉。桌面端渠道条本就 `padding-inline: 0` 且隐藏搜索按钮（`@media 960` 内既有规则），与本次改动无重叠
- **✅ 实测（430px 真实视口，几何断言）**：`继续拼装`/`断点续拼` 文案 0 命中；渠道条 `border-bottom-width: 0px / style: none`；顶栏边线 `0.667px` 仍在；`padding-bottom: 8px`；三枚标签 `15px`；标签行高 39px、渠道条底边 y=103；**标签居中偏差 = 0px**（对 `.lm-channelbar__row` 去掉 `padding-inline` 后的内容盒算，非对 `window.innerWidth`——见 LESSONS §二）；搜索按钮 rect 44×44、中心点 `elementFromPoint` 命中自身；横向溢出 0；`#lm-panel-plaza` 只剩 1 个子节点（删除后没留零高度空壳）；搜索展开/收起回归通过（收起态不在 DOM、展开态高 44 且与标签行不重叠、`__inner` 高精确 99 = 39+8+44+8、再点即移除）；指示条摘除后三枚标签 computed `::after content: none`、`::before inset: -1px -8px` **全部保留**且三枚中心 `elementFromPoint` 均命中自身（热区没因去条+缩字失守）；选中态 `fontWeight=700 / color=rgb(51,51,51)` vs 非选中 `500 / rgb(102,102,102)`，去条不丢非颜色信号；console 0 应用错误（仅 3 条本地无 PB 的 health 连接拒绝 + 1 条 Next 自身 CSS preload 提示）
- **未验**：① ≥960 真实宽屏截图仍拿不到（in-app 视口漂移 + popup 被拦）。但本次改的四条规则都不在媒体查询里，`getComputedStyle` 读数与视口无关，桌面端由窄视口读数 + 层叠推导覆盖；已核对 `feed-desktop.css` 不碰 `.lm-tab`（无竞争规则）。② 后台页签指示条的**运行时**没看成——本地 PB 已停，管理员探针失败即关闭（「未验证前不展示任何管理数据」），页签根本不渲染（顺带第 N 次确认这个失败关闭设计是对的）。改用**编译产物级**证据替代：`.next/static/css/*.css` 里全局 `.lm-tab--active:after{content:""…width:20px;height:3px}` 原样存在，新增只有渠道条作用域那条 `content:none`

## 未发布（2026-10-23）—— 帖子生命周期状态机：管理员回收站(30天) / 退回草稿箱 / 重发待审队列

> 缘起：用户四项要求——已删帖进管理员回收站保留 30 天、增加帖子退回功能退回个人草稿箱、（贴吧模式代码框架另起一批）。四项定调（AskUserQuestion）：**重发进待审队列**（退回时通知作者"你的稿件被管理员退回"，作者重发时提示"待管理员审核后重新发布"）、**处置必填原因 + 通知作者**、**评论点赞保留重发即恢复**、**作者自删不进回收站保持硬删**。
- **起点事实**：`posts` 集合此前**没有任何生命周期字段**（无 status/deleted/draft），三条删除路径（管理员巡查 `deleteAnyPost`、举报处置 `deleteReportTarget`、作者自删 `deletePost`）全是硬删，`pb_hooks` 无任何 delete 拦截；`/me/drafts` 只有 localStorage 的展柜表单草稿，页面头注明确写着「发布页无草稿机制」→ **退回功能无处可退**，必须先建状态机
- **状态机（迁移 `1793132800_posts_lifecycle.js`）**：`status` select 四态 `published / removed / draft / pending` + `removedAt`（30 天起算点）+ `modNote`（处置原因）+ `idx_posts_status` 索引。流转：`published →(管理员退回) draft →(作者重发) pending →(管理员放行) published`；`published →(移入回收站) removed →(恢复) published`，30 天到期 cron 硬删
- **⚠️ 迁移执行顺序是本批最要命的一处**：`list/view` 规则从 `""`（全公开）收窄成 `status='published' || (authorId != '' && authorId=@request.auth.id) || isAdmin`，而 SelectField 缺省读回**空串** → 存量行不回填就一律不匹配 `status='published'`，**全站帖子瞬间对所有人不可见**。故顺序刻意排成「① 加列+索引并 save（规则仍公开）→ ② raw SQL 回填 published → ③ 自检仍有空 status 行则**抛错中止** → ④ 才收窄规则」。任何一步中断，最坏状态都是「列已加、规则仍公开」= 良性
- **两层过滤缺一不可**：PB 规则只管"能不能读"，`authorId=@request.auth.id` 分支让本人能读自己的 draft/pending/removed → **已登录用户客户端续查会把自己的草稿混进首页流**。故应用层同步收口：`posts.ts` 六个公开查询（`getPosts`/`getPostsPaged`/`getPlazaFeed`/`getPlazaFeedPaged`/`getPostsByAuthor`/`getPostsByIds`）统一加 `status='published'`，`admin.listPostsPaged` 同款；概览「帖子总数」也只数 published（`getPostTrend` 刻意不加，见下）
- **`serializeNewPost` 的必要性**：status 刻意**不进** `serializePost` 白名单（pinned/essence/repliesCount 同款"结构性免疫"教义）——否则作者编辑回写会把 draft 直接改回 published 跳过复审。但新建必须显式给值，故拆出 `serializeNewPost = serializePost + status:'published'`，四处 create 站点全换（含 `core.migrateAndPull` 的一次性回写，漏了它迁过去的帖子全是空 status = 发出去就石沉大海）
- **服务端钩子两处**：
  - `moderation.pb.js` 的 **R6 改值续行回滚**扩展三列（`onRecordUpdateRequest` 对 posts 已被它注册，按四铁律只能扩既有 handler 不能新开）：`removedAt`/`modNote` 非管理员一律还原；`status` **只放行一个转移** = 作者本人的 `draft → pending`，其余（`removed→published` 自恢复、`draft→published` 跳复审、`published→draft` 自隐身）全部还原原值
  - 新增 `lifecycle.pb.js`：`onRecordAfterUpdateSuccess×posts`（**此前全仓未注册过该事件**，不违四铁律）在状态转移成功后给作者发 `kind="system"` 通知（该枚举值建表时就有、`schemas.ts` 与 📢 图标已就绪 → 前端零改动），文案用用户指定的「你的稿件被管理员退回」；`cronAdd("removed_posts_purge","41 3 * * *")` 30 天到期硬删（照 `counters.pb.js:100` 的 `$app` 范式，时间与备份/post_views 清理的 17 3 错开）。**日期比较放 JS 侧 `Date.parse`**，不写进 PB filter（日期串格式不确定性 > 收益）；`removedAt` 解析不出的行**跳过不删**，宁可留着等人工也不误删
- **管理员侧**：`admin.ts` 新增状态机唯一写入口 `moderatePost(rowId, action, note)`（return/remove/restore/approve）+ `purgePost`（唯一不可逆动作）+ `listPostsByStatusPaged`（removed 按 removedAt 升序=最早到期先看，pending 按 updated 升序=先提交先审）。**「移入回收站」是 UPDATE 不是 DELETE** → `deleteRule` 完全不用动，评论点赞原样保留。**原因必填闸门写在 `moderatePost` 里而不是各面板**（四动作分散校验迟早漏一个，漏了原因等于告诉作者"你违规了"却不说哪儿违规）
- **新页签「稿件处置」**（`RecyclePanel.tsx`，后台由六页签变七页签）：ChipRow 切「回收站 / 待审稿件」两条队列，各自独立分页状态 + 惰性首载（照 PatrolPanel 范式）。回收站行显示 `剩 N 天` 倒计时；**`removedAt` 缺失显示「未记时（不会自动删除）」而不是"剩 0 天"**——服务端 cron 对这种行确实跳过不删，界面必须与之一致
- **巡查面板去掉硬删**：帖子动作从「删除（不可恢复）」改为「退回」+「移除」两枚（均必填原因）；评论删除仍是硬删。面板顶部说明改为「帖子处置**均可逆**」。举报处置的帖子分支同样改走软删进回收站，按钮文案按三种目标的可逆性分别诚实（私信「隐藏并处置」/ 帖子「移入回收站并处置」/ 评论「删除内容并处置」）
- **作者侧 `/me/drafts` 改两段式**（刻意不合并成一个列表：①在服务器上、跨设备、有状态机；②只在本机、无状态，混排会让人以为表单草稿也在服务器上）：新增「我的稿件」段列出 draft + pending，带处置原因、`编辑` / `重新发布` / `删除`；重发成功 toast「已提交，待管理员审核后重新发布」，失败也重拉列表对齐服务器（并发处置下本地态不可信）
- **发布页两处补丁**：编辑被退回稿件时置顶提示「保存后**仍是草稿**，需到草稿箱点『重新发布』才会进入审核」（不说清就是下一次"我改了怎么还没出来"）；返回键从 `/posts/<id>`（草稿对未登录 RSC 是 404）改回 `/me/drafts`
- **顺带修掉一个既有隐患**：本机副本对账（上一批 `4bb44e2`）原本只判"行在不在"，帖子被退回草稿箱后**行还在**，副本会继续把它合并进公开首页流 → 对账改为同时取 `status`，非 published 与查无行同等处理
- **✅ 后端实测（本地 Docker PocketBase 独立实例，与生产无关；34 项断言全过 0 失败）**：迁移直出 `[migrate posts_lifecycle] … 就绪 + 存量回填 published（自检 0 空行）+ list/view 规则收窄`；超管建管理员B + 演示账号A 双身份跑完整流转——A 发帖游客可见；**缺 status 建帖 → 该行 status 为空串且不进 published 列表**（实证 `serializeNewPost` 的必要性，不是理论推演）；B 退回 → draft + 游客不可见 + A 收到 system 通知，文案精确为「你的稿件被管理员退回：标题含联系方式，请修改」；**R6 越权四连**：A 把 draft 直改 published → 请求 200 但值被还原、A 改 modNote/removedAt → 全部还原、A 把 pending 自己放行 → 被还原、A 正常改标题 → 照常生效（回滚不误伤正文）；A 提交 draft→pending 成功（唯一放行的转移）；B 放行 → published + 游客重新可见 +「已通过审核」通知；B 移入回收站 → removedAt 写入 + cron 用的 `status='removed'` 过滤串与 `-removedAt` 排序串均 200 有效；B 恢复 → removedAt 清空 + **评论全程保留**（用户定调）；A 自删 → 204 且行真消失（非软删）
- **✅ 前端实测（本地 `next start` 指向本地 PB，真实登录态点操作）**：`/me/drafts` 两段并存，「我的稿件」列出 draft+pending 各 1、徽章「草稿/待审核」、两条处置原因都在、**公开帖与回收站帖没泄漏进来**、`重新发布` 只出现在草稿行（1 次）；实点「重新发布」→ toast 精确为「已提交，待管理员审核后重新发布」+ 行翻成待审核 + 按钮消失 + 服务器侧转 pending。后台七页签出现「稿件处置」：回收站队列倒计时**「剩 27 天」**（夹具 removedAt 设为 3 天前，30−3 精确）、「移除于 3天前」、原因「重复发帖」、恢复/彻底删除齐全；待审队列 2 行各带放行/再退回、无「恢复」串台、按提交时间升序（先提交先审）；实点「放行」→ toast「已放行，稿件重新公开」+ 队列 2→1 + 服务器侧转 published。内容巡查面板 14 行全部换成「退回」+「移除」、**硬删「删除」按钮 0 个**、草稿与回收站帖零泄漏；概览「帖子总数 13」而趋势图合计 16，差的正好是 3 条非公开态（交叉验证统计过滤生效、趋势图按设计未过滤）。console 全程 0 error / 0 warn
- **冒烟测出的两个真实缺陷（已修）**：① `/me/drafts` 原用 `sessionUserId()` 做登录门控 → 它读 `pocketbase.ts` 的**模块级 client**，本页首次挂载时 `pb()` 还没被任何代码调用过 → 恒返回 null → **已登录用户也被判成游客、整个「我的稿件」段永远空**（改为交给 api 层 `remoteBoot()`；游客查询本就是 200-空，门控纯属多余）；② 巡查面板说明文案在 JSX 里写了 Markdown 的 `**均可逆**` → 浏览器原样显示星号（改 `<b>`）。两条都只有真跑浏览器才抓得到，tsc 与 build 全绿
- **⚠️ 验证缺口（环境所限，非代码问题）**：自动化浏览器会**自动 dismiss** `window.prompt`/`confirm`，故「处置原因为空 → 拒绝」只验到取消路径（点「再退回」后帖子状态与原因**均未变动**，证明取消不误改数据）；空输入分支是 3 行直线代码，且 `moderatePost` 内有同款必填闸门兜底
- **顺带发现（本批不修，与本批无关）**：`docker-compose.yml` 的 `BACKUP_CRON: ${BACKUP_CRON:-"17 3 * * *"}` 默认值**带字面双引号** → 本地无 `.env` 起容器时 setup.mjs 收到 `"17 3 * * *"`（含引号）→ PB 报 `validation_invalid_cron`、设置注入整段失败。生产 `.env` 显式赋值不带引号故一直正常（生产日志有「自动备份 cron=…」成功行），**只影响本地/新环境首启**。修法是去掉默认值里的内层引号，属部署配置改动，不混进本功能批
- **未做（明确出范围）**：① 帖子详情页对作者本人的非公开态不加横幅（作者直链仍能打开自己的回收站帖，可编辑但状态改不动，无害）；② 彻底删除不级联评论——与作者自删同语义（`deleteAnyPost` 旧注释的既有裁决），孤行评论因父帖详情页 404 而不可达；③ `core.migrateAndPull` 的一次性回写块仍会把"查无行"的本机副本 create 回服务器（= 复活管理员删掉的帖子），被 `lemo.migrated.v1` 一次性闸门关着故不构成现实路径，但引入软删后应改成跳过 stale 名单；④ 贴吧模式（板块实体化）另起一批

## 未发布（2026-10-23）—— 热修：管理员删帖后首页仍残留（本机副本对账，只隐藏不删除）

> 缘起：用户报「帖子管理员已经删除了，还会在首页显示，点进去提示帖子已被删除」。根因**不在服务端**——生产 `posts` 集合实测 `totalItems=0`，服务器根本没有行可返回，他首页看到的帖子全部来自浏览器 localStorage 的本机副本。
- **缺陷链**：`publishPost` 远程创建成功后仍落一份本机副本（`lemo.posts.local`，置顶语义）→ `ForumFeedLoader`/`PlazaFeedLoader` 把副本**无条件前置合并**进服务端结果并按 id 去重（本地优先）→ 而管理员删帖走 `admin.deleteAnyPost` = **服务器硬删**，碰不到作者浏览器里的副本；副本只有作者本人在同一浏览器自删（`deletePost`）才会清。作者兼管理员的单机浏览器于是永远挂着一张点进去 404 的卡（详情页 RSC 读不到 localStorage → `getPostById` 返回 undefined → `notFound()`）
- **修复（不动 schema、不触发 §四 11 站）**：新增 `reconcileLocalPosts()` —— 首页挂载时按 `legacyId` 分批（25/次）OR 查询核对服务器是否仍有该行，把「已写穿却查无行」的 id 写进 `lemo.posts.local.stale`；两个流与 `getPostById` 的本机副本兜底统一改用 `getVisibleLocalPosts()`（副本减去失效名单），防已删帖靠副本在详情页复活。**每次对账全量重写失效名单** → 服务器恢复该行即自动重新可见，无需额外清理
- **两条安全边界（本修的核心约束，不是可选优化）**：
  ① **只隐藏不删除**——副本仍留在 `lemo.posts.local` 里，万一误判也不销毁用户唯一的一份内容；
  ② **离线暂存豁免**——`publishPost` 的 `mode="local"` 回落路径（远程不可达 / 网络级失败）写下的副本同样「查无行」，但那是「还没传上去」不是「被删了」。新增 `lemo.posts.local.pending` 白名单：两处回落分支登记，远程写穿成功（`addLocalPost` 补传 / `publishPost` 创建 / `savePost` upsert）即撤销，对账只判白名单外的失效。**没有这条，「暂存本机」的内容会在用户眼前从首页消失**——正是 `publishPost` 头注自己写的「假成功真丢失」的同源形态
- **顺带排除的一个更严重隐患（本批不动，仅记录）**：`core.migrateAndPull` 的一次性迁移块里有段回写——本机副本查无行即 `create` 回服务器（`core.ts:688`），等于**管理员删掉的帖子会在作者浏览器里复活**。实测该块被 `lemo.migrated.v1` 一次性闸门关着（跑过就不再跑），存量浏览器无风险；新浏览器 localStorage 为空、无副本可回写 → 不构成现实路径
- **落点**：`config.ts` 两个新存储键（沿用 `deletedModels` 墓碑列表范式）、`posts.ts` 对账 + 豁免登记、`HomeTabs.tsx` 挂载时对账并改用 `getVisibleLocalPosts`
- **✅ 实测**（本地 `next start` 指向生产 PB，全程只读；未登录 → PB `createRule` 结构性挡住任何写入；首次加载 localStorage 为空 → 一次性迁移块不写任何行）：注入三份夹具（两份「查无行且非白名单」、一份「查无行但在白名单」）→ 重载对账 → 失效名单**精确**等于前两份、第三份仍在首页渲染；`lemo.posts.local` 三条**一条没删**；对账只发 1 次 `posts` 查询（`perPage=3&filter=legacyId=".."||legacyId=".."`，200）；console 0 error / 0 warn，PB 网络层 0 个 ≥400；`npx tsc --noEmit` + `npm run build` 通过
- **过滤语法单独验过**（本修最大风险 = OR 串写错会让**所有**帖子被集体误隐藏，且失败形态是静默的）：拿生产 `owned_models` 真实 `legacyId` 打同款 `filter` + `fields=legacyId` —— 两真 id → 返回 2、一真一假 → 返回 1、全假 → 返回 0，假 id 不报错只是不匹配
- **未修（本批范围外，需单独定调）**：`dedupeById([...mine, ...base])` 是**本地副本优先**——服务器有行时副本仍盖住服务端版本，于是他人编辑、管理员置顶/加精、真实点赞浏览数在自己首页看不到最新值。同属「客户端副本压过服务器真相」，但改动会动到「本机新帖恒置顶」的既有语义

## 未发布（2026-10-22）—— 移动端 UI 一批十二修（展柜工具区与分区切换 / 进场骨架 / 首页渠道条 / 演示广告 / 顶栏商标 / 公开展柜路由）

> 缘起：用户报「移动端图标互相遮挡」。实测根因不是叠压，是**挤**——`.lm-row--between` 不换行，5 档状态 chip（内容 354px）与 2 个排序 chip（178px）抢 333px 一行，chip 行被压到 147px，`overflow-x:auto` 把「预定中/堆积中/已完成」裁成 2px 白边，右缘 mask 渐隐再把它化成一团"叠住的图标"。坏的不只是观感：三档中心 `elementFromPoint` 全落在相邻排序 chip 上，**热区被抢 = 移动端选不到这三档筛选**。
- **chips-tabs.css**：新增 `.lm-chip-toolbar`（`flex-wrap: wrap` + `> .lm-chip-row { flex: 1 1 auto; min-width: 0 }`）。用 `flex-basis: auto` 让内容宽参与换行判定，**不新增断点**（960 主开关不动）——容器 ≥640px 自动回到同一行，桌面零变化
- **PhysicalSection.tsx**：工具条挂 `lm-chip-toolbar`，删掉 ChipRow 上与换行判定打架的内联 `flex:1;min-width:0`
- **✅ 验证（380px 真实视口 + 容器宽 320→1200 扫描）**：chip 行 147→333px，四档完整可见、第五档可滑到且中心命中自身；五个筛选 chip 三点探针全 OK；排序行另起一行（y 390），与布局行（y 434）顶边 3px 命中互不抢；实点「堆积中」→ `aria-selected=true` 且藏品网格 13→7，复位「全部」回到 13；页面横向零溢出（scrollWidth==clientWidth==365）；`npx tsc --noEmit` 通过
- 详见 LESSONS §2.17（遮挡类反馈的判定口径）

### ②切换筛选时整页"缩放"了一下 → 经典滚动条进出（`html { scrollbar-gutter: stable }`）
- **实测根因**：`全部`(15 卡) 内容高 2071 > 视口 819 有滚动条 → `clientWidth` 365；切到 `收藏展示`(6 卡)/`预定中`(5 卡) 内容不足一屏，滚动条消失 → `clientWidth` 380。**同一时刻视口宽变了 15px**，而藏品网格是 `repeat(2, 1fr)` → 首卡 160.33px ↔ 168px、chip 行 333 ↔ 348 全列重排，看着就是整页缩放
- **修复**：`globals.css` 的 `html` 加 `scrollbar-gutter: stable` 常驻滚动条槽。复测六个切换态：头卡/chip 行/首卡宽度**恒定**（集合大小 1），`clientWidth` 数字仍会报 365/380（该属性预留的槽不计进 clientWidth），但布局不再重排
- 移动端是覆盖式滚动条，本就不跳；此修只救桌面/窄窗调试场景

### ③展柜资料头统计行：数字挪到汉字下面（`.lm-stat`）
- 原状「实体藏品 12」横排，四字标签 + 数字在 333px 里挤成两行、四列断行位置各不相同（数字有的跟在字后、有的掉到下一行）
- **media.css** 新增 `.lm-stat`（列向 flex：标签在上、数字在下，`--lemo-fs-meta` 12 标签 + `--lemo-fs-body` 15 数字**不加粗**——追补要求"小一号、不要粗"，`<b>` 只当选择器钩子，字重由 CSS 定）；**CabinetHeader.tsx** 四个统计项改用它，顺带收掉两处 off-ladder 内联值（`gap: 20` 与 `fontSize: 16`）
- 复测：四列标签 12px / 数字 15px `fontWeight=400`、数字全在标签下方（`y` 均大于标签底边），统计行高 36、头卡总高 128、无断行
- **未统一**：`/me` 与 `/u/[handle]` 的数据行仍是横排（同款 `关注者 <b>128</b>` 写法），要不要一起换成 `.lm-stat` 待定

### ④展柜布局三档收两档：去掉「标准网格」，标签统一两字（精选 / 紧凑）
- **依据**：实测 `标准网格` 与 `精选画廊` 在 <768px 下**像素完全一致**（2 列 / gap 12 / 卡 160×228 / 封面 160 / 标题 13px 两行 / 带状态徽章），列数差异只在 ≥768（4 vs 3）与 ≥1200（6 vs 3）显形 —— 移动端摆了个空开关
- **落点**：`config.ts` `cabinetLayouts` 删 grid 项、label 改「精选」「紧凑」；`types.ts` `CabinetLayout` 收窄成 `"gallery" | "compact"`；`useCabinetData` 默认值 `"grid"→"gallery"`，偏好读取只认这两个键（**老用户存的 `"grid"` 自动回落精选**，不重写存储）；`PhysicalSection` 的 `LAYOUT_ICONS` 删死键
- **CSS 不动**：`.lm-grid-cabinet` 基础值仍被骨架屏（`States.tsx`）与收藏集区块（`CollectionBlocks.tsx`）直接用着，删/折叠会连带改它们，超出本批范围
- **✅ 实测**：带 `lemo.cabinet.layout="grid"` 旧值重载 → 选中「精选」、网格 2 列 160px；点「紧凑」→ 3 列 106px、状态徽章消失、存储写 `"compact"`；点回「精选」恢复 2 列；布局行只剩两枚 chip，横向零溢出、无 dev 遮罩
- **代价**：桌面端少了一档中密度（原 4 列），现在 ≥768 只有精选 3 列与紧凑 6 列两档

### ⑤分区标签降字号 + 搜索框改「点击出现」
- **标签字号**：新增 `.lm-tabs--sm` 修饰符只挂展柜 Tabs（`CabinetView`），17px → `--lemo-fs-body` 15px；首页/后台/关注列表共用 `.lm-tab`，不做全局改。选中态仍是「字重 700 + 黑色指示条」，不靠字号表达 **（已被 ⑩ 取代：展柜标签行整行删除，`.lm-tabs--sm` 随之删掉）**
- **点击出现**：搜索框默认不渲染，布局行右端 44×44 图标按钮（`aria-expanded`）点开才占一行；`SearchInput` 加可选 `autoFocus`（展开即聚焦，省掉第二次点击）；**收起即清空关键词**，不留一个看不见却生效的筛选
- **不做"仅移动端收起"**：本项目两套语言纯 CSS 切换、零 JS 断点探测，要按视口分叉就得引入 `matchMedia`，破的是既有纪律 → 两端同一行为
- **首屏收益**：首卡 y 482 → 426（省 56px），把 ① 三行化多出的 44px 吃了回去，比改造前的 438 还高一点
- **✅ 实测（380px）**：收起态 `.lm-search` 不在 DOM、按钮中心命中自身；点开后输入框落在布局行下方且 `document.activeElement` 即它、`aria-expanded=true`、按钮文案转「收起搜索」；输「寿屋」→ 藏品网格 13→2；再点收起 → 搜索框消失、关键词清空、回到 13；标签 `fontSize=15px`、active `fontWeight=700`；横向零溢出

### ⑥首页渠道条搜索同款「点击出现」（移动端形态，桌面本就 CSS 隐藏）
- 渠道条原本恒占两行（居中标签 + 搜索胶囊）；现在搜索默认收起，标签行右端一枚 44×44 图标按钮点开才出第二行
- **标签仍严格居中**：新增 `.lm-channelbar__row`（`position:relative` + `padding-inline: var(--lemo-touch-min)`），按钮绝对定位 `right:0` 落在这 44px 腾位里——不给标签加偏移 wrapper，也不引入 JS 判宽
- ≥960 随搜索框一起 `display:none` 且 `padding-inline:0`（桌面搜索在 B 站式顶栏里，`.lm-channelbar .lm-search` 本就隐藏）
- 同款纪律：**收起即清空关键词**；另补 `keyword → 展开` 的 effect，顶导航提交跳 `/?q=xxx` 或深链带参时自动展开，不出现"在筛却看不见搜索框"
- **✅ 实测（380px）**：收起态渠道条高 105→53、`.lm-search` 不在 DOM、标签居中偏差 0px、按钮 44×44 中心命中自身且与末位标签零重叠；点开即聚焦、`aria-expanded` 与文案同步；输「高达」发现流 9→0，点 X 清空 1.6s 后回到 9；`/?q=机` 深链自动展开且值=机；横向零溢出
- 中途一次假警报记进 LESSONS §2.14 变体③：清空后 1.3s 数到 0 张是 `data===null` 的骨架屏中间态，不是"清空没生效"

### ⑦首页演示广告关掉（`featureFlags.plazaAds = false`）
- 现在只有运营后台手建的演示广告、没有真实投放，广场顶部那条「新品推广」属演示噪声；渲染侧本就走这个开关（`HomeTabs` 判 `plazaAds && ads.length && !keyword`），**翻开关即恢复，不进代码 diff**
- 后台广告位管理与 `getPlazaAds` 数据链原样保留（首页 RSC 仍会查一次 ads，只是不渲染；要连查询一起省掉再说一声）
- **✅ 实测**：`/` 广场面板 `section` 数 0、广告/赞助标识 0、9 张笔记照常、水合正常无 dev 遮罩、横向零溢出

### ⑧一级页顶栏统一成品牌 Logo（预拼装 / 展柜 / 我 不再各报一个标题）
- 原来 首页 显示「LEMO 乐模」商标，切到 预拼装 变「3D 预拼装 · Build Lab」、展柜 变「我的数字展柜」、我 变「我」——五个底导位里只有一页用商标，来回切像在换 App
- **改法**：`/build` `/cabinet` `/me` 三处去掉 `TopBar` 的 `title` prop（组件本就约定"不传 title 即显示品牌 Logo"，零新代码）；页面 `metadata.title`（浏览器标签/历史）不动
- **不动的**：`/publish`、`/posts/*` 这类带 `showBack` 的二级/任务页保留标题——它们不在底导五位上，且「发布笔记 / 编辑笔记」的区分有实际信息量
- 定位不丢：底导当前项仍是「展柜」加粗选中态（小红书式：靠底导不靠标题）
- **✅ 实测**：SSR 标记逐路由核 `/ /build /cabinet /me` 全部 `logo=1 title=0 返回键=0`，`/publish /posts/p1` 保持 `logo=0 title=1 返回键=1`；380px 下展柜页 Logo 文本「LEMO 乐模」、头部高 56 不变、首卡 y 424 不变、底导选中=展柜、无 dev 遮罩

### ⑨展柜排序与布局各收成一枚控件，和搜索开关挤进同一行
- 原来工具区摊三行（筛选 chips / 排序两枚 / 布局两枚+搜索），①的换行修复虽然治好了遮挡，代价是多占一行；现在**排序 2 枚 → 1 枚、布局 2 枚 → 1 枚**，和搜索开关并成一行，工具区三行变两行
- **排序 = 四态循环单 chip**：`时间↓ → 时间↑ → 价格↓ → 价格↑ →`（chip 上只显示当前档，`title`/`aria-label` 念全称「按录入时间降序，点击切换下一档」）。没上 DropdownMenu 是因为仓内只有 dialog/tabs/toast 三个 Radix 原语，为一个四选项菜单拉新依赖不值；`cycleSort` 落在 useCabinetData（与 `changeSort` 同款持久化语义，原 `changeSort` 退役不留死代码）
- **布局 = 两态互切单 chip**：图标 + 当前档名（精选 ⇄ 紧凑），`onChangeLayout` 直接递给另一档
- `cabinetSorts` 加 `short` 字段（时间/价格）保持 chip 窄，全称 `label` 只进 title/aria；PhysicalSection 的 `onSort` prop 换成 `onCycleSort`
- **✅ 实测（430px）**：工具组宽 196、三枚控件（搜索 44 / 时间↓ 69 / 精选 71）中心命中全部为自身；排序连点五下走完 `时间↓→时间↑→价格↓→价格↑→时间↓`，首卡随之实换（和风武士姬 → 丛林运输半履带车 → 星海巡洋舰 → 1/64 民用跑车 → 回到第一），`lemo.cabinet.sort` 逐档落库正确；布局连点三次 `精选(2列)→紧凑(3列)→精选` 且 `lemo.cabinet.layout` 同步；搜索点开在工具行下方出输入框并聚焦（首卡 380→436），收起回 380。工具区少一行 = 省 56px（44 行高 + 12 间距）

### ⑩分区标签行删掉，选择功能并进头卡统计行（点「实体藏品/虚拟收藏/收藏集」即切分区）
- 他原话「把实体收藏、虚拟收藏、收藏集几个大字去掉。把选择功能集成到个人卡片底下那几个文字」→ 那行 15px 大字整行消失，头卡统计行前三项变成分区开关，第四项「关注者」保持纯展示
- **CabinetHeader**：统计单元抽成局部 `Stat`（传 `onSelect` 渲染成 `<button aria-pressed>`，不传渲染 `<span>`），`section`/`onSection` 由 CabinetView 递进来；**CabinetView** 不再用 Radix `Tabs`，改回"三面板常驻挂载 + `display:none` 隐非激活"（与 HomeTabs 同构，切走不丢各自滚动位置；`section` 初值恒为 physical，SSR/水合一致，不再踩 §2.4 那类"未水合时隐藏面板也可见"）
- **media.css `.lm-stat` 升级为可点单元**：抹平 UA 按钮外观（`border/padding/background` 重置——全局 reset 只管 `font/color`，button 会带灰底边框）；`::before { inset: -4px 0 }` 把 36px 高的单元撑到 §09 的 44 热区，**横向不外扩**（相邻统计项之间只留 space-around 的气，横向扩了就会互抢）；选中态 = 黑色 20×3 指示条 + 标签转主文本色，**不给数字加粗**（③/⑤ 定的口径）
- 连带清理：`.lm-tabs--sm`（⑤ 刚加的那条，唯一消费者就是被删掉的展柜标签行）一并删除，不留死 CSS；`cabinetSections` 配置保留（`useCabinetData` 仍用它的 `[0].key` 作默认分区）
- **✅ 实测（430px）**：`.lm-tabs` 不存在；统计行 = 3 个 BUTTON + 1 个 SPAN（关注者不可点）；默认「实体藏品」带 `lm-stat--active` + 指示条 computed width 20px；单元视觉高 36、上探 3px 仍命中自身（热区已撑开）；点「虚拟收藏」→ 选中标记迁移 + 实体面板隐藏 + 快捷入库 FAB 消失，点「收藏集」→ 新建收藏集入口可见，点回「实体藏品」→ 全部复原；**首卡 y 380 → 324（再省 56px）**；横向零溢出

### ⑪分享链接改指公开展柜，并补上那条路由（原来根本没有"个人展柜"可指）
- 原 `onShare` 生成的是 `/u/<handle>` = **公开主页（笔记/喜欢）**，分享展柜却落在笔记流上，串了语义
- 查下来公开展柜路由**此前不存在**：`CabinetView` 的 `mode="public"` 是条死路径（`CabinetLoader` 硬写 `mode="own"`），而 `/u/[handle]/page.tsx` 头注还写着"展柜功能暂时下线"。数据面倒是早就备好了——迁移 1792343522 头注原话「读（list/view）保持公开 ""（展柜分享、广场、论坛本就公开浏览）」，`owned_models`/`virtual_collectibles`/`collection_sets` 匿名可读，**零 schema 改动**
- **新增** `src/app/u/[handle]/cabinet/page.tsx`：RSC 按 handle 解析用户 → 并行三路取数（`storageGet` 已 SSR 安全）→ 渲染 `CabinetView mode="public"`；TopBar `title=「<昵称>的展柜」` + 返回链回公开主页
- **改链接**：`useCabinetData.onShare` 产出 `${origin}/u/<handle>/cabinet`；顺带把 `/u/[handle]` 那条"展柜暂时下线"的过期注释改成正确导流
- 只读性由既有 `mode` 分支保证（FAB / AddItemSheet / CollectionEditor 仅 own 挂载，VirtualSection `canEdit=false`，详情抽屉不给写操作），搜索/排序/布局对访客保留（属自己的浏览偏好）
- **✅ 实测**：拦 `navigator.clipboard.writeText` 后点「分享」，捕获 `http://127.0.0.1:3000/u/suzaku/cabinet`、吐司「展柜链接已复制」；打开该路由 → 200、标题「朱雀流的展柜」、返回链 `/u/suzaku`、13 件藏品渲染、统计行三枚分区开关可点、**管理按钮 0 / FAB 0 / 详情抽屉内写操作 0**、水合正常、无 dev 遮罩、横向零溢出
- **主页入口**（同批补上，否则这条路由只有分享链接能到达）：`/u/[handle]` 数据行右端加「TA 的展柜 ›」文字链（`lm-meta` + 品牌色，与 HomeTabs「我的帖子 ›」同款先例，零新 CSS）。首版直接塞进行内实测发现 **390px 起三项数据被挤成两行**（"获赞与收藏" 掉行），改为整行 `flex-wrap: wrap` + 三项 `flex: none` → 数据单元恒单行，宽度不够时**入口自己掉一行**（实测 430 一行 / 390·360·320 两行，四档零溢出）；点链实走 `/u/suzaku` → `/u/suzaku/cabinet` 落点正确

### ⑫展柜进场"先挤一帧再自己好"：通用列表骨架换成照抄正文外形的骨架
- **症状**（他描述：竖屏刚进入时显示不正常、拥挤，一会又好了）：`CabinetLoader` 数据到位前一直返回通用的 `SkeletonRows count={6}` —— 六条密排的"圆头像 + 两行灰条"横块，既没有头卡也没有筛选行；数据到达后整块换成「头卡 + 工具行 + 双列网格」，看着就像页面先排错一帧再自我修正
- **根因不是竞态也不是 CSS 迟到**：SSR `<head>` 里两个 stylesheet link 齐全（无未样式化窗口期）；`/cabinet` 必须客户端取数是批次2 的既定结构（服务端读不到 localStorage 里的会话），所以**一定有一段骨架期**，问题只在骨架长得不像正文
- **修法**：`CabinetLoader` 内新增局部 `CabinetSkeleton` = 头卡骨架（56 圆 + 两行文字 + 一行 4 格"标签/数字"双条，`height: 36` + `marginTop: 12` 与 `.lm-stat` 实际盒高对齐）+ `.lm-chip-row` 骨架（同容器同 44 行高）+ `SkeletonGrid count={6} ratio="1-1"`（就是正文那个 `.lm-grid-cabinet`）。三块全部复用正文的类，位移按构造对齐，不再整块换版
- 两处返回点（`!ready || !user` 与 `!data`）统一改用它；`SkeletonRows` 在本文件不再引用
- **✅ 实测**：SSR 首帧 HTML 现在含 `lm-card lm-card--pad` × 1、`lm-chip-row` × 1、`lm-grid-cabinet` × 1（此前只有 6 条列表骨架、`lm-grid-cabinet` 为 0）；正文态头卡高 128、网格首块 y 324、页高 1051 与骨架同结构；`npx tsc --noEmit` 通过

### ⑬发版提速基建：`.dockerignore` 收口构建上下文（纯文档/钩子批次回分钟级）
- web 镜像 `Dockerfile:34` 是 `COPY . .`，build 层缓存键 = 整个上下文内容哈希；原 ignore 没排 `docs/ *.md scripts/ backend/`，改一行 LESSONS 或一个 pb_hook 都会触发 2C2G 上 ~24 分钟全量 `next build`——"5 分钟 vs 25 分钟"的跳变就是这个，不是机器状态
- 补 `docs/ scripts/ .qoder/ .claude/ *.md **/*.md`；四条 backend 细规则收成 `backend/`（pocketbase 镜像上下文是 `./backend`，不吃根 ignore，互不影响；web 镜像本就不需要 backend）
- **已知代价**：本 commit 之后的第一次部署仍付一次全量重建（层哈希变了），从第二次起纯文档/钩子批次才吃全 CACHED
- 不触发运行时行为变化，**本 commit 不需要发版**；坑档 LESSONS §1.8

### ⑭发版链路 v3：web 镜像外运（本地构建 → gzip 过 ssh → 服务器 load），服务器不再编译
- `deploy.mjs` 默认改外运：本地分钟级 `next build` 替代服务器 24min；链路 = 本地 `docker build`（`NEXT_PUBLIC_*` 三键从服务器 `.env` 现取，构建期内联必须同源）→ `docker save | gzip -1 | ssh "gunzip | docker load"` → 服务器只 `build pocketbase` + `up -d` + 三查
- 前置硬校验三条（任一不过退出，不静默回退）：工作区干净、`HEAD == origin/main`、本地 Docker daemon 在跑；`--server-build` 显式回退旧路径
- nohup 脱管 / 续接轮询 / 三查 / DEPLOY_EXIT 码全保留；服务器侧新增 `DEPLOY_EXIT=96` = 外运镜像未落到服务器
- DEPLOY.md §7.3 升 v3 口径；LESSONS §1.9 记两条坑：compose web 无 `image:` 键 → 隐式名 `lemo-web`，本地 tag 必须同名；Docker Desktop 进程起 ≠ 引擎就绪

## 未发布（2026-10-22）—— P0-3 计数写路径原子化 + P0-2 闸门绕过修复 + R2 冷备 + entrypoint 凭据守卫

> 缘起：P0 清单收口。四件事同批做掉——① 钩子里 `getInt()+1 → save` 的读-改-写会丢更新（原清单标注"高紧迫/低难度"）；② 复核 P0-2 已上线代码时发现闸门是**客户端自愿**的；③ 3-2-1 备份缺第二介质；④ `.env` 被拼行时超管密码会被 PocketBase 回显进容器日志。

### ① 计数器原子化（backend/pb_hooks/ 三文件，路 B 不是原定的路 A）
- **interactions.pb.js**：`likes ±1` 改 raw 单语句 `UPDATE posts SET likes = COALESCE(likes,0) ± …`（`e.app.db().newQuery().bind().execute()`）；-1 用 `MAX(…, 0)` 承担封底语义
- **notifier.pb.js**：`lastReplyTime` 与 `repliesCount +1` 合并成一条 UPDATE；删除评论的 -1 同款（顺带把"顶帖计数失败"从外层 try 里拆出来单独 catch，通知不再被计数失败连坐）
- **counters.pb.js**：浏览去重行写入 + `views +1` 包进 `runInTransaction`（旧路径两个独立 save 之间失败会留下"去重行已提交、计数没加"→ 该访客该帖当天**永久少 1**），提交后回读 `findRecordById` 取真值再返回
- **为什么翻案不走路 A（删字段用 COUNT）**：热帖排序 `sort=-pinned,-repliesCount,-likes` 是服务端排序（批次11 真分页地基），删列即失去排序能力；且 `post_views` 有每日清理 cron 只留 2 天窗口，COUNT 出来的不是历史浏览量。列留着、把写改成原子，才是这处的正解

### ② P0-2 复核修复：闸门判定权从客户端收回服务端
- **症状**：三处提交都是 `if (tsToken) 才发 /verify` —— 脚本只要不加载控件（token 恒空）就整条闸门不存在，"已上线"实为"未生效"
- **修复**：login（登录 + 注册）/ publish（仅新建态）**无条件**发一次 `/api/turnstile/verify`，由路由按 `TURNSTILE_SECRET` 决定放行或拒绝；`<…>` 占位符按"未配置"处理（`startsWith("<")`），前端组件同款判定不渲染控件——否则拿假 secret 去 CF 永远失败 = 全站登录注册一起锁死
- **配套**：坏 JSON body 不再抛 500（按无 token → 400）；verify 调用包 try/catch，网络异常给"请稍后重试"而不是按钮假死

### ③ R2 冷备第二介质（docker-compose.yml + .env.production.example）
- backup 服务新增 `RCLONE_CONFIG_R2_*` 环境变量组（provider=Cloudflare）；循环里 `if [ -n "$R2_BUCKET" ]` 才推，**留空即整段跳过**，现有 OSS 链路零影响
- 双写理由：OSS bucket 与服务器同在阿里云同一账号，账号出事/欠费冻结一起丢；R2 是另一厂商且出口流量免费、10GB 内不收费
- 用户侧只需在 CF Dashboard 建 bucket + 签 API Token，填 `.env` 四行（`R2_BUCKET/R2_BACKUP_AK/R2_BACKUP_SK/R2_BACKUP_ENDPOINT`）并 `docker compose up -d backup`

### ④ entrypoint.sh 超管凭据守卫
- upsert 前先判 `SUPERUSER_EMAIL` 非空且不含空白/等号，不合规直接退出并打印**不含值**的提示
- 堵住的是 §五.11 那个坑的**次生灾害**：`.env` 被 echo 拼成一行时，PB 会把畸形邮箱值（内含 `SUPERUSER_PASSWORD=…`）回显进容器日志 = 密码进日志

### ✅ 验证（本地 PB 实跑，非纸面推演）
- **A/B 并发探针**（一次性建 40 个 verified 账号并发打同一帖，同一脚本分别跑新旧钩子；跑完自动删号、删行、计数复原，本地库无残留）：
  - 旧代码：views 655→663、likes 18→24、repliesCount 2→25（**丢 32 / 34 / 17**，丢更新率 42%–85%）
  - 新代码：三处 **+40/+40/+40 全中，零丢更新**；删除路径 -1 与封底 0 语义不回归
- `node --check` 六个 pb_hooks 全过；PB 启动加载钩子零 JSVM 报错
- Turnstile 三态实测：无 secret（本地/占位）→ 200 放行；有 secret 无 token → 400 拒绝；假 token → 403（1.04s 内返回，**siteverify 网络可达**）；坏 JSON → 400
- 生产构建 CDP 实跑登录：`/login` 填 demo 账号 → 断言 `performance` 资源条目含**恰好 1 次** `/api/turnstile/verify` → toast「登录成功，欢迎回来！」→ 跳 `/me`（新闸门不误伤真人路径）
- **发布页闸门两态 CDP 实跑（复核补测）**：无 secret → 提交成功、帖子出现在首页流、恰好 1 次 verify 调用；有 secret 且无 token → toast「请先完成人机验证」、停留 `/publish`、**DB 里查无该帖行**（拦截真生效，不是只弹提示）
- **浏览去重路径（复核补测）**：同账号同帖连发 3 次上报 → 200/200/200，第 2、3 次 `deduped:true` 且 views 不再增长——证明事务内 UNIQUE 冲突**不会把事务打毒**（否则重复浏览会 500，而这是全站最热路径）
- 测试数据全清：测试帖行删除（204）、探针账号 0 残留、孤儿 `post_views` 94 行清除、计数复原到基线
- `npx tsc --noEmit` 干净；`npm run build` ✓ Compiled successfully；`docker compose config --quiet` exit 0
- 收尾：验证用 next start / pocketbase 进程按 CommandLine 验身份后逐个终止，:3000/:8090 复查已释放，临时脚本与日志已删

### 踩坑（LESSONS 追加）
- **§三.5 新坑**：人机闸门写成 `if (token) 才校验` = 判定权在客户端，形同虚设；且占位符 secret 会被当成"已配置"导致全站锁死
- **§八.47 新坑**：JSVM 原子 SQL 通道查证坐标（`App.db()` L6241、**没有 `dao()`**）、事务内混用 `e.app.save` 与 tx record 会自等写锁、`NULL + 1 = NULL` 让 COALESCE 成为必需而非防御
- **元结论**：上线≠生效。P0-2 当时"控件显示了"就记了完成，复核才看出整条链路可以被静默绕过——**安全类改动必须以"绕过路径实测被拒"为验收断言**，不是以"界面看得到"

## 已发布（2026-10-22）—— P0-2 Turnstile 人机验证三处接入（注册 / 登录 / 发帖）

> 缘起：注册/发帖无频次限制，PB `/_/` 后台直暴公网，脚本刷号是真实风险。选型 Cloudflare Turnstile 而非 reCAPTCHA：**Google 大陆不可用**（注册页会直接白屏），Turnstile 免费无限量、大陆可用、多数场景隐形不扰民。

### 改动
- **src/components/ui/Turnstile.tsx**（新）：`@marsidev/react-turnstile`（peerDeps 显式含 React 19）封装，`size:"flexible"` 自适应窄屏、`theme:"light"` 对齐站点；`onSuccess/onExpire/onError` 统一回调 token（过期与失败置空）
- **src/app/api/turnstile/verify/route.ts**（新）：服务端 `siteverify` 校验，secret 只活在 web 容器 env 不进浏览器
- **login/page.tsx**（登录 + 注册两表单）、**publish/page.tsx**（仅新建态，编辑态豁免）：提交前校验
- **构建期与运行期双段注入**：`NEXT_PUBLIC_TURNSTILE_SITEKEY` 是**构建期内联**（Dockerfile `ARG` + `ENV` 必须成对加，compose 的 `build.args` 单独加无效），`TURNSTILE_SECRET` 走容器 `environment`；`.env.production.example` 加对应两行
- **降级设计**：无 sitekey → 组件返回 null 不渲染；无 secret → 校验放行。本地开发与"密钥还没填"的中间态都不会把站点锁死（这也是当时埋下的雷，见上一节 ②）

### ✅ 验证（生产实跑）
- 服务器 `.env` 填真实密钥 → `docker compose build web` → `up -d web` → 三容器 healthy
- http://60.205.4.163:3000/login 用户目视确认 **控件已渲染**
- ⚠️ 首轮构建全 `CACHED` 未生效：Dockerfile 缺 `ARG NEXT_PUBLIC_TURNSTILE_SITEKEY`，compose 传的 build arg 被静默丢弃 → 补 ARG+ENV（`09a41bd`）重构建才真正烧进产物

### 已知边界（backlog，不假装做完）
- 闸门只挡走前端页面的流量；裸打 PocketBase API 仍可绕过，封喉位置是 PB `asAuthRequest` 钩子（记 §三.5 残余风险）
- PB `/_/` 管理后台的爆破风险未由本次覆盖（前端 Turnstile 管不到 PB 自带登录页）

## 已发布（2026-10-22）—— P0-1 异地备份 rclone sidecar 上线

> 缘起：LEMO 全站数据（SQLite + 图片）仅存阿里云轻量机单卷 `pb_data`，磁盘故障/误操作/账号封禁 = 全站归零。PB 原生 cron 备份已开（日 03:17、保留 7 份），但"备份在卷内 = 与数据同生共死"。本次加 rclone sidecar 容器每日增量推 OSS，实现 3-2-1 备份原则中的"异地一份"。

### 改动（3 文件，54 行新增）
- **docker-compose.yml**：新增 `backup` 服务（`rclone/rclone:latest`，只读挂 `pb_data` 卷），启动后 sleep 1800s → 每 86400s `rclone copy` 推 `backups/*.zip` → `oss:lemo-backup-hb2/db/` + `storage/` → `oss:lemo-backup-hb2/storage/`；rclone 配置全走环境变量（`RCLONE_CONFIG_OSS_*`），无需 rclone.conf 文件；默认华北2 内网 endpoint（零流量费）
- **.env.production.example**：加"异地备份"段 5 行（`OSS_BACKUP_AK/SK/ENDPOINT/BUCKET/SYNC_INTERVAL`）
- **docs/OPERATIONS.md §四**：更新为"异地备份已启用"+ 验证命令 + 月度恢复演练 5 步 checklist

### 阿里云侧配置（非代码，记此备查）
- RAM 子账号 `lemo1`（仅 API 访问、无控制台登录），绑自定义策略 `lemo-backup-rw`（最小权限：只读写 `lemo-backup-hb2` 一个 bucket）
- OSS bucket `lemo-backup-hb2`（华北2 北京、标准存储、本地冗余 LRS、私有、版本控制开启）
- 生命周期规则 2 条：`db/` 当前+历史版本 30 天删除/碎片 7 天；`storage/` 当前版本永久/历史版本 30 天/碎片 7 天

### ✅ 验证（生产实跑）
- `docker compose up -d` 三容器全 healthy（backup Up / pocketbase healthy / web Up）
- 手动触发 `rclone copy /pb/pb_data/backups oss:lemo-backup-hb2/db/ -v`：**16 个 zip、94.67 MB、1.2s 全推成功**
- 手动触发 `rclone copy /pb/pb_data/storage oss:lemo-backup-hb2/storage/ -v`：**34 个文件、12.47 MB、0.5s 全推成功**
- 内网 endpoint 走通（同 region 零流量费）

### 踩坑（LESSONS §五 追加）
- `.env` 追加变量时 `echo` 前一行缺换行 → `SUPERUSER_EMAIL` 与 `SUPERUSER_PASSWORD` 挤同一行 → PB entrypoint 把整串当邮箱 → `missing or invalid email address` crash-loop；修复 `sed -i 's|...qq.com SUPERUSER_PASSWORD|...qq.com\nSUPERUSER_PASSWORD|' .env` + `--force-recreate pocketbase`
- 本机 Windows 编辑 `.env` 引入 CRLF → Linux 容器内 `\r` 混入 env 值 → 同形 crash；修复 `sed -i 's/\r$//' .env`
- **教训**：服务器 `.env` 编辑只用 `nano`（Linux 原生），不在 Windows 端编辑后 scp 上去；`echo >>` 追加前先 `echo ''` 确保前一行有换行

## 未发布（2026-10-21）—— 批次14 贴吧式图片整改：YARL 灯箱引擎 + 详情限高自适应 + 1080x0 详情档进帖域

> 缘起：用户主诉「展柜的图片打开看不全，帖子进去也看不全」，要求按贴吧式优化图片逻辑、优先适配开源框架；AskUserQuestion 拍板 **yet-another-react-lightbox v3.32.2**（peerDeps 显式含 React ^19、零依赖 ~35KB、Zoom/Counter 插件齐全；换壳不换接口）。三根因实锤：①帖子详情单图钉死 16-9 + Cover 默认 object-fit:cover → 竖图上下裁切；②展柜抽屉主图 16-9 contain → 竖图钉在比例框内两侧大留白「又小又不全」；③自研灯箱无缩放无触摸滑动 + 帖域只喂 640x0 缩略档（大屏偏糊）。**双会话并行冲突实录**：两会话未按 PARALLEL.md 契约分工、互写对方文件（数据链 + Cover 变体 + 两消费方 + Lightbox 终版修复均出现过并发写入），用户两次裁决后由主对话独占收口——审查采纳并行会话写入（内容与技术诊断一致）、重跑全部闸门以收口实跑为准（LESSONS §八.45）。

### 改动
- **Lightbox.tsx 引擎替换**（对外 props 接口不变 open/onClose/images/index/onIndexChange/alt，消费方零改动）：外壳保留 Radix Dialog（叠在 Sheet 之上时焦点栈/Esc/滚动锁语义原生正确），YARL 经 `portal.root` 挂进 Dialog.Content 内部；plugins=[Zoom,Counter]、closeOnBackdropClick/closeOnPullDown、单图隐藏左右箭头、labels 中文化（放大/缩小/上一张/下一张）；src 一律喂原图（photoFull/urlFull，「灯箱=全站唯一原图出口」doctrine 不变）
- **⚠️ 挂载点反模式热修**（主对话 CDP dbg 抓到的生产构建实锤：Content 内 boxRef div 为空、零异常）：初版 `useRef+useEffect` 「第二帧读 .current」条件挂载在生产构建**永不触发重渲** → 灯箱空壳（Dialog 开、div 在、YARL 不渲、零异常）；并行会话被终止前最后写入 **callback ref → state** 修复（`<div ref={setBox}/>`，commit 即 setState 必重渲），主对话审查采纳后重跑闸门 26/26 全绿（LESSONS §八.44 新坑入库）
- **Cover.tsx 限高自适应变体**：新增 opt-in `maxHeight` prop——解除固定比例，容器 height:auto+maxHeight+minHeight(120 防跳动)+flex 居中，img 静态流内 max-width/max-height 双封顶按原始比例完整显示，渐变底留作 letterbox；默认路径（ratio+fit）零 diff，~25 个既有消费点不动
- **数据链 photoLg**（§四 checklist 精简版：读取端派生字段不入库，photoFull 同款先例）：types.ts `Post.photoLg?` → posts.ts `withPostPhoto` 派生 `derivePhotoUrl(row,"1080x0")` → posts/[id]/page.tsx 传参 → PostGallery 单图消费（640x0 大屏偏糊根治）；列表/卡片仍吃 640x0 不动（三档教义：列表 640/详情 1080/灯箱原图）
- **PostGallery.tsx**：单图=Cover maxHeight 变体 `min(75vh,640px)`+1080x0 档（竖图完整显示不裁）；多图 grid 保持 1-1 裁切缩略（贴吧九宫格同款）；提示文案区分单图/首图
- **ModelDetailSheet.tsx**：主图 `maxHeight="min(46vh,420px)"`（替换 16-9 contain）；缩略条/灯箱多图共享索引不变
- **lightbox.css**：删自研版 mask/img/nav/count 段；YARL 背板色对齐旧 mask（--yarl__color_backdrop），`.yarl__portal` z-index 钉 96——层序 doctrine 可读：Sheet(90/91) < Lightbox(96) < Toast(100)（portal 被 Content 堆叠上下文 confine 不会真压 Toast）；.lm-mpp-* 多图选择器段保留

### ✅ 验证（闸门全绿：tsc 0 错 → build EXIT=0 → CDP 收口实跑 26/26）
- CDP 双场景（本地 next start :3000 + PB :8090，全封闭参数+水合体检先行+demo 一键登录）：**A 帖子详情 12/12**——竖图 1349×2100 详情渲染 ratio=0.642=自然比例完整不裁（旧版 16-9 cover 会得 1.778 裁切比）、img src 含 thumb=1080x0 详情档、高度封顶 rh=640、灯箱喂原图（无 thumb=）、Zoom「放大」按钮存在、单图无左右箭头、Esc 关灯箱页面仍在、console 0 error；**B 展柜抽屉+灯箱叠层 11/11**——抽屉主图 1080x0+ratio 0.642 不裁不留宽框、缩略条 2 张、抽屉之上灯箱开、下一张箭头、Counter 切至 2 / 2、**Esc 只关灯箱抽屉保留**（Radix 焦点栈重点回归项，防空过断言以灯箱确实开过为前提）、再 Esc 关抽屉、console 0 error
- YARL 挂载断言选择器实证：真实 DOM 标志是 `.yarl__portal`（Portal createPortal 根节点）——`.yarl__container` 只是 CSS 变量前缀、DOM 中不存在，探针选错类名会把「已挂载」误判成「空壳」（LESSONS §八.45）
- 造数踩坑全录 LESSONS §八.43（REST 直造行缺应用层快照 → parseRow null → 静默 404/空列表；同 legacyId 旧坏行劫持 getFirstListItem；authorId="" 行 demo 删不动要超管；FormData 同键多文件必须 append 多次）
- 收尾：测试行删除 204×2 + ZERO_RESIDUE 三查（legacyId/标题模糊双 filter 全 0）；next start/pocketbase 按身份纪律杀（CommandLine 核对）、端口复查空；%TEMP% 脚本/profile/测试图/凭据快照全删
- **生产发版 2026-10-22（5667b31 触控 CSS 专项 + 06ba2df 批次14 本体，两笔分开入库后同推）全绿收口**：push 绕过失效本地代理（gitconfig 127.0.0.1:7897 未启动 → `-c http.proxy=` 置空直连成功）；deploy.mjs v2 脱管串行构建 ~8 分钟（YARL 新依赖 = npm ci 层缓存失效一次，预期内、无饥饿）；**三查 web ✓（镜像 00:26 构建、HEAD=06ba2df）但 pocketbase ✗ 旧镜像假象二度重演**（§八.42 同坑：全层 CACHED 但 BuildKit provenance 附件每次构建换镜像 id + compose up -d 判 Running 不 recreate）→ `--force-recreate` 20s 收口：镜像 id 比对 ✓ + Server started + ✓ 14 个业务集合 + setup 幂等重放 ✓ + health 200；**deploy.mjs 三查 ✗ 分支同步升级自愈**（自动 force-recreate+复核+新容器日志直出，复核仍败才 DEPLOY_EXIT=93；node --check + 内嵌 sh -n 预检过，LESSONS §八.46④）
- 生产闸门 **REST 11 PASS/0 FAIL/1 诚实SKIP + CDP 18/18**（凭据 ssh 读服务器 .env 注入 shell 变量零回显、用完即 unset）：health/超管外部登录 200（§7.3.1/2）、posts+owned_models thumbs=640x0,1080x0（本批 1080x0 消费的服务端前提回归）、三档直链 200+image（原图 65KB webp/640x0 66KB/1080x0 167KB）、SMTP 闭环（中文名探针号注册 200 → request-verification 204 → 未验证登录 403 → 超管删）、ZERO_RESIDUE；CDP：首页水合+console 0 error+**chip 行 minHeight=44（触控专项生产回归）**+640x0 列表档 n=7、登录页门控三连（无明文凭据/无演示按钮/localStorage 无会话键）、**详情页 1080x0 主图 nw=1080、rendered=1.424=natural=1.425 完整不裁、rh=604≤642 限高生效、YARL .yarl__portal 挂载、灯箱原图直链 nw=1837（无 thumb 参数=全站唯一原图出口）、Esc 只关灯箱页面仍在、console 0 error**
- 首跑 1+3 FAIL 全为探针缺陷、生产零回归（批次12/13 首跑 6+1 FAIL 同款形态）：①详情路由键=**legacyId**（裸 REST row.id=404 notFound，§八.43① 生产形态重演）②灯箱断言需**挂载/加载两段轮询**（原图字节未到 naturalWidth=0 时序假阴性）③「thumb≤原图」只对大原图成立——**观察项（backlog 候选）**：小源（≤200KB 已压缩 webp、源宽 1837px）1080x0 重编码 167KB 反超原图 65KB，功能正常仅带宽不优，候选对策=详情档 thumb>原图时回落原图（LESSONS §八.46 三条全录）
- 入库插曲：工作区出现来历不明新文件 AGENTS.md（非批次14 产物、收尾盘点后才出现，疑似外部 agent 工具生成的规则入口，内容指向 CLAUDE.md 单一真相源无冲突）——已从批次14 提交剔除保持 untracked 待用户裁决

## 未发布（2026-10-21）—— 热修：生产论坛/详情页照片失联根治（RSC 文件直链数据面/消费面分离）

> 缘起：用户报告「生产论坛照片刷不出来，进去后是预设的红色图片」。根因=详情页/首屏 RSC 在服务端用 `pb().files.getURL()` 派生图片直链，而 web 容器 `pb()` 基址=`LEMO_PB_SERVER_URL=http://pocketbase:8090`（容器内网名）→ HTML 里 `<img src>` 浏览器 `ENOTFOUND` → Cover onError 回落 `COVER_PRESETS[0]` 红渐变。本机 next dev 两侧地址同为 localhost 永不复现、REST 探针直打公网 IP 不经 RSC——批次13 发版闸门对此组合全盲（LESSONS §八.41）。

### 改动（2 文件；单点收口——全仓浏览器消费的文件 URL 只经 core.ts 三个派生函数）
- pocketbase.ts：新增 `pbPublic()`（恒 `apiConfig.pbUrl`=NEXT_PUBLIC_POCKETBASE_URL 浏览器可达基址，直链派生专用；getURL 纯拼接无网络无鉴权）；`remoteAvailable` 探测基址改 `pb().baseUrl`（探测与数据面同源——此前打消费面地址，生产 RSC 全靠容器→公网 hairpin 可达侥幸）
- core.ts：`derivePhotoUrl/derivePhotoList/deriveAvatarUrl` 三处直链派生改走 `pbPublic()`——口诀**拉取走 pb()（数据面）、直链走 pbPublic()（消费面）**；受益面=帖子封面/photoFull 灯箱原图/作者头像/展柜三档图的全部 RSC 页面（/posts/[id]、首页与广场首屏、/u/[handle]）

### ✅ 验证（RED→GREEN 双镜像实证；本机 compose 移位复现=生产拓扑）
- tsc 0 错 ×2；容器内 next build 成功（宿主机 `npm run build` 因用户 dev server 占 .next 触红线1 跳过，容器构建等效编译闸门）
- 复现环境：compose WEB_PORT=3001/PB_PORT=8091 移位（零触碰用户 :3000 dev server）+ build arg=LAN IP（对齐生产「容器与浏览器双可达」拓扑）；种子=demo REST 建帖+程序生成 800x600 纯蓝 PNG（node fetch 非 curl，§八.24 纪律）
- **RED（git HEAD 旧代码镜像）**：详情页 HTML 两条 `/api/files/` URL 均 `http://pocketbase:8090/…`、浏览器侧 ENOTFOUND——bug 复现硬证
- **GREEN（修复后镜像）**：HTML 层 2/2 URL=`http://<LAN-IP>:8091/…` 且 HTTP 200（640x0 thumb+原图）；CDP 6/6 全 PASS（水合 window.next/非 404/img 渲染/主机可达/naturalWidth=640 真实加载/console 0 error）
- 收尾：种子帖删除 204、compose down、%TEMP%/lemo-repro 全删、:3001 端口空（:8091 残留为 Docker wslrelay 中继句柄非业务进程，不动）
- **生产发版 2026-10-21（4a8e5f8）全绿收口**：先行备份 `pre_rsc_urlfix_20261021_1926.zip` 14MB 落盘实证（容器内 node 跑 PB backups API，超管凭据读服务器 env 零回显）；**部署前生产实拍 RED**=4 条真实带图帖 12 条直链（封面 640x0 thumb+灯箱原图+作者头像 192x192）全部 `pocketbase:8090` ENOTFOUND——头像路径同病实证；deploy.mjs 脱管构建 ~4 分钟（编译 90s+类型检查过+traces）；三查 web ✓（镜像 19:29:38 构建、git HEAD=4a8e5f8）但 **pocketbase ✗=旧镜像假象重演，且 `up -d` 判 "Running" 不 recreate → `--force-recreate` 收口 8s healthy+setup 幂等重放 ✓**（LESSONS §八.42 新坑入库）；**部署后 GREEN**=直链层 12/12 host=`60.205.4.163:8090` 全 200（与 RED 12/12 全挂完全对称）+ **生产 CDP 9/9 ALL PASS**（首页/详情页水合 window.next、img 主机=公网 IP、naturalWidth>0 真实加载、作者头像直链消费面同款、photoFull「点击首图可查看原图」提示存在、双页 console 0 error）；探针全程只读零残留、临时脚本 %TEMP%/lemo-prod-gate 全删

## 未发布（2026-10-21）—— 批次13 运营体验四连修：后台全量列表 / 封禁即时踢出（双层）/ 图片数据流（thumbs+压缩+灯箱+广场真分页）/ 展柜多图

> 缘起：用户四问题原话——①后台搜索下面应显示全部用户而非空白；②封禁对在线账户不起作用应马上踢出；③页面卡顿图片加载慢，压缩图片优化数据流，加查看原图；④展柜藏品只支持一张图且显示不全，应传多图+用户选封面。四项拍板（AskUserQuestion）：问题3=图片+广场真分页都做；问题4=实体+虚拟同批、上限 9 张；问题2=前端踢出+服务端拦截双层。**本批为双会话并行协作首例**（数据面/后端与本侧 UI 归主对话，展柜 UI 五件归并行会话，文件所有权自然分工，教训入 §1.5）。

### 🗄 后端：迁移 ×2 + moderation 第四职责（探针全绿后才动 UI）
- 迁移 1793046400 `photo_thumbs`：三集合（owned_models/virtual_collectibles/posts）photo 原位补 `thumbs=["640x0","1080x0"]`（Wx0 定宽等比——NoteCard 移动 3-4/4-5 与桌面强制 16-9 两种裁切形态并存，等比+客户端 objectFit 裁比方裁稳；1792787200 原位赋值范本）；请求期生成+失败回落原图（types.d.ts 实证）、存量旧图无需回填（P-I1.3 实证）、落盘 `thumbs_<文件名>/<size>_*`
- 迁移 1793046401 `photo_multiselect`：owned_models+virtual_collectibles photo `maxSelect 1→9`（posts.photo 保持 1——帖子多封面是预设渐变语义）；**P-I3 四形态语义实证回填头注释**：不含键=不变 / `photo=`整体替换（非 append！）/ `photo-`纯文本值删除（文件形态静默无效）/ `{photo:null}` 清空；超 maxSelect 静默截断
- moderation.pb.js 第四职责=**封禁写拦截**：isBanned 且未到期用户的 posts/comments/私信 create 一律 400「账号已被封禁」（PB JWT 无状态、authRule 只拦登录/refresh——旧 token API 直写洞的数据面兜底，与前端踢出成对偶）；判定在分支链最前（被封禁者不应再收到内容级反馈，拉黑先于敏感词同款排序）；bannedUntil UTC 字符串字典序比较到期自动放行；isAdmin/超管豁免；update 不加（backlog）

### 🖥 前端：四问题落点
- **问题1**：admin.ts `listUsersPaged(page,perPage,query)→Paged<User>`（searchUsers 删除防双真相源）+ UsersPanel 重写=挂载即拉全量、搜索 300ms 防抖、「加载更多」续页、「暂无匹配用户」空态（空白主诉根治）
- **问题2**：users.ts `subscribeSelfBan`（宽订阅窄判断：`"*"`+filter id=本人，handler 只消费 update&&isBanned&&未过期；users listRule="" 公开=被踢者持旧 token 也能收自己行广播，P-B5/B6 实证）+ `BanKickListener`（layout ToastProvider 内全局挂载：logout()（含 out 标记防 demo 重登）→toast→push /login；authStore.onChange 全站自动翻 loggedOut 零额外状态）+ login 403 文案改合并式「未完成验证或已被封禁」（PB 403 不可分辨两因，原文案误导封禁用户）
- **问题3**：src/lib/image.ts `compressImageFile`（core.uploadPhoto 入口单点接入 7 调用方零 diff：GIF/≤200KB/非图直通，canvas 长边 2560→webp 0.85，输出≥原用原，异常直通）；`derivePhotoUrl(row,thumb?)`+帖域 covers[0].url 统一 640x0+`Post.photoFull` 原图直链；Cover.tsx `loading="lazy" decoding="async"`+`fit="contain"` 变体+onClick 透传；Lightbox.tsx（Radix Dialog 全屏，z 95/96 介于 Sheet 90/91 与 Toast 100 之间，多图切换+键盘箭头+n/N 计数）；PostGallery（详情页大图点击看原图+「点击首图可查看原图」提示）；**广场真分页** `getPlazaFeedPaged`+`getPlazaAds`（抽出独立查询不随续页重复）+PlazaFeedLoader（ForumFeedLoader 同款：RSC 首屏+防抖搜索+续页去重+三条件回落）+HomeTabs/page.tsx 改造+`featureFlags.serverPagedPlaza` 一键回退
- **问题4**：types `ModelPhoto{filename,url,urlLg(1080),urlFull}`+OwnedModel/VirtualCollectible `photos?`（派生不入库）+CoverStyle `photo?`（**选中封面 filename，持久化**——与 url 语义相反）；core `derivePhotoList/uploadPhotoMulti/applyPhotoEdit(PhotoEdit{keep,remove,add})`（kept fetch-blob 重传+photo- 文本值删除双路径）；cabinet.ts withPhotos（cover.url=选中图，mock 49 处零改动）+addOwnedModel(files[],coverIndex)+saveOwnedModel(PhotoEdit)——**clearPhoto 复活 bug 根治**（删光=remove 全部）；MultiPhotoPicker（≤9 张、点图设封面 aria-pressed、预设常显兜底；CoverPicker 零改动保 publish/me-edit）+usePhotoEditState 状态机（三态 entry：existing/new/local）+AddItemSheet 多图化（**编辑态预填旧图=顺手修 modelToForm 不显旧图 bug**）+ModelDetailSheet（主图 fit=contain「显示不全」根治+缩略条横滚切换+灯箱原图多图）+VirtualCard「🖼 管理图片」Sheet

### ✅ 验证（闸门全绿；build×build 互污坑入 §1.5）
- tsc 0 错；**build EXIT=0**（批次12 因红线1 跳过的构建闸门顺带补上；首两次失败=与并行会话 build 互污 .next，静默窗口重跑即绿）
- REST 探针：P-I1 thumb 三档尺寸等比实证（640x480/1080x810）+存量旧图请求期生成；P-I3 四形态定音；P-I4 九图 200/静默截断；P-B6 封禁矩阵六连（400 三集合+封禁先于拉黑+到期放行+admin 豁免+解封恢复+敏感词三集合零回归+干净对照）；P-U1/P-P1 分页形状
- 提权探针六连 **11/11**（含第六探针 abc/def 全项）；三钩子回归抽查 4/4（notifier 评论链+顶帖计数/interactions 点赞+通知/counters 浏览，探针通知零残留）
- CDP 双实例矩阵：phase1（体检/挂载即拉全量/搜索防抖/续页/**封禁在线踢出实况**=URL /login+auth 清空+choice=out/403 合并文案/UI 解封/重登落 /me/广场客户端真分页 20→40/详情 thumb 640x0+灯箱原图+Esc）+ phase2（新增 3 图+选第 2 张封面→DB coverIdx=1/详情 contain+缩略条 3 张+灯箱 1/3→2/3/编辑预填 3 张旧图/删 1 张 photo- 路径 DB=2 封面键仍有效/展柜卡 640x0/虚拟管理图片 DB=1）+ **压缩实证 2118KB PNG→465KB webp（78%）**+kept 重传重命名实证
- 假 FAIL 复盘入 §2.15（files.length 假 0/mask 兄弟节点/canvas 双阈值/登录落点 /me）；本地 RSC 首屏广场=demoLocal 回落全量是教义内行为（生产 isLocalBackend=false 走真分页），真分页由客户端 reload 路径实证
- 收尾：headless/临时 serve 按身份纪律处置（:3000/serve 归属并行会话侧遗留项在汇报中明示）；b13* 探针数据全清
- **主对话侧独立复验（收口会话，环境孤儿化重建后全链重跑）**：tsc 0 错 + build EXIT=0（陈旧 .next 残留 ENOENT→BUILD_ID 缺失，rm -rf 全量重建即绿，§1.6）+ 提权六连 **15/15**（含职责四与 guard 正交：封禁期发帖 400 未被六连场景破坏）+ REST 探针 P-I1（thumb 640x480/1080x810 等比+存量请求期生成+落盘目录实证）/P-I2 mime 回归/P-I3 四形态定音（§八.37）/P-I4 九图+静默截断/P-B6 封禁矩阵七项+敏感词三集合零回归/P-U1/P-P1 全绿 + CDP Phase A **18/18**（T1 挂载即拉全量·防抖过滤 1 行·清空恢复/T2 封禁踢出四连=0.5-12s 内 path /login+auth 清空+403 合并文案+解封重登/T3 客户端真分页 20→22 零重复+「已全部加载」/T4 卡片与详情 640x0+灯箱原图无 thumb+Esc）+ Phase B **14/15**（T6 多图全链=3 图选第 2 封面→DB cover.photo=第 2 张·详情 contain+3 缩略切换·灯箱 3/3→1/3 循环·编辑预填 3 旧图+删1增1换封面 DB 一致/T7 虚拟 2 图封面第 2/T9 压缩实证 293KB png→183KB webp+小图直通 png；T8.1 假 FAIL 经 dbg8 独立复验推翻=杀 serve 后 1s 渲染完整+零页面错误，T8.2 恢复 PASS）+ 踢出双会话复现实验 0.5s（dbg6）+ 终清 **ZERO_RESIDUE**（3 账号/22 帖/1 藏品/1 虚拟/2 post_views）+ 端口全空 + %TEMP% b13_* 全删；LESSONS 补 §2.16（submit 误点 TopNav 搜索=导航监控技术定位/poll 吞异常假阴性/踢出瞬间 SDK 403 噪音白名单）+ §1.6（跨会话环境孤儿化四件盘点）
- **生产发版 2026-10-21（85f726a，与批次12 两批 59 文件一并部署）**：§11.2 纪律执行（先行手动备份 pre_batch12_13_deploy.zip 11.5MB 落盘确认）；**部署插曲=§八.33 饥饿升级形态**：首跑 `npm run deploy` 双镜像并行构建把 1.7GB 轻量机整机饿死 ~60 分钟，本次**未自愈而是内核自重启**（恢复后 uptime=2min 实证，批次9 是 50 分钟自愈不重启），且本地 ssh 客户端被会话压缩杀掉、远端 compose 中断——重启后 `restart: unless-stopped` 自动拉起**旧镜像**容器（web 镜像仍 15 小时前批次11 版、git 已是新代码）=「双 200 部署成功」假象，靠 `docker images CreatedSince`+容器镜像 id+git log 三查戳破；补救=**nohup 脱管重跑**（§八.23，ssh 客户端再被杀不影响构建）——pocketbase 层全缓存命中、web deps 层 CACHED、编译 74s，**4.5 分钟平滑收工零饥饿**（单镜像构建毫无压力，首跑饿死根因=双镜像并行）；日志三件套全中：批次13 迁移日志直出 photo_thumbs×3+photo_multiselect×2（批次12 三迁移无日志行，执行顺序证其先行+schema 元数据直证）、`Server started at`、setup ✓14 集合 ✓设置注入（appURL/备份 cron/SMTP）、web `Ready in 291ms`、pocketbase healthy；**生产闸门 REST 71/71 PASS+1 SKIP（featured≤单页设计内）**：§7.3 四项（health 200/超管外部登录 §八.25/SMTP 闭环四步 §八.35② 同一邮箱变量贯穿/CDP 抽查）+ 迁移证据五件（改 schema 元数据断言）+ 提权六连全过 + P-B6 封禁双层全链（封禁期登录 403+create 三集合 400「账号已被封禁」+到期自动放行+解封重登）+ P-I1 thumbs 生产硬证（2559KB 原图→124KB 640x0）+ P-U1/P-P1 分页形状 + 清零 ZERO_RESIDUE；**CDP 抽查 11/11**（首页 window.next 水合+console 0 error+广场 img 640x0 n=5/5 硬证/登录页无 demo 明文凭据无演示按钮+localStorage 空/未登录直访 /messages /admin 不崩且 0 error）；探针首跑 6 FAIL+CDP 1 FAIL **全部为探针缺陷、生产零回归**（_migrations API 404=§八.29 旧坑重踩、bannedUntil 回读 `.000Z` 归一化炸严格相等、getAllPromptList=scripts/README.md 已记录扩展噪音旧坑重踩），LESSONS §八.39/§八.40 当天记录

## 未发布（2026-10-21）—— 批次12 私信 + 拉黑：全双工会话 / 双方独立隐藏 / 举报上下文审计闸门 / 黑名单双向拒发

> 缘起：贴吧对标方案（批次9–12）第四批（细化规格 v1 已评审：Q1=登录即可互发、Q2=双方独立隐藏、Q3=v1 接通举报全链、Q4=首页信封红点+me 菜单入口；用户新增需求原话「要用户可互相拉黑，防止私信轰炸」→ 拉黑整域并入）。**零新增依赖**（chatscope 等聊天 kit 评估后 A 档借模式不引入——第二设计体系与 LEMO tokens 冲突；结构参考其会话卡/气泡/吸底栏，代码 lm- 体系自写）。**本域零 mock 首例**（隐私语义实体，离线诚实空态不放假对话）。

### 🗄 后端：迁移 ×3 + moderation 第三职责 + 新文件 messages.pb.js 三数据路由
- 迁移 1792960000 `private_messages`：senderId/recipientId/text(required max500——写入即终态不可编辑，服务端 max 是唯一防线)/read(只服务接收方未读数，**不向对方展示已读回执**)/deletedForSender/deletedForRecipient(Q2 双方独立隐藏位)+autodate；索引四枚（pair_a/pair_b 会话窗、inbox(recipientId,read) 红点、created）；**刻意不加 updateRule ADMIN 分支**（与 posts 相反——隐私优先，管理员读通道仅举报上下文路由）；无 legacyId（纯服务端实体第三处豁免）、无作者快照列（对端唯一，in-filter 批查实时取名）
- 迁移 1792960001 `user_blocks`：blockerId/blockedId + `UNIQUE(blockerId,blockedId)`；create 规则含 `blockerId != blockedId` 防自拉黑（跨字段比较新形状 P-B1 探针实证）；list/view 仅本人（**被拉黑者不可见谁拉黑了自己=反枚举**）；delete 只能解除自己拉的黑
- 迁移 1792960002 `reports`：targetKind values 全量覆盖 `["post","comment","message"]`（v0.40 select values 平铺字段上，§八.35③）+ postId.required=false（私信无所属帖；哨兵值方案污染语义被否；存量 post/comment 链恒传 postId 零回归）
- 规则新形状 P-M0 隔离探针先于一切：list/view=`@request.auth.id != '' && (senderId=@request.auth.id || recipientId=@request.auth.id)`（全仓首例「两字段 or 同一 auth.id」）——实证 200 双方可见/无关方 200-空+view 404/匿名 200-空零泄露
- `moderation.pb.js` 第三职责（仅动 tags+分支两处；(CreateRequest, private_messages) 全仓未占零撞单；**UpdateRequest 不加**——私信不可编辑）：**拉黑校验先于敏感词**（单条索引查询比全表读词轻；被拉黑者不应再收到内容级反馈），`findFirstRecordByFilter` 一次命中双向；文案区分「对方拒收你的私信」/「你已将对方加入黑名单，移除后才能发送」（区分是刻意选择：用户有权知道发不出去的原因，贴吧同语义）；查询自身异常放行+日志（可用性优先教义）；拒绝分支 throw 不 next（§八.20 例外同款）
- 新文件 `messages.pb.js` 三路由（routerAdd 零撞单；鉴权=handler 内 e.auth 软判定+中文 {ok,error}，**不用 $apis.requireAuth**——英文拒绝体破坏全仓契约；形状全对齐 counters 先例）：①`POST /messages/read` filter 写死 recipientId=本人**结构性只动「我是接收方」的行**（单批 500 上限防广播风暴；app.save 触发 update 广播=红点递减数据源）②`POST /messages/hide` 按 e.auth 角色置对应 deletedFor 位，**isAdmin/超管双位置 true=举报处置双端软删留审计痕**，非当事人 404 不泄露存在性，不触碰 read（隐藏≠已读）③`GET /admin/message-context` **审计闸门=必须存在关联 reports 行否则 404**（暴露面举报驱动，操作员不能凭权任意窥私）+ 目标 ±5 会话窗 + 最小字段暴露（消息只回 6 字段、users 只补 handle/name）
- JSVM 实证回填钩子头注释：`app.findRecordsByFilter` 签名可用（**App 方法非 $apis**）、`e.requestInfo().query` 直取 GET 参数可用；**新坑：PB 给 BadRequestError message 自动补尾点**（LESSONS §八.36）
- notifier 零改动（明确决策）：私信不进通知流——触达职责由红点入口承担（微信「私信/通知」分栏语义）

### 🖥 前端：api 层 messages.ts（14 导出）+ 九组件三壳页六入口（§四 11 站全程）
- `api/messages.ts` 新建：**零 mock**（头注释留痕；读函数非远程/未登录一律返回空，写函数抛中文 Error 交 UI；sendMessage 的 ClientResponseError.message 原样上抛=敏感词/拉黑 400 中文直达就地红字）；`getConversations` 客户端聚合（-created 流 200/页 → Map<peerId> 首现即 lastMessage 终值、续页只累加 unread 不覆盖 last → lastTime desc 本地重排；**返回契约按服务端聚合形状设计=(b) 演进位，届时只换函数体消费方零改动**）；`getUnreadCount`=totalItems 计数法（filter 带 deletedForRecipient=false=hide 后红点一致性权威道）；**拉黑域并入本文件**（v1 拉黑只作用私信链路=同域内聚）：blockUser/unblockUser（isUniqueConflict 幂等）/getMyBlocks（in-filter 批查富化）/getMyBlockOn（**只查我发起的单向**——被拉黑方 list 200-空不可预查=反枚举，「被对方拉黑」态由发送 400 诚实告知）
- realtime **宽订阅窄判断**（核心纪律）：filter 一律只用不可变字段（subscribeMessages=双 id 双层括号 or / subscribeInbox=recipientId 单字段最宽）；read/deletedFor 可变位变化在客户端 cb 内判断——根除「update 翻出 filter 域是否仍广播」不确定性（R3）；read 变化一律忽略（回执不展示教义）
- 红点权威道：重挂载基线重拉 getUnreadCount + 事件防抖 600ms 重拉（吸收 markRead 广播风暴 R9）；无 zustand 无跨组件共享
- types/schemas/config：PrivateMessage/PrivateMessageRow/ConversationCard/ConversationsPage/MessagesPage/BlockEntry/MessageContext；ReportTargetKind 扩 "message"；`featureFlags.privateMessages=true`（false=五入口全隐藏+直访空态，一键回退不入 diff）；`fullscreenRoutePrefixes += "/messages/"`（带斜杠=仅聊天子路由全屏吸底，列表页保留 BottomNav）
- 举报链改造：submitReport postId 放宽可选（targetId 语义分支留痕：post/comment=legacyId，message=PB 行 id）；ReportSheet postId prop 可选；admin.ts + getMessageContext（任何错误→null 确定性语义无 onRetry）+ deleteReportTarget message 分支=调 hide 路由双端软删；ReportsPanel message 行全套（badge「私信」/无「查看现场」/「查看上下文」/「隐藏并处置」confirm+toast 文案用「隐藏」不用「删除」=软删语义诚实）；me/reports kindNoun 三分支+postId 空渲染不可点行（隐私正确）
- 九组件：MessagesLoader（四态门控+续页 mergeConversationPages+subscribeInbox 整体替换页码复位）/ConversationList（整卡 Link+未读徽标 99+）/ChatPane（主岛：首屏 Promise.all 三查+items reverse 旧→新+挂载 markRead fire-and-forget+subscribeMessages append 去重/nearBottom 才跟随滚动+loadOlder prepend 高度差补偿+isSelf 防御空态+**我拉黑→输入栏置灰行内解除；被拉黑→发送必 400 同款文案诚实**）/MessageBubble（mine 右主色/peer 左白底收角；⋯ 菜单=隐藏 confirm 双保险+举报仅对端；**发送失败=就地红字+输入保留+无临时气泡**不留假成功）/MessageInput（QuickReplyBar 契约平移：Enter 发送/Shift+Enter 换行/500 字数计数/blocked 置灰行）/MessagesBadge（Q4 可摘除岛）/BlockButton（FollowButton 同款三态门控+乐观更新失败回滚）/DMButton（Q1 可分离单点）/MessageContextSheet（Q3 可摘除：举报元信息+会话窗目标行 primary-soft 高亮+「发送方/接收方」角色标注不猜真实身份）
- 三壳页：/messages（瘦 RSC 壳）+ /messages/[userId]（ChatPane）+ /me/blocks（黑名单管理整页 client）；六入口：首页顶栏信封红点/me 菜单「私信」「黑名单」（SOCIAL_MENUS 函数化 flag 门控）/u/[handle] 操作列 DM+拉黑（FollowButton 下排）/ReportSheet/ReportsPanel/me/reports
- `messages.css` 新段（lm-msg- 前缀避 thread 撞名）插 thread-list.css 后、feed-desktop.css 前；气泡 max-width min(75%,520px)+pre-wrap、吸底栏 column 结构（错误行上+输入行下）+safe-area+≥960px 限宽 720 居中（lm-qreply 同构）、桌面 ⋯ 按钮 hover 浮现

### ✅ 验证（tsc 0 错 → build 本地跳过记档 → REST 探针 55+4 → CDP 三阶段矩阵 94 断言全绿）
- build 闸门：用户 next dev 占 :3000（红线1 禁 build×dev 同跑）→ 本地跳过记档、生产部署补上（批次11 先例）
- REST 探针（写 UI 前先行全绿 + 收口重跑）：P-M0 规则新形状隔离 / P-M1+M1b JSVM 形状 / P-M2 moderation 矩阵（私信含词 400 中文 + **帖/评含词 400 零回归** + 超管放行 + 词表即时生效）/ P-M3 read（**A 发出的行 read 恒 false**）/ P-M4 hide 四态 / P-M5 admin-context 六连（匿名 401/普通 403/**无关联举报 404 审计闸门**/有关联 200 最小字段 ±5/超管 200）/ P-M6 越权五连 / P-M7 reports（message+postId="" 200/存量形状零回归/重复举报 UNIQUE）/ P-B1~B4 拉黑全链（自拉黑 400/双向拒发+解除恢复/拉黑×敏感词正交=先拉黑文案/被拉黑者 list 不见+view 拒）——收口清库重跑 55 PASS + 2 旧断言口径 FAIL（M0.7 匿名 list=200-空是规则语义非泄露、B2.1 尾点——fix 补验 4/4 全过，LESSONS §八.36 记录）
- 既有闸门回归：提权六连+三钩子抽查 18/18 ALL_PASS（follows/notifier 撤回/interactions 计数链完整=moderation 被改连带面）；setup 文案「✓ 14 个业务集合齐备」不动（REQUIRED_COLLECTIONS 清单未增——两新集合由迁移建出）
- CDP 三阶段（headless Edge 会话播种 §2.13；phase2 第三会话 9233 桌面宽度播 b12admin——/admin 移动宽度整个不渲染）：**phase1 38/38**（T1 收发 realtime 免刷新/T2 红点+1→进聊天页归零→返回精确+**全程无已读回执**/T3 隐藏单侧软删两端语义/T5 敏感词 400 就地红字+输入保留+无临时气泡/T9 拉黑全链 11 项含反枚举「被拉黑方按钮仍显拉黑」）；**phase2 29/29**（T4 B 举报→admin Radix tab mousedown 切「举报处理」→上下文抽屉目标高亮+双方 handle→「隐藏并处置」→**A/B 双端气泡 realtime 消失**+状态流转「已处置」/T6 登出退订→B 发信 6s 徽标恒不出现→重登红点基线=2 服务端计数精确）；**phase3 26/27+复核 PASS**（T7 flag=false 五入口消失+三路由「暂未开放」空态+全程无 overlay → 翻回 sanity 恢复；T8 验身份杀 serve→/messages「服务器不可达…离线演示不提供假对话」零 mock+离线 /u/qingfeng（mock 回落）DM/拉黑按钮 toast「后端不可达」→重启 health 200→会话列表恢复）——T7.7 首跑 FAIL 复核 PASS=dev 热编译时序假阴性（LESSONS §2.14②）
- 探针脚本三坑当天记 LESSONS §2.14：UI 发送后同步读 DOM 必假阴性→REST 兜底重发**双份入库**（红点=3 恰证基线精确，坏的是脚本判定）；点击与断言分离纪律扩展到**兜底降级判定**；翻 config 首次导航撞热编译窗口
- 收尾：四探针账号（b12a/b/c/admin）+ 全部测试私信/举报/拉黑行超管物理删（终检零残留）· serve 验身份杀（PID 复查）· %TEMP% b12_* 临时件全删 · config.ts flag 复原核对 · 不主动 commit（等授权）
- 可分离性验收实证（评审改选时整段摘除路径）：Q1 门槛=DMButton+sendMessage 前置单点；Q3 摘举报=回退迁移 602+删 MessageContextSheet/admin 分支/ReportSheet 放宽三点；Q4 入口=Badge/SOCIAL_MENUS/DMButton 三点独立（T7 flag=false 全隐藏即验收）；拉黑域整体摘除=回退迁移 601+moderation 分支+三 UI 处（messages.ts 主链不动）
- **生产发版 2026-10-21（85f726a，与批次13 一并部署，部署全程实录见批次13 小节）**：私信+拉黑域生产闸门全绿——P-M0 规则新形状五连（A→B create 200/A list 见双方行/匿名 list 200-空零泄露+view 404/无关方 C list 不含+view 404）、P-M3 read 路由结构性保证（marked=1+A 发出的行 read 恒 false/匿名 401）、P-M4 hide 单侧位+非当事人 404+admin 双端软删留痕、P-M5 审计闸门（admin 无关联举报 404/匿名 401/普通用户 403/有关联举报 200 最小字段±5）、P-M6 越权五连（伪造 senderId 400 等）、P-M7 举报 message+postId="" 200、P-B1~B4 拉黑全链（自拉黑 400/双向拒发文案精确区分「对方拒收」vs「你已将对方加入黑名单」/反枚举被拉黑者不可见/解除后恢复 200）；三迁移 schema 元数据直证（private_messages 六字段+text max500/user_blocks UNIQUE/reports targetKind 含 message+postId.required=false）；探针账号+私信+举报+拉黑行清零 ZERO_RESIDUE

## 未发布（2026-10-21）—— 工程协议：多 Agent 并行分发（docs/PARALLEL.md）

> 缘起：用户提出「大方案 → 主对话解析分发多个子 Agent 并行 → 冲突主对话裁决」工作模式，落成协议文档待下次批次试运行。

- 新增 `docs/PARALLEL.md`：三段式协议（阶段0 分工契约五要素 → 阶段1 主干先行串行 → 阶段2 并行分发铁规则 → 阶段3 主对话唯一集成点收口）；核心教义=**按文件所有权切分而非按任务**
- LEMO 四大反并行结构盘点（§二）：11 站 checklist 纵贯共享文件 / pb_hooks 同(事件,集合)单注册语义冲突 git 不报错 / .next 与三端口独占（agent 只许 tsc，build/CDP/serve 归主对话）/ LESSONS·CHANGELOG 单写者
- 附 agent prompt 模板（§四）、资源互斥速查表（§五）、worktree/Workflow/Explore 侦察三个增强选项（§七）、试运行记录活文档段（§八）
- CLAUDE.md「核心机制」挂一句索引

## 未发布（2026-10-21）—— 批次11 论坛列表贴吧化：服务端真分页 + 热帖排序 + 置顶/加精运营 + 贴吧紧凑行

> 缘起：贴吧对标方案（批次9–12）第三批。旧论坛列表是小红书式白卡（无置顶/加精语义）、一次拉 200 条无分页、无热帖排序、管理员无运营标记入口（posts updateRule=仅作者本人，管理员想置顶都改不动）；adInsertIndex 死配置全仓零消费。

### 🗄 后端：迁移 ×1 + moderation 扩职双职责（posts Request 钩子唯一注册者）
- 迁移 1792873600：posts + `pinned`/`essence`（BoolField，fieldNames 判重幂等）+ `idx_posts_pinned` 索引 + **updateRule 放宽** `authorId = @request.auth.id || @request.auth.isAdmin = true`（ADMIN 片段=1792614401 探针实证语法；down 还原 1792343522 原文→删索引→删列）
- `moderation.pb.js` 扩职（敏感词拒绝分支原样不动）：create 对非超管非管理员**压制** pinned/essence/likes/views/repliesCount 五字段默认值；update 用 `record.original()` 对五字段**改值续行静默回滚**（guard 同款范式，**顺带堵上现存的作者直 PATCH 计数洞** = 计划 R6 落点）；admin 判定 `e.auth.getBool("isAdmin")` 实时读 DB 撤权即时生效；守卫块异常放行（可用性优先），超管 early-return 豁免不变
- REST 探针 21/21 绿：迁移证据三件套（字段/updateRule/索引）· 守卫五连（普通 create 200+五字段压制 / 作者 PATCH 200 改值续行回滚+正文照常生效 / admin PATCH 置顶加精生效 / admin create 带 pinned 放行 / 匿名 PATCH 404）· SORT_MAP 三序服务端 200 + 置顶块先于非置顶块 · board+isAd!=true 组合 / title~||authorName~ 服务端关键词 / totalItems·totalPages 真分页形状 · 终检零残留
- 探针断言设计教训（当天修）：多条置顶帖 lastReplyTime 等值时次序任意——断言验证「**块结构**」（置顶块整体先于非置顶块）而非写死单条行序

### 🖥 前端：真分页 API + ForumFeedLoader + 贴吧紧凑行 + /admin 运营开关（§四 11 站全程）
- posts.ts：`getPostsPaged({board,sort,keyword,page,perPage=20})` → `PostsPage{items,totalItems,page,totalPages,paged,remote}`；SORT_MAP 三序统一 `-pinned` 前缀（lastReply=`-pinned,-lastReplyTime` / newest=`-pinned,-created` / hot=`-pinned,-repliesCount,-likes`）；置顶帖**不单独查询**——排序前缀恒拼第一页头部（与计划语义等价省一次请求，注释留痕）；keyword 迁服务端 filter（`title~||authorName~`，tags 维度明示降级——PB json 列 ~ 语义未实证不猜）；**回落路径三条件**（!serverPagedForum ‖ !remote ‖ demoLocal() → getPosts 全量 + filterByKeyword/sortPosts 客户端处理，paged=false，读取教义不动=细节④⑤）；真分页查询失败**抛错上抛**（ErrorBox 诚实展示，不静默空列表假装「没帖子」）
- `ForumFeedLoader`（NotificationsLoader 先例的 client 取数器）：RSC initial 只供首屏（INITIAL_KEY=`全部|lastReply|` 命中 seeded ref 零重复请求）；chip 切换/续页客户端重查；**keyword 300ms 防抖**（SearchInput 无内建防抖，服务端过滤路径必须收敛请求频率）；续页按 id 去重追加（细节③）；localPosts 非精选帖过滤后前置合并（细节①——回落路径合并后整段重排、真分页路径仅去重不重排保服务端排序）；HomeTabs 论坛面板取数整体下沉（三面板挂载结构/chip UI 不动）；**「精华」筛选 chip**（用户过页面拍板新增：与排序正交的独立 toggle、aria-pressed；服务端路径 filter 追加 `essence=true`，回落路径客户端过滤，本机帖未加精同样不进精华区）
- page.tsx 首屏 `forumFirstScreen()`：try getPostsPaged page1 / catch 降级 getPosts 全量（首页永不崩）
- PostItem → 贴吧紧凑行（grep 实证消费点=论坛面板+官方主页两处，广场走 NoteCard 零回归）：标题行=[顶]（`lm-badge--danger` 新语义变体）[精]（warning）[图文]（info）前缀徽章+单行加粗标题；左下 24px 头像+作者+timeAgo(lastReplyTime)；右侧数字列=回复数/浏览数两行小字（**同规格 11px 灰字** `.lm-postrow__replies/__views`——用户过页面定稿：评论数不再大字，与浏览量规格一致；**列表首显浏览数**）；64px 缩略图；整行单 Link（作者名不单独成链——嵌套 `<a>` 非法 HTML）；新段 `thread-list.css` 插 thread.css 后、feed-desktop.css 前（桌面覆盖段必须最后的既有规则；≥960px hover 段内自带）
- config：postSorts += 热帖（hot）；featureFlags **+serverPagedForum=true**（false=一键回旧路径，回退不入代码 diff）/ **−adInsertIndex 死配置删除**；admin.ts + `setPostFlag(rowId, flag, value)`（400/404 一并当拒绝，红线10 教义）；PatrolPanel 帖子行 + [顶][精] 现值徽章 + 置顶/取消置顶·加精/取消加精开关（乐观更新+失败回滚+toast，UsersPanel 标记开关同款交互）；types/schemas + pinned/essence（**serializePost 白名单不含**=savePost 编辑回写结构性免疫陈旧覆盖，repliesCount 同款教义）

### ✅ 验证（tsc 0 错 → build 绿 → REST 21/21 → 本地 CDP 双阶段矩阵 22/22 ALL_PASS）
- Phase A（demo 会话回落路径——本地 demoLocal 教义恒 paged=false）：紧凑行 35 条全量无续页脚部 · 首行 n01 [顶][精]+浏览小字 · 次行 n02 仅 [顶] · 热帖 chip → n25（repliesCount=25 最大）居首 · 搜索防抖 1 行命中 · 清空恢复全量
- Phase B（b11admin **会话播种** → 客户端真分页实证）：最新发布 chip = 20 行+「加载更多（已显示 20 / 35 条）」→ 续页 35 行+「已全部加载（共 35 条）」→ 关键词服务端过滤 1 行 → 最新回复 [顶] n01 居前 → /admin 内容巡查 n15 置顶/加精开关徽章翻转 + **DB 回读 pinned/essence=true 硬证**（防乐观更新假阳性，链路=UI→setPostFlag→updateRule ADMIN 分支→moderation 对 admin 放行）→ 全程 console 零意外错误
- 验证层两新坑当天记 LESSONS：§2.12（Radix Tabs Trigger 在 onMouseDown 激活，裸 .click() 不切面板——/admin「巡查列表 0 行」假失败的根因，一度误判 PB 宕机）、§2.13（CDP 换身份走 localStorage 会话播种替代登录表单时序博弈）
- 插曲：pb serve 后台壳到时限被 TaskStop，**pocketbase.exe 子进程存活**继续服务（红线7「TaskStop 后 netstat 复查」场景复现）；收尾验身份杀掉 PID，三端口（3000/8090/9334）netstat 全空
- 收尾：造数全清（probe_b11 帖 25 + b11admin 用户，终检零残留）· %TEMP% 三临时脚本 + CDP profile 删除 · 不主动 commit（等授权）
- **用户过页面复核收口（2026-10-21）**：审查期两处修正——①评论数从大字改为与浏览量**同规格 11px 小字**；②新增**精华筛选 chip**（AskUserQuestion 拍板「加筛选 chip」）；修正后 tsc 复跑 0 错，build 因 :3000 被用户 next dev 占用按红线 §1.1 跳过（批次7 同款先例，生产 docker build 兜底）；用户确认「可以了，推吧」后 commit
- 审查期环境坑（LESSONS §1.4 加固）：本地 pb 随会话压缩**反复静默死亡**（前端回落 mock 造成「退出登录没作用」假象）——Claude 后台任务与 `Start-Process` 脱管均实测扛不过 compact，最终 **WMI/CIM 挂系统进程树**常驻（父=WmiPrvSE.exe）根治；新记「CIM 假成功坑」（端口被占时 ReturnValue 照样 0，须 taskkill 旧实例+端口空闲复核+health 实证三步）
- **生产发版 2026-10-21（4e25687）**：§11.2 纪律执行（先行手动备份 pre_batch11_deploy.zip 11.7MB + 凌晨低峰窗口）；`npm run deploy` 全绿——deps 层 CACHED、web 编译 77s（顺带补上本地因红线1 跳过的构建闸门）、双镜像 Built、迁移日志直出「[migrate posts_pinned_essence] pinned/essence 就绪 + idx_posts_pinned + updateRule 放宽」、serve 零 ERR/JSVM、setup ✓14 集合 ✓设置注入 · 运营管理员「· 跳过」、web Ready in 317ms、pocketbase healthy
- **生产闸门 46/46 ALL_PASS**：§7.3 四项（health 200 · 外部超管登录 200=§八.25 · SMTP 闭环=中文名注册 200/request-verification 204/未验证登录 403 · headless Edge 三页抽查）+ 迁移证据三件套（pinned/essence bool · updateRule 含 ADMIN 分支 · idx_posts_pinned）+ 批次11 守卫五连（普通 create 五字段全压制 / 作者 PATCH 改值续行回滚·正文照常生效 / admin 旧 token 实时置顶+加精生效 / admin create 带 pinned 放行 / 匿名 PATCH 404）+ **提权六连全过**（①自提 official 回滚 ②注册压特权三字段 ③guest 拉词表 200-空 ④删他人帖 404 ⑤admin 指认/撤权即时降级 ⑥敏感词改值才查三步+handle 普通与 admin 双回滚+注册违规名 400 归因「资料包含违规词」）+ 读路径八项（三序 200 · 置顶块结构断言 · 真分页形状 totalItems/totalPages · title~ 服务端关键词 · essence=true 服务端精华 filter · board+isAd 组合）+ CDP 三页 10/10（首页体检 window.next/localStorage 空/紧凑行 5 条/回复浏览数 11px 同规格/精华 chip aria-pressed · 登录页零演示痕迹 · 详情页 .lm-thread 批次9 零回归 · console 0 意外错误 · 唯一 404=favicon 既有 backlog）
- **生产服务端真分页路径硬证**：点精华 chip 后客户端请求 URL 含 `essence=true`（回落路径是客户端过滤、URL 不带此参数——含之即证明 serverPagedForum 远程分支生效）；单页（5 帖 totalPages=1）无续页脚部为设计内
- 探针零残留（posts legacyId~probe_b11p / users handle~p11p+email~b11p 双查全 0 · 超管 token/凭据临时件删除）；LESSONS §八.35 探针四坑当天记录（id 必填 min15 级联假阴性 / 不存在邮箱也回 204 致空证 / v0.40 select values 平铺 / CDP Log 404 白名单需 entry.url）

## 未发布（2026-10-20）—— 批次10 个人资料编辑（骨架）：/me/edit 表单 + 头像双轨 + overlayAuthors 全站资料实时联动

> 缘起：贴吧对标方案（批次9–12）第二批。此前资料编辑整层前端缺失（「编辑资料」按钮 /u/[handle]→/me 死循环无表单）、PB 内置 avatar file 字段完全闲置（全员共用 🦅 兜底头像、bio 无写入 UI、无性别/地区）、authorName/authorAvatar 是发布时快照改名不联动（贴吧是实时联动）。

### 🗄 后端：迁移 ×1 + guard 三职责（users Request 钩子唯一注册者）
- 迁移 1792787200：users + `gender`（select 保密/男/女——PB SelectField 无默认值机制，空串由前端 mapUserRow 归一化为保密）+ `region`（text，fieldNames 判重幂等）；avatar **原位收紧**（getByName→属性赋值防字段 id 抖动，1792315527 先例）：maxSize 显式 5MB、mimeTypes 剔 svg 补 avif（公开直链 SVG = 存储型 XSS 向量，与 config.uploadConfig 五类型两处同步）、thumbs 96x96/192x192（GIF 缩略取首帧静态化，v1 取舍）；down 还原内置默认
- `guard.pb.js` 重写为三职责：① 批次7 特权五字段「改值续行」静默回滚不变；② **handle 纳入 update 回滚集**（D4 强制不可改：除超管外**含管理员**一律回滚——管理员职能是运营 flag 非身份重建，/u/[handle] 与 @提及全依赖其永久稳定；注册首写走 create 不受影响）；③ **name/bio 敏感词**（**改值才查**防存量违规词阻塞管理员改 flag、双 toLowerCase 子串=moderation 同款语义、超管/isAdmin 豁免、命中 throw BadRequestError 拒绝分支不 next——§八.20 唯一例外条款同款）；头注释「本文件无拒绝分支」同步改写
- REST 探针 18/18 绿：迁移证据三件套 · 提权五连①-⑤ · **第六探针**（注册违规名 400「刷单」/ update 违规 name·bio 400 / 干净四件 200 / R4 改值才查三步实证 / handle 普通用户+admin 双回滚 / admin official 放行）· 头像 png 200+thumb 直链 200 / svg 400 / 6MB 400 · gender 非法值 400 · authRefresh 200

### 🖥 前端：API 层三件 + /me/edit 新页 + 入口修复 ×3（§四 11 站全程）
- core.ts：`uploadPhoto` fieldKey 参数化（默认 "photo" 零破坏）· `deriveAvatarUrl`（avatar 文件名 → files.getURL?thumb=192x192 派生 url 不入库，图片唯一真相源=文件字段）· mapUserRow 补 gender 归一化/region 容错/avatar.url · **`overlayAuthors(rows)`**（authorId 去重 → in-filter 单批查 users（follows.getFollowUsers 先例）→ 覆盖 authorName/authorAvatar/authorHandle 三件快照；查无此人保快照、整查失败静默返回原 rows——R5 降级；每列表 +1 次查询）
- posts.ts 六读路径接 overlay（getPosts/getPlazaFeed/getPostById/getPostsByAuthor/getPostsByIds/getComments，批次9 authorHandle 单查并入统一覆盖）——**改名/换头像后历史帖、详情页、评论区全站实时联动**，快照列降级为离线兜底
- users.ts：`updateMyProfile`（四件 + avatarStyle 剥 url 入库 + **clearAvatar 显式 PATCH {avatar:null}** 防读取端派生让旧图"复活"盖住新预设——savePost clearPhoto 同款语义 + authRefresh 兜底同步 authStore；HTTP 拒绝不 catch，敏感词 400 中文 message 交 UI toast）· `uploadUserAvatar`（multipart 键 "avatar"；与帖子 photo 静默语义**不同**——用户刚点击的操作失败必须可感知，抛错）
- §四 11 站：types（UserGender + gender/region 可选）→ config（genderOptions）→ formSchemas（profileFormSchema：name 1–30/bio ≤100/gender enum/region ≤30/头像双轨字段，无 z.preprocess）→ mock（u1–u5 梯度值）→ api 序列化/直读容错 → 迁移 → UI → CHANGELOG
- 新页 `/me/edit`（client）：react-hook-form + zodResolver，四态门控（LoginPrompt/骨架/可重试/表单）；头像双轨 = 真图上传（uploadConfig 5MB/mime 前端先拦 + dataURL 即时预览 + File 留存提交）或 CoverPicker 预设 8 枚（预填按渐变起色匹配既有 avatarStyle）；LEMO号只读行（handle 刻意不进表单，guard 守底 API 直改）；提交链 updateMyProfile → uploadUserAvatar → toast → refresh() → /me；保存按钮显式 `id="pf-save"`（LESSONS §2.8 二踩教训）
- 入口修复 ×3：FollowButton「编辑资料」href /me → **/me/edit**（死循环终结）· me 页头像点击 → /me/edit + 资料行显式「编辑资料」按钮 · /me「账号与隐私设置」→ /me/edit；me 与 /u/[handle] 资料头 + 「男 · 北京」性别地区行（保密/缺省不渲染）；TopNav 头像 Cover 化（真图 url 优先、渐变+emoji 兜底，与全站渲染同源）

### ✅ 验证（tsc 0 错 → build 21 路由绿 → CDP 双会话矩阵 28/28 ALL_PASS）
- 双 headless Edge 独立 profile（甲=探针A / 乙=探针B）：甲登录 → /me 三入口+TopNav → /me/edit 预填（DB 现值/三 chip 男选中/远程真图 url 预览/handle「永久句柄不可修改」说明）→ 改四件保存跳 /me（新昵称+「男 · 北京」+TopNav 真图）→ **乙视角 overlay 实证：详情页（/posts/<legacyId>）作者名=改后新名而 DB 快照仍「探针甲」、作者头像 /api/files 真图；/u/[handle] 新名+性别地区+真图** → DataTransfer 注入真实 PNG 字节（LESSONS §2.10）上传：dataURL 预览 → multipart 写穿 → TopNav 换新文件名 → 敏感词昵称「刷单大王」400 toast「违规词」停留原页 → svg / 6MB 前端双拦截 toast → 干净值还原
- 已知不可达：登出态 LoginPrompt 本地测不了（isLocalBackend 自动演示登录，红线9 语义；分支与 /me 页同款已被批次8 覆盖），标 SKIP
- 验证脚本层两坑当天记 LESSONS：§2.8 批次10 变体（TopNav 搜索 submit 误抓）、§2.10（setFileInputFiles 不触发 React onChange + PB 内容嗅探拒全零字节）、§2.11（详情页 URL=legacyId 非行 id）
- **延后 backlog**：改密码 UI（计划可选扩展⑥）——PB mailer 模板/Site URL 落点需与批次D 域名切换联动（APP_URL 会变），现验证邮件本就走 dashboard confirm 页，不阻塞
- **生产发版 2026-10-20（1b1c4a6）**：§11.2 纪律执行（先行手动备份 pre_batch10_deploy.zip 11.6MB + 低峰窗口）；`npm run deploy` 全绿——本次未复现 §八.33 全机饥饿（deps 层 CACHED 仅重建应用层，web build 段 ~3 分钟）：双镜像 Built、迁移日志**直接打出**「[migrate users_profile] gender/region 就绪 + avatar 选项收紧（svg 剔除 / avif 补入 / thumbs 96+192）」、serve 零 ERR/JSVM、setup ✓14 集合 ✓设置注入 · 运营管理员「· 跳过」、web Ready in 316ms、pocketbase healthy；**生产闸门 30/30 ALL_PASS**：§7.3 四项（health 200 · 外部超管登录 200=§八.25 · SMTP 闭环四步=中文名注册 200/request-verification 204/未验证登录 403/超管删 204 · headless Edge 三页抽查=首页 window.next+localStorage 空「demo 未自动登录」+console 0 error、登录页无演示按钮/明文凭据、/me/edit 登出态 🔒LoginPrompt 且不渲染 #pf-save；唯一资源 404=favicon 既有 backlog 非本批回归）+ **提权六连生产全过**（①自提 official 回滚 ②注册压特权三字段 ③guest 拉词表 200-空 ④删他人帖 404 ⑤admin 指认/撤权即时降级 ⑥敏感词改值才查三步+handle 普通与 admin 双回滚+注册违规名 400）+ 迁移证据三件套（gender select 保密/男/女 · region text · avatar maxSize=5242880/无 svg/含 avif/thumbs 96+192）+ **overlay 生产实证**（探针甲改名后 DB 快照仍「探针甲原」而详情页 RSC HTML 含「探针甲改名」、/u/[handle] 同步）；探针零残留（词/帖/甲/乙/注册压制号/⑥e 兜底 204×6 + 终检 users/posts/words 全 0）；LESSONS §八.34 两坑当天记录

## 未发布（2026-10-20）—— 批次9 帖子详情页贴吧化：楼层/楼中楼/@提及/只看楼主/吸底回复栏/回帖顶帖

> 缘起：贴吧对标方案（批次9–12）首批落地。旧评论区纯扁平（无楼层号/楼中楼/@提及/只看楼主）、作者名不可点、`lastReplyTime` 无钩子维护（「最新回复」排序名存实亡）、详情页评论数只算内嵌 mock 数组（bug）。本批结构向贴吧看齐、视觉沿用 LEMO tokens。

### 🗄 后端：迁移 ×2 + notifier 改造（After 系独占权不变）
- 迁移 1792700800：comments + `parentId`（存父楼层 legacyId，含索引）/`replyToHandle`/`authorHandle`，存量行按 authorId 回填 authorHandle（查无静默跳过）；1792700801：posts + `repliesCount`（int 含楼中楼全行，含索引，批次11 热帖排序预铺）+ 单遍聚合回填 + 空 lastReplyTime 回落最新评论 time
- `notifier.pb.js` 重排：**顶帖先行独立于通知成败**（lastReplyTime=now + repliesCount+1，app.save 不触发 Request 系钩子——探针实证与批次11 moderation 零互踩）；主通知分流（parentId 非空→被回复者，replyToHandle 查无回落父楼层作者；空→帖作者；自回复不通知）；**@提及**（`/@([a-z0-9_]{3,20})/gi` 去重取前5、邮箱排除、自提及/已通知跳过、legacyId 拼 `_m<handle>`）；**删除级联**（遍历 parentId=本行 legacyId 子行逐个 app.delete 重入各自撤回减数 + repliesCount−1 封底0 + lastReplyTime 不回退 + 前缀 `srv_<行id>` 撤回通知）；四 handler 全 finally e.next() 铁律不动
- R1 风险探针先行：AfterDelete 内 app.delete 重入同 handler 同步派发 ✓、app.save 只触发 After 系不触发 Request 系 ✓、findAllRecords 不吃 filter 串（全表遍历+JS 谓词）✓、delete 广播带全量 record ✓

### 🖥 前端：契约层四层 + UI 三件 + thread.css 新段
- types/schemas/api：PostComment +parentId/replyToHandle/authorHandle/**rowId 影子字段**（PB 行 id 不入库，realtime delete 精确移除键）；Post +repliesCount/authorHandle；getComments 平铺+rowId 富化、addComment 入参扩、subscribeComments 第三参 onDelete(rowId)、getPostById 单查 users 富化 authorHandle；**repliesCount 结构性免疫编辑覆盖**（serializePost 显式白名单不含，省 savePost 剥离）
- `ThreadSection`（取代 CommentSection）：楼层=time 升序顶层评论、楼层号 N=index+2（楼主隐含1楼，只看楼主不改号）；楼中楼一层扁平 >3 折叠「查看全部 N 条回复」；「回复 @handle：」前缀与楼层作者相同省略；楼主徽章 lm-badge--op；作者名有 handle 则链 /u/[handle]；realtime create 去重 append + delete 按 rowId 移除整层含子行
- `QuickReplyBar` 吸底快速回复栏：收起态伪输入「回复楼主…」/「回复 @x…」，展开 textarea（500 字、Enter 发送、错误红字不清文本、登出登录引导）；config `fullscreenRoutePrefixes += "/posts/"`（详情页隐藏 BottomNav）；`thread.css` 插 admin.css 后 feed-desktop.css 前（≥960px 限宽 720 居中 + 移动 safe-area）
- 详情页互动条 commentCount 吃 `post.repliesCount ?? 内嵌长度`（修复只算 mock 的 bug）

### ✅ 验证（本地 CDP 双会话矩阵 40/40 ALL_PASS + 离线段 4/4）
- tsc 0 错 → build 21 路由绿 → 干净 profile 双 Edge 会话（A=demo 楼主 / B=随机探针用户，C 走 REST）：UI 登录身份精确断言（防 demo 自动登录顶替误判）→ B 发评=2楼 + A realtime 无刷新收到 → 顶帖 REST 断言（repliesCount=1、lastReplyTime 更新）→ A 回复 B 楼层=楼中楼前缀省略 + B 收「回复了你的评论」→ B 回复子回复前缀「回复 @suzaku：」显示 → C 评论 @B → B 收提及 → 只看楼主仅楼主楼层且不改号 → 作者名点击跳 /u/suzaku → B 删 2楼（带 2 子回复，confirm 自动 accept）→ A realtime 整层消失 + repliesCount 级联减2 + lastReplyTime 不回退 + 通知精确撤回（B2F 系撤、C 提及保留）→ 视口 390 全宽/1280 限宽720 居中/桌面无 BottomNav → 停 serve 离线回落 p1 mock 评论照常渲染楼层（楼层号从2起、无 handle 不链）
- 钩子改动重启 serve 铁律执行；探针六轮数据收尾全清（posts6/users12/comments7，终检零残留）
- 已知限制（不回归、批次11 统一处理）：会话内发评后互动条计数保持 RSC 加载值（标题「全部回复(n)」为实时源），刷新即一致——与点赞计数同属 RSC+客户端两层既有语义
- **生产发版 2026-10-20（9cde94c）**：§11.2 纪律执行（低峰窗口 + 先行手动备份 pb_backup_acme_20261020104847.zip 11.5MB）；nohup 脱管构建后 1.7GB 轻量机**全机用户态饥饿 ~50 分钟**（ping 存活 / SSH banner→connect 超时演进 / HTTP 全 000——Docker 内 next build 吃满内存所致，LESSONS §八.33），构建完成自动恢复、未重启（uptime 连续实证）：双镜像 Built、pocketbase healthy、迁移日志「authorHandle 回填 3/3」+「回填 2/5 帖（评论行 3）」、setup ✓14 集合 ✓设置注入、serve 日志零 ERR/JSVM、web Ready in 291ms
- **§7.3 四项 + §8.5 提权五连生产全绿**：health 200 · 外部超管登录 200（§八.25）· SMTP 闭环（文件级注册中文名测试号 → **五连②注册压特权字段** isAdmin/official/verified 全 false → request-verification 204 → 未验证登录 403 预期 → 超管 verified 兜底 + 双探针号登录取 token）· 五连①自提 official 200 回读 false · ③guest 拉词表 200-空 · ④普通 token 删他人帖 404 · ⑤admin 标记旧 token 即时生效、撤权后立刻降级（PATCH 404、目标 isAdmin 回读仍 true）
- **迁移证据三件套（§八.29）**：comments 行输出见 parentId/replyToHandle/authorHandle + idx_comments_parentId、authorHandle 回填 3/3；posts 见 repliesCount + idx_posts_repliesCount、lastReplyTime 5/5 无空值（孤儿评论 postId 无对应帖正确跳过回填）
- **批次9 楼层化生产探针 13/13**：顶帖 lastReplyTime 回帖即上浮（12:00→12:17）· repliesCount 0→1→4 与楼层数一致 · 楼中楼通知分流父评论作者（legacyId=srv_<子行id>）· @提及去重（帖作者已被主通知则不建 `_m` 重复行）· 自帖自提及无主通知、提及独立生效（仅 `_mp9probeb` 一行）· 删楼层级联带走子回复（双 404）· repliesCount 4→2 · lastReplyTime 不回退 · 交叉前缀撤回（F1 系通知全灭、F2/F3 系完好；清理删 F2/F3 时各自通知又被自动撤回——钩子二次实证）
- **CDP 三页抽查（闸门④，干净 profile 先体检）**：首页/登录页 window.next ✓、localStorage 空、无演示按钮、无 demo 凭据；详情页 .lm-thread 楼层 + 楼层号 + 「只看楼主」chip + 吸底回复栏 position:fixed、登出态登录引导正确（「回复楼主…」为登录后占位——首轮断言选错对象误报，补正 3/3 通过）；console 0 意外错误，唯一 404 = **favicon 仓库从未存在**（与本批无关，backlog 收录）
- 探针数据零残留（comments 回 3 / posts 回 5 / 探针用户·通知全清，超管 token 临时文件删除）；backlog +1：站点 favicon 缺失（/favicon.ico 404，纯外观不阻塞）

## 未发布（2026-10-20）—— 全站 mock 垫底清理：生产环境只显示真实数据

> 缘起：运营者在 /admin 内容巡查删除示例帖后，生产首页仍显示示例内容（「星空侦察机甲」等）——根因不是缓存，而是 API 层「读 = 远程行 + mock 内容合并垫底」旧教义：DB 种子行 legacyId=mock id 平时压住代码副本，删行即重新露出（LESSONS §八.30）。用户拍板「全站清理」：远程模式一律只出真实数据；mock 收敛为**离线回落（后端不可达）+ 本地演示**两种场景，本地演示体验不变。

### 🧹 core.demoLocal() 统一门控（唯一新增原语，包内导出）
- `demoLocal() = isLocalBackend() && (isServer() || isDemoSession())`：生产恒 false（浏览器端/RSC 的 pbUrl 均非 localhost，生产 demo 壳账号登录也挡住）；本地演示恒 true（isServer 旁路解决 RSC 读不到会话）
- 用法 `pad = !remote || demoLocal()`；生产远程分支查询失败 → 空真实数据（`[]`/`undefined`，页面既有 notFound 自然 404），不再回落 mock

### 🔧 五域 17 处改动（全在 src/lib/api/；grep 实证组件/页面零直连 mock，UI 零改动）
- posts ×7（getPosts/getPlazaFeed/getPostsByAuthor/getPostsByIds 垫底门控 · getPostById 兜底门控 · getPublicLikes mock 用户分支+catch · getComments catch）· orgs ×2 · notifications ×1 · users ×2（getCurrentUser 生产登出改 throw「未登录」——useAuth/publish 均 catch→null；getUserByHandle 生产 miss → undefined，/u/suzaku 生产 404）· cabinet ×5（展柜内容无 DB 种子，本地演示靠门控撑窗口；localStorage 本机副本/删除墓碑全保留）
- 不动：build.ts 型号资料（产品功能内容，Phase 2 迁 CMS）· mock/ 目录与导出面（离线+本地演示仍全量消费）· core.mapUserRow stats 借用（仅 follows 列表数字垫底，记遗留随 Phase 2 解决）
- index.ts 总纲教义改写（「读 = 远程行 + localStorage 副本」，mock 垫底限离线/本地演示）+ 五域头注释同步

### ✅ 验证
- `tsc --noEmit` 0 错误；`npm run build` 21 路由全绿
- CDP 11/11（干净 profile 先体检）：V1 本地演示体验不变（demo 自动登录，首页示例内容/通知 mock 垫底/展柜 om 种子/u/suzaku 档案页全在）· V3 登出态通知页 mock 垫底消失（空态）、首页 RSC 正常 · console 0 意外错误
- V2 离线回落不回归：停 PB 后首页四个 mock 标记全命中、/u/suzaku 200；PB 恢复自动重连（health=false 不缓存）
- **生产发版 2026-10-20（725bdc9）**：`npm run deploy` 全绿（git pull → web 镜像重建 21 路由 172s → ✓ Ready、serve 日志无 ERR）；P2 首页 HTML 探针 **12 个 mock/种子标记字零命中**、仅剩用户 2 条真帖（DOM 卡片链接 + 属性内标题完整渲染；innerText 不含属性文本，断言须查 DOM）；P3 `/official/<mock slug>` → 404（**门控实证：删 DB 行后 remote miss 不回落 mock**）· 真帖详情按 legacyId 路由 200；P6 headless Edge 登出态：通知页诚实空态「暂时没有新消息」、展柜登录引导、console 0 意外错误
- **生产 DB 种子行一次性清理（30 行，超管 API 删除）**：orgs×5 + ad_slots×1 + comments×16（legacyId=c1-c3 种子）+ notifications×8（n1-n8）；真实数据零误删（posts×2、真评论×2、运营管理员展柜行 owned_models/virtual_collectibles 各 1 全保留）；种子迁移已应用不重跑、setup.mjs 不建内容行 → **删后不复活**（修复前删了也白删）。匿名 list 规则隔离下探针只见己方数据，种子盘点必须持超管 token
- 遗留 backlog（不阻塞）：生产 demo 壳账号（demo@lemo.local，handle=suzaku）由 setup.mjs 每次启动幂等维护 → `/u/suzaku` 仍 200（真实空档案页，非 mock 回落；删行重启即复活），根除需 setup 生产跳过——待用户决策；P5 操作员冒烟（/admin 五页签）本次未动 admin 域、待操作员顺手复核

## 未发布（2026-10-19）—— 批次7 中文可视化运营后台 /admin：概览 · 举报处置 · 敏感词 · 用户管理（封禁/指认） · 内容巡查 · 站点公告

> 缘起：PB 自带 `/_/` 后台纯英文、编译进二进制无汉化机制，运营者用着不顺手 → 站内自建 **/admin 中文运营后台**（六页签），管理员 = 站内账号打 `isAdmin` 标记（超管凭据绝不进浏览器）；低频深度设置（SMTP 测试/备份/超管改密/删号）仍留 `/_/`。用户开工追加三能力全部落地：**封禁任何用户**（选时长，到期自动解封）、**删除任何帖子**（内容巡查）、**发公告**（首页顶部横幅）+ **指认其他管理员**。架构 = PB 规则放宽（`@request.auth.isAdmin = true`）+ 客户端直连 SDK + **guard 钩子堵提权洞**，不建服务端代理（仓内零 route handler 先例，避免新架构层）。

### 🗄 后端：迁移 ×4 + guard 钩子（第 5 个 pb_hooks 文件）
- 迁移 1792614400/01/02/03：users 加 `isAdmin`/`isBanned`/`bannedUntil` 三字段 · 8 条规则放宽（reports list/view/update、sensitive_words 全部、users update+**manageRule**、posts/comments delete 各加 ADMIN 分支，down 全部还原原文）· **authRule 扩展** `verified = true && (isBanned != true || bannedUntil < @now)`（到期自动解封，无需 cron；永久=2099 哨兵）· 新集合 **announcements**（title/body/pinned；公开读 + 仅管理员写；第 15 个集合，setup 校验清单保持 14 = 发版日志闸门文案不动）
- `guard.pb.js`：users 特权三字段保护——创建守卫压注册自带 isAdmin/official/verified；更新守卫 isAdmin 仅超管、official/verified 超管或 admin，普通用户**静默回滚**（`record.original()` 取 DB 原值 set 回，照常 `e.next()`，其余字段生效不炸请求）；撤权即时生效（`e.auth` 每请求实时读 DB）
- setup.mjs 步骤6：`ADMIN_USER_EMAIL` env → 超管 token 幂等标记 isAdmin（三态日志，失败不阻断）；compose 透传（**只放 email 不放操作员凭据**）+ `.env.production.example` 模板段

### 🔬 隔离探针定型（REST 矩阵全绿 → 规则放宽方案成立，无需 routerAdd 回退）
- 核心实证：跨字段规则 `@request.auth.isAdmin` 运行时正确求值（零泄露）；manageRule 是 verified 直改的必要条件；guard 回滚/注册压字段/自我解封拦截全生效；封禁 authRule 四态（封禁拒登/过期放行/解封 OK/未封禁不误伤）；**P18 撤权即时生效**（旧 token 立刻降级）
- **PB 拒绝语义定型**（LESSONS §八.2 改写）：list 规则不满足 = **200 items=[]**（非 403）、create 越权 = 400、记录级越权 = 404 → checkAdmin 改为**自读本人 users 行 isAdmin**（服务端权威），admin 写操作把 400/404 一并当拒绝处理

### 🖥 前端：契约层 + 六面板 UI + 首页公告横幅
- `src/lib/api/admin.ts`（第 10 域，**远程 only 抛真错误**——管理后台要看到真错误，与 C 端容错语义刻意相反）：checkAdmin/统计4路/趋势14路 count-only、举报处置（deleteReportTarget 返回 "missing" 自愈语义）、敏感词增删（isUniqueConflict 幂等）、用户搜索/特权开关/封禁、巡查真分页、公告 CRUD；连带 types/schemas/core/config/index 按 §四 checklist 走完
- `/admin` 六页签（AdminLoader 门控四态 + **visited 挂载门**防进页六路并发）：**概览**（统计卡×4 警示态不只靠颜色 + 近14天 CSS 柱形图 progressbar 语义）· **举报处理**（状态筛选默认 pending；处置/驳回/删除内容并处置全部二次确认）· **敏感词**（受控轻量表单，取舍注明不上 RHF）· **用户管理**（防抖搜索 + 三特权开关乐观更新失败回滚 + 封禁 Sheet 选时长/立即解封，isAdmin 指认带自我撤销专属警示）· **内容巡查**（帖子/评论独立分页惰性加载）· **公告**（发布/置顶/删除，maxLength UI 层约定 60/500）
- 首页 `AnnouncementBanner`：RSC 匿名读最新 pinned 公告 → 顶部横幅（**mount 后才显示**=无水合不匹配+已关闭用户零闪屏；关闭记忆按公告 id 存 localStorage，新公告重新展示）；`/me` 更多设置组按 isAdmin 快照插「运营后台」入口（被标记后需重登才显示入口，/admin 直访以实时探针为准——设计内）
- 样式 `admin.css`（lm-admin- BEM，插在 feed-desktop 前的顺序红线内）；`fullscreenRoutePrefixes += "/admin"`

### ✅ 验证闸门
- `tsc --noEmit` 0 错误；`npm run build` ✅（首跑因用户 next dev 占 :3000 按红线 §1.1 跳过——计划预授权分支；2026-10-20 用户授权停 dev 后补跑通过：编译 10.4s + 类型检查过 + 18 路由全产出，/admin=12.7 kB 静态壳（门控在客户端 AdminLoader）、首页 ƒ 动态=RSC 读最新置顶公告）
- **生产发版 2026-10-20（d1c0a41）**：push + `npm run deploy` 全绿（双镜像 Built、容器 healthy、serve 日志无 ERR/无 guard JSVM 报错、setup 步骤6「· 跳过」=ADMIN_USER_EMAIL 待配）；外部闸门 §8.25+§8.5 全过：外部超管登录 200、提权自检①guard 回滚 official ②注册压特权字段全 false ③guest 拉词表 200-空 ④普通 token 删他人帖 404、迁移效果间接直读三件套（LESSONS §八.29：_migrations 不开放 REST）、一次性探针账号清理 204/404 零残留；五连⑤与操作员指认同日收口：操作员邮箱写入服务器 `.env` ADMIN_USER_EMAIL（邮箱不进仓库）+ recreate pocketbase → setup 日志「✓ 运营管理员已标记」+ 超管回读 isAdmin=true；操作员重登进 /admin，界面指认一次性靶子账号 → 靶子登录持 admin token 全量读生效（sensitive_words 27 条、用户搜索命中、reports 200）→ 界面撤权 → **旧 token 即时降级**（词表 27→0、self 回读 isAdmin=false——e.auth 每请求实时读库生产实证）→ 靶子 DELETE 204 + 回读 404 + token 临时文件删，零残留。**DEPLOY §8.5 提权自检五连生产环境全绿，批次7 上线闸门全部收口**
- **CDP 76/77**（干净 profile 先体检；fixture 造数→UI 全流程→REST 双验→数据清理归零）：demo 非管理员面板/无入口 · 登出 LoginPrompt · admin1 真实 UI 登录 · visited 门网络断言（首访不拉词表/公告，回切零重拉）· 举报处置+删除内容并处置（帖删+状态 REST 双验）· 敏感词增/重复/删 · 特权开关+指认管理员+封禁1天+解封（每步 REST 回读）· 巡查删帖+评论惰性加载 · 公告发布→首页横幅→关闭记忆→刷新不复现→取消置顶→删除 · 桌面/移动布局 · console 0 error。唯一失败项定性为**测试预期错误**（桌面首页底部导航本就隐藏，移动宽度复核可见，产品行为正确——LESSONS §2.8）
- 踩坑当天入 LESSONS：§二.8（button[type=submit] 不唯一）· §二.9（CDP 端口旧实例占 IPv4、新实例静默绑 IPv6）· §五.10（Node Windows 退出 libuv 断言噪音）· §八.26–28（跨字段规则/manageRule · guard 改值续行范式 · 自建封禁机制）
- 测试数据零残留（fixture 用户/帖/举报/词/公告全清，demo official 还原 true）；本地保留测试管理员 **admin1@lemo.local**（密码 admin12345678，仅本地库，供手动体验 /admin；生产不受影响）

### 📄 文档
- DEPLOY.md §8 重构：日常运营四板块迁至 /admin 中文界面（/_/ 仅留 SMTP 测试/备份/超管改密/删号/手动 verified 兜底）+ 新 §8.5 管理员配置与发版后闸门（含提权自检五连）；OPERATIONS.md 同步（ADMIN_USER_EMAIL 资产行/guard 失效症状/撤权即时生效）；CLAUDE.md 红线5 更新（钩子 5 文件、15 集合、guard 探针红线）；README 功能清单 += /admin

## 未发布（2026-10-19）—— 批次6 上线加固包：邮箱验证 · 敏感词拦截 · 举报闭环 · 生产部署编排

> 面向**国内圈内封闭内测**（阶段1 IP:端口直连 → 阶段2 域名+备案）。五项用户裁决全部落地：注册门槛=邮箱验证（SMTP）、敏感词命中=直接拒绝发布、举报=帖子+评论双入口、处置后台=PB 自带 `/_/`（零站内开发）、服务器=先做代码稍后买。

### 🔐 批次6①：邮箱验证注册流 + official 徽章解耦
- 迁移 1792528007/1792528008：`users.authRule="verified = true"`（未验证登录 → **403 可区分形状**，非密码错 400）+ verificationTemplate 中文化（JSVM 无 EmailTemplate 构造器 → 普通对象赋值，`{APP_URL}/verify?token={TOKEN}` 宏探针实证持久化）+ users 新增 `official` 布尔字段
- **解耦**：PB verified 回归邮箱验证本义（门槛开启后人人将有），「已认证」徽章改只读 official（超管人工核验授予）——徽章两处消费点（`u/[handle]`、CabinetHeader）+ mock u1 + mapUserRow 同步
- 前端流：注册不再自动登录 → 新增验证引导视图 SentView（邮件发送成功/失败双分支）+ 新页 `/verify`（confirmVerification 三态）+ 登录页 403 → 精确「尚未完成验证」文案 + 恒显「重发验证邮件」入口（resendVerification 软失败不炸）
- **isLocalBackend() 生产门控**：demo 自动登录（ensureSession）/登录页演示按钮/页脚明文凭据仅对 127.0.0.1/localhost/::1 后端生效——杜绝生产「人人变朱雀流」
- setup.mjs：超管凭据跟随 `SUPERUSER_EMAIL/PASSWORD` env（生产改密不再断引导）；新步骤5 **设置注入**（meta.appURL / SMTP 段缺 HOST 或 PASSWORD 即整段跳过 / backups.cron="17 3 * * *"×7 原生自动备份；**PATCH merge 语义只发部分 body**——GET 回显对 smtp.password 脱敏，回发全量会清空真密码）

### 🛡 批次6②：敏感词服务端硬拦截 + 发布拒绝可见化
- 迁移 1792528006：`sensitive_words` 集合（规则全 null=仅超管/钩子可读写）+ 27 个种子词（`/_/` 后台增删即时生效）
- `moderation.pb.js`：onRecordCreate/UpdateRequest × posts/comments——小写化子串匹配，命中 → throw BadRequestError「内容包含违规词「X」，请修改后重试」；**拒绝分支不调 e.next() 是 Request 链的文档化例外**（响应已写、记录未建、无广播义务）；超管豁免判断置 try 外；词表读取异常 log 放行（可用性优先）
- `publishPost()`（api/posts.ts 新）：远程可达 → await create，**HTTP 状态错误直接上抛**（UI toast 服务端文案、表单内容保留、不落本地副本——拆掉「假成功真丢失」地雷）；仅网络级失败回落本地暂存；离线仍本地优先。发布页按 mode 区分 toast

### 🚩 批次6③：举报闭环（帖子 + 评论）
- 迁移 1792528005：`reports` 集合——UNIQUE(reporterId,targetKind,targetId) 防重；规则带 `@request.auth.id != '' &&` 守卫（**guest 空串洞探针实测修复**：guest 的 @request.auth.id 解析为空串而非拒绝）；update/delete 仅超管（处置=审计流转）
- api/reports.ts（远程 only 不假成功；重复举报幂等返回 false）+ ReportSheet 抽屉（7 类原因 chips + 200 字选填说明 + 失败保留内容）+ PostActions/评论区双入口（本人内容隐藏）+ `/me/reports` 记录页（状态徽章只读：待处理/已处置/未成立）
- **CDP 抓到批次4 起潜伏的真 bug**：PB 撞 UNIQUE 的 API 响应**全文无 "UNIQUE" 字样**（400 "Failed to create record." + `data.<字段>.code="validation_not_unique"`，SDK 0.28 把整个响应体挂 err.response）→ 旧 `String(err).includes("UNIQUE")` 判定永不命中，重复举报会漏英文报错 toast → core.ts 新增 **isUniqueConflict()** 共享判定，reports/follows 两处换上（LESSONS §八.17）

### 🚀 批次6④：生产部署编排（服务器稍后买，产物先齐）
- docker-compose.yml 参数化：`PB_PORT/WEB_PORT` + SMTP 全套 + MAIL_SENDER_* + APP_URL + BACKUP_CRON 透传；web 注入 `LEMO_PB_SERVER_URL`（RSC 走容器内网的**运行时**地址，与浏览器侧 `NEXT_PUBLIC_POCKETBASE_URL` **构建期内联**分离——双地址语义表见 DEPLOY.md §7.4）
- `.env.production.example`（QQ 授权码 SMTP 样例、强超管密码警告、构建期内联警告）+ `scripts/deploy.mjs`（`--init` 首次 clone+.env 模板；日常 = pull + compose up -d --build + **自动 tail 双服务日志与人工判读清单**——LESSONS §八.14「exit 0 ≠ 成功」内建）+ `npm run deploy` / `deploy:init`
- DEPLOY.md 新增：§7 公网内测部署（选型/防火墙/首次三步/日常发版）· §8 `/_/` 运营手册（举报处置流/敏感词维护/手动 verified/official 授予/超管改密+Mail Test）· §9 阶段2 域名+ICP+Caddy 预告（trustedProxy 必配、UGC 个人备案风险）· §10 隐私与数据说明；§4 补原生自动备份与异机备份选配；§6 补验证邮件/403 两行排障

### ✅ 验证闸门
- `tsc --noEmit` 0 错误（×3 轮）；`npm run build` 跳过（用户 dev 占 :3000，红线 §1.1——容器内 next build 已等价通过类型+构建）
- **隔离探针矩阵**（throwaway 库三轮，零污染真库）：14 集合 + 27 词 ✓ · authRule 403 形状 ✓ · 模板持久化 ✓ · moderation create/update 拦截 + 超管豁免 + realtime 链完整 ✓ · reports 全生命周期 + guest 加固 ✓ · settings PATCH merge / GET 脱敏 ✓
- **CDP 43/43**（干净 profile 先体检；应用侧 console 0 error，扩展噪声已滤）：敏感词发布拒绝（toast+表单保留+不落本地）→ 帖子举报提交 → **重复举报幂等文案**（修复后回归）→ 评论举报（防串台断言）→ /me/reports 记录 → 注册引导视图 → 403 精确文案 → 重发入口 → REST 置 verified 后登录成功跳 /me → 徽章解耦（新用户无徽章/suzaku 有）→ /verify 伪 token 失败态
- 测试数据零残留（举报行/测试账号/localStorage 全清）；验证 Edge 按 CommandLine 身份整树杀、%TEMP% 脚本与 profile 已删

### 🌐 生产首部署（2026-10-19 同日，阿里云轻量 2C2G · 阶段1 IP:端口直连）
- 首部署实弹两连修：①backend 镜像内 GitHub release 下载被掐（curl 56/28）→ `ARG PB_MIRROR`（默认 gh-proxy.com，目标机实测 637KB/s 选型）+ 3 次重试（LESSONS §八.22）②ssh 长构建随本地会话中断而死 → nohup 子shell 脱管 + 日志轮询（§八.23）
- 验收闸门全过（DEPLOY.md §7.3 新增清单）：日志判读全绿（`Server started` / ✓14 集合 / ✓设置注入 SMTP+appURL+备份 cron / `Ready in 391ms`）· 外部 health 200 · 首页 78KB/0.77s · **QQ 授权码实测发信 204** · 未验证登录 403 · 中文名注册 200（内联中文 curl 是 GBK argv 坑，§八.24）· 超管「内 200 外 400」孤立异常 → 文件级重置密码收口（§八.25）· CDP 抽查：远程模式（浏览器直连 :8090）+ demo 零自动登录（localStorage 空）+ 登录页零明文凭据 + 应用 console 0 error
- 诊断痕迹零残留：临时超管×2、测试用户×3、双端 /tmp 文件全清；服务器超管仅剩 1 个
- 新增 `docs/OPERATIONS.md` **生产运维注意文档（速查）**：运营者视角汇总——资产与凭据位置（敏感值只活在服务器 .env，仓库零凭据）、超管改密双写红线（.env 是真相源，§八.25）、发版日志判读+必测闸门+双地址语义、备份与 `down -v` 警告、阶段1 暴露面意识、SMTP 排障、症状→排查速查表、阶段2 预告注意事项

---

## 未发布（2026-10-19）—— 前后端联调打磨：「待后端接入」占位清理

> 批次1–5 后端已全部就绪，但前端首版的一批"演示占位"提示仍在——其中「我的帖子/草稿箱」实际已具备数据基础，过时文案误导用户以为后端未接入。本轮占位两个真实化，其余改诚实文案。

### 🧭 「我」页：占位菜单真实化
- **「我的帖子」真实化**：新路由 `/me/posts` —— 按 useAuth 身份以 authorId 查服务端（远程权威、离线回落 mock），瀑布流渲染与 SavedPostList 同款；演示账号名下种子帖 p1/p7 直接可见
- **「草稿箱」真实化**：新路由 `/me/drafts` —— 集中查看/删除本机表单草稿（藏品录入 addItemDraft / 收藏集编辑 setEditorDraft；发布页无草稿机制）。草稿本就是本地优先设计（断网/中断保留、重开表单自动恢复），**与后端无关**；blob 字段防御性读取、坏数据按无草稿处理；删除需确认（§04.2）
- **设置三项文案**：账号与隐私 / 内容安全 / 帮助与反馈的 toast「将在后端接入后开放」→「功能开发中，敬请期待」（未开发的产品页与后端无关，不再甩锅后端）

### 📝 发布页横幅修正
- 「演示版：内容保存在本机浏览器，接入后端后将同步到账号」（已过时）→「发布后立即同步到你的账号；后端暂不可达时先保存在本机浏览器，首页展示不受影响」（准确描述本地优先 + 远程写穿语义）

### ✅ 验证闸门
- `tsc --noEmit` 0 错误；`npm run build` 跳过（用户 dev server 占 :3000，红线 §1.1）
- **CDP 14/14**（干净 profile 先体检）：演示自动登录 → 两菜单项变真实链接 → /me/posts 展示 2 张种子帖（Network 捕获 authorId 过滤查询）→ /me/drafts 空态 → toast/横幅新旧文案双查 → **前端→:8090 共 128 次真实请求、0 失败请求、console 0 error**
- 收尾清理实测踩出进程树坑（`edge.kill()` 不杀整树 → profile 目录被锁 + PowerShell 嵌套引号三连），按身份整树杀后 TEMP CLEAN（LESSONS §八.16）

---

## v0.6.0（2026-10-19）—— 后端批次5：CMS 内容迁入 · 通知聚合撤回 · photo 全接线 · 匿名浏览计数 · Docker 部署形态

> 用户指令「除了②真实模型外，其他的逐一完善」：①orgs/CMS ③通知聚合 ④UNIQUE ⑤photo 接线 ⑥匿名 views ⑦部署，全部落地并双环境验证。

### 🏛 批次5①：orgs/ad_slots 集合 + CMS 内容种子迁入（mock 降级为离线回落）
- 新集合 `orgs`（slug 偏唯一索引；list/view 公开、写入仅超管——CMS 内容客户端零写入）+ `ad_slots`（广场广告位）——迁移 1792528000
- 内容种子迁移 1792528003：mock **12 帖（p1-p10+ad1+ad2）+ 5 官方机构 + 1 广告位 + 16 条评论 + 8 条演示通知**全量迁入服务端（幂等：legacyId 判重，可重跑）；评论 authorId 是 required 列 → 哨兵值 `"seed"`（永不匹配真实 id/匿名空串，天然无人可改删）+ comments 规则收紧纵深防御
- fresh 环境迁移先于演示账号执行 → u1 归属暂存（posts.authorId="u1"、通知 ownerId=""），setup.mjs 第 4 步在账号就绪后 PATCH 收敛到 demo 真实 id（本批 setup.mjs 唯一新职责）
- `api/orgs.ts` 真实化：三路合并（远程权威 > mock 垫底），离线整体回落；`getPlazaFeed` 真实化（featured + 广告位查询内联 posts.ts——域间禁互 import）；`/official/[slug]`、首页官方 tab 从此吃服务端数据

### 🔔 批次5③：通知聚合去重 + 取消互动撤回（兑现批次4 backlog）
- `notifications.actorId` 列 + (ownerId,kind,actorId) 索引（迁移 1792528001）
- **聚合语义**：like/favorite 按 (ownerId,kind,actorId,postId) 四元组、follow 按 (ownerId,kind,actorId) 三元组——命中既有行则刷新 time/actorName/actorAvatar（update 广播），未命中才新建；**评论不聚合**（每条内容独立），以 legacyId=`srv_<评论行id>` 精确映射撤回
- **撤回**：Delete×user_interactions / Delete×follows / Delete×comments → 删除对应通知行（delete 广播）；双守卫——actor 与接收者都必须是真实 users 行（"seed"/已删用户/mock authorId u2-u5 静默跳过，种子帖互动只计数不产通知）
- `notifier.pb.js` 全重写（4 handler，四铁律全守）；`subscribeNotifications` 放行 create/update/delete 三事件 → `NotificationsLoader` 前端合并（create 去重插入 / update 置顶 / delete 移除）——反复赞·取关通知列表始终 1 条且实时增删

### 🔢 批次5④⑥：build_sessions UNIQUE + 匿名浏览计数
- `UNIQUE(ownerId,modelId)`（迁移 1792528004：存量按 updatedAt 最大去重后置换索引）；`upsertSession` 竞态兜底——create 撞 400 → 重查转 update 重试一次（多标签页并发安全）
- 新集合 `post_views`（第 12 个）：UNIQUE(postId,viewerKey,day)；view 路由**去 requireAuth 匿名可达**——viewerKey = 登录用户 id 或 `ip:` + `e.realIP()`，day = UTC 日期，插行冲突即静默去重（同人同日只计一次）；cronAdd 每日 03:17 清理 2 天前旧行
- `recordPostView` 前端登录闸移除；PostViewTracker sessionStorage 每帖一次去重保留（前端节流 + 服务端幂等双保险）

### 📷 批次5⑤：photo 文件字段 UI 全接线（posts + virtual_collectibles）
- `derivePhotoUrl`/`uploadPhoto` 沉底 core.ts（posts/cabinet 两域共用）；serializePost/serializeVirtual **剥 url**（photo 文件字段是图片唯一真相源，读取端从原始行派生回填 covers[0].url / cover.url）
- 发布页：复用展柜 `CoverPicker`（+label 可配置）——📷 选照片（mime/5MB 前端预检）→ dataURL 即时预览 → 提交两步写上传；**编辑态三态**：新图替换 > 「改用预设封面」清空远程 photo（`PATCH {photo:null}`，REST+CDP 双实证）> 保留原图（预填远程 url 预览，序列化剥 url 不误伤）
- 展柜虚拟卡（own 模式）「📷 换封面」：`saveVirtualPhoto` —— mock 种子项先晋升真实行（盖当前 ownerId）再传图（saveOwnedModel 晋升先例同款）；成功 `onVirtualUpdated` 原地刷新卡片
- 读取端全挂派生：getPostById/getPosts/getPostsByAuthor/getPostsByIds/getPlazaFeed/getVirtualCollectibles

### 🐳 批次5⑦：本地生产化部署（Docker 一键全站）
- 根 `Dockerfile` 三段式（deps→build→runner：standalone 产物、非 root nextjs:1001）；`backend/Dockerfile`（PB v0.40.5 linux-amd64 钉版本从官方 release 下载；entrypoint：superuser upsert → serve 自动迁移+钩子 → 健康等待 → setup.mjs 种子 → 常驻）
- `docker-compose.yml`（pb_data 命名卷 + healthcheck + web depends_on healthy）；`next.config.mjs` 加 `output:"standalone"`；`.env.example`；`.gitattributes`（*.sh 强制 LF——本机 autocrlf=true 会毒化容器 sh）；补 `public/`（.gitkeep）
- `npm run docker:up` / `docker:down`；**`docs/DEPLOY.md`** 部署手册（编排结构 / 环境变量表 / NEXT_PUBLIC 构建期内联陷阱 / 备份与裸机替代 / 故障排查表）；README「后端与部署」章节重写（api/ 九模块 + 三真相源 + docker 快速上手）
- 构建两坑实证入库（LESSONS §八.14）：`# syntax=docker/dockerfile:1` 绕过 mirror 直连 docker.io 受限网络必炸 → 两个 Dockerfile 均删除该行；docker.io 不可达时基础镜像经 mirror 拉取重打标签（`docker.m.daocloud.io/library/node:22-alpine` → `node:22-alpine`）

### ✅ 验证闸门（双环境：本地 serve + Docker 容器）
- `tsc --noEmit` 0 错误；宿主 `npm run build` 跳过（next dev 占 :3000，红线 §1.1）——**build 闸门由容器内 `next build` 等价通过**（web 镜像构建成功即全量类型检查+产物构建通过）
- 迁移×5 应用核对；容器 fresh 环境 entrypoint 链全绿（12 集合 → demo 账号 → 归属收敛 2 帖+8 通知）；种子行数核对 orgs=5 / ad_slots=1 / posts=12 / notifications=8 / comments=16
- **REST 行为验证 24/24 ×2 环境**（本地库 + 容器库，跑完零残留）：like/follow 聚合去重+取消撤回+反复切换仅 1 条、评论不聚合+逐条精确撤回、接收者守卫（p2 mock 作者零通知）、种子帖激活（p1 赞 → demo 收真实通知）、UNIQUE 拒双插、multipart 上传+`{photo:null}` 清空实证
- **CDP 全流程 27/27**（干净 profile 先体检 §2.1，容器 PB + next dev）：官方 tab/机构主页/广场 featured 吃种子数据 → 通知页种子可见 → **realtime：REST 以 B 赞 p1 免刷新出现、撤赞免刷新消失** → 发布照片帖（dataURL 预览→两步写上传→详情页 /api/files/ 渲染）→ 编辑保留 photo → 「改用预设」清空 photo → 虚拟卡换封面（toast+上传+即时刷新）→ p2 访问 views+1、post_views 落行、重访去重 → console 0 error、全程无 ≥400、REST 零残留
- web 容器 standalone 验证：Ready 92ms、`GET /` 200、chunk 200（:3100 一次性映射，不触用户 :3000）

### 📝 经验沉淀（LESSONS.md）
- §八.11 Collection 构造器静默丢字段类实例（构造用 plain object + 构造后 fields.add）
- §八.12 required text 列拒空串 → 种子哨兵 `"seed"`；§八.13 迁移重放模式（改原文件 + `echo y | migrate down N` + up）
- §八.14 Docker 两坑（CLI≠daemon 假 exit 0 / syntax 指令绕过 mirror）；§五.7 autocrlf 毒化入库 sh → .gitattributes；§七.5 测试脚本 headers spread 覆盖坑

---

## v0.5.0（2026-10-19）—— 后端批次4：社交数据闭环 · 服务端计数与通知 · realtime 实时推送

### 🔗 批次4①：follows 关注体系（第 9 个集合）
- 新集合 `follows`（ownerId 关注人 / targetId 被关注人 + autodate）：list/view 公开（粉丝列表可查）、create/delete 限 `ownerId = @request.auth.id`（只能以自己身份关注）、update 拒绝所有人；**UNIQUE(ownerId,targetId)** 幂等防重（无存量直接唯一）+ targetId 单列索引。纯服务端实体，**唯一无 legacyId 的集合**（无离线/mock 对应，偏离"每行 legacyId"约定的豁免）
- `src/lib/api/follows.ts`（新域，八域 barrel）：`getFollowState`（查关注态）/ `toggleFollow`（关注·取关，离线 throw、UNIQUE 冲突幂等视为已关注）/ `getFollowUsers`（follows 行 → users 批量 in-filter → 按关注顺序重排）
- **FollowButton 解禁**（原纯占位 toast）：`useAuth` 三态门控——离线 toast、未登录跳 `/login`、远程登录真关注（乐观更新 + 失败回滚 + toast）→ `router.refresh()` 让 RSC 统计行重取；`/u/[handle]` 与 `/me` 的关注/粉丝数经 `getUserStats` 真值
- **`/me/follows` 关注与粉丝列表页**（兑现"将在后端接入后开放"的空头支票）：客户端 Loader + 两 tab（关注/粉丝），行 = 头像+名字+LEMO号（→ `/u/[handle]`）；`/me` 菜单项由 toast 改 Link
- `getUserStats`（users.ts 新）：6 路 `getList(1,1,{filter}).totalItems` 并行（following/followers/posts/collections/virtual/sets）；`mapRecordToUser` 改异步接真实 stats（mock 用户回落 mock 值）

### 🔢 批次4②：likes/views 服务端真实计数（客户端零直写）
- `posts.likes`：`interactions.pb.js` 钩子——`user_interactions` create(kind=like) → posts.likes +1、delete → -1（封底 0）；posts updateRule=作者本人，计数只能走服务端钩子（`$app.save` 豁免 API 规则）
- `posts.views`：`counters.pb.js` 自定义路由 `POST /api/lemo/posts/view {legacyId}` → views +1（`$apis.requireAuth()` 挡匿名刷量）；前端 `PostViewTracker` 微组件 fire-and-forget 上报（sessionStorage 每帖一次去重，展示值不乐观 +1，刷新见真值）
- **`savePost` 更新路径剥离 likes/views**（`const {likes:_l, views:_v, ...body}`）：服务端权威字段不被编辑回写用客户端陈旧值覆盖
- 迁移 `1792441602` 兑现批次3 暂缓项：user_interactions 先 dedupe → 加 UNIQUE(ownerId,kind,postId) → 回填 posts.likes = count(like)

### 🔔 批次4③：通知服务端生成（pb_hooks，客户端零写入）
- `notifier.pb.js`：comments/follows create → notifications 行（评论→帖子作者、关注→被关注人；actor==接收者跳过、mock 帖无行跳过）；`interactions.pb.js`：like/fav create → like/favorite 通知。接收者 `ownerId` 字段（迁移 1792441601 加）+ list/view 收紧为 `@request.auth.id != '' && ownerId = @request.auth.id`（通知私有化，仅接收者可见）
- actor 信息实时从 users 行取（name 缺省回落 handle；avatarStyle 经 `publicExport()` 搬运避字节数组坑）；legacyId=`srv_<源行id>` 可溯源；不去重（反复点赞多条通知，演示级可接受，backlog 按 (ownerId,kind,actor) 聚合）
- `/notifications` 由 async RSC 改「RSC 壳 + 客户端 `NotificationsLoader`」（照 CabinetLoader 先例）：客户端按会话过滤拉取

### ⚡ 批次4④：realtime 实时推送（首批 SSE 订阅）
- 通知页订阅 `notifications`（filter ownerId=me）→ create 事件 prepend（id 去重）；帖子详情页 `CommentSection` 订阅 `comments`（filter postId）→ create 事件 append（本人评论已本地 append，按 id 去重）；均仅远程模式，订阅失败回落静态列表（不炸页面）
- `getPublicLikes` 真实化：`user_interactions(kind=like,ownerId)` → `getPostsByIds`；mock 用户保留 mock 挑选垫底、真实用户走真数据（无则空）
- 死代码清理：删除 `HomeSidebar.tsx` / `PlazaCard.tsx` / `getFeaturedUsers`（全仓零导入确认）

### 🐛 关键修复：pb_hooks handler 未续链导致 realtime 静默假死（批次4 唯一 CDP 失败真凶）
- **症状**：评论区订阅"有钩子的集合"（comments/follows/user_interactions）的 create 事件**永远收不到**，无钩子的 posts 正常，钩子内 `app.save(别的集合)`（通知）也正常广播——现象酷似"注册 create 钩子就抑制本集合广播"，4 轮 SDK 探针一度误判为 PB 固有行为
- **根因**：`RecordEvent extends hook.Event`，核心 realtime 广播 handler 挂在**同一条 `onRecord*Success` 链的后续位置**；JSVM handler 不调 `e.next()`（含任意早退 `return`）→ 链在此截断 → 本集合 CREATE/DELETE 永不广播、零报错零日志
- **修复**：4 个 record 钩子统一 `finally { e.next() }`（JS 语义保证 finally 在 return 生效前必执行，覆盖所有早退路径）；counters 路由 handler 是终端（返回 `e.json`）无需 next。修复前 comments create 零广播、修复后 2/2 收到
- **教训**：`subscriptions.Broker` 无 broadcast 方法（JSVM 层无法手动重播），正解是续链而非重播；LESSONS §八.8 三铁律 → **四铁律**（新增"handler 必须 e.next() 续链"），CLAUDE.md 红线 §5 同步

### ✅ 验证闸门
- `tsc --noEmit` 0 错误；`npm run build` 跳过（next dev PID 135180 运行中，红线 §1.1 禁互污）
- 迁移应用：停 serve → 重启自动应用 → REST 核对 follows 集合 / notifications.ownerId / 唯一索引存在
- REST 脚本：关注幂等 / 通知生成与规则隔离 / likes±1 / views+1 / getPublicLikes 数据源全过
- **CDP 全流程 27/27**（干净 profile 先体检 §2.1）：首页水合+demo 自动登录 → /u/<B> 关注流（乐观更新+粉丝真值+刷新持久+REST 交叉验证 follows 行与 B 的 follow 通知）→ /me/follows 列表 → **通知 realtime 免刷新出现** → **帖子详情评论 realtime 免刷新出现 + views≥1 + likes=1** → console 0 error → 测试数据零残留
- realtime 排查沉淀 4 个独立 SDK 订阅探针（LESSONS §八.10 记录 node 探针 file:/// 前缀 + `--experimental-eventsource` 两坑）

### 📝 经验沉淀（LESSONS.md）
- §八.8-④ pb_hooks handler 必须 `finally{e.next()}` 续链（否则 realtime 静默假死）——本批次最贵坑
- §八.10 Node 独立探针脚本环境坑（ESM `file:///` 前缀 / node v24 `--experimental-eventsource`）

---

## v0.4.0（2026-10-19）—— 后端批次2+3：用户体系与权限 · 评论解禁 · 藏品/帖子改删 · 图片上传

### 👤 批次2：用户体系与权限（迁移 = 唯一真相源）
- **users 资料字段**：`handle`（非空唯一索引，公开主页路由键）/ `name` / `avatarStyle`(json) / `bio`；setup.mjs 对存量演示账号 PATCH 收敛补齐（不再"存在即跳过"）
- **写规则收紧**：8 集合 update/delete 一律 `ownerId = @request.auth.id`（posts 用 authorId，comments 同）；create 要求登录；读保持公开。权限拒绝状态码三类映射实证：create 拒=400、记录级改删/查看拒=404（反枚举）、list/鉴权拒=403/401（LESSONS §八.2）
- **索引**：legacyId、ownerId、(ownerId,kind,postId) 唯一等，随迁移建出
- **前端认证接入**：新增 `/login`（注册/登录/退出，react-hook-form+zod）与 `src/features/auth/`；`useAuth` 三态（isLoggedIn 真实 PB 会话 / loggedOut 远程未登录 / mock 模式回落演示身份 u1）；`ensureSession` 从硬编码演示账号切换为真实会话持久化复用，首访自动演示登录保留（组件零改动）
- **验证**：REST 规则矩阵脚本全过（A 用户改删 B 用户记录 404、匿名写 400、本人 200/204）；CDP 登录/注册 UI 流程通过

### 💬 批次3①：评论独立集合，详情页输入解禁
- 新集合 `comments`（postId/authorId/authorName/authorAvatar/text/legacyId），每条评论一行：可单条增删、按 authorId 服务端隔离（内嵌 posts.comments JSON 做不到）
- `CommentSection`：远程评论 + 内嵌 mock 评论合并展示；本人评论显示删除按钮；发表/删除写穿远程，离线明确报错（不静默假成功）
- mock 内容帖（p1 等）评论仍可见但不可写——服务端内容以远程为准

### 🗃 批次3②：藏品编辑/删除（展柜 own 模式）
- `ModelDetailSheet` 解禁：own 模式出现「编辑/删除」按钮（删除走 confirm）；`AddItemSheet` 支持编辑模式（预填原值 + 保存修改）
- api 层 `saveOwnedModel`（按 legacyId upsert）/ `deleteOwnedModel`；**墓碑机制** `storageKeys.deletedModels`：删除 mock 种子藏品后本地记墓碑，防重载复活；`saveOwnedModel` 撤销墓碑
- 公开页 /u/[handle] 只读（canEdit=false），入口仅自己展柜

### 📝 批次3③：帖子编辑/删除（服务端权威门控）
- `PostManage`（详情页）：`isRemote && 本人 && 非广告` 才渲染编辑/删除——离线 mock 内容不开放改删（RSC 服务端读不到 localStorage，墓碑无法在服务端渲染路径执行，删了刷新会复活）
- `/publish?edit=<id>` 复用发布页做编辑器（useSearchParams 包 Suspense 防静态预渲染 bailout）：预填标题/正文/板块/封面，归属校验（非本人 → 拒绝加载）
- `savePost`/`deletePost`：远程 upsert/delete 失败即抛错（同评论语义）；本地副本同步维护，首页流 dedupe 本地优先立即反映编辑

### 🖼 批次3④：图片上传（photo 文件字段，两步写范式）
- 迁移：owned_models / virtual_collectibles / posts 增 `photo` file 字段（≤5MB、mime 白名单 jpeg/png/gif/webp/avif、maxSelect=1 替换语义、protected=false 公开直链）；owned_models UI 已接线，其余两集合 schema 就绪待接
- **两步写**：数据行走 JSON（复用序列化器）→ photo 单字段 FormData PATCH（避开 multipart 全字段类型转换歧义）；上传失败静默回落预设封面（演示闭环不破）
- **`CoverStyle.url` 设计**：图片唯一真相源 = photo 字段；url 为前端视图字段，`serializeOwnedModel` 剔除不入库（防服务器地址变更留死链），读取时 `pb.files.getURL(原始行, photo)` 派生回填；`Cover` 组件改客户端渲染，img onError 回落渐变+emoji（不破图）
- 前端 `uploadConfig`（config.ts，与迁移同步）：类型/大小双重预检，超限 toast 提示

### 🐛 关键修复：zod json() helper 整行静默丢弃（潜伏至本次 CDP 验证才暴露）
- **症状**：新发布帖子详情页 404（notFound）；远程帖子/藏品行从未真正进入列表——一直被本地优先合并 + mock 回落掩盖
- **根因**：`json(z.array(...)).optional()` 的 optional 在 preprocess **外层**，只对原始 undefined 短路；PB 行的 `linkedSetIds:null` 经 preprocess 变 undefined 后内层 z.array 拒收 → 整行 safeParse 失败被静默丢弃。同病字段：buildLog / skippedStepIds / stepOrder / authorAvatar(null)
- **修复**：optional 收进 preprocess 内层（schemas.ts `json()` 单点改，全局生效）；LESSONS §3.4 记录
- **教训**：数据链路验证必须直打"纯远程读取"路径（干净 profile 无本地副本 + SSR 页面），只看客户端合并结果会漏掉解析层全灭

### ✅ 验证闸门
- `tsc --noEmit` 0 错误；`npm run build` 跳过（next dev 运行中，红线 §1.1 禁互污）
- REST 脚本：批次2 规则矩阵全过、批次3③④ 19/19（权限隔离/两步上传/替换语义/mime 拒绝/直链可达）
- CDP 全流程 23/23：体检（水合/无 overlay/chunk 无 400+）→ 评论发删 → 藏品改名/删除+墓碑 → 照片上传+重载派生 → 帖子发布/编辑/删除闭环；console error 0 条
- 纯远程读取补充验证 8/8：清 localStorage 后 null 字段行可解析、photo→getURL 派生照片可加载
- 数据清理：PB 历次验证残留（8 帖 + 4 藏品 + 3 画册）已删；验证 profile/临时脚本已清

### 📝 经验沉淀（LESSONS.md）
- §2.7 Next 15 dev `nextjs-portal` 常驻，错误判据 = shadowRoot 内 dialog / 徽标 data-error
- §3.4 zod v4 preprocess+外层 optional 整行静默丢弃（本次最贵坑）
- §八.6 PB v0.40 REST 集合响应字段属性平铺形状（options 包装是 v0.22 旧形状）
- §八.7 文件上传两步写范式 + getURL 三要点 + url 不入库设计

---

## v0.3.1（2026-10-19）—— 后端地基修复：schema 漂移修复 · 真相源翻转（红线§5）· 后端 npm scripts

### 🐛 build_sessions schema 漂移修复（M5-B 遗留 bug）
- **症状**：3D 工作台"按部位拼装"布局与自定义步序无法跨会话持久化——前端 `saveBuildSession` 写 `layout`/`stepOrder` 时被 PocketBase **静默丢弃**（不报错）
- **根因**：M5-B 改 build_sessions 结构时只更新了 `backend/setup.mjs`（全新环境生效），漏了对应迁移（LESSONS §四 站 11）；存量库集合已存在 → setup.mjs 集合级跳过 → 两列永远建不出来 → PB 对不存在字段的写入直接丢弃
- **修复**：新增幂等迁移 `backend/pb_migrations/1792343518_update_build_sessions.js`（`layout` select linear/byPart + `stepOrder` json），serve 启动自动应用；与 setup.mjs 定义收敛同一 schema
- **验证**：超管读 build_sessions 确认两列存在且类型正确；demo 账号写入 `layout=byPart` + `stepOrder=[...]` → 读回一致（E2E_PASS），测试记录已清理

### 🔧 后端 npm scripts（package.json version 不动）
- 新增 `pb:serve`（启动 PocketBase，自动应用迁移）/ `pb:migrate`（手动应用迁移，幂等）/ `pb:setup`（校验集合 + 建演示账号）；PocketBase 默认目录相对 exe 解析，脚本从项目根跑即正确定位 pb_data/pb_migrations
- 坑：npm 在 Windows 走 cmd.exe，脚本命令位路径须用反斜杠 `backend\pocketbase.exe`，正斜杠会报 `'backend' 不是内部或外部命令`（详见 LESSONS §五.6）

### 🏛 schema 真相源翻转（红线 §5 修订，经用户拍板）
- **旧状 = 双真相源**：setup.mjs（入库/全新环境）+ pb_migrations（gitignore/存量环境）并行；加字段要改两处、漏一处就漂移——上面的 build_sessions bug 正是这么来的
- **翻转**：.gitignore 加白名单 `!backend/pb_migrations/`，9 条迁移入库成为 **schema 唯一真相源**（exe/pb_data/pb.zip 仍忽略，不违 §5"二进制不入库"原意）
- **setup.mjs 降级**：删除全部集合定义，只保留引导（健康检查 + 超管登录 + **7 集合存在性校验** + 演示账号 + 登录验证）；schema 职责全部移交迁移
- **文档同步改写**：CLAUDE.md 红线 §5（入库约定）+ §4（12 站 checklist → 11 站，移除 setup.mjs 站）；LESSONS §六.1 + §四
- **验证**：独立临时数据目录做 fresh bootstrap（superuser upsert + migrate up 应用全部 9 条）→ 读回 7 集合 schema 与 setup.mjs 原定义逐字段比对 → **SCHEMA_MATCH**（owned_models 四值枚举、build_sessions layout/stepOrder 类型全对），证明迁移可独立从零重建；降级版 pb:setup live 幂等跑通

### 📝 经验沉淀
- LESSONS.md 追加：§五.6（npm cmd.exe 正斜杠坑）、§四（漏迁移 → 存量库静默丢字段的判据与对策 + JSONField 全大写拼写）；§四 checklist 12→11 站、§六.1 gitignore 约定随翻转改写

---

## v0.3.0（2026-10-18）—— 展柜实体收藏增强：状态四值化 · 搜索 · 排序 · 入手价格

### 🔖 藏品状态四值化（收藏展示居首位）
- 实体收藏状态由五值（堆积/制作中/完成/未开封/展示中）改为**四值：收藏展示 / 预定中 / 堆积中 / 已完成**，
  状态筛选 chips、录入表单、徽章文案同步新顺序（收藏展示居首）
- 存量数据迁移映射：**制作中(building)→堆积中(stash)**（制作进度条保留显示）、**未开封(sealed)→收藏展示(display)**
  （成品陈列线，与原品类划分一致）
- 映射规则单一来源 `schemas.ts → normalizeCabinetStatus`，四处消费：
  zod 数据入口 / api 层 localStorage 直读行 / useCabinetData 合并回落 / 录入表单草稿恢复 —— 旧数据不丢行、不卡非法状态

### 🔍 个人展柜搜索
- 实体分区顶部搜索框（复用 SearchInput）：输入关键词即过滤，匹配**名称 / 厂商(brand) / 备注描述(note) / 制作日志 / 状态中文标签**任一命中
- 搜索无结果专属空态文案；own 展柜与公开页 /u/[handle] 共用同一组件，均生效
- 过滤管线收在 useCabinetData：状态筛选 → 关键词搜索 → 排序（只读派生，不改藏品数据）

### ↕️ 展柜右上角排序
- 状态筛选行右侧新增排序 chips：**录入时间 / 入手价格**；点击切换字段（默认降序）、再点翻转升/降序，选中项带 ↓/↑ 箭头
- 偏好持久化 localStorage（lemo.cabinet.sort，同布局偏好模式）
- 细节：时间按时间戳比较（兼容 mock +08:00 与新增 Z 后缀混排）；**未填价格的藏品恒排末尾**（升/降序一致）

### 💰 入手价格字段全链路
- `OwnedModel.price`（元，选填）：录入表单选填区新增「入手价格」输入（zod 非负校验，清空 = 未填）
  → schemas/api 序列化（PB null 兜底）→ 详情抽屉「入手 ¥xxx」徽章
- mock 藏品全部补价格（89–999 元梯度）；新增 om11 预订版手办覆盖「预定中」筛选演示

### 🔌 PocketBase 迁移
- 新增 `backend/pb_migrations/1792315527_update_owned_models.js`（serve 启动自动执行）：
  status 枚举收窄四值 + 新增 price 列 + 存量 building/sealed 行按同规则改写
- `backend/setup.mjs` 集合定义同步（全新环境一致）

### ✅ 质量
- `tsc --noEmit` 0 错误；`next build` 通过

---

## v0.2.0（2026-10-18）—— M2–M4：真实 3D 工作台 · 后端接入 · 表单与发布体系

### 🧊 真实 3D 预拼装（M2 核心）
- 引入 **three.js + @react-three/fiber + @react-three/drei**，3D 工作台从"交互完整的空壳"升级为**真实渲染**
- 新增工作台组件族：Viewport3D / PartMesh / LabelLayer / PartInfoPanel / SceneFit / ViewportModeRig / WorkbenchTopbar / WorkbenchDrawer / ControlBar / CompleteOverlay / SourceInfoSheet
- 程序化零件几何（partGeometry）与装配计划（assemblyPlan）；零件拾取高亮、水口标注、2D 零件层降级方案（PartLayer2D）
- **zustand** 管理拼装会话状态（workbenchStore / useBuildSession），尊重"减少动态效果"系统偏好
- 完成闭环：完成覆盖层 → 发放虚拟收藏（异步：本地写入 + PocketBase 写穿）→ 写入展柜虚拟分区
- 真机验证闸门：`npm run verify:3d`（scripts/verify-3d.mjs，12 项断言）；配套清存档脚本 clear-verify-storage.mjs、路由截图 shot-routes.mjs

### 🔌 后端接入（PocketBase，M2）
- 本地演示后端：**backend/setup.mjs** 幂等初始化 7 个业务集合
  （owned_models / virtual_collectibles / collection_sets / notifications / posts / build_sessions / user_interactions）+ 演示账号
- 二进制、数据库、下载包均不入库（.gitignore），仅保留初始化脚本，环境可一键重建
- 数据访问层重构：**api.ts 单文件 793 行 → src/lib/api/ 九模块**
  （core / users / posts / orgs / cabinet / build / interactions / notifications），附防循环依赖四规则
- 同步架构：**本地优先 + 远程写穿**，失败静默降级；远程不可达自动回落 mock + localStorage（不崩溃不白屏）；
  首次启动一次性迁移 localStorage 存量数据上服务器（守卫键 lemo.migrated.v1）
- **legacyId 约定**：客户端生成稳定 ID，发布后 URL 与本地引用立即稳定，无需等服务器分配（弱网体验，规范 §04.2）
- PocketBase SDK 单实例 + /api/health 自动探测，后端晚启动也能自动切入远程模式（src/lib/pocketbase.ts）

### 🗂 展柜与个人资料（M3）
- 展柜分区重构：PhysicalSection / VirtualSection / SetsSection / CabinetHeader，实体与虚拟严格分区
- 型号详情 Sheet（ModelDetailSheet）、型号/心愿选择器（ModelPicker / WishPicker）、封面选择（CoverPicker）
- useCabinetData 统一数据 hook；收藏集预设模块（collectionPresets）
- 个人页点赞/收藏列表与 ProfileTabs 交互完善

### 📝 表单与发布体系（M4）
- 引入 **react-hook-form + zod + @hookform/resolvers**，校验 schema 集中管理（formSchemas / schemas）
- 字段级内联错误提示（藏品录入、收藏集编辑、发布页全覆盖）
- 草稿自动保留与恢复（useDraftForm），失败可重试
- 发布完整闭环：藏品保存 → 收藏集块编辑（BlockList）→ 发布，预览即发布效果

### 🎨 UI 基础设施升级
- **Radix UI 原语**接入：Dialog / Tabs / Toast（可访问性底座：焦点管理、读屏、键盘导航）
- components.css 1,167 行单文件 → **src/styles/components/ 模块化拆分**
- 图标体系重构：Icons.tsx → components/ui/icons/ 目录化
- 帖子组件统一重构至 components/post/（移除旧 NoteCard / WaterfallFeed）

### ✅ 质量与规模
- `tsc --noEmit` 类型检查 **0 错误**
- 本轮改动：已跟踪文件 +2,742 / −3,731 行（大规模重构），新增源码约 3 万行（含锁文件与脚本）
- 新增运行时依赖 8 个：three / @react-three/fiber / @react-three/drei / zustand / zod / react-hook-form / @hookform/resolvers / pocketbase（+ 3 个 Radix 包）
- 里程碑截图证据 28 张（.shots/：3d-* / m2-* / m3-* / m4-* / workbench-3d-*）

---

## v0.1.0（2026-10-17）—— 前端首版 + 仓库建立

- **Next.js 15（App Router）+ React 19 + TypeScript** 前端首版：13 个页面、15 个基础 UI 组件、24 个业务组件（TS/TSX 7,883 行 + CSS 1,713 行）
- 双核心交互骨架：首页三标签（广场/论坛/官方）、3D 工作台（交互空壳）、数字展柜与收藏集编辑器
- 工程化底座：设计 Token（tokens.css）、参数集中管理（config.ts）、数据访问层唯一入口（api.ts，mock）
- 设计文档归档至 docs/（《LEMO_UI_UX_前端设计规范_V1.0》《LEMO_v1》）
- GitHub 私人仓库建立（wbc-fy/LEMO）；安全清理：浏览器敏感数据（.shots/edge-profile/，2,393 个文件）彻底排除出库

---

## 下一步（Roadmap）
- Phase 2：真实多用户注册登录（替换演示账号，ownerId 收紧为会话 ID）、内容数据迁入后端 CMS
- 3D 资产升级：真实模型资产管线（当前为程序化几何）
- 部署：前端上云 + 托管 PocketBase 实例

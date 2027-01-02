# LEMO 模块地图

## 目录职责和调用方向

| 要改什么 | 实现放在哪里 | 谁负责接入 |
| --- | --- | --- |
| 国内站、国际站、安装入口 | [应用目标](../apps/) | 同一份 [Next 页面与路由](../src/app/) 读取构建目标。后台从 [host](../apps/admin/host/) 取得网页控件和会话 |
| 页面交互、账号与设备状态 | [功能页面](../src/features/) 和 [应用适配](../src/lib/) | 只在应用层读站点配置、浏览器存储和当前用户，调用共享包时传入所需能力 |
| 搜索、相似款和推荐 | [关键字排序](../packages/model-library/searchRank.ts)、[相似款排序](../packages/model-library/kitLookRanking.ts)、[浏览加权](../packages/model-library/kitLooks.ts)、[兴趣计算](../packages/model-library/discovery.ts) | [词表与标题](../src/lib/searchRank.ts)、[有效标签与品牌](../src/lib/kitLookRanking.ts)、[本机浏览记录](../src/lib/discovery.ts) 由网页接入 |
| 公共 UI | [图标](../packages/ui/Icons.tsx)、[移动手势](../packages/ui/mobileGesture.ts)、[抽屉手势](../packages/ui/drawerGesture.ts) | 页面使用包的公开入口。原 [Icons](../src/components/ui/Icons.tsx) 保留客户端边界，内部图标分组不对外导出 |
| 对话、推送与加工 | [小乐](../services/ai/)、[通知](../services/notification/)、[加工](../services/model-worker/) | 服务端路由校验请求。加工依赖由独立安装的 [codecs](../worker/codecs.mjs) 提供 |
| 数据权限、变更和原生工程 | [PocketBase](../backend/) 与 [Android](../mobile/) | 钩子和迁移随数据库执行，原生构建保留 Gradle 工程。两个目录均有独立运行职责 |

跨包调用使用 `@lemo/包名/公开入口`。包内文件只能按已登记的依赖引用。新业务先在对应包实现，再在应用层组装。单一内部调用方直接引用实现，已有多处消费的稳定入口、工具链入口和需要注入运行环境的适配器可以保留。删除入口前同时查脚本、测试替身与动态导入。

## 两端共用一条产品主线

两站通过[同一构建脚本](../apps/build.mjs)编译同一份页面。完整站覆盖全部产品流程，国内站按能力裁剪。新增功能先实现共用流程，再验国内端的不可见、不可读和不可写路径。

| 变更 | 实现入口 | 边界 |
| --- | --- | --- |
| 发行与账号 | [网页构建](../apps/web.mjs)、[产品配置](../src/lib/edition/product.ts)、[页面能力](../src/lib/edition/capabilities.ts) | 页面读取功能名称。国内版本与工具账号模式各自判定，未配对时不能因缺少配对标记而开放写入。凭据、来源和数据权限由路由及后端复核 |
| 型号和展柜 | [型号选择器](../src/features/kits/KitSelector.tsx)、[展柜持有状态](../src/features/cabinet/useCabinetKits.ts)、[改件封面](../src/lib/modPartCover.ts) | 型号列表不导入整张改件卡片。入柜弹层、外部行情继续按需加载 |
| 改件发现 | [快照和分页](../packages/mod-parts/discovery.ts)、[设计师聚合](../packages/mod-parts/designers.ts) | 页面提供分类、来源和会话存储。跨站型号跳过本机缓存，旧版本继续校验分类、投影和排序 |
| 小乐 | [型号指代与证据措辞](../services/ai/knowledge/catalog-rules.ts)、[回答完成处理](../services/ai/chat/turn.ts) | 应用注入词表。聊天路由先结算，再处理成功回答。新回答未落库时保留旧回答，重新生成不计奖励 |
| 交互 | [触屏按压](../packages/ui/useTouchPress.ts)、[抽屉拖动](../packages/ui/useDrawerMotion.ts)、[日志图片和海报](../src/features/cabinet/JournalMedia.tsx)、[批量入柜](../src/features/cabinet/BatchEntry.tsx)、[评论互动](../src/features/feed/CommentReactions.tsx) | 触摸行为共用，业务界面持有账号和提交状态 |

[产品主线测试](../tests/lib/product-trunk.test.ts)核对两个构建目标、功能矩阵与来源拒绝。[依赖检查](../scripts/lib/model-dependents.mjs)校验业务间可用入口和延迟加载。完整账号和数据隔离由双站浏览器与双库集成回归验证。

## 跨端复用入口

[预拼装存档](../packages/assembly/sessions.ts) 管本机分键和合并，[展柜关系](../packages/cabinet/links.ts) 管快捷添加和完整编辑，[改件排序](../packages/mod-parts/sort.ts) 供用户与设计师共用。[本站目录](../src/features/kits/siteListing.ts) 组合原型号库匹配、推荐和报价。配对回归见[浏览器](../tests/e2e/specs/shared-account.spec.ts)和[双库](../tests/pocketbase/shared-account.integration.mjs)。

从用户正在做的事出发，先找负责保存结果的模块，再沿依赖定位故障。下表的测试链接指向验收用例，具体版本的通过情况查对应 PR 和 [成果日志](../CHANGELOG.md)。

| 用户遇到的问题 | 从哪里开始 | 先核对什么 |
| --- | --- | --- |
| 完整站核验失败 | [原账号核验](../src/lib/api/core/confirm.ts) → [用途短票](../backend/pb_hooks/_confirmation.js) → [本站会话](../backend/pb_hooks/_sharedAccount.js) | [双库核验、偏好与通知](../tests/pocketbase/paired-confirmation.integration.mjs) |
| 双站型号跳错页 | [型号操作](../src/features/kits/KitActions.tsx)、[小乐适配](../src/lib/knowledge/site-kits.ts) | [核对带来源的编号和目录修订](../tests/lib/paired-parity.test.ts) |
| 两站同号型号、帖子与改件关联 | [原后台](../apps/admin/ContentPanel.tsx) → [目录归属](../packages/api-client/site-routing.ts) → [本站权限](../backend/pb_hooks/_siteCatalog.js) | [来源分组](../packages/model-library/search.ts)、[两库回归](../tests/pocketbase/site-catalog.integration.mjs)和[原 SDK 验票](../tests/lib/site-client.test.ts) |
| 原生更新清单 | [工作流](../.github/workflows/android-app.yml) → [清单生成](../mobile/scripts/release-manifest.mjs) → [网页检测](../src/lib/appVersion.ts) | 校对目标站、构建号、签名与下载地址。尚未发布时保留未发布状态 |
| 断网后藏品去哪了，为什么另一台设备看不到 | [展柜与预拼装](#展柜与预拼装) | 区分本机草稿、待上传和云端确认 |
| 能搜到型号，为什么价格、版本或标签不同 | [资料库与搜索](#资料库与搜索) | 比对型号 ID、资料来源、索引版本与审核状态 |
| 作品已提交，为什么还不能预览或下载 | [改件与加工](#改件与加工) | 分别查提交、审核、加工任务和访问授权 |
| 发帖后别人看不到，消息或互动没同步 | [社区与消息](#社区与消息) | 查本人状态、公开范围、审核和订阅 |
| 对话中断、引用失效，如何核对用量 | [小乐与工具](#小乐与工具) | 按会话核内容，按请求核额度，重读引用时核权限 |
| 管理员看不到稿件，后台任务没有结果 | [运营与自动化](#运营与自动化) | 先验当前权限，再区分业务队列、任务受理和执行结果 |

**跨业务先查** [账号与客户端](#账号与客户端)。**查表和恢复范围** 用[数据地图](DATA-MAP.md)。**查运行位置** 用[部署与恢复](#部署与恢复)。

### 网页数据读写

页面负责编排交互、取消和本机草稿。PocketBase 的集合读写和业务请求集中到 [业务接口](../src/lib/api/)，例如[图集](../src/lib/api/cabinet/albums.ts)、[云端日志](../src/lib/api/cabinet/journal.ts)、[行情](../src/lib/api/kits/prices.ts)和[巡查](../apps/admin/api/patrol.ts)。会话监听和实时订阅仍跟随组件生命周期。新增功能先查[分层检查](../tests/lib/feature-boundaries.test.ts)，涉及跨账号或重试再查[展柜回归](../tests/lib/cabinet-access.test.ts)。

## 账号与客户端

- [登录页](../src/app/login/) → [认证](../src/features/auth/) → [会话客户端](../src/lib/pocketbase.ts) → [用户读写](../src/lib/api/users.ts)。[个人页](../src/features/profile/)展示账号资料。PB（PocketBase）按当前身份及集合规则授权，[特权保护](../backend/pb_hooks/guard.pb.js)和[分龄规则](../backend/pb_hooks/_youth.js)在服务端执行。[分龄界面](../src/features/youth/)与[公共外壳](../src/components/ui/MainShell.tsx)负责展示与拦截。验收[重登和切号](../tests/e2e/specs/auth.spec.ts)、[手机登录](../tests/pocketbase/phone-login.integration.mjs)和[分龄限制](../tests/pocketbase/youth.integration.mjs)，脚本晚到也不能闪回上个账号。
- [PWA](../src/features/pwa/)和[服务工作线程](../public/lemo-push.js)随主站交付。[资源准备](../src/features/cabinet/offlineAssets.ts)涉及主站与静态资源域。断网冷启动只在本人授权有效时进入[离线编辑](../src/features/cabinet/OfflineEditor.tsx)，恢复网络后重检，拒绝访问时关闭入口。[冷启动回归](../tests/e2e/specs/cabinet-cold.spec.ts)覆盖关浏览器再打开、切号与拒绝访问。
- [国内 Android](../mobile/README.md) 通过 WebView 复用网页与[上传桥接](../src/lib/nativeCabinet.ts)。国际 Android 的 Compose 展柜使用工具账号与 Room，社区交给系统浏览器。离线随身版只复用[原生共享模块](../mobile/android/shared/)，不连接账号或同步服务。
- 已入柜的名称由用户管理。换型时保留非空名称，从新目录获取品牌、产品线和型号。明确解除保留名称与品牌，同时清空型号和产品线。新建时才使用原来的自动命名与撤销规则。Web [字段规则](../src/lib/collectionTags.ts)与原生 [换型](../mobile/android/app/src/debug/java/com/lemo67/app/ShelfLinks.kt)共用验收样例。[无图封面](../src/features/cabinet/coverPresets.json)按原索引读取，禁止重排。
- 随身原生精简版按独立 Gradle 源集联验 Shelf 系列、登录控件、账号和后台引导，排除由宿主实现的 ShelfIntegrations。影响范围包含随身版不表示当前分支已发布该应用。旧库接收器和国际社区授权仍由国际应用单独提供。
- 展柜的 Web [身份转换](../src/lib/api/cabinet/identity.ts)和原生 [ShelfSync](../mobile/android/app/src/debug/java/com/lemo67/app/ShelfSync.kt) 分别处理站点与工具身份、重试及回执。两端用[同一份样例](../mobile/android/app/src/testDebug/resources/cabinet-contract.json)核对行为。真机升级条件见[移动端说明](mobile/README.md)。
- PocketBase 钩子从 [_edition.js](../backend/pb_hooks/_edition.js) 读取发行和共享账号配置。仅明确的 cn 或 legacy 配合共享开关才能分别启用工具站或配对站。未知非空值保持国内写入限制，空值兼容旧站。

## 双版共用的读写入口

两个网页沿用原站路由和页面。共享包只读取调用方传入的客户端、当前会话和网络方法。网页保留环境配置、表单、解析器和各自的按需加载入口。

| 业务 | 共享实现 | PocketBase 注册与处理 |
| --- | --- | --- |
| 账号 | [双端会话](../packages/auth/site-client.ts) | [请求验权](../backend/pb_hooks/_sharedAccount.js)调用[身份映射与资格](../backend/pb_hooks/_sharedIdentity.js) |
| 展柜 | [身份转换](../packages/cabinet/identity.ts)、[归属和版本](../packages/cabinet/owner-record.ts)、[读写仓库](../packages/cabinet/repository.ts) | [照片注册](../backend/pb_hooks/cabinetphotos.pb.js)调用[上传、读取和清理](../backend/pb_hooks/_cabinetPhotos.js) |
| 社区 | [发布编辑](../packages/community/publishing.ts)、[私信](../packages/community/messages.ts)、[会话补拉](../packages/community/site-refresh.ts) | [内容写入审核](../backend/pb_hooks/moderation.pb.js)分创建、编辑两路，[私信路由](../backend/pb_hooks/messages.pb.js)分成员操作和管理员调阅 |
| 改件 | [投稿编辑](../packages/mod-parts/authoring.ts)、[公开详情与型号关联](../packages/mod-parts/catalog.ts) | [事件注册](../backend/pb_hooks/modparts.pb.js)分别调用投稿、机体关联及加工回执模块 |

[原站类型](../src/lib/types.ts)重导出[共享契约](../packages/api-client/domain.ts)。改字段仍要逐项检查表单、序列化、服务端权限与旧数据。

## 展柜与预拼装

| 用户动作和入口 | 数据归属与依赖 | 失败时的行为与验收 |
| --- | --- | --- |
| 在[我的展柜](../src/app/cabinet/)单件或批量入柜 | [入柜表单](../src/features/cabinet/AddItemSheet.tsx) → [新建队列](../src/features/cabinet/offline.ts) → [展柜接口](../src/lib/api/cabinet.ts) → PB 的 `owned_models`。本机按账号保留未确认任务 | [保存与重试](../tests/e2e/specs/cabinet-save.spec.ts)应区分已确认与待上传，落盘失败不报成功。待上传时详情和快捷菜单都不能编辑或删除，切号不代传，同步完成后正常操作 |
| 编辑已有藏品，追加相册或改封面 | [编辑草稿](../src/features/cabinet/editDraft.ts)按账号和藏品保存，用户确认后提交。[图集队列](../src/features/cabinet/albumQueue.ts)处理图集任务。云端凭[版本校验](../backend/pb_hooks/cabinetrev.pb.js)和[图集规则](../backend/pb_hooks/ownedalbums.pb.js)约束写入 | [断网恢复](../tests/e2e/specs/cabinet-cold.spec.ts)核对文字、九图顺序、第七张封面。冲突保留输入，已确认照片不重传。[图集回归](../tests/e2e/specs/cabinet-albums.spec.ts)另验追加与主图集切换 |
| 看个人或公开展柜，查找、翻页、撤回 | [本人加载](../src/features/cabinet/CabinetLoader.tsx)合并云端结果、离线快照和待上传项。[列表](../src/features/cabinet/useCabinetData.ts)区分实物、虚拟收藏和收藏集。[日志同步](../src/features/cabinet/useCloudJournal.ts)独立核版本 | [续页失败](../tests/ui/cabinet-search.test.tsx)保留已有列表并重试原页。[访客及撤回](../tests/e2e/specs/cabinet-cloud.spec.ts)核对公开字段和跨账号隔离 |
| 同款入柜、制作日志与主题收藏集 | [同款入口](../src/features/cabinet/SameKit.tsx)只传型号 ID。[展柜视图](../src/features/cabinet/CabinetView.tsx)通过[日志上下文](../src/features/cabinet/JournalContext.ts)共享[日志状态](../src/features/cabinet/useJournal.ts)，入柜和主题组件无需加载日志界面 | [同款与私密主题](../tests/e2e/specs/cabinet-cloud.spec.ts)核对新藏品归属、刷新后恢复和访客可见范围。[依赖检查](../tests/perf/cabinet-kit-imports.test.ts)防止展柜组件彼此循环引用 |
| 换设备或从旧版升级 | [会话启动](../src/lib/api/core/session.ts) → [本机迁移](../src/lib/api/core/legacy-migration.ts)。按账号、集合和业务编号核对。PB 表结构升级另走[数据库迁移](../backend/pb_migrations/) | [历史兼容](../tests/lib/cabinet-migration.test.ts)核对旧状态转换、失败项续传、损坏清单保留和已完成项不重放。[写入一致性](../tests/lib/cabinet-consistency.test.ts)核对拒绝、重号和设备间冲突 |
| [预拼装](../src/app/build/)与进度恢复 | [三维交互](../src/features/build/) → [模型与进度接口](../src/lib/api/build.ts)。`build_models` 是模型配置，`build_sessions` 按账号和模型保存进度 | [零件筛选与可见性](../tests/build/)和[进度拉取](../tests/lib/background-build-sessions.test.ts)分别验证。模型、坐标或渲染变动另按[预拼装说明](BUILD.md)做三维验收 |

**排查保存问题时**，先核对登录账号和藏品编号，再查新建队列或编辑草稿，最后对照云端版本、照片回执和封面。发现歧义时保留原稿和待处理项。不要通过清空本机存储、重置迁移标记或批量重放来验证。

## 服务入口

- [管理端宿主接口](../apps/admin/host/)按控件、面板、表单、会话、记录、媒体和运营能力显式导出。面板直接调用 [本地管理 API](../apps/admin/api/)，通用类型从共享包取得，避免经网页总出口绕回后台。
- [小乐服务](../services/ai/)维护知识证据、引用、计量和原始计算工具。网页在 [请求适配](../src/lib/agent/chat/request.ts) 和 [目录适配](../src/lib/agent/chat/catalog.ts) 注入站点与检索能力。旧入口转出同一实现，见[模块归属回归](../tests/lib/module-ownership.test.ts)。
- [媒体额度](../backend/pb_hooks/_mediaquota.js)处理上传预留与结算，[用量读取](../backend/pb_hooks/_mediaInventory.js)共用归属和文件口径，[对账](../backend/pb_hooks/_mediaAudit.js)保留版本比较。小乐结算仍由原路由鉴权，[指标检查](../backend/pb_hooks/_agentMetrics.js)仅返回可保存的字段。

| 范围 | 入口 | 保留的职责 |
| --- | --- | --- |
| 国内后端 | [backend-cn](../services/backend-cn/index.mjs) | 复用 backend 下的 PocketBase 可执行文件、迁移和钩子。版本取自 backend/Dockerfile，容器仍用原 entrypoint.sh |
| 配对国际站 | [backend-global/compose.yml](../services/backend-global/compose.yml) | 复用原站网页、PocketBase 与可选加工器，独立卷和管理权限。见[双站说明](WEB-EDITIONS.md) |
| 小乐结算 | [ai](../services/ai/index.ts) | 按同一请求号汇总用量，真实鉴权和用量回报由原接口注入 |
| 通知 | [notification](../services/notification/index.ts) | [路由](../src/app/api/push/deliver/route.ts) 校验授权和任务格式，[安卓](../services/notification/androidPush.ts) 与 [网页](../services/notification/webPush.ts) 通道在服务端读取配置、签名和投递 |

## 账号、接口与社区

| 工作区 | 共享计算 | 留在原应用的职责 |
| --- | --- | --- |
| [auth](../packages/auth/) | 登录返回地址、错误提示、验证状态、切号清理规则、双站模式、票据归属及配对有效期 | 真实会话、账号存储与权限探针 |
| [api-client](../packages/api-client/) | 行记录处理、请求选项、超时信号、双站路径与集合归属 | PocketBase 客户端、网络请求和错误处理 |
| [community](../packages/community/) | 帖子分页、评论编号与楼层分组、私信游标、分页和时间线合并 | 会话校验、屏蔽关系、消息读取与界面更新 |

三包仍执行全量检查。安卓外壳配置在 [android-cn](../apps/android-cn/)，原 `mobile/capacitor.config.ts` 继续提供工具链入口。两站的安装清单和引导由 [pwa-cn](../apps/pwa-cn/) 提供。[admin](../apps/admin/) 保留原鉴权和面板切换，页面路由仍在 `src/app/admin`。路由直接加载[后台守卫](../apps/admin/AdminLoader.tsx)，[准入接口](../src/lib/api/admin/overview.ts)继续兼容既有调用方。

### 四个核心业务的调用边界

- [账号](../packages/auth/edition.ts)统一解释网页模式。[换票与双会话复核](../packages/auth/site-session.ts)和[授权请求](../packages/auth/access.ts)复用原端点，页面负责跳转、浏览器存储和 SDK 实例。
- 展柜沿用[公开筛选](../packages/cabinet/filters.ts)。[日志](../packages/cabinet/journal.ts)、[离线补传](../packages/cabinet/offline.ts)、[照片直传](../packages/cabinet/photo-upload.ts)通过原接口取得身份、IndexedDB 队列、原生传输和照片票据。
- 社区沿用[分页](../packages/community/postPage.ts)、楼层和私信时间线。[本地帖子](../packages/community/local-posts.ts)、[互动写穿](../packages/community/interaction-sync.ts)和[图片重试](../packages/community/post-media.ts)由原站注入存储及网络操作。
- 改件共用排序和加工状态判据。[模型上传](../packages/mod-parts/model-upload.ts)校验票据、文件和作品归属，[加工查询与重试](../packages/mod-parts/job-client.ts)复用原服务。签名密钥和任务队列留在服务端。
- [PB 站点权限](../backend/pb_hooks/_sitePermissions.js)统一按集合名或内部编号判定双库归属并检查工具站改件写入资格。会话验证、记录权限和审核仍由原 PB 请求链执行。

### 完整产品与发行配置

国际版继承原站完整功能。国内版按功能和数据授权裁剪，准入与拒绝由服务端执行。排查了页面、API、服务、包和后端钩子，后续新增分支按下表判断归属。

| 领域 | 共用实现 | 允许存在的差异 |
| --- | --- | --- |
| 型号详情、列表、搜索和入柜 | KitDetail、Card、KitHit、KitSelector、kitMatching | 授权目录装配、来源链接、图片凭据、版权投诉的目标站点 |
| 外观标签、纠错、审核、推荐 | KitTags、TagDesk、resolveTags、tagPage、kit_tags.pb.js、kitLookRanking | 从原目录读取结论和版本。图库向量只在持有方使用，缺少向量时使用同一排序器的特征评分 |
| 行情与采价 | 原报价表、投稿和审核流程 | 各站价格、热度、数据文件和权限独立。不以同号共享数据代填 |
| 论坛、广场、评论、私信、小乐、推送 | 原业务页面、数据模型和服务 | 国内功能禁用、完整站验票和前台刷新、提供商凭据与投递环境 |
| 展柜与预拼装 | 原数据读写、队列、存档版本与工作台 | 账号映射、跨库关系转换、设备离线存储和原生桥接 |

标签结论随已授权的型号详情或目录读取。只有公开结论参与本站检索，提议、审核人及历史不进入目录。目录版本覆盖结论和图片冻结变化。管理员在同一审核页选择数据来源，写入按目标库独立验证身份和型号版本。旧链接、外键和旧客户端目录响应保持兼容。

预拼装存档依赖迁移 1800016000。按修改时间比较版本，同一型号串行上传，恢复本身不创建新版本。待同步清单独立于最近 20 条，网络恢复和前台激活时重试。严重时钟偏差时以较新版本为准，本机保留最近一份被替换的未提交快照。

### 展柜关联与双版管理

- [账号导航](../packages/auth/navigation.ts)把配对完整站的登录、原站资料与隐私管理接回国内。原站校验密码和授权，完整站不代办注销。
- [展柜关联](../packages/cabinet/links.ts)用同一个 owned_model_parts 关系表。国内型号仍用 kitId，国内改件仍用 modPartId。站点独有型号和改件只在 siteRef 保存带类型的编号，绝不把国际编号写入国内外键。仅完整站 PB 里主动标记 siteCatalog 的型号参与本站型号选择。国内返回类别占位，不查询国际详情。明确解除、更换、删除由本人在原有权限下操作。旧的未标来源任务继续本地保留。
- [帖子查询](../packages/community/post-search.ts)沿用原搜索词及排序适配。[改件型号](../packages/mod-parts/links.ts)先新增再解除，重试重新核对关联。
- [迁移](../backend/pb_migrations/1800015000_site_links.js)扩展原表和唯一索引。回退前先归档新关系和本站型号标记，不能将站外编号直接转为本地编号。

上述新增入口继续执行全量检查。用[调用关系测试](../tests/lib/workspace-boundaries.test.ts)和[兼容测试](../tests/lib/workspace-core-domains.test.ts)验证真实消费者及旧入口，避免保留两份实现。

## 两端共享的计算模块

两站继续通过旧入口调用共享包。页面负责组装组件和注入站点配置，涉及当前账号的客户端在请求时读取。改动后核对[工作区消费与构建边界](../tests/lib/workspace-boundaries.test.ts)。

| 工作区 | 共享范围 | 应用仍负责 |
| --- | --- | --- |
| [viewer-3d](../packages/viewer-3d/) | 模型解码、网格、视口与相机、分件检视、改色和配色存档 | 画布与面板、资产 URL、读取权限和原存储键 |
| [assembly](../packages/assembly/) | 拼装步骤分组、顺序及校验 | 进度、存档与恢复 |
| [cabinet](../packages/cabinet/) | 浏览筛选、公开标签、实物与虚拟藏品及收藏集的查询条件和稳定排序 | 身份、状态文案和数据写入 |
| [mod-parts](../packages/mod-parts/) | 摆位限制、角度与单位换算、发现排序、加工摘要与预览资格 | 编辑、保存、加工与播放 |
| [ui](../packages/ui/) | 图标、移动导航和抽屉手势判定 | 触摸事件、动效与无障碍 |
| [mascot](../packages/mascot/) | 台词、表情、等级、记忆、桌宠与会话状态、历史及流式收发 | 桌宠与对话界面、当前账号、凭证和展柜授权 |

## 资料库与搜索

根目录执行 `npm ci` 会链接私有工作区 `@lemo/model-library`，[检索与目录](../packages/model-library/search.ts)、[匹配](../packages/model-library/kitMatching.ts)、[推荐](../packages/model-library/kitRecommendations.ts)、报价、标签和补录共用原实现。[应用接口](../src/lib/api/kits/)注入词表、校验器、图片处理和按当前账号选择的工具客户端。Docker 依赖层同步复制工作区清单，Next 直接编译源码。新增公开入口时同步检查包清单、[反向依赖](CI.md#价格模块的反向依赖)及两端构建。

模型列表、搜索和服务端索引通过 `src/lib/kitTitles.ts` 转发到[中文标题匹配](../packages/model-library/kitTitles.ts)。只在编号、原名、品牌、来源匹配时补译。词表和模拟快照留在应用，目录和标题的短缓存跟随检索实例。见[调用链与兼容测试](../tests/lib/model-titles.test.ts)。

两端价格与行情图的唯一实现位于 [model-library](../packages/model-library/)。原 `src/lib/kitPrices.ts` 和 `kitMarketBars.ts` 只转出接口。时间分桶、平台价格和趋势改这里，接口取数、页面和报价采集仍留在各自模块。见[依赖测试](../tests/lib/model-library.test.ts)与[网页构建](PRODUCT-BOUNDARIES.md#网页构建与模型库)。

| 用户动作和入口 | 数据归属与依赖 | 失败时的行为与验收 |
| --- | --- | --- |
| [逛模型库](../src/features/kits/)或[全站搜索](../src/features/search/) | [型号查询](../src/lib/api/kits/search.ts) → [检索路由](../src/app/api/search/kits/) → [服务端索引](../src/lib/kitIndex.server.ts)。PB 的 `kits` 与[目录任务](../scripts/ops/catalog/)提供档案和补充资料。入柜、帖子、改件按型号 ID 关联。[旧查询入口](../src/lib/api/modparts/kitSearch.ts)复用同一模块，搜索历史的[存储键](../src/lib/searchHistory.ts)与[清理](../src/lib/searchPrivacy.ts)兼容旧版本 | 条码直达正确版本，取消旧词后不覆盖新结果，失败可重试。[列表与返回](../tests/e2e/specs/kit-library.spec.ts)、[搜索一致性](../tests/e2e/specs/trust.spec.ts)、[取消查询](../tests/lib/kit-search-speed.test.ts) |
| 查看展柜标记、为藏品关联机体 | 列表、详情和想买页只读[关联状态](../src/features/cabinet/useCabinetKits.ts)。[藏品绑定面板](../src/features/cabinet/CabinetKitPicker.tsx)确认关联后才清理[旧版本机关联](../src/features/cabinet/kitLinks.ts) | 切号后不能显示前一账号的标记，绑定失败保留本机关联。[依赖检查](../tests/perf/cabinet-kit-imports.test.ts)确保浏览时无需加载选择器 |
| [提交标签](../src/features/kitTags/)或[查看报价](../src/features/kits/KitPrices.tsx) | 标签经[审核台](kit-tag-review.md)决定。行情由[采价任务](KIT_PRICES.md)、[扩展](../extensions/lemo-prices/README.md)和[服务端规则](../backend/pb_hooks/kit-prices.pb.js)协作 | [标签审核](../tests/pocketbase/kit-tags.integration.mjs)区分提案与生效值。[报价核验](../tests/pocketbase/quotes.integration.mjs)区分待审、来源缺失与实际价格 |

## 改件与加工

- [设计师](../src/features/designers/)与[改件浏览](../src/features/modparts/)通过[作品索引](../src/lib/api/modparts/catalog.ts)、[店铺](../src/lib/api/modparts/shops.ts)、[统计](../src/lib/api/modparts/statistics.ts)读取 PB。`mod_parts` 归作者，适配关系在 `mod_part_kits`。[列表回归](../tests/e2e/specs/modparts-integrity.spec.ts)核对筛选、返回与失败重试不重不漏。
- [投稿](../src/app/publish/mod-part/) → [续编与提交](../src/lib/api/modparts/authoring.ts) → [文件签发](../src/app/api/mod-parts/) → 直传对象存储。GLB 由[原入口](../worker/index.mjs)调用[模型加工服务](../services/model-worker/)加工，[任务接口](../src/lib/api/modparts/jobs.ts)读进度，[任务钩子](../backend/pb_hooks/workerjobs.pb.js)核租约与归属，[播放与下载](../src/lib/api/modparts/delivery.ts)另验授权。
- 排查时用作品 ID 找 `upload_jobs`，比对输入文件和当前任务。[重试](../tests/hooks/workerretry.test.ts)不能重复启动同一活跃任务，[加工](../tests/worker/)完成后仍需核对[稿件审核](../tests/e2e/specs/part-review.spec.ts)与访客可见性。

## 社区与消息

| 用户动作和入口 | 数据归属与依赖 | 失败时的行为与验收 |
| --- | --- | --- |
| [发布笔记](../src/app/publish/)、[看广场](../src/features/feed/)与[读帖](../src/app/posts/) | [草稿恢复](../src/features/publish/usePublishDraft.ts)与[照片重试](../src/features/publish/usePendingPhotos.ts)独立处理。[草稿接口](../src/lib/api/posts/drafts.ts)、[本机副本](../src/lib/api/posts/local.ts)、[提交](../src/lib/api/posts/publishing.ts)和[查询](../src/lib/api/posts/queries.ts)分开。`posts` 由[审核钩子](../backend/pb_hooks/moderation.pb.js)控制公开状态 | [发布](../tests/e2e/specs/publish.spec.ts)失败后可继续编辑。本人可见的草稿或待审记录不能从[公开列表](../tests/e2e/specs/patrol.spec.ts)泄露 |
| 回复、点赞、关注 | [分页与订阅合并](../src/features/feed/useCommentPages.ts)和[回复状态](../src/features/feed/useCommentReply.ts)使用[评论接口](../src/lib/api/posts/comments.ts)、[互动](../src/lib/api/interactions.ts)、[关注](../src/lib/api/follows.ts)写各自关系。[本机互动](../src/lib/api/interaction-storage.ts)经[会话同步](../src/lib/api/core/interaction-sync.ts)核对，计数由 PB 钩子维护 | [讨论回归](../tests/e2e/specs/post-discussion.spec.ts)和[账号切换](../tests/lib/interaction-account.test.ts)检查目标、重复操作和旧账号状态 |
| [双站入口](../src/features/edition/)与[共用网站](../src/app/) | [国内授权](../backend/pb_hooks/international.pb.js)签发一次性票据，[临时访问](../backend/pb_hooks/webSession.pb.js)复用工具端账号和展柜。论坛、评论与私信使用本站原有 PB 接口 | [双版部署与回退](WEB-EDITIONS.md)和[浏览器验收](../tests/e2e/specs/shared-account.spec.ts)核对同账号切换与撤回 |
| [收发私信](../src/features/messages/)、[通知](../src/features/notifications/)与[拉黑](../src/features/blocks/) | [私信](../src/lib/api/messages.ts)与[通知接口](../src/lib/api/notifications.ts)依赖 PB 身份和实时事件，设备推送另走[推送接口](../src/app/api/push/) | 离线后取消订阅不反复重连。[订阅回归](../tests/lib/messages-realtime.test.ts)和[社区集成](../tests/pocketbase/community.integration.mjs)核对消息边界 |

## 小乐与工具

[会话](../packages/mascot/conversation.ts)和[等级](../packages/mascot/progress.ts)分别隔离会话请求与进度回包。[原站适配](../src/features/agent/agentStore.ts)负责绑定当前身份、展柜与进入上下文。服务端[模型适配](../services/ai/providers/)和[工具注册](../services/ai/registry.ts)仅通过原服务端入口使用。核对[跨模块回归](../tests/lib/module-reuse.test.ts)。

- [对话](../src/features/agent/) → [对话路由](../src/app/api/agent/chat/route.ts) → [问题与证据](../services/ai/chat/evidence.ts) → [模型与工具调度](../services/ai/)。[工具箱](../src/features/toolbox/)和[工具页面](../src/app/tools/)复用[工具计算](../src/lib/tools/)。[站内检索](../src/lib/knowledge/)按配置接入知识服务与精排。[流式引用](../services/ai/chat/citations.ts)只展示实际使用的来源，[用量结算](../src/lib/agent/chat/usage.ts)完成后才结束事件流。
- [历史](../src/app/api/agent/history/)按会话查消息，[桌宠](../src/features/mascot/)与[偏好和记忆](../src/app/api/agent/state/)按本人读取。[额度钩子](../backend/pb_hooks/agent.pb.js)按请求预留、结算。删除对话与用量核对分别处理。
- [引用](../tests/e2e/specs/agent-citations.spec.ts)重开时仍须有权查看。[检索降级](../tests/lib/knowledge-route-integration.test.ts)与[用量幂等](../tests/hooks/agent-usage.test.ts)用隔离数据验证，避免向真实模型发起请求。

## 运营与自动化

- [版权复核与违规记录](../backend/pb_hooks/_rightsCases.js)使用[文件加工](../worker/index.mjs)的指纹，见[通知入口](../src/features/copyright/CaseBadge.tsx)、[版权规则](../src/app/copyright/rules/page.tsx)和[专项验收](../tests/pocketbase/copyright-p1.integration.mjs)。
- [作品授权](../src/features/copyright/)与[版权通知、申辩和处置](../src/app/copyright/page.tsx)通过[版权钩子](../backend/pb_hooks/_copyright.js)处理，参见[处置步骤](COPYRIGHT.md)。
- [运营后台](../apps/admin/)先查当前管理员身份。[用户与敏感词](../apps/admin/api/users.ts)、[巡查](../apps/admin/api/moderation.ts)、[内容维护](../apps/admin/api/content.ts)、[举报](../src/features/reports/)和[处置](../apps/admin/api/governance.ts)分工。论坛笔记查 `posts`，图文作品查 `mod_parts`。核对[权限保护](../tests/hooks/guard.test.ts)、[待审列表](../tests/e2e/specs/part-review.spec.ts)和[审计](../tests/hooks/reportsaudit.test.ts)。
- [官方机构](../src/features/official/)经[机构接口](../src/lib/api/orgs.ts)维护 `orgs` 和认领申请。验收时对照申请人、管理员和访客，申请期间不能获得已认证机构的权限。
- [自动化接口](../src/app/api/admin/automation/route.ts) → [任务校验](../apps/admin/automation.ts) → [宿主机套接字](../scripts/ops/lemo-automation.socket) → [任务控制程序](../scripts/ops/automation.py)。[后台回归](../tests/e2e/specs/automation.spec.ts)核对确认后才提交、缺失指标可识别。受理后还要查任务日志及产物，[运维测试](../scripts/ops/test_automation.py)用隔离环境执行。

## 部署与恢复

以下是[部署配置](../docker-compose.yml)支持的运行方式。具体环境启用了什么，以该次发布配置和健康检查为准。

| 改动落点 | 交付单元和依赖 | 验收与回退依据 |
| --- | --- | --- |
| 六条路径的页面、接口、数据规则 | 默认 `web` 运行 Next.js，[路由](../src/app/api/)和浏览器 [PB 客户端](../src/lib/pocketbase.ts)都能访问 `pocketbase`。[迁移](../backend/pb_migrations/)管理结构、索引与权限，[钩子](../backend/pb_hooks/)处理写入、审核和事件 | 区分浏览器可达地址与服务端内网地址。按[部署手册](DEPLOY.md)验[就绪接口](../src/app/api/ready/)、登录与对应业务。变更字段时先保证旧客户端兼容 |
| 备份、入口和监控 | `backup` 为默认服务。`proxy` 启用 Caddy，`monitoring` 和 `disk-monitoring` 分别启用社区与磁盘监控 | 对照[上线验收与恢复](RELEASE-CHECKLIST.md)检查备份、入口和告警。[升级演练](../scripts/migration-drill.mjs)验证数据结构，[恢复演练](../scripts/restore-drill.mjs)校验合成备份的行与文件 |
| 原站内容审核 | [原命令](../scripts/green-review.mjs) 调用[审核模块](../services/moderation/green-review.mjs)，使用根依赖和各站内部接口 | [打包清单](../services/moderation/README.md)和[离线验收](../tests/scripts/workspace-green-review.test.ts) |
| 改件加工 | `worker` 配置启用[加工进程](../worker/)，依赖 PB 任务和对象存储 | 对照输入文件、租约、加工回执及播放授权。只回退网页无法撤销已落库的任务 |
| 小乐检索 | `knowledge` 配置启用[知识服务](../services/knowledge/)，[精排](../services/rerank/README.md)单独安装和回退 | 分别验证主路、服务不可用及降级结果，隔离测试不启用外部付费通道 |
| 资料更新与管理任务 | [采集和运维脚本](../scripts/ops/)在宿主机按任务安装，[浏览器扩展](../extensions/lemo-prices/)单独加载 | 先核来源、执行记录与产物，再查公开页面。按[运维说明](OPERATIONS.md)定位故障 |

[Java 实验后端](../experiments/backend-lab-r2/README.md)使用独立 Compose 和实验库，当前主站不依赖它。

**数据异常时**先停止相关写入，保留本人副本和可核验的版本信息。代码回退只改变后续执行。需要恢复数据时，先在隔离环境按[数据地图](DATA-MAP.md)核对记录、关联、媒体和备份后的新增写入，再决定恢复范围。浏览器里尚未上传的草稿无法从服务器备份找回。

## 维护与交接

1. 在[项目看板](https://github.com/wbc-fy/LEMO/issues/371)跟踪在办风险、产品验收和发布决定。[待办清单](planning/TODO.md)只放尚未开工的事项。按用户动作选主责模块，注明数据归属、失败时用户看到什么、如何复验。
2. 同一字段、迁移、钩子或跨端存储格式由一方先确定兼容约定，各业务依序接入。公共读写能力见 [API 核心层](../src/lib/api/core/)。包内直接引用具体实现，保留页面已有导入路径。遵循[并行协议](PARALLEL.md)与[提交流程](CONTRIBUTING.md)。
3. 改业务入口、账号规则、同步方式或部署单元时，在同一 PR 更新本页。集合归属、关联或恢复范围变化时更新[数据地图](DATA-MAP.md)。[地图检查](../tests/module-map.test.ts)核对本地链接、业务目录与数据访问目录。[项目健康检查](PROJECT-HEALTH.md)列出依赖、页面体积、同步、加工和恢复的检查依据。按[工作守则](../CLAUDE.md)执行相应验证，测试入口见[检查工作流](../.github/workflows/pr-checks.yml)。
4. [成果日志](../CHANGELOG.md)记录变更和验证环境。上线后再记日期、版本、线上结果和回退依据，区分隔离验证、人工验收和正式发布。
5. 宿主机[定时器](../scripts/ops/lemo-project-health.timer)每 15 分钟调用[只读巡检服务](../scripts/ops/lemo-project-health.service)。输入来自现有卷，输出仅限本机报告和系统日志。[报告检查工具](../scripts/ops/health_status.py)识别过期和未知项，异常时按[巡检手册](PROJECT-HEALTH.md)人工复核。

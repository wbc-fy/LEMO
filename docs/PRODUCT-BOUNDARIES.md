# 分端协作与离线核验

这三个命令只读，不启动应用、不接触云端、不触发发布。新增命令不改变现有 CI 规则或构建入口。使用 Node 22.16 以上，在自己已登记的独立工作树运行。

## 网页构建与模型库

在仓库根目录运行。两个命令都会编译完整 Next 应用，复用已有路由、页面与静态资源。默认写同一份 `.next`，在同一工作树按顺序运行，保留两份产物时使用独立工作树。

| 命令 | 入口 | NEXT_PUBLIC_LEMO_EDITION |
| --- | --- | --- |
| `npm run build:web-cn` | [国内](../apps/web-cn/index.mjs) | cn |
| `npm run build:web-global` | [国际](../apps/web-global/index.mjs) | 配对使用共享账号和 PocketBase，选择 legacy。归档模式须显式指定 international |

完整国际站使用 `NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=1` 和 `NEXT_PUBLIC_LEMO_BACKEND=pocketbase`，并按原站配置两个 PB 地址和两站来源。配对的国内网页通过同一开关和 cn 标记进入工具模式，仅使用自己的 PocketBase，工具端 PB 显式设置 LEMO_SHARED_ACCOUNT=1 和 LEMO_EDITION=cn。

本地验证设置 `NEXT_PUBLIC_LEMO_BACKEND=mock`，清除终端预设的版本值。若终端已有冲突值，指定目标的命令会在编译前退出。现有 `npm run build` 与 Docker 保留原环境参数。共享接口仍只在国内构建且来源符合原有条件时添加跨站响应头。构建命令不做生产环境配对或部署。

两次构建均检查 `.next/app-build-manifest.json` 中 `/kits/[id]/page` 引用的客户端脚本包含价格状态和行情周期。结合 `tests/lib/model-library.test.ts` 验证详情页经过旧入口调用同一份实现。页面渲染、请求和上传不进入纯计算包。

两端及国内安卓壳、PWA 共用[已登记的计算模块](MODULES.md#两端共享的计算模块)。跨端数据结构、写入与授权不在这些模块内。新增工作区需在根清单、锁文件、Next 转译、两个 Dockerfile 和国际镜像清单白名单中同步登记。国际镜像仅引入清单到依赖阶段，不复制网页业务源码。

### 移动与后台入口

- `apps/android-cn` 由 `mobile/capacitor.config.ts` 引用，影响正式壳及调试预览。登录来源和本地调试规则不变。在 mobile 目录运行 `npm run typecheck`、`npm run sync` 和 `npm run sync:prod`，最后一项仅生成正式配置。PR 还需核对原生单元、lint 和调试 APK。
- `apps/pwa-cn` 的安装清单仍由原网页路由提供，两个网页目标继续共用。安装引导另核对安卓内嵌场景。
- `apps/admin` 继续使用原后台路由与权限检查。账号和接口变更核对全部产品，社区通信核对两站及客户端和社区服务。

### 服务启动

仓库根目录下的 `npm run pb:serve` 和 `npm run pb:migrate` 继续针对本机 backend 目录。测试用 `PB_BINARY` 仅覆盖隔离实例的程序路径，不改变这两条开发命令的目标。完整站配对使用 [原站编排](../services/backend-global/compose.yml)，复用同一份网页与 PB，显式配对时拒绝启动旧社区。旧国际命令 `npm run community:serve` 要求 `LEMO_EDITION=international`，复用 [原社区启动配置](../international/README.md)，不加载国内账号库。这些启动命令不能代替隔离测试。两套 Docker 入口和工作目录保持原样。

## 改件模型直传

- `src/lib/api/modparts/model-upload.ts` 负责现有签发与直传，`authoring.ts` 继续负责作品绑定。国际站只接受本页签发且对应当前账号、原文件和原作品的票据，换票后需重新选文件。保留 GLB、STL 和同票失败重试。尚未接入独立境外文件桶或加工队列。

## 旧国际图文与审核（仅兼容未配对路径）

- 公开图文的独立讨论复用现有评论入口。仅当会话同时明确返回 `publicationRead`、`publicationDiscussion` 且换票完成时，使用 `publication-discussion.ts` 对接同源分页及待审回复。每页最多 50 条，评论在网页端标记为 `pubc_`，不查询国内作者信息，不使用旧楼层。生产开关保持关闭。
- `publication-interactions.ts` 复用讨论会话，只有明确收到 `publicationInteractions: true` 才允许评论互动。点赞、表情、删除和举报都携带图文公开号与评论号，不提交原站账号、用户资料或旧楼层。聚合只接受每条评论的计数和本人选择，不缓存跨会话结果。帖子的点赞、收藏和举报不在本批范围内。

- 国际站旧讨论仅接受历史帖子或共享业务目标。对于国际图文和私稿，网页不发起原站评论、互动或重放，服务端也在调用签发端之前拒绝对应的帖子编号。

- 网页读取层使用 `usePublicationContent` 管理搜索、型号分页和单张详情图。仅保留当前请求，权限或账号变化时丢弃旧结果，不写本地存储，不将公开字段补成旧站帖子。国际站 `pub_` 编号不进入旧帖详情、关联作者查询、收藏批量查询和浏览上报。
- `international/archive/publication-authority.mjs` 归国际社区与国际网页联验。审核回执模块 `international/archive/publication-review-evidence.mjs` 同样处理。其余未识别的国际模块继续全量检查。正式页面接入和生产授权需单独验收。

- 国际图文检索由 `src/lib/edition/publication-query.ts` 接受调用方提供的分页读取函数和会话版本函数。标题与型号别名沿用 `contentGroups`，不向社区发送 PocketBase 过滤表达式。查询适配器不导入原站 API、页面、私有稿件或凭证模块。
- 服务端先确认展示权限再计算总数和页内顺序。每项只接收公开编号、明确的已发布状态、标题、摘要、标签、型号及发布时间。私稿编号、附加字段、换号或页码不符时整页拒绝。多型号统一分页，教程必须匹配完整标签。
- 网页调用方通过 `src/lib/edition/publication-client.ts` 的 `openPublicationReader()` 取得绑定当前会话的读取器。未获明确能力或未完成共享账号换票时返回 null。只通过同源接口读取搜索页、型号关联、公开编号详情和指定位置的静态 JPEG，不使用私稿详情或外部图片地址。
- 切号、版本变化、能力撤销后丢弃在途结果。调用方须随会话销毁旧页面数据，不持久化图片。当前不改变页面入口，生产启用仍依赖可信审核、展示授权与服务端支持。

- 国际社区服务负责私有收稿、图片预览和审核状态。共享网页仍加载预览组件，改动时同时验证原站不显示私有内容。跨站登录继续联验全部客户端。
- 旧国际社区镜像仅打包 international/archive 的顶层 mjs 文件、数据库结构和图片处理依赖。自动测试检查文件中的导入和重导出，拒绝未打包的模块、动态拼接的导入路径及直接加载国内审核执行脚本。测试可以在镜像外复用审核协议和模拟检测器。
- [原帖核对](EDITION-REHEARSAL.md)和[国际私有稿恢复](PUBLICATION-RECOVERY.md)只处理离线副本。修改核验工具仍按 CI 计划测试，不产生应用发布目标。

## 接到「只改一个版本」时

先按预期路径预演，修改后去掉路径，对整个工作树复查。

```sh
node scripts/product-impact.mjs --only android-global -- mobile/android/app/src/debug/java/com/lemo67/app/BackgroundGuide.kt
node scripts/product-impact.mjs --only web-global -- src/features/edition/Forum.tsx
node scripts/product-impact.mjs --only pwa-cn -- public/lemo-push.js
node scripts/product-impact.mjs --only android-cn
node scripts/ci-impact.mjs
```

第三条会提示网页也受影响并返回 1。它说明当前安装版与网页共用资源。如果任务只允许改动 PWA，应先把变化限定在安装模式生效的交互层，或调整设计，并验证浏览器和安卓不变。不能只根据文件夹名称推断运行范围。

|目标|当前边界与优先复用|需要共同核对|
|---|---|---|
|web-cn|国内工具网页与公共页面|安卓壳及 PWA 仍加载原站，通用页面也供国际网页使用|
|web-global|国际网页独有论坛界面|切换入口与授权同时涉及国内网页，不能作为单端改动|
|android-cn|国内站安卓壳|桥接、离线队列、通知和回执联验网页。共享工程配置同时检查两种安卓构建|
|android-global|国际安卓原生预览|读取原站账号、草稿或队列时联验网页。检查切号隔离、九图封面、重启恢复及重试防重。网页维护草稿格式，原生导入只读适配|
|pwa-cn|国内安装与离线体验|清单、离线资源与服务工作线程也在国际网页验证|
|community|国际社区服务|身份映射、旧内容可见性、回复及退出跨站验证|
|worker|改件加工|投稿和签发需与加工、分发一起验证|

- `preview` 只检查显式路径，不能代替 `worktree`。默认核对与 origin/main 的合并基点以来的提交、暂存、未暂存及未跟踪文件。可用 IMPACT_BASE 指向其他可信基线。重命名同时包括旧、新路径。
- `targets` 只表示当前规则建议联验的范围，不能证明只能影响这些端。规则是静态路径映射，不分析完整引用图。业务变化涉及新调用方时更新映射及用例。测试和说明可能没有发布目标，但仍须执行 CI。
- `outside` 表示目标之外还需联验的端。出现超范围、未知路径或无差异时返回 1。读取和参数错误返回 2。没有超范围也要按[增量验证](CI.md)办理，实际风险更高时扩大验证。
- 单个需求涉及共享协议时先确定协议和兼容策略，其他分支只改各自消费者。保持已有公共模块位置，避免同时搬目录和改行为。按[并行协议](PARALLEL.md)单人收口。

## 双版构建预检

`node scripts/product-impact.mjs --build` 从标准输入接收一个 JSON 对象，字段 `cn` 和 `international` 各为对应 Compose 解析后的对象，均含 services。只使用同机受控测试环境内的合成配置。样例见[构建测试](../tests/scripts/product-build.test.ts)。不要将真实主机配置复制、落盘或合并到日志。

复用现有构建参数过滤、共享媒体及国际反代检查。国内处于 legacy 或 cn 但关闭入口时也能预演国际构建。开入口时同时检查两端桥接值、接收方等告知项。成功只返回 ok 与 entryEnabled。它不能证明云端 CDN、实际证书、用户权限或已运行镜像正确。两站部署继续按[双版说明](WEB-EDITIONS.md)分别验收。

## 媒体副本对账

```sh
node scripts/product-impact.mjs --media -- /private/reference-media /private/restored-media
```

仅对两个已授权、静止、独立的本地媒体目录使用。递归读取全部普通文件并按原始相对路径、正整数字节数、SHA-256 对比。不要使用在线挂载、数据库目录、密钥目录或混合备份根目录。相同目录、嵌套、软链接、重复硬链接或不安全键会被拒绝。文件内容流式读取，内存随对象数增长。

也可通过管道向 `node scripts/product-impact.mjs --media` 输入 `{"source":[],"restored":[]}` 形状的 JSON。每项必须包含 `key`、`bytes` 和 `sha256`，使用未编码的大小写敏感相对键与完整 64 位十六进制摘要。空清单不能作为恢复证据。输出仅汇总匹配、缺失、变化和多余数量，差异返回 1，输入错误返回 2。只对比清单时不能证明云对象实际可读。

媒体文件比对不核对帖子、作者授权、数据库或可见性。仍须独立进行图文关系对账、原图解码、模型播放与权限验收。出现差异时保留两端副本，先找出原因，不自动清理或跨库合并。

# 分端协作与离线核验

这三个命令只读，不启动应用、不接触云端、不触发发布。新增命令不改变现有 CI 规则或构建入口。使用 Node 22.16 以上，在自己已登记的独立工作树运行。

## 网页构建与模型库

在仓库根目录运行。两个命令都会编译完整 Next 应用，复用已有路由、页面与静态资源。默认写同一份 `.next`，在同一工作树按顺序运行，保留两份产物时使用独立工作树。

| 命令 | 入口 | NEXT_PUBLIC_LEMO_EDITION |
| --- | --- | --- |
| `npm run build:web-cn` | [国内](../apps/web-cn/index.mjs) | cn |
| `npm run build:web-global` | [国际](../apps/web-global/index.mjs) | 配对使用共享账号和 PocketBase，选择 legacy。缺少配对参数时停止构建 |

完整国际站使用 `NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=1` 和 `NEXT_PUBLIC_LEMO_BACKEND=pocketbase`，并按原站配置两个 PB 地址和两站来源。配对的国内网页通过同一开关和 cn 标记进入工具模式，仅使用自己的 PocketBase，工具端 PB 显式设置 LEMO_SHARED_ACCOUNT=1 和 LEMO_EDITION=cn。

离线单站构建可以使用 mock。双站联验使用两台隔离 PocketBase 和合成账号。预设版本冲突时，指定目标的命令在编译前退出。共享接口仍只在国内构建且来源符合原有条件时添加跨站响应头。构建命令不部署。

两次构建均检查 `.next/app-build-manifest.json` 中 `/kits/[id]/page` 引用的客户端脚本包含价格状态和行情周期。结合 `tests/lib/model-library.test.ts` 验证详情页经过旧入口调用同一份实现。页面渲染、请求和上传不进入纯计算包。

两端及国内安卓壳、PWA 共用[已登记的计算模块](MODULES.md#两端共享的计算模块)。跨端数据结构、写入与授权不在这些模块内。新增工作区需在根清单、锁文件、Next 转译和根 Dockerfile 中同步登记。两站共用网页镜像配方。

### 移动与后台入口

- `apps/android-cn` 由 `mobile/capacitor.config.ts` 引用，影响正式壳及调试预览。登录来源和本地调试规则不变。在 mobile 目录运行 `npm run typecheck`、`npm run sync` 和 `npm run sync:prod`，最后一项仅生成正式配置。PR 还需核对原生单元、lint 和调试 APK。
- `apps/pwa-cn` 的安装清单仍由原网页路由提供，两个网页目标继续共用。安装引导另核对安卓内嵌场景。
- `apps/admin` 继续使用原后台路由与权限检查。账号和接口变更核对全部产品，社区通信核对两站及客户端和社区服务。

### 服务启动

仓库根目录下的 `npm run pb:serve` 和 `npm run pb:migrate` 继续针对本机 backend 目录。测试用 `PB_BINARY` 仅覆盖隔离实例的程序路径，不改变这两条开发命令的目标。完整站配对使用 [原站编排](../services/backend-global/compose.yml)，复用同一份网页与 PB。实际服务和工具端分别使用独立数据库与附件卷。

## 改件模型直传

- `src/lib/api/modparts/model-upload.ts` 负责现有签发与直传，`authoring.ts` 继续负责作品绑定。国际站只接受本页签发且对应当前账号、原文件和原作品的票据，换票后需重新选文件。保留 GLB、STL 和同票失败重试。国际改件存储使用本站 R2 配置，展柜照片仍按工具端配置处理。

## 接到「只改一个版本」时

先按预期路径预演，修改后去掉路径，对整个工作树复查。

```sh
node scripts/product-impact.mjs --only android-global -- mobile/android/app/src/debug/java/com/lemo67/app/BackgroundGuide.kt
node scripts/product-impact.mjs -- services/backend-global/static.caddy
node scripts/product-impact.mjs --only pwa-cn -- public/lemo-push.js
node scripts/product-impact.mjs --only android-cn
node scripts/ci-impact.mjs
```

第三条会提示网页也受影响并返回 1。它说明当前安装版与网页共用资源。如果任务只允许改动 PWA，应先把变化限定在安装模式生效的交互层，或调整设计，并验证浏览器和安卓不变。不能只根据文件夹名称推断运行范围。

|目标|当前边界与优先复用|需要共同核对|
|---|---|---|
|web-cn|国内工具网页与公共页面|安卓壳及 PWA 仍加载原站，通用页面也供国际网页使用|
|web-global|原站完整网页与论坛|切换入口与授权同时涉及国内网页，不能作为单端改动|
|android-cn|国内站安卓壳|桥接、离线队列、通知和回执联验网页。共享工程配置同时检查两种安卓构建|
|android-global|国际安卓原生预览|读取原站账号、草稿或队列时联验网页。检查切号隔离、九图封面、重启恢复及重试防重。网页维护草稿格式，原生导入只读适配|
|pwa-cn|国内安装与离线体验|清单、离线资源与服务工作线程也在国际网页验证|
|community|原站社区业务|核对两端 PocketBase 权限、消息及跨站授权，沿用原站发布和审核接口|
|worker|改件加工|投稿和签发需与加工、分发一起验证|

- `preview` 只检查显式路径，不能代替 `worktree`。默认核对与 origin/main 的合并基点以来的提交、暂存、未暂存及未跟踪文件。可用 IMPACT_BASE 指向其他可信基线。重命名同时包括旧、新路径。
- `targets` 只表示当前规则建议联验的范围，不能证明只能影响这些端。规则是静态路径映射，不分析完整引用图。业务变化涉及新调用方时更新映射及用例。测试和说明可能没有发布目标，但仍须执行 CI。
- `outside` 表示目标之外还需联验的端。出现超范围、未知路径或无差异时返回 1。读取和参数错误返回 2。没有超范围也要按[增量验证](CI.md)办理，实际风险更高时扩大验证。
- 单个需求涉及共享协议时先确定协议和兼容策略，其他分支只改各自消费者。保持已有公共模块位置，避免同时搬目录和改行为。按[并行协议](PARALLEL.md)单人收口。

## 双版构建预检

`node scripts/product-impact.mjs --build` 从标准输入接收一个 JSON 对象，字段 `cn` 和 `international` 各为对应 Compose 解析后的对象，均含 services。只使用同机受控测试环境内的合成配置。样例见[构建测试](../tests/scripts/product-build.test.ts)。不要将真实主机配置复制、落盘或合并到日志。

复用现有构建参数过滤、共享媒体及国际反代检查。双站预检要求工具模式与完整原站同时开启配对，并检查两端桥接值、接收方等告知项。成功只返回 ok 与 entryEnabled。它不能证明云端 CDN、实际证书、用户权限或已运行镜像正确。两站部署继续按[双版说明](WEB-EDITIONS.md)分别验收。

## 媒体副本对账

```sh
node scripts/product-impact.mjs --media -- /private/reference-media /private/restored-media
```

仅对两个已授权、静止、独立的本地媒体目录使用。递归读取全部普通文件并按原始相对路径、正整数字节数、SHA-256 对比。不要使用在线挂载、数据库目录、密钥目录或混合备份根目录。相同目录、嵌套、软链接、重复硬链接或不安全键会被拒绝。文件内容流式读取，内存随对象数增长。

也可通过管道向 `node scripts/product-impact.mjs --media` 输入 `{"source":[],"restored":[]}` 形状的 JSON。每项必须包含 `key`、`bytes` 和 `sha256`，使用未编码的大小写敏感相对键与完整 64 位十六进制摘要。空清单不能作为恢复证据。输出仅汇总匹配、缺失、变化和多余数量，差异返回 1，输入错误返回 2。只对比清单时不能证明云对象实际可读。

媒体文件比对不核对帖子、作者授权、数据库或可见性。仍须独立进行图文关系对账、原图解码、模型播放与权限验收。出现差异时保留两端副本，先找出原因，不自动清理或跨库合并。

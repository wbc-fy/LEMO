# 按影响范围验证

两端共用 [Web 产品主线](MODULES.md#两端共用一条产品主线)。业务增量也核对构建入口、页面功能开关、发行变量读取位置及展柜、改件、型号库的跨模块调用。涉及配对身份、可见性、快照或服务写入时必须全量检查，继续运行共享账号双站和双库用例。

[模块依赖检查](../scripts/lib/model-dependents.mjs) 解析应用、共享包、服务和测试的导入、转导出、类型引用与字面量动态导入。业务消费者必须经包名调用公开入口，后台通过 host 接入网页，服务不得反向导入网页。加工服务仅允许两个指定模块从独立安装的 worker 读取编解码依赖。推送通道仅供服务端路由接入。全量与业务增量的 Web 检查都会执行依赖回归。修改这些规则时运行 `npm test -- product-trunk product-parity catalog-visual module-graph workspace-boundaries`，再执行下述验证计划。

[业务增量](../scripts/ci-impact.mjs)检查页面、组件和 API 禁止直接读取发行或配对开关。相同公开候选池要比较相似款顺序、色差边界与图库失效，另验授权撤销、跨库同号和展柜归属。全量双站构建后，[路由核对](../scripts/lib/route-parity.mjs)逐项比较路径映射、静态和动态路由、重定向与重写。跨站响应头按来源独立验证。[双站用例](../tests/e2e/specs/editions.spec.ts)对照匿名型号库、搜索、推荐和受限编号拒绝路径。授权用户可见的本站内容不要求在国内站出现。

PocketBase 作业在非跳过时通过 international.integration.mjs 导入共享账号双库测试，只运行一次。全量浏览器作业保留旧版测试并追加原站双站联测。两项均要求已校验的 PB_BINARY，浏览器使用 E2E_EDITIONS=1 与 E2E_SHARED_ACCOUNT=1。仅在独立回环环境创建合成账号，不传生产配置。

只改 `tests/worker/model-service.test.ts` 时检查 worker 用例、镜像边界与 PocketBase 的 community 集成，两个作业都安装 worker 独立锁定依赖。只改 `tests/scripts/workspace-green-review.test.ts` 时检查审核打包、协议调用方、服务边界与 PocketBase 的 green 集成。加工与审核实现、权限、依赖清单、镜像配置和未知文件仍全量。

模型库价格的两个纯计算文件 `packages/model-library/kitPrices.ts`、`kitMarketBars.ts` 与 `tests/lib/model-library.test.ts` 沿用 kits 范围，包含价格、模型、搜索、报价扩展、相关后端和浏览器验证，另覆盖知识问答的 catalog-tools、hobby 和改件来源筛选 modparts-discovery。新增包内文件、构建入口、选择器或账号等高风险混改仍走全量。

适用于乐模所有功能分支。以 [工作守则](../CLAUDE.md#验证闸门) 为准。[选择器](../scripts/ci-impact.mjs) 同时供本机和 GitHub Actions 使用。没有涉及真实服务的授权时，只用隔离环境和测试数据。

### 价格模块的反向依赖

标题纯逻辑 `packages/model-library/kitTitles.ts`、兼容入口 `src/lib/kitTitles.ts` 和 `tests/lib/model-titles.test.ts` 沿用 kits 范围。标题与价格分开追踪，混改取并集。

[工作区文件表](../scripts/lib/workspace-scope.mjs) 同时登记纯逻辑、旧入口和专项测试。3D 与拼装联验工作台，展柜浏览和改件摆位沿用各自业务用例，抽屉手势和小乐分别联验抽屉动效、停靠及收藏。账号、存档写入、上传、离线同步、跨端契约、包清单和未登记文件仍全量。

命中工作区增量时，按[根清单](../package.json)的 workspaces 和各包 exports 解析公开子路径，从对应模块反查 `src`、已登记工作区和 `tests` 里的静态导入、转导出和字面量动态导入，支持相对路径与 `@/`。命中的 Vitest 文件只追加到原计划，后端和浏览器仍由原规则选取。无法解析、纯计算引入新依赖或编译器不可用时全量。新增包、未知文件和高风险变动先按原规则全量，不进入反查。此功能不分析运行时网络、字符串协议和原生端调用。

本机复用已安装的 TypeScript。远端 impact 在项目安装前，仅命中工作区增量时按根锁文件和完整性值在临时目录安装 TypeScript 一项，禁用安装脚本。文档和其他范围不触发安装。回归见 [自动补测用例](../tests/scripts/model-dependents.test.ts)。

账号、接口客户端、社区协议三个工作区和后台、PWA 入口维持全量。安卓配置 `apps/android-cn/**` 与 `mobile/**` 一并进入原生验证，保留关联后端检查。单改任一入口也要运行 `app-targets-mobile.test.ts` 和 `background.test.ts`，核对正式域名、桥接来源和调试限制。纯计算模块只放行同一工作区内已登记且由清单导出的相对静态引用。跨包、未登记依赖、动态引用或指向网页实现时回到全量。反查包含 `apps` 以跟踪移动后的调用方。

服务入口、额度结算、推送分派和原接口变更按全量验证。单改 `tests/lib/service-ai.test.ts` 选用小乐、引用和个性化用例，单改 `tests/lib/service-notification.test.ts` 联验通知与推送。只用模拟回调，禁止真实计费和投递。

## 开发时

在功能工作树根目录使用 Node 22 或更高版本。先核对本地基线与 PR 目标。Fork 可设置环境变量 `IMPACT_BASE=upstream/main`。涉及多次提交时合并整个分支的范围。

| 时机 | 命令 | 作用 |
| --- | --- | --- |
| 有改动后 | `node scripts/ci-impact.mjs` | 只显示计划，不启动测试 |
| 调试单个功能 | `npm test -- tests/kitDiscovery.test.ts` | 示例，按需替换为对应文件 |
| 提交前 | `node scripts/ci-impact.mjs --check` | 运行规则自检，有需要时按顺序执行类型检查和选定的 Vitest |
| 高风险或影响不明 | `node scripts/ci-impact.mjs --full --check` | 执行规则、完整类型检查和全部 Vitest，继续按守则构建与专项验收 |
| 本地复现浏览器用例 | `npm run test:e2e -- tests/e2e/specs/kit-library.spec.ts` | 需锁定版本的 PocketBase、无头 Chromium 和独立端口。只取指定用例，仍重新构建隔离网站 |
| 双库共用账号浏览器联验 | 同一临时进程设置 `E2E_EDITIONS=1` 和 `E2E_SHARED_ACCOUNT=1` 后执行 `npm run test:e2e -- tests/e2e/specs/shared-account.spec.ts` | 启动国内工具站与完整原站的隔离构建，各用独立临时 PocketBase。只用合成账号和回环地址，保留实际授权跳转、消息和展柜读写。勿在日常会话长期设置这两个变量 |

`--check` 的范围到 Vitest 为止。数据库、浏览器、Android、知识服务和演练以专项验证及 CI 回执为准。首轮安装按[协作流程](CONTRIBUTING.md)办理。只调整文档无需安装项目依赖。

规划器取本地合并基点到 HEAD 的所有改动，并合并暂存、未暂存和未跟踪文件。重命名同时检查新旧路径。检查前用 `git status --short` 核对遗漏。PR 校验 GitHub 合并提交的两个父提交，仅比较目标基线与待合并结果。没有可信差异、未映射路径、跨端契约变化等情况按全量处理。实际影响大于计划时主动扩大，不允许手选更小的 CI 范围。

## 合并请求

| 改动 | 自动验证 |
| --- | --- |
| 说明文档、任务模板、开发说明 | Git 完整性、规则自检、差异检查。帮助中心是知识库输入，单独处理 |
| Android 客户端与独立安卓工作流 | 原生测试和打包沿用 Android app，另验后台约束及手机号登录、隐私、相册、媒体配额 |
| 已登记的模型库、搜索、设计师、改件发现、展柜展示 | 类型检查、模块测试、相关服务端契约、无头浏览器冒烟和关联流程。模型库还验证报价扩展 |
| 帮助中心、知识服务已登记的 Python 代码与测试 | 知识服务测试和镜像、引用契约、小乐浏览器流程 |
| 账号权限、涉及写入的网页展柜、迁移、后端、共享接口、依赖、通用 CI 与未知路径 | 全量。完整 Web 构建、所有单元和集成测试、浏览器回归、安全、迁移、恢复等继续执行 |

多模块取并集，全量优先。增量 Web 的浏览器任务已用真实临时后端构建一次，省去额外的 mock 构建。浏览器冒烟包括登录、隔离、触摸反馈和手机返回。每个任务仍在独立环境中运行。离线上传等数据链路另查重启与切号、九图顺序和封面、丢回执重试防重、旧数据兼容性，禁止用生产数据验证。

### 核对结果

- 先查看 Actions 的「影响分析与规则自检」摘要。它列出模式和用例。三个必需检查固定上报，`skip` 表示确认与本次改动无关。分析失败会阻止放行。遇到结果异常时对照实际文件和上下游依赖。
- 需要升级检查时，可在已有 PR 上先加 `ci:full` 标签再推送。只改标签不会触发新运行。也可以在 Actions 的 PR checks 手动选择分支执行完整验证，核对执行的提交哈希。手动运行不替代当前 PR 的必需结果。
- 合并到 main 后自动执行完整 PR checks。发布候选分支 `codex/v31-*` 的 PR 与手动运行也走全量。安卓专用流水线沿用自己的路径触发。发版前核对目标版本全部适用结果，失败先修复。合并、发布仍需用户当轮明确授权。

### 增加模块映射

先核实写入者、调用方、权限和接口边界，再在选择器登记有限路径、测试过滤词、PocketBase 和 Playwright 用例。补充正反例并执行 `node --test tests/ci-impact.test.mjs`。缺少对应测试时先保持全量。CI 只接收规则内生成的固定用例名，不把 PR 文件名拼入命令。

## 原生与网页展柜

[Web 测试](../tests/lib/native-contract.test.ts)和 Android 的 ShelfContractTest 读取同一份 [JSON](../mobile/android/app/src/testDebug/resources/cabinet-contract.json)。变更展柜字段、身份映射、草稿或同步回执时，运行 `npm test -- native-contract legacy-inventory edition-mode`，并在完成移动端同步后从 mobile/android 运行 `./gradlew :app:testDebugUnitTest`。[Android 工作流](../.github/workflows/android-app.yml)另验国际发行构建。涉及账号和跨端写入仍走全量及双站双库验证。旧库覆盖升级另需[真机检查](mobile/README.md)。

用 `node scripts/product-impact.mjs --only android-pocket -- mobile/android/pocket/build.gradle` 检查独立随身版范围。修改 mobile/android/shared 时同时核对国际原生和随身版。旧库盘点涉及两站身份与国际原生。影响报告不降低 CI 验证等级。

修改 `src/lib/kitReleaseSeed.json` 时执行全量检查并触发 Android 工作流。国际正式构建与随身版调试包内的 `assets/kitReleaseSeed.json` 都必须与网页源文件逐字节一致。发行键解析和改件说明重试由 `release-product`、`native-contract`、ShelfContractTest 和双库集成测试覆盖。

## 国际安卓旧库联验

变更旧库读取、迁移、Room 存储或迁移设备测试时强制全量。产品范围测试逐项核对 Git 中 apps、packages、mobile、src、backend、services、worker 的路径。未分类的新增源码须补上消费端与验证依据。

[纵向联验](../.github/workflows/vertical.yml)在目标为 main 的 PR 和 main 推送上自动运行，使用独立 API 35 模拟器、已校验的 PocketBase 和合成账号。构建调试包和测试包后，在真实 WebView 恢复草稿，经原生队列换型、解除后由 Web 身份回读。必须取得最后回读成功的标记，设备不可用或测试跳过时失败。收藏集只验证本机版本保护与编辑保存。无生产凭证，不签名发行。

常规双库用例核对单次票、来源、绑定和重放。另可在本机使用无个人资料的 API 35 模拟器做跨端联验。按国际版配置同步后构建并安装调试 APK 和 androidTest APK。专用 AVD 名为 handoff01a2。GitHub 托管主机使用 emulator-5554 和默认 adb 端口。本地设备序列号为 emulator-5684，adb 服务端口 5087，反向转发使用 13768。先设置校验过的 PB_BINARY，再执行

~~~powershell
$env:LEMO_HANDOFF_AVD = "handoff01a2"
node --experimental-eventsource --test tests/pocketbase/shared-account.integration.mjs
Remove-Item Env:LEMO_HANDOFF_AVD
~~~

确认设备测试实际执行一项、忽略零项。用例在本地双库创建合成账号，通过网页委托身份新增藏品，离线 WebView 写入草稿，原生端恢复并提交，再由网页身份核对关系、照片、封面和防重。设备测试注入双库夹具的 ID，真实发票与兑票由独立接口测试覆盖。常规 CI 只连接专用模拟器。模拟器不能替代[正式升级验收](mobile/README.md#国际版旧库迁移与放行条件)。

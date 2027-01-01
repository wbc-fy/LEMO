# LEMO（乐模）— Claude 工作守则

Next.js 15 App Router + React 19 + TypeScript + Radix UI + react-hook-form/zod + PocketBase（本地 `backend/`）。
注释、文档、CHANGELOG 均用中文。项目追求：**同一个坑只踩一次，每次迭代越来越快。**

## 完整产品与发行边界（强制）

- 国际版以原站完整业务为基准。国内版仅通过功能配置、服务端权限和数据可见范围裁剪。新功能只实现一次，先验完整流程，再验国内限制。
- 页面、型号选择与详情、检索排序、标签纠错、推荐、管理和审核共用业务实现。禁止按发行区域复制或另建业务。双站差异集中在配置、身份、数据访问、跨库标识转换和必要的区域适配层。
- 默认不跨站传输。只允许明确授权的共享数据流动。国内服务端、同步、索引、文件、缓存、离线任务及衍生数据不得接收国际独有内容。既有共享关联只保留约定的不透明引用，国内只返回占位，不按同号替换。禁止仅靠页面隐藏。
- 评审必须说明数据归属、拒绝路径与双版回归证据。保留旧数据兼容，禁止为复用扩大权限或将专属内容写入共享目录。

## 接手与文档维护

- 新任务从 [README](README.md) 找产品与代码入口。跨会话续作按[交接指南](docs/HANDOFF.md)复核现场；并行开发另按 [PARALLEL](docs/PARALLEL.md) 分配文件所有权。
- 改 UI 前必须执行 [控件与抽屉强制规范](docs/design/README.md)，包括副本。同页切换模块必须保持用户视角，禁止回顶或强制对齐固定高度，按设计规范实测往返切换。禁止系统默认按钮和原生下拉弹层。改 UI、样式、布局或响应式适配前加载项目技能 `lemo-responsive-ui`；设计规范、品牌系统与小乐角色规范索引见 [docs/design/](docs/design/README.md)，可执行视觉值以 `src/styles/tokens.css` 为准。
- 本文的批次说明保留历史上下文。账号策略以生效迁移和最近发版记录核对：2026-11-17 推广期已切换用户名加密码注册、邮箱选填；同批上线 users 特权字段隐藏及 self-flags 查询。维护认证或判权时先查当期实现。
- 产品方向、待办和发布历史分别维护在 PLAN、TODO 和 CHANGELOG；本地验证结果与线上验收分别标明环境。

### 全站按压反馈红线（强制，含新增页面、抽屉和独立副本）

执行 [按压反馈](docs/design/README.md#按压反馈)。禁止浏览器默认灰罩和原生按钮外观。按住只允许品牌前景和 98% 轻缩，控件及子元素的底色、阴影、透明度与位置保持原样。禁止局部重复实现。提交前运行全站样式检查及触屏回归，新增交互入口要验短点、长按、滑出取消和减少动效。

## 文档与资产存放手则

- **公开且随代码评审的内容进 Git。** 产品决策、交付范围和验收标准放在 [docs/planning/](docs/planning/README.md)，设计实施规范放在 [docs/design/](docs/design/README.md)。接口契约、构建脚本和设计 Token 随实现版本管理。
- **需要权限控制的资料放团队知识库或私有存储。** 内部规划草稿、评审记录、含未发布素材的 Word 原件、概念图和 Blender 工程，归档到团队知识库、设计工具、云盘或私有对象存储。仓库索引只记录可公开的摘要、版本和授权访问入口。授权不明确的素材和带凭据的共享链接不得推送到公开分支或 PR。
- **临时构建产物放本地或 CI。** 可复现的构建目录、验证截图和测试报告不提交 Git。需共享的验证证据用 CI 附件并设保留期。长期保留的部署镜像和发布包用制品库或版本化发布存储，并记录对应的提交。
- **面向用户的资源走现有发布链。** 发布后的大型 GLB、图片和视频沿用 OSS/CDN，仓库记录稳定的资源引用与版本。随站点构建或离线验证所需的图标、占位图和测试夹具可随代码入库。新增大型二进制确需入库时，在 PR 说明大小、来源、授权和版本用途。
- **提交前检查新增文件。** 核对归档位置、可见范围和版本引用。未迁移的既有文件按当前引用继续使用，迁移时单独走 PR 并验证消费端仍能访问。

## 核心机制：经验文档（必读必写）

- **`docs/LESSONS.md`（坑记录）是唯一活文档**：
  - 动手前读相关小节（环境/构建 → §一，浏览器验证 → §二，表单/zod → §三，加字段 → §四 checklist）
  - **踩到新坑，解决后当场追加条目**（症状 → 根因 → 对策，≤10 行）；高频致命坑同步一句摘要到本文件
- 迭代成果记 `CHANGELOG.md` 顶部小节；`package.json` 版本号不动
- **commit message 首行短标题（≤50字）+ 空行 + 详细 body**：巨型单行 message 会被 `git log --oneline`/会话 gitStatus 全文回显，每会话反复重读数 k token（2026-10-21 token 自查实证）；细节进 body 或 CHANGELOG
- **多 Agent 并行分发走 `docs/PARALLEL.md`**：三段式（分工契约 → 主干先行串行 → 并行分支 → 主对话单点收口）；按**文件所有权**切分而非按任务；agent 只许 `tsc --noEmit`，build/CDP/serve/杀进程/LESSONS/CHANGELOG/commit 全归主对话（.next 与端口独占，§二.3）

## 高频红线（详见 LESSONS.md 对应章节）

1. **`next dev` 运行中禁止 `npm run build`**（共用 .next 互污 → chunk 404 → 页面未水合"假死"，一切点击无响应却像产品 bug）；构建/验证前先查 :3000 端口占用者身份（§1.1）
2. **浏览器自动化验证先体检再断言**：chunk 200 + `window.next` 存在 + 干净 profile；症状诡异先抓 Network，误诊两轮就换诊断层级（§2.1/§2.2/§七）
3. **formSchemas.ts 禁用 `z.preprocess`**（resolver 输入变 unknown，炸 useForm 泛型）；宽容输入用 union + submit 侧归一化 NaN（§3.1/§3.2）
4. **新增字段必走 §四 11 站 checklist**（types → config → schemas → formSchemas → hook → UI → mock → api 序列化 → api 直读容错 → pb_migration → CHANGELOG）；枚举迁移映射只写 schemas.ts 一处；**schema 改动只写迁移**（v0.3.1 起 setup.mjs 不管 schema，只管引导/演示账号）
5. `backend/*` 入库 = setup.mjs（引导：演示账号/种子归属收敛，不管 schema）+ **pb_migrations/（schema 唯一真相源，v0.3.1 翻转）** + **pb_hooks/（服务端事件真相源；7 脚本逐批扩职史与职责总表见 LESSONS §八「pb_hooks 职责总表」）** + Dockerfile/entrypoint.sh（容器部署，*.sh 走 .gitattributes 强制 LF）；exe/pb_data/pb.zip 仍忽略；**加/改字段只写迁移，setup.mjs 禁止再建集合**（防双真相源漂移，详见 §六.1）；JSVM API 以 `backend/pb_data/types.d.ts` 为准，别凭记忆写（类名 JSONField 全大写）；pb_hooks 四铁律：改钩子必须重启 serve、同(事件,集合tag)全局仅一个注册生效、handler 必须自包含内联、**handler 必须 `finally{e.next()}` 续钩子链**（否则核心 realtime 广播被截断→本集合 CREATE/DELETE 永不广播、零日志，realtime 假死）（§八.8）；唯一例外=Request 链拒绝分支 throw 不 next（moderation/guard 的敏感词·封禁·拉黑拒绝，Request 链拒绝无广播义务，§八.20）；**users 特权字段（isAdmin/official/verified/isBanned/bannedUntil/handle）无字段级写权限，全靠 guard.pb.js「改值续行」静默回滚**（`record.original()` 取原值 set 回后照常 e.next()；回滚基准不是 originalCopy；撤权即时生效=e.auth 每请求实时读 DB）——**改 users 写规则或 guard 必跑提权探针六连**（清单见 LESSONS §八「pb_hooks 职责总表」）；钩子可离线断言的契约（拒绝分支不 next / 回滚集 / 原子 SQL / finally 续链）已固化为 `npm test`（`tests/hooks/` JSVM mock harness），真 DB / realtime 行为仍走 CDP 探针
6. 可见性判断：`position: fixed` 元素（.lm-fab）offsetParent 恒 null → 用 `checkVisibility()`（§2.3）
7. 杀进程前先确认身份（CommandLine），只杀验证用实例；TaskStop 后 netstat 复查端口，子进程可能存活（§1.3/§五）
8. **容器部署（批次5⑦）**：Dockerfile 禁写 `# syntax=docker/dockerfile:1`（绕过 mirror 直连 docker.io，受限网络必炸）；docker CLI 存在≠daemon 运行，`docker compose build` 连接失败也可能 exit 0 → **必 tail 日志找 `Built`/`ERROR`**；compose up 需 :3000/:8090 空闲（与 next dev/本地 serve 互斥，二选一）；`npm run docker:up`/`docker:down`（§八.14）；镜像内 GitHub 二进制下载必走 `ARG PB_MIRROR` 前缀+重试（国内直连必掐，§八.22）；ssh 远程长构建 nohup 子shell 脱管（§八.23）；**curl 非 ASCII body 只走 `--data-binary @UTF-8文件`**（Windows argv GBK 损坏→PB 静默 400 零日志，§八.24）；上线必测**外部**超管登录（§八.25）
9. **批次6 上线加固**：认证徽章只读 `users.official`（verified=邮箱验证位，authRule `verified = true` → 未验证登录 **403 是预期**，前端按 status 给精确引导）；demo 自动登录/演示按钮/明文凭据一律经 `isLocalBackend()` 门控（生产后端不放行）；create 撞 UNIQUE 的幂等判定=core.ts `isUniqueConflict()`（PB 响应**无 "UNIQUE" 字样**，code 在 `data.<字段>.code="validation_not_unique"`，§八.17）；双地址语义=**数据面/消费面分离**：浏览器=`NEXT_PUBLIC_POCKETBASE_URL`（构建期内联，改值必重建 web）、RSC 数据拉取=`LEMO_PB_SERVER_URL`（运行时容器网络）、**文件直链 getURL 派生 RSC 内也恒走 pbPublic()（消费面=浏览器可达基址）**——容器内网名嵌进 HTML 浏览器必 ENOTFOUND=生产详情页照片全落红预设的根因（§八.41）、健康探测与数据面同源（pb().baseUrl）；生产发版=`.env`（模板 .env.production.example）+ `npm run deploy`（自动 tail 日志判读）+ DEPLOY.md §7–§10；`/api/settings` PATCH=merge、GET 对 smtp.password 脱敏 → **禁全量回发**（§八.19）
10. **批次7 运营后台 /admin**：管理员=站内账号 `isAdmin` 标记（服务器 `.env` 只放 `ADMIN_USER_EMAIL`，操作员密码永不进 env/仓库；setup 步骤6 幂等标记，或由现有管理员在「用户管理」指认）；准入=客户端**自读本人 users 行 isAdmin**（list 规则拒绝是 200-空非 403，判权不能靠拉集合看状态码，§八.2）；封禁=`isBanned`+`bannedUntil`，authRule `verified = true && (isBanned != true || bannedUntil < @now)` 到期自动放行（解封只清 bool；永久=2099 哨兵，§八.28）；公告=首页弹窗读**最新一条 pinned**（RSC 匿名读；首次展示记录按公告 id 存 localStorage）；**admin 写操作把 400(create)/404(update·delete) 一并当拒绝处理**（PB 拒绝语义三类，isNotFound 判定）；/me 入口是 authStore 快照语义（被标记后需重登才显示；/admin 直访以实时探针为准，撤权即时降级）；生产发版后闸门=DEPLOY §8.5（含提权自检五连）；批次11 内容巡查 +置顶/加精开关（admin.setPostFlag → posts updateRule ADMIN 分支=迁移 1792873600 + moderation 对 admin 放行；论坛列表服务端真分页开关=featureFlags.serverPagedForum，false 一键回旧路径）；批次12 私信+拉黑教义（featureFlags.privateMessages 一键回退；**零 mock 首例**=离线诚实空态不放假对话；realtime **宽订阅窄判断**=filter 只含不可变字段 senderId/recipientId，read/deletedFor 可变位客户端判；**无已读回执**；hide=单侧软删、admin 处置=双端软删留审计痕；拉黑**反枚举**=被拉黑者不可预查谁拉黑自己，发送 400 中文文案诚实告知；红点权威道=重挂载基线重拉 count+事件防抖重拉；举报上下文走 messages.pb.js 审计闸门路由）；批次13 运营四连修教义（后台面板**挂载即拉全量**（listUsersPaged，「先搜索才有结果」空态已废）；**封禁双层**=前端 subscribeSelfBan+BanKickListener realtime 踢出（宽订阅窄判断 filter id=本人；logout 含 out 标记防 demo 重登；login 403 文案合并式「未验证或已封禁」）+服务端 moderation 职责四拦旧 token 直写；**图片三档**=列表 640x0/详情 1080x0/灯箱原图（Lightbox 是全站唯一原图出口），uploadPhoto 入口统一 compressImageFile（GIF 与 ≤200KB 直通、webp 0.85、长边 2560、输出≥原用原）；**展柜多图**=photo maxSelect 9（posts.photo 保持 1）、PATCH 四形态（§八.37：photo= 是 REPLACE 非 append→保旧加新必须 kept fetch-blob 重传、photo- 纯文本值删除、不含键=不变）、cover.photo 选中键**持久化**而 url 派生（与 url 语义相反）；广场真分页=featureFlags.serverPagedPlaza 一键回退，本地 RSC 首屏=demoLocal 回落全量是教义内）

11. **P0 收口两条硬不变量（2026-10-22 实测立规）**：① **服务端计数一律原子 SQL**——钩子里禁 `record.getInt()+1 → save`（N=40 并发实测丢更新 42%–85%），改 `e.app.db().newQuery("UPDATE … SET x = COALESCE(x,0)+1 …").bind(…).execute()`（App 上直接挂 `db()`，**没有 `dao()`**），多处写要一起提交用 `e.app.runInTransaction(tx => …)` 且事务内只用 `tx.*`；计数列**不许改成 COUNT 派生**（热帖服务端排序 + post_views 每日清理两条硬约束，LESSONS §八.47）。② **安全闸门的判定权必须在服务端**——Turnstile **只挂注册一处**（2026-10-24 由"注册/登录/发帖"三处收窄；登录与发帖已摘），注册提交无条件发 `/api/turnstile/verify`，路由按 `TURNSTILE_SECRET` 决定放行/拒绝（空或 `<…>` 占位=降级放行，真 secret+无 token=400）；写成 `if (token) 才校验` 等于闸门不存在（§三.5）；验收断言必须是"绕过路径实测被拒"，不是"界面看得到控件"。**路由里那句 `fetch(siteverify)` 必须包 try/catch 并放宽 happy-eyeballs 判死线**——北京容器→Cloudflare 的 IPv4 握手 260–310ms 压过 Node 默认 250ms，未捕获的 `TypeError: fetch failed` 会变成 500 并让前端把"已通过验证"的用户弹成"请先完成人机验证"（§八 happy-eyeballs 条，实测默认 12/12 全灭 / 放宽后 0/12）。CF 的 token 是**一次性**的，发过 /verify 必须重挂控件换新题，否则「句柄已被占用」改完再点必死（§八 token 一次性条）。2026-11-22 工作树改为在 PB users 创建守卫中消费验证结果，页面随注册提交 token；验证服务不可达时拒绝创建。

12. **所有改动一律走「独立工作树 → 功能分支 → PR → CI → 合并」（2026-11-30 用户令；取代 2026-10-25 的「停在 git status」口径）**：
    - **禁止直接 push `main`**（含文档、一行修复）；`main` 只接受 PR 合并产生的提交。分支 push 与开 PR 属流程本体，无需逐次请示。
    - **合并到 `main`、部署上线仍需用户当轮明示**：用户就某项需求明说「落地 / 合并 / 发版」时该次动作视为已授权；历史指令（「上次让部署过」）不构成后续授权（LESSONS §七.6）。
    - **禁止在 `E:\LEMO` 主工作树做需要构建的验证**：`npm run build`、删 `.next`、`next start` 会污染用户「一键启动」脚本的 `next dev`（症状=整页无样式，LESSONS §1.1）。验证放独立工作树 + 独立端口，不占用用户 `:3000` / `:8090`。
    - 合并前 CI 必须绿；PR 描述按模板写模块、兼容性、验证证据、依赖顺序。
    - **每次确认 PR 合入 `main` 后，必须立即同步本机 `main`**。在主工作树确认当前分支为 `main`，执行 `git pull --ff-only origin main`（Fork 用 `upstream`），核对领先和落后均为 0。只执行 `git fetch` 不算完成。若分支不符、无法快进或本地改动阻挡同步，保留现场并报告原因，禁止强制重置或清理用户文件。
    - 完整条文见 [Fork 与 PR 流程](docs/CONTRIBUTING.md)（所有者不能 fork 自己仓库，以同仓库分支 + PR 等价实现）。
13. **OSS 上传一律 rclone copy 目录形（2026-10-31 立线）**：copyto 会被预检查 403「The bucket you access does not belong to you」中止（PutObject 根本没发出），文案伪装成桶归属问题、极易误诊为 RAM 策略损坏；RAM 策略改完生效有分钟级延迟、多版本看默认（LESSONS §九.1/§九.2）

14. **所有自动化测试必须全程后台运行（强制）**。适用于本地、CI、临时脚本、重试、迁移、恢复、压测和验收。禁止弹出窗口、抢焦点、打开系统浏览器、报告、安装向导或复用用户的浏览器、调试端口和个人资料。禁止自动运行桌面一键启动脚本。不能保证后台运行就停止并说明原因，禁止退回前台。
    - 浏览器仅用独立无头实例、临时 profile 和专属端口。禁用交互调试和报告自启，失败只留脱敏日志、截图和 trace。Windows 子进程显式隐藏窗口，PowerShell 使用 `-WindowStyle Hidden`。
    - 本机测试 PocketBase 必须走 `scripts/lib/test-pocketbase.mjs`。先在隔离临时库准备测试超管，每次启动前核验，缺失即失败。禁止直接启动空库或改动真实账号来消除安装页。
    - 成功、失败和中断都要回收本轮进程、端口及临时数据并复核。只清理本轮资源，禁止按进程名批量关闭。新增入口同步补后台运行回归，执行 `npm test -- tests/background.test.ts`。

15. **所有会产生真实费用的请求，必须在执行前取得用户本人明确同意。** 适用于所有智能体及其调用的工具、脚本、测试、CI、重试、批处理和定时任务，包括模型推理、联网搜索、短信、付费接口和按量计费的云资源。金额再小、只试一次也适用。
    - 发起前说明服务、用途、请求范围与次数、计费方式、预计总费用和最高费用，等待用户明确同意后才可执行。不能确认免费或无法确定费用上限时，先停下付费部分，继续可确认免费的工作。
    - 询价、指定服务商、提出预算目标、已配置密钥、账户余额、剩余额度、历史同意以及合并或发版许可，均不能代替本次付费授权。不得先试调再报备，不得自行代替用户批准。
    - 逐次取得同意。用户明确批准特定批次时，只覆盖该批次约定范围和上限内的请求。新增请求、未获批准的重试、超出范围或费用上限、下一批或下一轮定时执行，都须事先重新取得同意。自动流程默认关闭付费调用，未获同意时只走免费路径或暂停。

## 验证闸门

**所有对话默认增量验证，无需用户说「快速调整」。** 在独立功能工作树执行，按[增量验证](docs/CI.md)核对测试范围，费用、后台隔离和数据保护红线保持有效。

1. 开发时先跑改动对应的用例，再查调用方、共用数据和受影响端。连续调整同一需求只做局部验证，集中推送。用户要求等调整完毕再统一验证时按其指定时机收口。
2. 有改动后运行 `node scripts/ci-impact.mjs` 查看计划。范围扩大、同步基线、提交前重新判断整个分支和未提交差异。自动选择是最低要求，发现影响更广要补测，判断不清按全量处理。
3. 提交前执行 `git diff --check`、`git diff --cached --check` 和 `node scripts/ci-impact.mjs --check`。后者检查规则、按计划执行类型检查和 Vitest。纯文档核对链接及内容。涉及 UI、接口、移动端时仍需相应专项验证和证据，CI 承担计划中的集成与浏览器回归。原生改动另验安卓工作流。
4. 计划全量或涉及账号权限、上传防重、离线持久化、迁移、跨端数据契约、安全、公共基础设施时，按 `node scripts/ci-impact.mjs --full --check` → `npm run build` → 相关浏览器或接口验收的顺序收口，已通过的同版同环境检查不重复跑。PR 也须全量，必要时在推送前设置 `ci:full`。发版前确认目标提交的完整 CI 已通过。
5. PR 写清影响范围、已跑用例、未覆盖项与回退理由。核对所有适用检查结果。CI 失败、结果缺失或错误跳过必须先排查。只在需要修正时再次推送，禁止用跳过或降低断言消除失败。

收尾清单：在独立工作树跑完闸门 → 杀 headless 浏览器与临时服务器 → 删 %TEMP% 临时脚本/profile → 清 localStorage 测试数据 → push 分支并开 PR（CI 绿）→ 汇报 PR 链接 + `git status --short`；**不直推 `main`、未明示不合并/不发版**；不碰用户的 `:3000` dev server 与主工作树 `.next`。

每次 PR 合入 `main` 后，按红线 12 同步主工作树，汇报本地 `main` 的提交短哈希、领先数和落后数。

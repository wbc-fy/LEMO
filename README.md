# 乐模 LEMO · 3D 真实预拼装 × 个人数字展柜

模型爱好者社区的**全栈实现**。依据《LEMO 产品功能规划 V1.0》与《LEMO UI/UX 前端设计规范 V1.0》构建。

**当前进度**：**已上线自有域名 + HTTPS**（2026-10-28 阶段2 切换：`https://lemo67.com` +
`https://api.lemo67.com` · Caddy 子域名反代 · Docker Compose 四容器 · 公网 `:3000`/`:8090` 直连已收口）；
前端 26 个页面完整落地；后端 PocketBase 批次 1–14 + P0 三连 + 阶段2 全部完成——
真实账号与权限（邮箱验证注册门槛）、服务端计数与通知、realtime 实时推送、图片上传、
CMS 内容种子、敏感词硬拦截、举报闭环、中文运营后台 /admin（六面板）、
详情页贴吧化（楼层/楼中楼/@提及/吸底回复栏/回帖顶帖）、
个人资料编辑（/me/edit 头像双轨 + 全站作者资料实时联动 overlayAuthors）、
论坛列表贴吧化（服务端真分页/热帖排序/置顶加精运营）、
**私信 + 拉黑**（全双工会话 realtime · 双方独立隐藏 · 举报上下文审计闸门 · 黑名单双向拒发）、
**运营体验四连修**（后台挂载即拉全量 · 封禁即时踢出=realtime 踢 + 服务端拦双层 ·
图片三档缩略 + 上传压缩 + 灯箱查看原图 · 展柜多图 ≤9 张 + 用户选封面 · 广场真分页）、
**贴吧式图片整改**（YARL 灯箱引擎 · 详情页限高自适应不裁 · 1080x0 详情档 · 三档教义收口）、
**批次14 四连**（帖子多图 ≤9 张 + 自选封面 · 发帖自动草稿=本机快照与服务器草稿双写 ·
每件展品一个公开分享页 · 首页铃铛未读徽标）、
**真 3D 分件资产接入**（lm01 = Blender 手工拆 234 件真 glTF，装配改「一件一步」共 234 步）、
**通知已读游标上服务端**（新集合 `user_prefs`，换设备不再重报未读）、
**异地备份已上线**（rclone sidecar 每日增量推阿里云 OSS · 30 天恢复窗口 · 内网零流量费）、
**上线加固二连**（Turnstile 人机验证接入=闸门判定权在服务端，2026-10-24 收窄为只挂注册 · 服务端计数改原子 SQL，
N=40 并发实测零丢更新）、
**生产只显示真实数据**（mock 垫底仅限离线回落与本地演示；私信域零 mock——离线诚实空态）。

## 成果一览（版本里程碑）

| 版本 | 里程碑 |
|---|---|
| v0.1.0 | 前端首版：13 页面、双核心交互骨架（首页三标签 / 3D 工作台 / 数字展柜）、设计 Token 与参数集中管理 |
| v0.2.0 | M2–M4：three.js **真实 3D 工作台**（程序化零件 + 装配计划）、**PocketBase 后端接入**（数据层重构为 `api/` 九模块）、react-hook-form + zod 表单体系、Radix UI 可访问性底座 |
| v0.3.0 | 展柜实体收藏增强：状态四值化、关键词搜索、排序（录入时间/入手价格）、入手价格全链路 |
| v0.3.1 | 后端地基修复：`pb_migrations/` 入库成为 **schema 唯一真相源**，setup.mjs 降级为数据引导 |
| v0.4.0 | 用户体系与权限（批次2+3）：真实注册/登录、8 集合写规则收紧、评论独立集合、藏品/帖子改删、photo 图片上传（两步写范式） |
| v0.5.0 | 社交数据闭环（批次4）：follows 关注体系、likes/views **服务端真实计数**、通知服务端生成、**realtime SSE 实时推送** |
| v0.6.0 | CMS 与部署（批次5）：orgs/ad_slots/post_views 三集合、**内容种子迁入**（12 帖 + 5 机构 + 16 评论 + 8 通知 + 1 广告位）、通知聚合去重 + 取消撤回、匿名浏览计数、photo UI 全接线、**Docker 一键全站** |
| 批次6 | 上线加固包：邮箱验证注册门槛（SMTP 中文模板）、敏感词服务端硬拦截、帖子/评论举报双入口闭环、生产部署编排（compose 参数化 + deploy.mjs 日志判读）+ **公网首部署**（阿里云轻量 2C2G） |
| 批次7 | **中文运营后台 /admin**：概览/举报处置/敏感词/用户管理（封禁到期自动解封 · 管理员指认）/内容巡查/站点公告六面板；guard 钩子守 users 特权三字段（isAdmin/official/verified 静默回滚）；首页公告横幅 |
| 批次8 | **全站 mock 垫底清理**：`core.demoLocal()` 门控五域 17 处——生产远程一律只出真实数据（miss/查询失败 → 诚实空态），mock 仅离线回落与本地演示；生产 DB 种子行 30 行一次性清理（删后不复活） |
| 批次9 | **帖子详情页贴吧化**：楼层（N=index+2 · 楼主徽章）/ 楼中楼（>3 折叠）/ @提及通知 / 只看楼主 / 吸底快速回复栏（移动 safe-area · 桌面限宽）；回帖顶帖（lastReplyTime+repliesCount 钩子）+ 删楼层级联撤通知；作者名链 /u/[handle] |
| 批次10 | **个人资料编辑（骨架）**：/me/edit 表单（昵称/签名/性别/地区 + 头像双轨=真图上传 5MB·mime 双检 / CoverPicker 预设）；`overlayAuthors` 读时作者覆盖——改名换头像历史内容全站实时联动（贴吧语义）；guard 三职责（+handle 不可改回滚 + name/bio 敏感词改值才查）；入口修复 ×3（「编辑资料」死循环终结） |
| 批次11 | **论坛列表贴吧化**：服务端真分页（`getPostsPaged` + ForumFeedLoader「加载更多」，`serverPagedForum` 一键回退）+ 热帖排序 + 置顶/加精（posts updateRule ADMIN 分支 + moderation 特权回滚兜底 + /admin 巡查开关）+ PostItem 贴吧紧凑行（[顶][精][图文] 徽章 · 回复/浏览数同规格小字）+ 精华筛选 chip；adInsertIndex 死配置清理 |
| 批次12 | **私信 + 拉黑**：private_messages/user_blocks 两集合 + moderation 第三职责（拉黑双向校验先于敏感词，文案区分拒收方向）+ messages.pb.js 三数据路由（read 结构性只动己方行 / hide 单侧软删·admin 双端留审计痕 / message-context **审计闸门=必须存在关联举报**）；前端零 mock 首例、realtime 宽订阅窄判断、无已读回执、拉黑反枚举、`privateMessages` 一键回退；举报全链接通（ReportSheet/ReportsPanel「查看上下文」「隐藏并处置」/me 举报记录三分支） |
| 批次13 | **运营体验四连修**（双会话并行协作首例）：①后台用户面板挂载即拉全量（listUsersPaged 真分页，空白主诉根治）；②封禁即时生效双层——BanKickListener realtime 踢出（logout+toast+跳登录）+ moderation 第四职责拦旧 token API 直写（400「账号已被封禁」，到期自动放行）；③图片数据流——photo 三集合 thumbs 640x0/1080x0 迁移 + uploadPhoto 入口统一 canvas 压缩（webp 0.85 实测 78% 压缩率，GIF 直通保动图）+ Cover 懒加载 + Lightbox 全屏查看原图 + 广场服务端真分页（`serverPagedPlaza` 一键回退）；④展柜多图——photo maxSelect=9（实体+虚拟同批）+ MultiPhotoPicker 点图设封面（cover.photo 选中键持久化）+ 详情主图 contain「显示不全」根治 + 缩略条切换 + clearPhoto 复活 bug 与编辑不显旧图 bug 同批修复；P-I3 探针定音 PB 多文件 PATCH 四形态（§八.37） |
| 批次14 | **贴吧式图片整改**：YARL 灯箱引擎替换自研（Zoom/Counter 插件、Radix Dialog 叠层焦点栈正确）+ Cover maxHeight 限高自适应变体（竖图完整显示不裁）+ 详情页 1080x0 档进帖域数据链 + 展柜主图自适应根治 |
| P0-1 | **异地备份上线**：rclone sidecar 容器每日增量推阿里云 OSS（DB 备份 30 天滚动 + 图片永久）、RAM 最小权限策略、内网 endpoint 零流量费、生命周期自动清理；部署从双容器升级为三容器 |
| P0-2 | **Turnstile 人机验证**：注册/登录/发帖三处接入（`@marsidev/react-turnstile` + 服务端 `siteverify` 路由）；构建期 sitekey 与运行期 secret 双段注入；无密钥=降级放行不误伤本地开发。复核实锤原实现「有 token 才校验」可被静默绕过 → 判定权收回服务端，占位符按未配置处理（避免假 secret 把全站登录锁死）；**2026-10-24 按用户要求收窄为只挂注册一处**（登录/发帖的控件与校验调用已删，路由保留）；已知边界：裸打 PB API 不受本闸门约束 |
| P0-3 | **服务端计数原子化**：likes/views/repliesCount 从 JS 读-改-写改为 raw `UPDATE … SET x = COALESCE(x,0)±1`（`e.app.db().newQuery()`），浏览去重行与计数同事务提交；A/B 并发探针（40 账号并发打同一帖）实测旧路径丢更新 42%–85%、新路径 40/40/40 全中；计数列保留（热帖服务端排序 + post_views 每日清理决定不能改走 COUNT） |
| 运维加固 | **备份第二介质 + 凭据守卫**：rclone 循环加 R2 冷备分支（`R2_BUCKET` 留空即跳过，待开通）堵住"OSS 与服务器同账号一起丢"；entrypoint upsert 前校验 `SUPERUSER_EMAIL` 形态，防 `.env` 拼行时把超管密码回显进容器日志 |
| 批次14 四连 | **帖子多图 + 自动草稿 + 展品分享 + 未读徽标**：①发帖 ≤9 张 + 点图设封面（展柜那套 `MultiPhotoPicker`/`usePhotoEditState` 平移到帖子域，顺带修掉共享 hook 的「编辑即重置封面」真 bug）；②不明原因退出不再吃掉写过的字——字段防抖 1.5s 写本机快照、停输 20s 且指纹变了才 upsert 服务器 `status=draft` 行，**图片明确不进草稿并两处诚实说明**，草稿箱按 `modNote` 有无区分「未提交 / 已退回」；③每件实体藏品一个公开详情页 `/u/[handle]/collectibles/[id]`；④首页铃铛未读徽标（服务端 count + 事件防抖重拉） |
| 预拼装 3D 资产线 | Blender 手工分件定稿 **234 件 / 105,122 面**（不标水口、不做板件视图，整体冻结）→ lm01 接入真 glTF：`public/models/lm01/parts.glb` 4.35 MB / 234 节点 / 32 材质；导出管线 `scripts/blender/export_parts.py`（修轴序双换 + `--budget` 放宽单件面数）；前端 `realAssets.ts` **按 GLB 顶层节点取件**（按 mesh.name 收会整件漏掉多材质零件 = 234 只收到 206 的根因），装配改「一件一步」共 234 步；视口 PC 按住滚轮平移 / 移动端双指；业务真相源 [docs/BUILD.md](docs/BUILD.md) |
| 体验二连 | **图片切换提速**（主图一律吃 1080x0 详情档 + 所有主图右上角「查看原图」，灯箱仍是全站唯一原图出口）· **通知已读游标上服务端**（新集合 `user_prefs` + UNIQUE(ownerId)，换设备不再把历史通知当新未读重报） |
| 阶段2 | **域名 + ICP 备案 + HTTPS 切换上线**（备案 = 全站基建总堵头，2026-10-28 解除）：Caddy 子域名分流 `api.*`→PocketBase / 主域→Next（**刻意不用路径分流**，否则吃掉 Next 自己的 `/api/turnstile/verify` 让注册静默失败），`profiles: ["proxy"]` 门控使本机开发零污染；PocketBase `settings.trustedProxy` 按 0.40 真实形状 `{headers, useLeftmostIP:false}` 由 env 注入（匿名浏览去重不再全员折叠成反代 IP，四发对照实测）；Caddyfile **刻意不写 `encode`**——压缩会把 PB realtime 的 SSE 攒进缓冲区且零报错；随后 `HOST_BIND` 默认 `127.0.0.1` 收口公网 `:3000`/`:8090`（不收 = 直打 8090 可自填 XFF 伪造浏览去重键）；2C2G 加第四个服务的代价实测 caddy 21.66 MiB / 1.25% |

## 技术栈

- **前端**：Next.js 15（App Router）+ React 19 + TypeScript + Radix UI + react-hook-form / zod
- **3D**：three.js + @react-three/fiber + @react-three/drei + zustand
- **后端**：PocketBase v0.40.5 单二进制 —— 18 业务集合（含 2026-10-27 新增 `user_prefs`）+ users 认证集合、45 条迁移、7 个 pb_hooks 服务端事件脚本
- **部署**：Docker Compose 四容器（pocketbase + web + backup + caddy）；**已上线自有域名 + HTTPS**（`https://lemo67.com` / `https://api.lemo67.com`，阿里云轻量 2C2G，公网 `:3000`/`:8090` 直连已收口）；rclone sidecar 每日增量推阿里云 OSS 异地备份（30 天恢复窗口）

## 快速开始

### 方式 A：Docker 一键全站（推荐体验完整形态）

```bash
npm run docker:up     # pocketbase(:8090) + web(:3000) + backup，迁移/钩子/演示账号/种子全自动
                      # caddy 反代由 .env 的 COMPOSE_PROFILES=proxy 门控——本机不带该值即完全跳过
npm run docker:down   # 停止（数据卷保留）
```

### 方式 B：本地开发

```bash
npm install
npm run pb:serve      # 终端1：PocketBase (:8090)，启动即自动应用迁移与钩子
npm run pb:setup      # 首次：集合校验 + 演示账号 + 种子归属收敛（幂等可重跑）
npm run dev           # 终端2：前端 (:3000)
```

- 演示账号 `demo@lemo.local / demo12345678`；首访自动演示登录**仅本地环境放行**
  （`isLocalBackend()` 门控，生产不放行），可随时注册真实账号切换
- 前端默认 `auto` 模式：自动探测 `/api/health`，可达走真实数据、不可达整体回落
  mock + localStorage（弱网/离线不白屏）；后端晚启动也会自动切入远程模式。
  远程模式接通后**只显示真实数据**：mock 垫底仅限「离线回落」与「本地演示」
  两种场景（`demoLocal()` 门控），生产查询失败/无内容 → 诚实空态
- ⚠️ `next dev` 运行期间勿跑 `npm run build`（共用 .next 互污）；部署细节见 [docs/DEPLOY.md](docs/DEPLOY.md)
- ⚠️ `NEXT_PUBLIC_POCKETBASE_URL` 是构建期内联（须填浏览器可达地址），改值要重新构建

## 后端架构（三真相源）

```
backend/
  pb_migrations/   # ★ schema 唯一真相源（45 条迁移，serve 启动自动应用；加/改字段只写这里）
  pb_hooks/        # ★ 服务端事件真相源（JSVM，7 脚本）：
                   #   interactions.pb.js —— 点赞/收藏计数 ±1（原子 SQL）、通知聚合去重、取消互动撤回通知
                   #   notifier.pb.js     —— 评论/关注通知服务端生成 + 删除时精确撤回 + 顶帖计数（原子 SQL）
                   #   counters.pb.js     —— 匿名浏览计数（去重行+自增同事务）+ 每日清理旧行
                   #   moderation.pb.js   —— 敏感词硬拦截 + posts 特权/计数五字段守卫 + 私信拦截 + 封禁写拦截（四职责）
                   #   guard.pb.js        —— users 特权三字段守卫 + handle 回滚 + name/bio 敏感词（三职责）
                   #   messages.pb.js     —— 私信三数据路由（read/hide/admin-context 审计闸门）
                   #   lifecycle.pb.js    —— 帖子生命周期：状态转移通知作者（kind=system）+ 回收站 30 天到期清理
  setup.mjs        # 数据引导：集合校验 + 演示账号 + 种子归属收敛 + 运营管理员标记（不管 schema）
```

- **内容种子**：12 帖 / 5 官方机构 / 1 广告位 / 16 评论 / 8 演示通知随迁移入库
  （legacyId 判重，幂等可重跑），只服务本地/新环境；**生产 DB 种子行已于上线后
  一次性清理**（删后不复活：种子迁移不重跑、setup 不建内容行）
- **权限模型**：读公开、写需登录且限本人（`ownerId = @request.auth.id`）、
  CMS 内容仅超管可写；通知私有化（仅接收者可见）；管理员（`isAdmin` 标记）
  跨权处置举报/敏感词/用户/巡查/公告，封禁到期自动放行（authRule 时间条件，无需 cron）
- **服务端权威计数**：likes/views 只能走钩子/自定义路由，客户端零直写；
  UNIQUE 索引兜底幂等（互动 / 拼装会话 / 浏览记录）
- **realtime**：通知与评论 SSE 实时推送（create/update/delete 三事件，前端合并渲染，
  反复赞·取关通知列表始终 1 条且实时增删）

## 前端数据层（src/lib/api/）

barrel + core 内核 + 十一域模块（users / posts / orgs / cabinet / build /
interactions / notifications / follows / reports / admin / messages），全站唯一取数入口：

- **读取教义（批次8 修订）**：读 = 远程行（权威，legacyId 映射回前端稳定 id）+
  localStorage 副本（本机副本）；**mock 垫底仅限「离线回落」或「本地演示」**
  （`core.demoLocal()` = `isLocalBackend() × 演示会话/RSC 旁路`，生产恒 false）——
  生产远程 miss/查询失败 → 诚实空态（`[]`/undefined → 页面既有 notFound 自然 404），
  不回落 mock
- **契约边界**：远程行经 zod（`schemas.ts`）逐行校验，坏行丢弃不崩页；
  `types.ts` 仍是唯一数据契约
- **legacyId 约定**：客户端生成稳定 ID，发布后 URL 与本地引用立即稳定，
  无需等服务器分配（规范 §04.2）
- **图片两步写**：数据行走 JSON → photo 单字段 FormData 上传；photo 字段是图片
  唯一真相源，url 为前端视图字段不入库（防服务器地址变更留死链）

## 目录结构（对应设计规范 §10.1）

```
src/
  app/                          # 26 个页面
    page.tsx                    # 首页：发现 / 论坛 / 官方（三标签）+ 置顶公告横幅
    build/page.tsx              # 预拼装型号列表
    build/[modelId]/page.tsx    # 3D 工作台（全屏，隐藏底部导航）
    cabinet/page.tsx            # 我的数字展柜
    login/page.tsx              # 注册 / 登录 / 退出
    verify/page.tsx             # 邮箱验证确认页（注册门槛）
    publish/page.tsx            # 发布 / 编辑帖子（?edit=<id>）
    posts/[id]/page.tsx         # 统一帖子详情（广场/论坛共用，评论 realtime）
    notifications/page.tsx      # 通知（realtime 实时增删）
    messages/page.tsx           # 私信会话列表（批次12：未读徽标 · realtime 重拉）
    messages/[userId]/page.tsx  # 聊天页（全屏吸底输入栏 · 隐藏/举报 · 拉黑置灰）
    official/[slug]/page.tsx    # 官方机构主页（CMS 内容）
    u/[handle]/page.tsx         # 玩家公开主页与展柜
    u/[handle]/collections/[id] # 公开收藏集
    u/[handle]/collectibles/[id] # 单件实体展品公开页（批次14：可分享链接）
    me/page.tsx                 # 我的（edit / favorites / follows / likes / posts / drafts / reports / blocks 子页）
    me/edit/page.tsx            # 编辑资料（批次10：表单 + 头像双轨，handle 只读）
    admin/page.tsx              # 运营后台（六页签，isAdmin 客户端门控 + 服务端规则双保险）
    layout / loading / error / not-found   # 骨架与全局状态
  components/
    ui/                         # 基础组件（Button/Tabs/Sheet/Toast/状态组件…）
    post/                       # 帖子统一组件
  features/
    feed/                       # 广场/论坛内容卡片、首页三面板
    cabinet/                    # 展柜视图、藏品录入、收藏集编辑器
    build/                      # 型号列表、3D 工作台组件族（动态加载）
    auth/                       # 认证表单与 useAuth 三态门控
    notifications/ official/ profile/ messages/   # messages=私信九组件（批次12）
  lib/
    types.ts                    # 全局数据契约（对应规划 §08 核心对象）
    schemas.ts                  # zod 行级校验（远程数据契约边界 + 枚举迁移映射）
    config.ts                   # ★ 业务参数集中地（导航/板块/状态/开关/存储键）
    pocketbase.ts               # SDK 单实例 + health 探测 + 会话管理
    api/                        # ★ 数据访问层（barrel + core + 十域模块）
    formSchemas.ts              # 表单校验 schema（react-hook-form resolver）
    mock/                       # 演示数据（仅离线回落与本地演示；生产远程禁垫底）
  styles/
    tokens.css                  # ★ 设计 Token（颜色/间距/圆角/字体，规范 §02–03）
    globals.css                 # 重置与布局基础
    components/                 # 通用组件样式（模块化，规范 §04）
```

## 参数修改指南（模块化）

| 想改什么 | 去哪里改 |
|---|---|
| 颜色 / 圆角 / 间距 / 字号 | `src/styles/tokens.css` |
| 底部导航、首页标签、论坛板块 | `src/lib/config.ts` |
| 藏品状态文案、展柜布局档位 | `src/lib/config.ts` |
| 工作台播放速度、自动播放节奏 | `src/lib/config.ts → buildConfig` |
| 广告策略（广场开/论坛关） | `src/lib/config.ts → featureFlags` |
| 上传限制（大小/MIME，与迁移同步改） | `src/lib/config.ts → uploadConfig` |
| 后端模式 / PB 地址 / 演示账号 | `src/lib/config.ts → apiConfig` |
| 离线回落与本地演示数据（生产禁垫底） | `src/lib/mock/*.ts` |
| 集合 schema / 索引 / 规则 | `backend/pb_migrations/`（新增迁移，不改旧文件） |
| 服务端事件（计数/通知/撤回/敏感词拦截/特权守卫） | `backend/pb_hooks/`（改后必须重启 serve） |

## 已实现功能清单

**双核心**

- 3D 工作台：真实渲染（程序化零件几何 + 装配计划）、快速/自由模式、1×/2×/4× 变速、
  上一步/跳过（同步装配状态）、时间轴拖拽恢复任意步骤快照、零件编号与水口标注、
  爆炸视图、自动存档与断点恢复、完成徽章 → 发放虚拟收藏写入展柜
- 数字展柜：实体/虚拟/收藏集严格分区不合并计数、状态四值筛选、关键词搜索、
  排序（录入时间/入手价格，偏好持久化）、三布局（网格/画廊/紧凑）、
  藏品录入最短任务流（拍照 → 名称 → 状态 → 保存，草稿自动保留）、
  收藏集纵向模块编辑（标题/段落/藏品组/横幅/分隔线）+ 排序 + 预览=发布效果

**社区与账号**

- 真实注册/登录/退出（会话持久化；注册门槛=邮箱验证，首访自动演示登录仅本地环境）；
  个人主页与公开展柜、关注/粉丝体系与列表页、六路真实统计
- 发帖/编辑/删除：板块选择、预设渐变封面或真实照片上传（mime/5MB 前后端双重预检）、
  编辑三态（新图替换 / 改用预设清空 / 保留原图）
- 评论：独立集合、发表/删除（本人隔离）、realtime 免刷新出现
- 互动：点赞/收藏（服务端真实计数）、匿名浏览计数（同人同日只计一次，登录与游客均可）
- 通知：服务端生成、按 (接收者,类型,行为人[,帖子]) 聚合去重、取消互动实时撤回
- 官方：机构主页（厂商/店铺/工作室/活动四类 + 认证标识 + 公告），CMS 内容全服务端种子

**安全与运营（批次6–8）**

- 注册门槛 = 邮箱验证（未验证登录 403 精确引导 + 重发验证邮件入口）；
  内容安全 = 服务端敏感词硬拦截（发帖/评论命中即拒，文案回显表单保留）
- 举报闭环：帖子/评论双入口（7 类原因 + 补充说明）→ 处置状态在「我的举报记录」对举报人可见
- **中文运营后台 `/admin`**（站内账号打 isAdmin 标记，超管凭据绝不进浏览器）：
  概览（统计卡 + 近 14 天新增趋势）· 举报处理（驳回/处置/删除内容并处置）·
  敏感词增删（即时生效）· 用户管理（邮箱验证/官方认证/管理员指认三开关 +
  封禁选时长、到期自动解封）· 内容巡查（删任意帖/评论）· 站点公告
  （首页顶部横幅展示最新置顶公告，用户可关闭、按条记忆）
- **生产数据诚实性（批次8）**：全站 mock 垫底拆除——生产一律只显示真实数据，
  内容删除/查无 → 诚实空态或 404；演示内容仅限离线回落与本地演示
  （`demoLocal()` 门控，生产 demo 壳账号登录也不放行垫底）

**规范与可用性**

- 四入口底部导航（六大模块 ≠ 六个按钮）；3D 工作台与发布页自动全屏
- 论坛流无商业广告；广场广告位强制「广告/赞助」标识（数据层双保险）
- 页面五种状态：骨架屏加载 / 空状态 / 错误说明+重试 / Toast 成功反馈 / 未同步提示
- 触控目标 ≥44px、WCAG AA 对比度、状态不只靠颜色、读屏标签、
  减少动态效果偏好、桌面 ≥1200px 限宽 1160px、底部安全区适配

## 当前边界

- 3D 预拼装：**lm01 已接入真分件 glTF**（234 件 / 4.35 MB，`public/models/lm01/parts.glb`，
  导出管线 `scripts/blender/export_parts.py`，业务真相源 [docs/BUILD.md](docs/BUILD.md)）；
  **未收口**——其余型号（lm02/lm03）仍是程序化 `RoundedBox` 色块、GLB 随 web 镜像从 `public/`
  直出（OSS+CDN 未接；备案总堵头已于 2026-10-28 解除，属可选优化）、4.35 MB 超 BUILD §2
  阶段7 自设的「单个 GLB ≤3 MB」闸门（首访实测 2.76s，待你定"放宽闸门"还是"上 meshopt"）
- 站内交易/支付、AI 自动识别板件、复杂拟真失败模拟（白痕/断件）、
  自助广告竞价 —— 规划文档明确不做
- 部署形态 = **已上线自有域名 + HTTPS 内测**（2026-10-19 首部署走 IP:端口；**2026-10-22 P0-1
  异地备份上线**：rclone sidecar 每日推阿里云 OSS，30 天恢复窗口；**2026-10-28 阶段2 切换上线**
  = Caddy 反代 + Let's Encrypt 证书 + `trustedProxy`，随后收口公网 `:3000`/`:8090`），
  运营注意事项见 [docs/OPERATIONS.md](docs/OPERATIONS.md)，切换六步与七条闸门见
  [docs/DEPLOY.md §9](docs/DEPLOY.md)
- **阶段2 切换当晚留的三条未验**（只有真人/真账号能验，别当已完成）：① **真实注册闭环**
  —— Turnstile 的 hostname 白名单只在"从新域名发出的 token"上触发，那发 400/403 证明不了它；
  ② **验证邮件实发**一封（`appURL` 已由 setup 日志直出）；③ **realtime 双人广播**
  —— 只验了 SSE 通道不被反代缓冲，没做"A 发评论 B 即刻见"
- **合规两件**：ICP 号签发后 30 天内做**公安备案**；页脚挂 ICP + 公安双号

## 项目文档

| 文档 | 内容 |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | 逐版本成果日志（v0.1.0 → 批次14 四连 / 3D 分件资产 / P0 三连 / 阶段2 域名上线，含每批验证闸门与生产发版实录） |
| [docs/DEPLOY.md](docs/DEPLOY.md) | 部署手册（Docker / 裸机替代 / 环境变量表 / 备份 / 故障排查；**§9 = 阶段2 六步落地 + 七条上线闸门**） |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | 生产运维注意文档（速查：凭据管理 / 发版闸门 / 备份 / 安全面 / 症状→排查） |
| [docs/LESSONS.md](docs/LESSONS.md) | 坑记录（唯一活文档：症状 → 根因 → 对策，同一个坑只踩一次） |
| [docs/TODO.md](docs/TODO.md) | 待做清单（未开工项 + 每条的触发条件；没到触发条件就不做） |
| [CLAUDE.md](CLAUDE.md) | 工作守则（高频红线 / 验证闸门 / 新增字段 checklist） |
| docs/*.docx | 《LEMO 产品功能规划 V1.0》《LEMO UI/UX 前端设计规范 V1.0》原件 |

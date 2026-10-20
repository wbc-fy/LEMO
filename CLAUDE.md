# LEMO（乐模）— Claude 工作守则

Next.js 15 App Router + React 19 + TypeScript + Radix UI + react-hook-form/zod + PocketBase（本地 `backend/`）。
注释、文档、CHANGELOG 均用中文。项目追求：**同一个坑只踩一次，每次迭代越来越快。**

## 核心机制：经验文档（必读必写）

- **`docs/LESSONS.md`（坑记录）是唯一活文档**：
  - 动手前读相关小节（环境/构建 → §一，浏览器验证 → §二，表单/zod → §三，加字段 → §四 checklist）
  - **踩到新坑，解决后当场追加条目**（症状 → 根因 → 对策，≤10 行）；高频致命坑同步一句摘要到本文件
- 迭代成果记 `CHANGELOG.md` 顶部小节；`package.json` 版本号不动

## 高频红线（详见 LESSONS.md 对应章节）

1. **`next dev` 运行中禁止 `npm run build`**（共用 .next 互污 → chunk 404 → 页面未水合"假死"，一切点击无响应却像产品 bug）；构建/验证前先查 :3000 端口占用者身份（§1.1）
2. **浏览器自动化验证先体检再断言**：chunk 200 + `window.next` 存在 + 干净 profile；症状诡异先抓 Network，误诊两轮就换诊断层级（§2.1/§2.2/§七）
3. **formSchemas.ts 禁用 `z.preprocess`**（resolver 输入变 unknown，炸 useForm 泛型）；宽容输入用 union + submit 侧归一化 NaN（§3.1/§3.2）
4. **新增字段必走 §四 11 站 checklist**（types → config → schemas → formSchemas → hook → UI → mock → api 序列化 → api 直读容错 → pb_migration → CHANGELOG）；枚举迁移映射只写 schemas.ts 一处；**schema 改动只写迁移**（v0.3.1 起 setup.mjs 不管 schema，只管引导/演示账号）
5. `backend/*` 入库 = setup.mjs（引导）+ **pb_migrations/（schema 唯一真相源，v0.3.1 翻转）**+ **pb_hooks/（服务端事件真相源，批次4：计数/通知钩子；批次6：+moderation 敏感词拦截；批次7：+guard users 特权字段守卫；批次9：notifier 楼层化——顶帖计数先行独立于通知成败（app.save 不触发 Request 系，与 moderation 零互踩）、删楼层级联=遍历子行 app.delete 重入各自撤回减数、lastReplyTime 不回退、前缀 `srv_<行id>` 撤回通知、@提及 `_m<handle>` 后缀行；批次10：guard 三职责——特权守卫之外 +handle 纳入 update 回滚集（D4 不可改，除超管外**含管理员**一律回滚）+name/bio 敏感词**改值才查**（超管/isAdmin 豁免，拒绝分支 throw 不 next=§八.20 例外同款，头注释「无拒绝分支」已改写）；批次11：moderation 双职责——敏感词之外 +posts 特权/计数五字段守卫（pinned/essence/likes/views/repliesCount：create 压制默认值、update `record.original()` 改值续行静默回滚，admin 判定 e.auth.getBool("isAdmin") 实时读 DB，堵作者直 PATCH 计数洞=updateRule 放宽 ADMIN 分支的对偶兜底）**）+ Dockerfile/entrypoint.sh（批次5⑦ 容器部署，*.sh 走 .gitattributes 强制 LF）；exe/pb_data/pb.zip 仍忽略；**加/改字段只写迁移，setup.mjs 禁止再建集合**（防双真相源漂移，详见 §六.1）；setup.mjs 职责=演示账号+**种子归属收敛**（CMS 内容种子本体在迁移 1792528003，fresh 环境迁移先于账号执行→u1 归属暂存、setup 第4步 PATCH 收敛到 demo 真实 id）；共 **15 集合**（批次5 +orgs/ad_slots/post_views，批次6 +reports/sensitive_words，批次7 +announcements；setup 的 REQUIRED_COLLECTIONS 校验清单保持 14 = 发版日志闸门文案「✓ 14 个业务集合齐备」不动）；通知聚合语义：like/fav 按 (ownerId,kind,actorId,postId) 四元组、follow 按 (ownerId,kind,actorId) 三元组聚合去重，**评论不聚合**（legacyId=`srv_<评论id>` 精确撤回）；JSVM API 以 `backend/pb_data/types.d.ts` 为准，别凭记忆写（类名 JSONField 全大写）；pb_hooks 四铁律：改钩子必须重启 serve、同(事件,集合tag)全局仅一个注册生效、handler 必须自包含内联、**handler 必须 `finally{e.next()}` 续钩子链**（否则核心 realtime 广播被截断→本集合 CREATE/DELETE 永不广播、零日志，realtime 假死）（§八.8）；唯一例外=moderation 拒绝分支 throw 不 next（Request 链拒绝无广播义务，§八.20）；**users 特权三字段（isAdmin/official/verified）无字段级写权限，全靠 guard.pb.js「改值续行」静默回滚保护（`record.original()` 取原值 set 回后照常 e.next()；回滚基准不是 originalCopy；撤权即时生效=e.auth 每请求实时读 DB）——改 users 写规则或 guard 必跑提权探针**六连**（五连=自提 isAdmin 回滚/注册压特权字段/自我解封拦截/普通 token PATCH official 回读 false/guest 拉词表 200-空，§八.26–28；第六连=批次10 敏感词改值才查三步+handle 回滚普通与 admin 双探针+注册违规名 400）**
6. 可见性判断：`position: fixed` 元素（.lm-fab）offsetParent 恒 null → 用 `checkVisibility()`（§2.3）
7. 杀进程前先确认身份（CommandLine），只杀验证用实例；TaskStop 后 netstat 复查端口，子进程可能存活（§1.3/§五）
8. **容器部署（批次5⑦）**：Dockerfile 禁写 `# syntax=docker/dockerfile:1`（绕过 mirror 直连 docker.io，受限网络必炸）；docker CLI 存在≠daemon 运行，`docker compose build` 连接失败也可能 exit 0 → **必 tail 日志找 `Built`/`ERROR`**；compose up 需 :3000/:8090 空闲（与 next dev/本地 serve 互斥，二选一）；`npm run docker:up`/`docker:down`（§八.14）；镜像内 GitHub 二进制下载必走 `ARG PB_MIRROR` 前缀+重试（国内直连必掐，§八.22）；ssh 远程长构建 nohup 子shell 脱管（§八.23）；**curl 非 ASCII body 只走 `--data-binary @UTF-8文件`**（Windows argv GBK 损坏→PB 静默 400 零日志，§八.24）；上线必测**外部**超管登录（§八.25）
9. **批次6 上线加固**：认证徽章只读 `users.official`（verified=邮箱验证位，authRule `verified = true` → 未验证登录 **403 是预期**，前端按 status 给精确引导）；demo 自动登录/演示按钮/明文凭据一律经 `isLocalBackend()` 门控（生产后端不放行）；create 撞 UNIQUE 的幂等判定=core.ts `isUniqueConflict()`（PB 响应**无 "UNIQUE" 字样**，code 在 `data.<字段>.code="validation_not_unique"`，§八.17）；双地址语义：浏览器=`NEXT_PUBLIC_POCKETBASE_URL`（构建期内联，改值必重建 web）、RSC=`LEMO_PB_SERVER_URL`（运行时容器网络）；生产发版=`.env`（模板 .env.production.example）+ `npm run deploy`（自动 tail 日志判读）+ DEPLOY.md §7–§10；`/api/settings` PATCH=merge、GET 对 smtp.password 脱敏 → **禁全量回发**（§八.19）
10. **批次7 运营后台 /admin**：管理员=站内账号 `isAdmin` 标记（服务器 `.env` 只放 `ADMIN_USER_EMAIL`，操作员密码永不进 env/仓库；setup 步骤6 幂等标记，或由现有管理员在「用户管理」指认）；准入=客户端**自读本人 users 行 isAdmin**（list 规则拒绝是 200-空非 403，判权不能靠拉集合看状态码，§八.2）；封禁=`isBanned`+`bannedUntil`，authRule `verified = true && (isBanned != true || bannedUntil < @now)` 到期自动放行（解封只清 bool；永久=2099 哨兵，§八.28）；公告=首页横幅读**最新一条 pinned**（RSC 匿名读；关闭记忆按公告 id 存 localStorage）；**admin 写操作把 400(create)/404(update·delete) 一并当拒绝处理**（PB 拒绝语义三类，isNotFound 判定）；/me 入口是 authStore 快照语义（被标记后需重登才显示；/admin 直访以实时探针为准，撤权即时降级）；生产发版后闸门=DEPLOY §8.5（含提权自检五连）；批次11 内容巡查 +置顶/加精开关（admin.setPostFlag → posts updateRule ADMIN 分支=迁移 1792873600 + moderation 对 admin 放行；论坛列表服务端真分页开关=featureFlags.serverPagedForum，false 一键回旧路径）

## 验证闸门（顺序固定）

```
npx tsc --noEmit  →  npm run build  →  浏览器 CDP 验证（先体检！）
```

收尾清单：杀 headless 浏览器与临时服务器 → 删 %TEMP% 临时脚本/profile → 清 localStorage 测试数据 → `git status --short` 向用户汇报改动（**不主动 commit**）。

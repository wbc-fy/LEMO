# P1-B 正式语料审核材料（2026-12-09）

> 用途：给所有者逐篇批准/退回用。**本材料不代替批准，也未修改 `services/knowledge/corpus/authorizations.json`**。
> 核对方式：每篇与主站当前代码/迁移/配置逐条比对（只读）。凡"未经验证"或"过期"的都单列并给建议。
> 批准后：按逐篇结果生成授权记录 → 正式模式导入 → 重跑 keyword / vector / hybrid。

## 0. 总览

| 项 | 值 |
| --- | --- |
| 文档数 | 20（`docs/help/*.md`） |
| 与代码一致 | 16 篇可直接批准 |
| 需修订后再批准 | 4 篇（见 §2） |
| 建议退回（内容不足/无法核验） | 0 篇 |
| 语料目录 | `docs/help/`（formal 模式唯一允许的根） |

## 1. 逐篇核对

### 1.1 `publish-note.md` — 发布笔记

- **哈希**：`0733fc1b40cc14372094edd8fa6e9fecdbd246451f6dad610406dec9cf87fffa`
- **核心事实**：入口=底部导航「+」→发布笔记；单帖最多 9 张图；单图 ≤5MB；上传前自动压缩（长边 2560、WebP 0.85、GIF 与小图直通、负优化回退）；草稿在「我的草稿」。
- **代码依据**：`backend/pb_migrations/1793400000_posts_photo_multiselect.js`（`photo.maxSelect = 9`）、`src/lib/config.ts`（`uploadConfig.maxBytes = 5MB`、`maxPhotos = 9`）、`src/lib/image.ts`（`MAX_EDGE=2560`、`QUALITY=0.85`、`SKIP_BYTES=200KB`、GIF 直通）、`src/app/help/page.tsx`（FAQ 第 1 条）。
- **过期/未验证**：无。"自动压缩"已按 `src/lib/image.ts` 实际策略改写，不再是早期错误表述。
- **建议**：**批准**。

### 1.2 `build.md` — 3D 预拼装

- **哈希**：`806753ec466ba480c853877269b9b680ed16ecb4b394dccb4d4d085de012da60`
- **核心事实**：浏览器内拼装、无需客户端；进度记录并同步到账号，换设备可恢复最近一次成功同步。
- **代码依据**：`src/lib/api/build.ts`（会话本地优先 + 写穿 upsert，"换设备可恢复最近一次成功同步的进度"）、`src/app/help/page.tsx`（FAQ 第 2 条）。
- **过期/未验证**：无（"最近一次成功同步"是保守表述，与写穿失败静默的实现一致）。
- **建议**：**批准**。

### 1.3 `cabinet.md` — 展柜

- **哈希**：`aaead19f97071f01dbe494733c1978466d9c9879d82bbcbf21200ebcfb07caf2`
- **核心事实**：展柜收模型与改件；三态「堆积/制作中/完成」；展柜与收藏/喜欢不是同一处。
- **代码依据**：`src/app/help/page.tsx`（FAQ 第 3 条）、`src/lib/api/cabinet.ts`（藏品状态与标签）、`src/app/me/favorites` 与 `/me/likes` 路由分离。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.4 `profile.md` — 账号与资料

- **哈希**：`0f3fa6786a1034a4f9cfd6e0b668d6c60e521dc406866dccd92a5232c581b7b2`
- **核心事实**：路径「我」→「账号与隐私设置」；可改头像/昵称/简介；同页有隐私开关与黑名单入口。
- **代码依据**：`src/app/help/page.tsx`（FAQ 第 4 条）、`src/app/me/edit/page.tsx`、`src/app/me/blocks/page.tsx`。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.5 `reports.md` — 举报

- **哈希**：`43023ca56fac86aea904d69f5bb17917ededd0a9e4cafee5897ef0ae0e85a7e3`
- **核心事实**：帖子/评论/私信右上角有举报入口；记录在「我的举报」；举报与拉黑是两件事。
- **代码依据**：`src/app/help/page.tsx`（FEEDBACK 第 1 条，`desc: 帖子、评论、私信右上角举报`，`href: /me/reports`）、`src/app/me/reports/page.tsx`。
- **过期/未验证**：原文已删除"不需要截图"（无代码依据），现文可核验。
- **建议**：**批准**。

### 1.6 `feedback.md` — 建议与反馈

- **哈希**：`443fe6784eacbe8cf4a8a81facd5f7848e8d835b38777c9199f3cf5b4babe97a`
- **核心事实**：建议渠道=找小乐 或 帖子下留言；站内无工单系统/客服电话。
- **代码依据**：`src/app/help/page.tsx`（FEEDBACK 第 2 条）。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.7 `filing.md` — 备案信息

- **哈希**：`1d964116ebb0c6ad51eda92d4139f58892a792f3d7bc6322cf84cbcaff3bf49e`
- **核心事实**：移动端在帮助页「备案信息」一节；桌面端页脚常驻，同一组号码。
- **代码依据**：`src/app/help/page.tsx`（文件头注释 + `FilingLinks`，`lm-only-mobile` 分区）、`src/components/ui/FilingLinks.tsx`、`SiteFooter`。
- **过期/未验证**：无（文中不写具体备案号，避免过期）。
- **建议**：**批准**。

### 1.8 `tools.md` — 工具箱

- **哈希**：`d4cf2411cddab54102b296d2a90b2166752faded140b6c780d3916b956cad19d`
- **核心事实**：比例换算 / 涂料稀释 / 颜色换算；断网可算；颜色只保证数学准确。
- **代码依据**：`src/lib/tools/{scale,paint,color}.ts`、`src/app/tools/page.tsx`、`src/lib/tools/color.ts` 头注释（"只保证数学准确；真实涂料效果受材质/底漆/光照影响"）。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.9 `agent-entry.md` — 小乐入口

- **哈希**：`39c209a25349ac33d133744a355fb5ffdbd25ed897ad8622a9dabd04033af55c`
- **核心事实**：点桌宠进对话；普通页面不预载、不发请求；能力=聊拼装/算比例稀释/换算颜色，站内查询"以实际回答为准"。
- **代码依据**：`docs/planning/AGENT-ROADMAP.md` §3 A2/A3（MainShell 外挂 MascotPet、普通页面不预载 SDK）、`src/features/mascot/`、`src/app/agent/page.tsx`。
- **过期/未验证**：⚠️ 一句"站内资料查询属于后续能力"是**路线图状态**，不是代码事实。若小乐后续接入检索，这句会过期。
- **建议**：**批准**，但标注"随 Agent 能力变化需复核"（不影响当前事实性）。

### 1.10 `agent-limits.md` — 小乐使用限制

- **哈希**：`082c4436c5d4b0ff40570047fc2ee04495d6b8af02bf55a2ecc73f9eadd11d8e`
- **核心事实**：每人 20 次/日、全站 100 次/日、北京时间切日；单账号并发 1、全站 2；单轮 60 秒；每轮最多 3 次工具。
- **代码依据**：`backend/pb_hooks/agent.pb.js`（`LEMO_AI_DAILY_LIMIT` 默认 20、`LEMO_AI_GLOBAL_DAILY_LIMIT` 默认 100、北京时间切日）、`src/app/api/agent/chat/route.ts`（`MAX_CONCURRENT` 默认 2、`perUser` 1、`TIMEOUT_MS` 60000）、`src/lib/agent/orchestrator.ts`（`MAX_TOOL_CALLS` 默认 3）。
- **过期/未验证**：无（数字均为默认值；生产 `.env` 未改动这些默认值的关键项）。
- **建议**：**批准**。

### 1.11 `agent-history.md` — 对话历史

- **哈希**：`0a50539afc8fa9c4903eacf149dd8e6f3b3d99a8b890713c9b946eaf32b57188`
- **核心事实**：历史仅本人可见；可重命名、可删除；删除后不再出现在列表且不可撤销。
- **代码依据**：`src/app/api/agent/history/route.ts`（GET/PATCH/DELETE，PB 行级规则 ownerId）、`backend/pb_migrations/1796600000_agent_core.js`（全规则 `ownerId = @request.auth.id`）。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.12 `publish-mod-part.md` — 投稿改件

- **哈希**：`5c311c74768fc409f7c406bfd1ddce620f2dd38c2a405cbc5768b33918554f5f`
- **核心事实**：发布中心改件页投稿、可存草稿；GLB ≤32MB；模型文件可为空、无文件按图文展示（不要求下载模型）。
- **代码依据**：`src/lib/config.ts`（`modGlbConfig.maxBytes = 32 * 1024 * 1024`）、`src/app/publish/mod-part/page.tsx`、`docs/planning/V3-NEXT.md` §3（`glbKey` 可为空）、`src/app/me/drafts/page.tsx`。
- **过期/未验证**：⚠️「按图文方案展示」的产品形态在 V3-NEXT 中仍是**规划口径**；当前代码只保证"可无文件、可存草稿"。
- **建议**：**修订后批准**：把"按图文方案展示"改为"没有模型文件的改件按图文内容展示，不要求下载模型"，避免承诺未上线形态。

### 1.13 `drafts.md` — 草稿箱

- **哈希**：`6c59fb4bcdc69a868d60c387f527133dfb9c39d35fc797d41afdf7bfdf733aa5`
- **核心事实**：草稿在「我的草稿」继续编辑；不会自动发布。
- **代码依据**：`src/app/me/drafts/page.tsx`、`src/lib/api/posts/drafts.ts`（服务器草稿行防换设备/清缓存）。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.14 `my-posts.md` — 我的笔记

- **哈希**：`96d1adee724b2649ac579f5d286e65c6e500cdc8a9c19c2158a449e846eee4b2`
- **核心事实**：自己发过的内容在「我的笔记」；不含收藏/喜欢的他人帖子。
- **代码依据**：`src/app/me/posts/page.tsx`、`src/app/api/agent/chat/route.ts` 的 `PAGE_LABELS`（"我的笔记"）。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.15 `favorites.md` — 收藏与喜欢

- **哈希**：`10bdc7cb4145d31b2c5dc78ef259ab665d6e4f96db0df1d05257603d40aadd4b`
- **核心事实**：收藏与喜欢是两个列表（「我的收藏」/「我的喜欢」）；收藏偏长期整理、喜欢偏即时标记。
- **代码依据**：`src/app/me/favorites/page.tsx`、`src/app/me/likes/page.tsx`。
- **过期/未验证**：⚠️"偏长期整理/偏即时标记"是产品措辞，代码只保证两个独立列表。
- **建议**：**批准**（措辞不影响事实）。

### 1.16 `follows.md` — 关注与粉丝

- **哈希**：`20011763a63fcc5ef5dcfde985b0071b9b2aeeb76d7118048a10353a480fa755`
- **核心事实**：关注与粉丝都在「关注与粉丝」页；两个列表分开。
- **代码依据**：`src/app/me/follows/page.tsx`、`backend/pb_hooks/follows.pb.js`。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.17 `messages.md` — 私信与拉黑

- **哈希**：`d691e7dfe3a671ab207a1c4ab401188b396946529b4c9fc36fa0c86bafa71fda`
- **核心事实**：对方个人主页操作行拉黑并确认；拉黑后双向断私信；被拉黑者无法反查谁拉黑自己、也无通知；黑名单可解除。
- **代码依据**：`src/features/messages/BlockButton.tsx`（`/u/[handle]` 操作行、`window.confirm` 双保险、拉黑=双向断私信）、`src/app/me/blocks/page.tsx`、`CLAUDE.md` 红线10 批次12（反枚举：被拉黑者不可预查）、`backend/pb_hooks/messages.pb.js`。
- **过期/未验证**：无（原文已删除"解除后可重新发私信"这类无代码依据的表述）。
- **建议**：**批准**。

### 1.18 `notifications.md` — 通知

- **哈希**：`0ec0b315ca7efca827642af63d3790c5c50889d1e25982335b34c78b62c4e366`
- **核心事实**：点赞/评论/关注等互动提醒都在「通知中心」；入口在顶栏。
- **代码依据**：`src/app/notifications/page.tsx`、`src/components/ui/TopBar.tsx`（右侧操作区由页面传入，含通知）、`backend/pb_hooks/notification-center.pb.js`。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.19 `search.md` — 搜索

- **哈希**：`c033938a28e0d746bcb922d2b9827d58b46262d4e16e91c9f51413ca29a17e12`
- **核心事实**：搜索从顶栏进入，是临时任务页，返回可回到原页面。
- **代码依据**：`src/app/search/page.tsx`（文件头注释："搜索是从顶栏进入的临时任务页"，全屏路由隐藏底导）、`src/features/search/SearchView.tsx`。
- **过期/未验证**：无。
- **建议**：**批准**。

### 1.20 `mod-part-preview.md` — 改件预览

- **哈希**：`5747464b98903fd972e7a922ad15288e40d253be1e7d940db7d7bb84b67ef839`
- **核心事实**：改件详情可在线预览 3D；没有模型文件的改件只展示图文、不挂 3D 画布。
- **代码依据**：`src/features/modparts/`（详情页 3D 预览）、`docs/planning/V3-NEXT.md` §3（无 `glbKey` 不触发 3D/下载）。
- **过期/未验证**：⚠️"不挂 3D 画布"是规划验收口径，未逐行核对详情页分支。
- **建议**：**修订后批准**：改为"没有模型文件的改件不提供 3D 预览"，并请实现方在详情页确认该分支后批准。

## 2. 需修订后再批准的 4 篇

| 文档 | 问题 | 建议改法 |
| --- | --- | --- |
| `publish-mod-part.md` | "按图文方案展示"是规划口径 | 改为"按图文内容展示，不要求下载模型" |
| `mod-part-preview.md` | "不挂 3D 画布"未逐行核验 | 改为"不提供 3D 预览"，并标注需实现方确认 |
| `favorites.md` | "偏长期/偏即时"是产品措辞 | 保留但注明"产品说明，非功能保证" |
| `agent-entry.md` | "站内资料查询属于后续能力"会随 Agent 演进过期 | 保留，标注复核触发条件 |

其余 16 篇：**建议批准**。

## 3. 批准后的导入与评测步骤

```bash
cd services/knowledge
# 1) 按逐篇批准结果写授权记录（本材料不代写）
#    corpus/authorizations.json：source_id / approved / approver / approved_at /
#    license=project / scope=public-user-help / version / content_sha256 / source_url=/help
# 2) 正式模式导入（formal 固定 docs/help，前缀 docs/help/）
python cli.py --db data/knowledge.db import --auth corpus/authorizations.json --dry-run
python cli.py --db data/knowledge.db --embedder onnx --model-dir <bge-small> import --auth corpus/authorizations.json
# 3) 三引擎同口径重跑（冻结配置 v1）
python cli.py --db data/knowledge.db --embedder onnx --model-dir <bge-small> \
  eval --questions ../../tests/knowledge/eval/questions.jsonl --split core --engine hybrid
```

## 4. 声明

- 本材料**没有**修改 `services/knowledge/corpus/authorizations.json`（仍为空）。
- 所有"建议批准/修订"均为核对结论，**最终批准权在所有者**。
- 未取得批准前，正式模式库保持空；正式基线继续为 N/A。

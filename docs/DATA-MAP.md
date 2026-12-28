# 乐模数据地图

从业务问题查表时，先找负责写入的模块，再沿关联核对原始记录与展示结果。下列分层共用现有部署。PocketBase（PB）的集合、权限和索引以[迁移](../backend/pb_migrations/)为准，服务端行为看[钩子](../backend/pb_hooks/)，引导脚本只处理初始化。表中前端入口相对 [src/lib/api](../src/lib/api/)，钩子相对 backend/pb_hooks。

## 业务数据和读写入口

基线为迁移至 `1800014400_author_read_indexes.js` 的全新隔离库。已对照迁移结果核对 60 个应用集合和 17 张直接创建的业务表。PB 内部账号、系统表和实验后端另计。带有 Id 后缀的字段可能只是文本，关联箭头表示业务引用，不承诺数据库级联。

| 业务 | PB 集合 | 查询入口 | 主写入方与边界 |
| --- | --- | --- | --- |
| 账号与偏好 | `users`、`user_prefs`、`user_sanctions` | users.ts、account.ts | [身份客户端](../src/lib/pocketbase.ts)、guard.pb.js、account.pb.js 和后台。特权字段、处罚和本人可见字段按服务端规则处理 |
| 社区 | `posts`、`comments`、`comment_reactions`、`user_interactions`、`post_views` | posts/queries.ts、posts/comments.ts、interactions.ts、[作者列表与统计](../src/lib/api/posts/authorStats.ts) | posts/publishing.ts、moderation.pb.js、interactions.pb.js、counters.pb.js。区分公开发布、本人草稿、待审、移除。authorstats.pb.js 仅汇总已发布笔记，按公开的点赞关系分页 |
| 关注与通信 | `follows`、`user_blocks`、`private_messages`、`notifications`、`push_devices` | follows.ts、messages.ts、notifications.ts | 消息与关注接口、messages.pb.js、notifier.pb.js、push.pb.js。单侧隐藏与双端处置分开核对，推送订阅按账号与设备隔离 |
| 展柜 | `owned_models`、`virtual_collectibles`、`collection_sets`、`owned_model_parts`、`cabinet_stages`、`cabinet_journals`、`owned_albums` | [展柜入口](../src/lib/api/cabinet.ts)、[公开分享](../src/lib/api/cabinet/showcase.ts) | [写入](../src/lib/api/cabinet/commands.ts)、cabinetrev.pb.js、cabinetprivacy.pb.js、ownedalbums.pb.js。核对归属、修改基线、公开范围与照片绑定 |
| 预拼装 | `build_models`、`build_sessions` | build.ts | admin/content.ts 维护配置，个人进度由 build.ts 和 core/session.ts 处理。模型标识与个人会话分开 |
| 机构与运营 | `orgs`、`org_claims`、`announcements`、`ad_slots`、`ops_snapshots` | orgs.ts、admin/ | 认领、公告、广告和运行快照分别经授权接口维护 |
| 治理 | `reports`、`report_audit`、`sensitive_words`、`rate_counters`、`media_usage` | reports.ts、admin/governance.ts、admin/users.ts | reportsaudit.pb.js、ratecounters.pb.js、_mediaquota.js。审计、限额与短期限流有不同保留周期 |
| 型号和审核 | `kits`、`kit_requests`、`kit_tag_definitions`、`kit_tag_proposals`、`kit_tag_decisions`、`kit_tag_audits` | [型号索引](../src/lib/kitIndex.server.ts)、[标签台](../src/features/kitTags/) | admin/content.ts、kit_tags.pb.js、[审核后的目录导入](kit-library.md)。提案、决定和审计分开，公开检索只消费可发布资料 |
| 行情 | `kit_price_sources`、`kit_prices`、`kit_quote_reviews` | [行情界面](../src/features/kits/KitPrices.tsx) | kit-prices.pb.js、quote-reviews.pb.js 与[私有采价任务](KIT_PRICES.md)。平台低价、固定店铺和分层参考价各自保留口径 |
| 改件及店铺 | `mod_parts`、`mod_part_kits`、`shops`、`designer_grants`、`mod_part_favorites`、`mod_part_likes` | modparts/catalog.ts、modparts/shops.ts | modparts/authoring.ts、modparts.pb.js、shopsguard.pb.js、honors.pb.js。授权、发布状态与作者信息由服务端核验 |
| 加工与上传 | `upload_jobs`、`upload_reservations`、`processing_workers` | modparts/jobs.ts、[签发接口](../src/app/api/mod-parts/) | [加工进程](../worker/)、workerjobs.pb.js。租约约束任务结算，作品仍属于作者且源文件匹配才同步产物 |
| 设计师统计 | `mod_event_seen`、`mod_event_days` | modparts/statistics.ts | events.pb.js 维护去重记录与每日计数，按 UTC 日期、作品和事件汇总，保留已删除作品的历史。短期去重记录清理后无法据此还原长期统计 |
| 小乐 | `agent_conversations`、`agent_messages`、`agent_memories`、`agent_preferences`、`agent_pet_rewards` | [会话与状态接口](../src/app/api/agent/) | 用户身份下的对话、偏好、记忆与桌宠操作，agent-citations.pb.js 校验引用。历史引用还须按当前授权重新解析 |
| 额度 | `agent_quotas`、`agent_usage_requests`、`agent_usage_daily` | admin/users.ts、[用量核对](../scripts/ai-reserved-sweep.mjs) | agent.pb.js 以请求为单位预留和结算。会话内容删除与额度结算分别处理 |

## 选择读取方式

共用实现见 [core/records.ts](../src/lib/api/core/records.ts)。页面通过业务 API 访问数据。业务模块负责身份、可见范围、筛选排序和异常策略，读操作默认使用独立请求键，允许显式传入匿名客户端。

| 需要的数据 | 入口 | 使用约束 |
| --- | --- | --- |
| 单条详情 | `getById` | 使用 PB 真实行号。业务编号可能重号，修改展柜前用 [ownerRecord](../src/lib/api/core/owner-record.ts) 同时核对归属与版本 |
| 可翻页列表 | `listPage` | 保留服务端页号、页大小、总数和总页数，先筛选再分页。展柜排序以行号打破并列 |
| 限量预览 | `listPreview` | 指定上限，只取首批并跳过计数。旧 `listRows` 保留 200 条上限 |
| 计数或汇总 | `countRows` 或业务统计接口 | 计数只投影一条记录的 id 并读取总数。求和、分组、代表作走专用接口 |
| 完整目录与关联 | `listAllRows`、`listRowsByIds` | 完整目录使用稳定排序和行号去重，后页失败时中止。已知主键时分批查询并恢复输入顺序 |

## 展柜与离线补传

[展柜入口](../src/lib/api/cabinet.ts) 保留原有导出。查列表看 [查询](../src/lib/api/cabinet/queries.ts)、[分页](../src/lib/api/cabinet/pages.ts)和[过滤条件](../src/lib/api/cabinet/filters.ts)。查写入看 [保存和删除](../src/lib/api/cabinet/commands.ts)、[相册与封面](../src/lib/api/cabinet/photos.ts)和[改件标签](../src/lib/api/cabinet/modTags.ts)。[远端仓库](../src/lib/api/cabinet/repository.ts) 选择客户端并读写 PB，[映射](../src/lib/api/cabinet/mapper.ts) 解析行与图片，[本机副本](../src/lib/api/cabinet/local.ts) 处理原有本地缓存。

- 新增藏品的暂存、编辑稿和相册任务沿用 IndexedDB 的 `lemo.cabinet.offline` 第 1 版和 `records` 存储区。[队列和快照](../src/features/cabinet/offline/store.ts) 按账号隔离，`localStorage` 的 outbox 标记只提示启动检查。
- [调度](../src/features/cabinet/offline/sync.ts) 按账号合并自动请求，手动重试排在当前任务之后。新增队列通过 `lemo:cabinet-sync` 广播等待、上传中、冲突、失败或已同步状态。进度只在当前页面有效，重新打开时以队列和远端回执为准。
- [原生传输](../src/features/cabinet/offline/native.ts) 完成后仍需[确认远端藏品和改件标签](../src/features/cabinet/offline/upload.ts)。核对账号、藏品和任务批次后，在同一事务里更新已有快照、清除对应任务。旧任务允许缺少 `queueId`。同编号仍在排队时拒绝覆盖，已出队后再次入队会分配新批次号，旧回执不能清掉新稿。

## 型号主档、检索和行情

| 数据层 | 以什么为准 | 下游使用方式 |
| --- | --- | --- |
| 型号主档 | PocketBase 的 `kits.id` 标识一个发行版本。[导入快照](../scripts/ops/catalog/publish.py)和[入库复查](../scripts/ops/catalog/insert.js)同时核对品番、主条码与额外包装条码 | 展柜、改件和作品沿用真实编号。同机体、同页或同名不能证明是同版。异页包装条码冲突留待核，禁止自动合并 |
| 公开检索 | [匿名主档读取](../src/lib/kitData/master.server.ts)提供固定字段和按 ID 排序的修订清单。[检索文档](../src/lib/kitData/search.server.ts)将厂商原名、中文检索词、别名和编号分开处理 | [站内搜索](../src/lib/kitIndex.server.ts)可展示无出处的在库条目。[小乐索引](../src/lib/knowledge/public-index.ts)只读有出处的公开行。两者独立刷新，分页不完整时不发布部分结果 |
| 标签与证据 | 人工结论在 `kit_tag_decisions` 和审计记录中，自动分类是[可重建的检索词](../scripts/ops/catalog/kit_projections.py)，原始证据保存在私有目录 | 检索词可帮助发现型号，不能修改厂商事实或增加人工投票。换版使人工标签失效，图库沿用单独的身份核对规则 |
| 历史行情 | 私有 SQLite 保存采样、审核、版别绑定与日线。[分层采价](../scripts/market_chain.py)只消费从主档生成的查价目录 | [公开接口](../backend/pb_hooks/kit-market.pb.js)核对型号与快照，按原优先级只返回日汇总。版本不符时保留账本，暂停该型号的参考行情，见[升级与回退](KIT_PRICES.md) |

### 旧编号如何处理

确认两个编号属于同一发行版后，可在保留的型号上登记一个 `legacyId`。先核查真实关联，登记本身不会迁移任何记录。[旧号解析](../src/lib/kitData/legacy.server.ts)只在真实主键缺失且恰有一条登记时生效，重号不跳转。型号详情跳到当前档案，小乐还要核对本轮可引用的目标及其修订。索引只统计真实编号。已有藏品、改件、图片、报价和标签不会随链接跳转而改写或转移。

## 关联和核对顺序

| 从哪里查 | 关联路径 | 容易混淆的边界 |
| --- | --- | --- |
| 型号和适配 | kits.id ← owned_models.kitId、posts.kitId、mod_part_kits.kitId → 经 partId 找 mod_parts.id | 别名、标题和商品链接不作连接键。owned_model_parts 记录实物用过的改件，区别于作品适配列表 |
| 笔记与评论 | posts.authorId → 用户或机构。comments 按目标查看 postRecord、partRecord、kitRecord 或 ownedRecord，楼中楼另看 parentId | 旧链接与互动可用 legacyId，更新和删除先核对真实行、归属与歧义。喜欢公开，收藏按本人隔离 |
| 作者和看板 | mod_parts.authorId → users.id，mod_event_days 按 authorId、partId、dayKey、kind 汇总 | 跨日相加为 UTC 累计日人次，同一人跨日可重复。作品已删除也保留历史数值，不能用当前作品做内连接过滤 |
| 加工链 | upload_jobs.partId → mod_parts.id，输入对象键 → 任务 → processedKey | 任务成功、对应版本的作品已更新、外部对象可读是三项独立证据 |
| 聊天与额度 | agent_messages.conversationId → agent_conversations.id，两侧还需核对 ownerId。[删除接口](../backend/pb_hooks/agent-history.pb.js)在事务内删除本人会话和关联消息，[触发器](../backend/pb_migrations/1800014300_agent_message_parent.js)阻止迟到写入。agent_usage_requests 按 requestId 追踪，日账按账号和日期核对 | 删除会话不会清理长期记忆、偏好或额度账本。运营排查优先对账标识与状态，避免导出正文 |

## PB 内部业务表

以下由迁移直接建表，不出现在普通集合列表中。读写经后端专用接口，恢复时和主库一起核对。

| 职责 | SQL 表 | 读写入口 |
| --- | --- | --- |
| 手机验证、登录和属地 | `lemo_sms`、`lemo_phone_login`、`lemo_profile_regions` | sms.pb.js、_sms.js、_ipRegion.js |
| 照片对象账本 | `cabinet_objects` | cabinetphotos.pb.js、_mediaquota.js、[签发与回收](CABINET-PHOTOS.md) |
| 工单与处置 | `lemo_tickets`、`lemo_ticket_events`、`lemo_safety_changes`、`lemo_public_history` | safety.pb.js、_safety.js、_publicReview.js |
| 巡查和审核用量 | `lemo_patrol_config`、`lemo_patrol_log`、`lemo_green_jobs`、`lemo_green_usage` | patrol.pb.js、green.pb.js、_green.js |
| 隐私和未成年人 | `lemo_privacy_requests`、`lemo_privacy_events`、`lemo_youth`、`lemo_youth_time`、`lemo_youth_events` | privacy.pb.js、youth.pb.js、_youth.js |

## 资产与恢复清单

| 保管位置 | 恢复依据 | 隔离验收 |
| --- | --- | --- |
| PB 卷内数据库、storage 原件与备份 | [主站备份与异地同步](OPERATIONS.md)、[恢复演练](../scripts/restore-drill.mjs) | 记录恢复点与耗时。检查库完整性、关键行、权限、存储引用、按日统计和额度账本 |
| 改件私有 OSS、公开模型与厂商图库、启用直传时的照片桶 | 原件、对象清单、版本和与之匹配的数据库引用各自保管。CDN 缓存可能失效 | 按作者、型号与版本抽样核对原件、产物和图片，检查授权读取及撤销状态。单独记录缺失与多余对象，禁止凭一页结果判断孤儿 |
| 私有采集目录与发布快照 | [行情账本及原始来源](KIT_PRICES.md)、[目录导入清单](kit-library.md)、[Web 只读挂载](../docker-compose.yml) | 保护原始报价与人工判断。核对发布日期、型号 ID、摘要及文件版本。公开快照不含私有来源和内部链接 |
| 检索与缓存 | 公开目录、已审核资料、[知识服务](../services/knowledge/README.md)授权语料及索引配置 | 重建索引后抽查中文、版本和已撤权来源。缓存丢失允许重新生成 |
| 本机副本、草稿与待同步操作 | 账号隔离的设备存储、云端已确认版本 | 切换账号、断网重连和重复提交分别验证。服务端备份无法覆盖从未上传的编辑 |
| 运维与访问日志 | [日志归档](LOG-VAULT.md)、[社区运维](community-services.md) | 按原有保留和访问规定核对完整性，恢复演练隔离外发通道 |

**主库演练通过仅证明该演练覆盖的内容。** 卷外对象、采集账本和快照需要独立的备份与恢复证据。本清单不声明已完成生产恢复。每次演练按资产记录恢复点、清单版本、缺失项、耗时、责任模块及待处理事项，不提交凭据和私人记录。

## 更新方法

新增集合、直接建表、改关联或调整存储时，同步更新所属行。对照完整迁移后的临时库核查 PB 集合与 SQLite 表，再抽查读写两端、旧数据升级和跨账号可见性。按[工作守则](../CLAUDE.md)在独立工作树执行 `npm run drill:migrations` 和 `npm run drill:restore`，两项在本地隔离环境运行。外部资源按各自的授权和费用约定单独验证。

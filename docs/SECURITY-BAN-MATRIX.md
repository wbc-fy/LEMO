# 封禁覆盖矩阵（R-05，2026-12-07 第二轮）

> 原则：封禁不是某一个钩子的职责，而是「token 失效 + 数据库约束 + 请求钩子」三层。
> 任何新增用户可写集合，必须在下表补一行，并同步迁移 `1798500001_user_sanctions.js` 的
> `BAN_TABLES`；否则该集合没有数据库层兜底。

| 写路径 | 创建 | 更新 | 删除 | 覆盖机制 |
|---|---|---|---|---|
| users（本人/管理员/超管） | 特权字段压制；active handle 拒绝 | `users` AFTER UPDATE 触发器：isBanned/bannedUntil → tokenKey + user_sanctions | 封禁期本人禁止自删；管理员/超管可删，处罚保留 | 触发器 + guard Request 钩子 |
| posts | 封禁 INSERT 触发器 + moderation 钩子 | 封禁用户 token 已失效；作者字段回滚 | 规则 authorId/管理员 | DB + token + 钩子 |
| comments | 封禁 INSERT 触发器 + moderation 钩子 | token 失效；归属锁定 | 规则 author/admin | DB + token + 钩子 |
| user_interactions | 封禁 INSERT 触发器 + Request 钩子 owner 覆盖 | update 关闭 | owner 规则 | DB + token + 钩子 |
| owned_models | 封禁 INSERT 触发器 + cabinetprivacy 钩子 | cabinetrev 回滚 owner | owner 规则 | DB + token + 钩子 |
| virtual_collectibles | 封禁 INSERT 触发器 + identityguard | cabinetrev 回滚 owner | owner 规则 | DB + token + 钩子 |
| collection_sets | 封禁 INSERT 触发器 + identityguard | cabinetrev 回滚 owner/ownerHandle | owner 规则 | DB + token + 钩子 |
| build_sessions | 封禁 INSERT 触发器 + identityguard | cabinetrev 回滚 owner | owner 规则 | DB + token + 钩子 |
| mod_parts | 封禁 INSERT 触发器 + modparts 钩子 | modparts 钩子封禁判定 + token | 规则 author/admin | DB + token + 钩子 |
| mod_part_kits | 父行归属校验 | 父行归属校验 | 父行归属校验 | 钩子（无独立 owner） |
| shops | 封禁 INSERT 触发器 + shopsguard | shopsguard 封禁判定 | delete=null | DB + token + 钩子 |
| follows | 封禁 INSERT 触发器 + follows 钩子 | update=null | owner 规则 | DB + token + 钩子 |
| private_messages | 封禁 INSERT 触发器 + messages 路由/钩子 | 不可编辑 | 双方软删路由 | DB + token + 钩子 |
| upload_reservations | 封禁 INSERT 触发器 + 配额触发器 | 无 | worker 清理 | DB + token |
| comment_reactions | 封禁 INSERT 触发器 + 归属校验 | 无 | owner 规则 | DB + token + 钩子 |
| mod_part_likes / favorites | 封禁 INSERT 触发器 + 钩子 owner 覆盖 | 无 | owner 规则 | DB + token + 钩子 |
| reports | 封禁 INSERT 触发器 | 管理员规则 | 审计不可删 | DB + token |
| org_claims | 封禁 INSERT 触发器 | 管理员规则 | 无 | DB + token |
| agent_conversations / messages / preferences | 封禁 INSERT 触发器 | token 失效；owner 规则 | owner 规则 | DB + token |
| upload_jobs / notifications / post_views / mod_event_* | 仅服务端/worker 写 | worker/服务端 | 服务端 | 非用户路径 |

## 语义

- **临时封禁**：`isBanned=true` + `bannedUntil` 未来时间；到期 cron（每 5 分钟）**只清 `isBanned/bannedUntil`，不再轮换 tokenKey**（否则解封后新登录会话会被下一轮 cron 踢掉），unban 触发器关闭 active 处罚。处罚表由同一 cron 独立按 `until` 关闭，覆盖用户已被删除的行。管理员可用 `POST /api/lemo/sanctions/sweep` 触发同一补扫（运维/测试）。
- **永久封禁**：`bannedUntil` 为 2099 哨兵；不会自动过期，只有管理员解封。
- **解封**：`isBanned=false`；unban 触发器把 `user_sanctions.active` 置 false，保留历史。
- **重复封禁**：同值重复 PATCH 不新增处罚；延长封禁更新同一条 active 的 `until`。
- **账号注销**：用户集合直接删除限超管。普通用户须通过 POST /api/lemo/account/close 校验当前账号与密码，封禁、管理员及演示账号禁止自助注销。超管删除账号时保留 `user_sanctions`，同 handle 不能复活。
- **同一事务**：`isBanned/bannedUntil` 更新由 users 触发器在同一 SQLite 事务内完成 tokenKey 轮换与处罚表写入；不依赖 hook 的“先查后写”。

## 已知边界

- 封禁账号换新 handle 重注册仍可能（handle 是唯一可拦截键）；需要邮箱验证/IP/设备限制。
- 管理员/超管代建内容不受普通用户规则限制；这是运营职能，不属于封禁绕过。
- 封禁到期清理是周期任务（≤5 分钟窗口）；authRule 以 `bannedUntil < @now` 为准，窗口内登录已放开。
- **后续治理项（本轮不扩范围）**：处罚操作人 `createdBy` 目前只记管理员 id，原因文字可被后续同值封禁覆盖；操作人/原因/延长的不可变审计流水留到治理批，不在本轮改状态机。

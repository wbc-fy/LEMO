# P1-A 用户帮助语料 · 逐篇审核清单（2026-12-09，复审后重生成）

> 用途：P1-A 的 20 篇帮助文档草案，须由所有者逐篇确认「公开性 / 授权 / 无真实用户数据 / 可核验」
> 后才能生成正式授权记录并导入索引。**未勾选的文档不得导入**。
>
> - 草案来源：依据当前站内真实产品行为撰写（帮助页、路由、配置与产品文档已核对），
>   **不是**从评测答案反向生成。
> - 复审重点：下表中「复审重点」为是的 7 篇（agent-history、agent-limits、build、messages、
>   publish-mod-part、publish-note、reports）已复核动态限制、隐私承诺与产品行为；
>   本轮修正了「上传不会自动压缩」「解除拉黑后可重新发私信」「详情页不挂 3D 画布」
>   「举报不需要截图」等未经证实的表述。
> - 内容哈希：下表 `content_sha256` 是文件字节的 SHA-256；任何改动都会导致授权记录失效。
> - 授权记录字段：`source_id / approved / approver / approved_at / license / scope / version / content_sha256`
>   （严格类型校验；`approved` 必须是布尔值，`scope` 只允许 `public-user-help`）。
> - 引用 URL：全部指向已存在的 `/help`，不创建 `/help/<slug>` 这类尚未上线的假链接。
>
> 审核人：__________ 日期：__________ 结论：☐ 全部通过 ☐ 有条件通过（注明篇目） ☐ 退回

| # | 文档 | 覆盖内容 | 复审重点 | content_sha256 | 公开性 | 授权 | 无用户数据 | 事实可核验 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `docs/help/agent-entry.md` | 小乐入口与页面加载行为、能力边界 |  | `280297eb6888556734c7aa6a14799b8ba5f91ddf61784af6f3c4df326493126f` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 2 | `docs/help/agent-history.md` | 历史可见性、重命名、删除 | 是 | `fa08eec49cd323179cb6a6b80f8f2acc9649e6c8111b9821b34c06c5ece8c622` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 3 | `docs/help/agent-limits.md` | 每日额度、并发、超时、工具次数 | 是 | `e1c7a3b0b9c58d0e55e7642eace316338376904fd771dbb8678408564585d98e` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 4 | `docs/help/build.md` | 预拼装是什么、进度同步与换设备恢复 | 是 | `2af5479153f4e74d9f428d845699e45e212372dd4eca4136c52337d5e0838a32` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 5 | `docs/help/cabinet.md` | 展柜三态、展柜与收藏的区别 |  | `191e8a2730ed6db498f6e92b0ecc6388c192c15ba845cf8fd0c5b1efb591d2b6` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 6 | `docs/help/drafts.md` | 草稿保存位置与可见性 |  | `cca939ebd47c0f3ff4e8ef4b3395016610e3969a20f1488ba21eb575829a6f86` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 7 | `docs/help/favorites.md` | 收藏与喜欢的区别 |  | `d84b0eed05b408ebd78490f8798f1864c7c6ce55adb791269a06c96eec6eed55` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 8 | `docs/help/feedback.md` | 功能建议渠道、问题反馈要素 |  | `77263248545fea5186e6a5e272adeb0f102b837707cea0fc662b30be62b8c027` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 9 | `docs/help/filing.md` | 移动端与桌面端备案信息位置 |  | `f2eff133008a685789adbfaf145d2366f401f13d8880ca52aaffab8201d86727` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 10 | `docs/help/follows.md` | 关注与粉丝入口 |  | `c7d511faf74f9b28d6197a2fa6dd1b32f8838a2dccb8c1bc54ee46ce3b736985` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 11 | `docs/help/messages.md` | 拉黑效果、反枚举、黑名单 | 是 | `cbbf858f4c1235962b66bf9d53be4d0ba0a09399eab2d44e4f026a960b6095f5` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 12 | `docs/help/mod-part-preview.md` | 在线预览与无文件展示 |  | `964cbca0487cae2bec5ad7c49a834b77776c30288feb892de59c8bef85d0a54f` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 13 | `docs/help/my-posts.md` | 我的笔记范围 |  | `f8291fb220c6b72ac2d0d0e1c0fb8e3fe2963f3c6296a2877a4be916cb5eb216` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 14 | `docs/help/notifications.md` | 通知入口 |  | `e256a2c68693b41af63b5f115c93794639eefebf4f4f5ba020c4ff07b093d93f` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 15 | `docs/help/profile.md` | 修改头像昵称、账号与隐私设置 |  | `d5a44850c85a405503288152dc53389b669c3ad6ce0243310d05ea87349528d8` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 16 | `docs/help/publish-mod-part.md` | 改件投稿入口、GLB 32MB、无文件改件 | 是 | `bb194670c5da3abda5fd93de36f740f02c687c29b913288f0afbf93e1dc5de6a` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 17 | `docs/help/publish-note.md` | 发布笔记图片数量、单张大小与自动压缩、草稿 | 是 | `39f0e031201a28b4991de16c0f814d10a29975d74d1d1609ad7e38e38c4ff260` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 18 | `docs/help/reports.md` | 举报入口、举报记录、举报与拉黑的区别 | 是 | `439a9fc357f4a9493b80eef08c8bc673971b89a19e4ab046b72bd5b8491ce135` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 19 | `docs/help/search.md` | 搜索入口与返回行为 |  | `1edb40a980d7106e4073de1af2c30dd072635d8093ca7e10bb8b379f171bad53` | ☐ | ☐ | ☐ | ☐ | 待确认 |
| 20 | `docs/help/tools.md` | 工具箱三件事、颜色换算边界 |  | `21391cf2dad35417cfaf59c8b1b0a8584a989ef25a467547b620eb3ac7a60902` | ☐ | ☐ | ☐ | ☐ | 待确认 |

## 审核要点

1. **公开性**：只描述用户可见的入口、限制与行为；不含内部路由实现、配置名、服务器信息、密钥。
2. **授权**：内容为 LEMO 自有帮助资料（`license: project`），不搬运第三方教程、说明书或商品图。
3. **无用户数据**：不包含真实用户昵称、帖子、私信、展柜或进度。
4. **可核验**：数字与行为都能在站内验证（9 张图、5MB 与自动压缩策略、32MB、20/100 次、60 秒、3 次工具）。

## 确认后如何导入

```bash
cd services/knowledge
python cli.py --db data/knowledge.db import --auth corpus/authorizations.json --dry-run
python cli.py --db data/knowledge.db import --auth corpus/authorizations.json
python cli.py --db data/knowledge.db eval --questions ../../tests/knowledge/eval/questions.jsonl --top-k 5
```

# P2-E 引用展示与历史持久化（2026-12-10）

> 基线 `main` @ `b46e52f`（PR #136 合并后）。工作树 `E:\LEMO-knowledge-p2e`，分支 `feat/knowledge-p2e`。
> 只做来源元数据、SSE 引用事件、聊天界面展示、历史持久化、流式引用剩余边界与移动端回归；
> **不重新设计 Agent 页面、不进入 P3、不合并、不部署、不使用生产密钥**。

## 1. 范围与不变量

- 保持 off 零知识请求、shadow 不修改生成上下文、Docker 默认关闭、Hybrid v4 / 20 篇授权语料 / 模型与检索阈值不变。
- 无新增依赖、无破坏性数据操作、无新外部服务。
- 真实生成模型评测仍为 **BLOCKED**（本轮全部回答仍来自 fake provider / 历史夹具）。

## 2. 来源元数据契约

新增 `src/lib/knowledge/sources.ts`：20 篇授权文档 → `sourceId` / `file` / `title` / `href`。
`title` 与 `services/knowledge/corpus/authorizations.json` 一致；当前帮助页没有按文档分节的锚点，
因此 `href` 统一为真实可访问的 `/help`，**不编造** `#anchor`。

引用对象（`src/lib/knowledge/citation-types.ts`）：

```json
{
  "marker": "S1",
  "title": "发布笔记",
  "section": "图片数量",
  "excerpt": "单帖最多 9 张图。",
  "href": "/help",
  "sourceId": "docs/help/publish-note.md",
  "indexVersion": "idx2.bge-small-zh…"
}
```

- 只从 `buildAnswerContext().evidenceMarkers`（预算裁剪后的**最终注入**证据）生成；
- `title` / `href` / `sourceId` 由服务端注册表重建，**不采用**模型输出或检索响应 `source_url`；
- 最多 10 条；不包含分数、embedding、索引哈希或调试字段；
- 旧消息无 `citations` 字段 → `[]`。

## 3. SSE 协议（向后兼容）

新增可选事件，位于正文 flush 之后、`error` / `done` 之前；只在有**实际使用且合法**的来源时发送：

```
event: citations
data: {"citations":[{...}]}
```

- 不改变 `start` / `text_delta` / `tool_start` / `tool_result` / `error` / `done`；
- 旧客户端忽略未知事件即可，正文不受影响；
- `off` / `shadow` / 无证据 / 模型未引用任何来源 → **不发送**；
- 未使用的证据不会出现在事件里；
- 中断时 `citations` 只包含已推送正文里出现且合法的编号，与落库一致；
- 不向客户端暴露知识服务地址、模型目录、凭据或原始调试数据。

## 4. 历史持久化与防伪造

- 迁移 `backend/pb_migrations/1798900000_agent_message_citations.js`：`agent_messages` 增加可选
  `citations` JSON；只增字段，不重写旧消息。
- 写入：`/api/agent/chat` 在 assistant 落库时写入本轮最终引用；不再由客户端组装。
- 防伪造：`backend/pb_hooks/agent-citations.pb.js` 在 create/update 时校验内部凭证
  （`LEMO_INTERNAL_SECRET` 或本地 `LEMO_INTERNAL_ALLOW_OPEN=1`）；无凭证时清空 `citations`，
  但**不阻断消息**。更新正文时旧引用一并清空，避免正文与来源不一致。
- 读取：`/api/agent/history` 调 `parseStoredCitations`，按当前 20 篇注册表**重新授权**：
  撤权/伪造 `sourceId` 丢弃，标题与链接重建；旧消息回落 `[]`。
- 重新生成：新 assistant 行只写本轮引用；成功后才删除旧回答及其引用；失败/取消保留旧回答。
- 删除会话：仍先逐条删除消息再删会话，引用字段随行删除，无孤儿数据。
- 用户隔离：沿用 `agent_messages` / `agent_conversations` 的 ownerId 记录级规则与历史接口用户 token。

**授权撤回策略**：历史引用每次读取都按当前注册表校验；文档撤权后对应来源不再展示，
不能通过历史引用绕过后续授权限制。

## 5. 流式引用剩余边界

`createCitationFilter` 改为显式状态机（normal / bracket / S / digits / overflow）：

- 超长未闭合候选超过 24 字符：立即替换为“（来源略）”，仅继续吞数字与闭合 `]`；
  遇到普通正文立刻恢复输出，**不丢任意长度后续文本**；
- 任意 chunk 切分（逐字符 / 每个切点）输出一致；
- 合法/非法/嵌套/普通括号/长数字均保留原有语义；
- 仍按 styler → citation filter → SSE/落库顺序执行。

## 6. 客户端展示

新增 `AgentCitations.tsx` / `CitationText.tsx`，接在 `AgentMessage` 的回答底部：

- 默认只显示「回答依据 · N 条」；无来源不渲染、不占位；
- 展开后显示文档标题、章节、实际注入摘录、`/help` 入口；
- 正文里的 `[S1]` 仅在本条消息 `citations` 存在时变成按钮，点击展开并滚动/聚焦对应卡片；
- 引用状态存在当前 `UiMessage.citations`，按单条 assistant 消息隔离；重新生成/切换历史不串源；
- 移动端：触控入口 ≥44px、长摘录 `overflow-wrap:anywhere` + `pre-wrap`、无横向溢出；
- 帮助入口用普通 `<a>`，不触发 Next 预取；首屏不新增知识请求。

## 7. 测试与验证

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1115 passed / 37 skipped**（130 文件） |
| `npm run build` | 0 |
| `npm run test:e2e -- --grep "P2-E 引用展示"` | **3 passed**（桌面 1280×900、iPhone 390×844、Android 412×915） |
| `node scripts/migration-drill.mjs` | **PASS**（全新库 + 存量升级 + down 1 回滚） |

新增测试覆盖：

- SSE：合法/非法/未使用来源、无证据不发事件、off/shadow 不发、中断一致、同编号跨轮不串源；
- 来源：20 篇注册表与授权清单一致、标题/链接重建、`source_url` 不信任、撤权来源丢弃；
- 历史：旧消息无字段、伪造/撤权来源、超长/重复/坏形状；
- 防伪造钩子：正确/错误/缺失内部头、本地开放开关、超管、正文更新清空；
- 客户端：无来源不占位、一条/多条展开、marker 关联、长文本、两轮 S1 隔离、重新生成清旧、
  旧服务端无 citations 事件兼容；
- 幂等：原 requestId 409、新 requestId 正常；
- E2E：首屏无知识请求、展开/收起/点击/滚动/长文本、无横向溢出。

截图（本地 `e2e-artifacts/`，不随 Git 提交）：

- `p2e-citations-desktop-collapsed.png` / `-expanded.png`
- `p2e-citations-iphone-390-collapsed.png` / `-expanded.png`
- `p2e-citations-android-412-collapsed.png` / `-expanded.png`

## 8. 迁移与回滚

- 正向：`migrate up` 只增加 `agent_messages.citations` 可空 JSON；旧行保持原正文，字段为 null/空。
- 回滚：`migrate down 1` 只移除该字段；消息正文/会话不删除；引用元数据丢失（可重新生成）。
- 演练：`scripts/migration-drill.mjs` 在临时库验证「旧消息保留 + citations 就位 + down 1 后字段移除、
  旧消息仍在」。不触碰真实数据。
- 部署顺序：先迁移/钩子，再发布 web；回滚先回滚 web，再按需 down 迁移。

## 9. 已知风险

1. **真实生成模型评测 BLOCKED**：fake provider 仅证明协议/接线/展示，不代表真实回答质量。
2. `indexVersion` 会展示在引用元数据里（不是索引哈希）；如后续认为敏感，可在协议层移除。
3. 历史引用只做授权/标题/链接重建；`section`/`excerpt` 是当时实际注入内容，文档内容后续更新时
   不会重写历史摘录（可通过重新生成获得新内容）。
4. 本地开发未配 `LEMO_INTERNAL_SECRET` 时需 `LEMO_INTERNAL_ALLOW_OPEN=1`，否则 citations 会被
   防伪造钩子清空（失败即拒，与额度路由同口径）。
5. 部分/中断回答若客户端主动断开，可能收不到 citations 事件；历史重新加载可恢复已落库的引用。

## 10. 边界

未合并、未部署、未进入 P3；未改 Hybrid v4、20 篇正式语料、模型与检索阈值；Docker 默认 off、
knowledge profile 默认关闭；未使用生产密钥。等待复审。

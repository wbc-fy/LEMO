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
  "sourceId": "docs/help/publish-note.md"
}
```

- 只从 `buildAnswerContext().evidenceMarkers`（预算裁剪后的**最终注入**证据）生成；
- `title` / `href` / `sourceId` 由服务端注册表重建，**不采用**模型输出或检索响应 `source_url`；
- 最多 10 条；不包含分数、embedding、索引哈希或调试字段；
- `indexVersion` 只在服务端审计/持久化层保留（`AuditCitation`），不进入 SSE/历史接口；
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

## 4. 历史持久化、防伪造与直连边界（R1/R2）

- 迁移 `backend/pb_migrations/1798900000_agent_message_citations.js`：`agent_messages` 增加可选
  `citations` JSON（**hidden: true**）；只增字段，不重写旧消息。
- 写入：`/api/agent/chat` 在 assistant 落库时写入本轮最终引用；不在客户端组装。
- **防伪造钩子** `backend/pb_hooks/agent-citations.pb.js`：
  - create / update / enrich 三个 handler **各自内联**全部凭证核验逻辑，不引用同文件顶层
    helper/常量（LESSONS §八.8 JSVM handler 隔离）；
  - 内部头同时读 `e.requestInfo().headers` 规范化键与 `e.request.header.get(...)`；
  - 无有效凭证 → 清空 citations；清除失败 → `ApiError(503)` 拒绝写入，不吞异常；
  - 可信写入用 `bindBody + DynamicModel(nullArray)` 取回 hidden 字段（hidden 字段不会出现在
    `requestInfo().body` 常规字段集中）；
  - 本地 `LEMO_INTERNAL_ALLOW_OPEN=1` **只是开发便利，不具备防伪造能力**；生产必须禁用；
  - 测试故障注入 `LEMO_FAULT_AGENT_CITATIONS=verify` 触发 503，验证钩子异常不会静默放行。
- **字段可见性**：schema 层 hidden；`onRecordEnrich` 只对「超管」或「本人 + 内部凭证」调用
  `unhide("citations")`。普通用户通过 PB REST 列表/详情/实时都拿不到原始引用字段；
  浏览器不持有超管凭据。
- 读取：`/api/agent/history` 给自己的 PB 客户端补内部头（`attachInternalKey`），拿到原始字段后
  调 `parseStoredCitations`，按当前 20 篇注册表**重新授权**：撤权/伪造 `sourceId` 丢弃，
  标题与链接重建；旧消息回落 `[]`。
- 重新生成：新 assistant 行只写本轮引用；成功后才删除旧回答及其引用；失败/取消保留旧回答。
- 删除会话：仍先逐条删除消息再删会话，引用字段随行删除，无孤儿数据。
- 用户隔离：沿用 `agent_messages` / `agent_conversations` 的 ownerId 记录级规则与历史接口用户 token。

**授权撤回策略**：历史引用每次读取都按当前注册表校验；文档撤权后对应来源不再展示，
不能通过历史引用绕过后续授权限制。**撤权只影响引用卡片，不会删除或收回已经发送给用户的
历史正文**（正文与引用是同一 assistant 行的不同字段）。

**真实 PB 集成**（`tests/pocketbase/agent-citations.integration.mjs`，已加入 `npm run test:pb` / CI）：

1. 普通用户创建消息携带伪造 citations → 清空；
2. 合法 sourceId 配伪造 excerpt → 清空；
3. 普通用户修改正文 → 旧引用清空；
4. 错误内部凭证 → 不写入；
5. 正确服务端凭证 → 持久化；普通用户列表/详情看不到 hidden 原始字段，本人+内部凭证可读；
6. 普通用户不能读/写他人消息；
7. 钩子异常 → 503 且不落库（真实 HTTP 写入后重新查询验证）。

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

## 6.1 前端状态一致性（R3）

`agentStore.ts`：

- SSE `start/text_delta/tool_*/citations/error/done` 全部绑定本轮新 assistant 的 `id`，
  不再用「数组最后一项」——历史/生成交错时不会写错消息；
- 重新生成期间**旧回答与引用保留在 messages 里**（可恢复）；新增 streaming assistant 追加在后；
  只有 `done` 且服务端返回非空 `messageId` 才移除旧回答并完成替换；
- 重新生成 HTTP 失败、SSE 中断、超时、用户取消：丢弃新占位，恢复旧回答及其引用，
  错误横幅明确「已保留上一次回答」；
- 历史加载用生命周期世代：两个历史请求乱序返回、历史响应晚于生成返回时，
  过期响应直接丢弃，不覆盖新会话或生成中的消息；
- `newChat` / `send` 推进世代；`loadConversation` 捕获世代并二次校验 `streaming`；
- 多轮同编号 S1 各自绑定自己的 `citations`，不串源。

## 7. 测试与验证

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1126 passed / 37 skipped**（131 文件） |
| `npm run build` | 0 |
| `npm run test:pb` | **120 passed / 0 failed**（含新增 citations 真实 PB 集成 8 项） |
| `npm run test:e2e -- --grep "P2-E 引用展示"` | **3 passed**（桌面 1280×900、iPhone 390×844、Android 412×915） |
| `node scripts/migration-drill.mjs` | **PASS**（全新库 + 存量升级 + hidden 断言 + down 1 回滚） |

新增/加强测试覆盖：

- SSE：合法/非法/未使用来源、无证据不发事件、off/shadow 不发、中断一致、同编号跨轮不串源；
- 来源：20 篇注册表与授权清单一致、标题/链接重建、`source_url` 不信任、撤权来源丢弃、
  引用摘录等于实际注入证据；
- 历史：旧消息无字段、伪造/撤权来源、超长/重复/坏形状、真实撤权 resolver；
- 防伪造钩子：正确/错误/缺失内部头、本地开放开关、超管、正文更新清空、异常 503 不落库；
- **真实 PB**：伪造 citations、合法 sourceId + 伪造 excerpt、改正文清旧引用、错误凭证、
  正确凭证持久化、hidden 列表/详情不可见、跨用户读写拒绝、钩子异常失败关闭；
- 客户端：无来源不占位、一条/多条展开、marker 关联、长文本、两轮 S1 隔离、重新生成成功/
  HTTP 失败/SSE 中断/取消恢复、历史乱序/与生成交错；
- 幂等：原 requestId 409、新 requestId 正常；
- E2E：首屏无知识请求、展开/收起/点击/滚动/长文本、无横向溢出。

截图（本地 `e2e-artifacts/`，不随 Git 提交）：

- `p2e-citations-desktop-collapsed.png` / `-expanded.png`
- `p2e-citations-iphone-390-collapsed.png` / `-expanded.png`
- `p2e-citations-android-412-collapsed.png` / `-expanded.png`

## 8. 迁移与回滚

- 正向：`migrate up` 只增加 `agent_messages.citations` 可空 JSON（schema 层 hidden）；
  旧行保持原正文，字段为 null/空。
- 回滚：`migrate down 1` 只移除该字段；消息正文/会话不删除；引用元数据丢失（可重新生成）。
- 演练：`scripts/migration-drill.mjs` 在临时库验证「旧消息保留 + citations 就位 + hidden 断言 +
  down 1 后字段移除、旧消息仍在」。不触碰真实数据。
- 部署顺序：先迁移/钩子，再发布 web；回滚先回滚 web，再按需 down 迁移。

## 9. 已知风险与口径

1. **真实生成模型评测 BLOCKED**：fake provider 仅证明协议/接线/展示，不代表真实回答质量。
   引用编号合法也不代表语义引用正确——编号只证明来源被本轮证据允许，不证明模型理解正确。
2. **三种 viewport E2E 不是移动端真机验收**：桌面/iPhone 390/Android 412 只是 Chromium
   视口回归，不能替代 iOS Safari / Android 真机的软键盘、滚动惯性、字体缩放与安全区验收。
3. 历史引用只做授权/标题/链接重建；`section`/`excerpt` 是当时实际注入内容，文档内容后续更新时
   不会重写历史摘录（可通过重新生成获得新内容）。
4. **撤权无法收回用户已经获得的历史正文**：撤权后来源卡片不再展示，但当时已发送/落库的
   回答正文仍在；引用撤回不等于删除或收回历史正文。
5. 本地开发未配 `LEMO_INTERNAL_SECRET` 时需 `LEMO_INTERNAL_ALLOW_OPEN=1`；该开放模式
   **不具备防伪造能力**，生产部署必须禁用，并配置 web/PB 同值内部 secret。
6. 部分/中断回答若客户端主动断开，可能收不到 citations 事件；历史重新加载可恢复已落库的引用。

## 10. 边界

未合并、未部署、未进入 P3；未改 Hybrid v4、20 篇正式语料、模型与检索阈值；Docker 默认 off、
knowledge profile 默认关闭；未使用生产密钥。等待复审。

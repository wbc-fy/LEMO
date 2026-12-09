# P2-E R1–R3 安全与兼容性收尾证据（2026-12-10）

> 继续在 PR #137 / `E:\LEMO-knowledge-p2e` 内整改；基准 HEAD `798dfc5`。
> 只完成 R1–R3 与 R4 交付口径，不重新设计 Agent 页面；未合并、未部署、未进入 P3。

## R1 PocketBase 引用防伪造

### 实现

`backend/pb_hooks/agent-citations.pb.js` 重写：

- create / update / enrich **三个 handler 各自内联全部逻辑**，不引用同文件顶层 helper/常量
  （LESSONS §八.8 JSVM handler 隔离）；文件内无顶层 `const/let/function`。
- 内部凭证核验在 handler 内：`e.requestInfo().headers` 规范化键 + `e.request.header.get(...)`
  双读；配 `LEMO_INTERNAL_SECRET` 时 sha256 等长比较；未配 secret 时仅 `LEMO_INTERNAL_ALLOW_OPEN=1`
  本地开放。
- **本地 ALLOW_OPEN 只作开发便利，不具防伪造能力；生产必须禁用**（文档与代码注释均明确）。
- 未验证 citations → `record.set("citations", null)`；清除失败 → `ApiError(503)` 拒绝写入，
  不吞异常后保留伪造值；`record` 不可用同样拒绝。
- 可信写入：hidden 字段不会进入 `requestInfo().body` 常规字段集，使用
  `bindBody + DynamicModel({ citations: nullArray() })` 取回后 set。
- 测试故障注入 `LEMO_FAULT_AGENT_CITATIONS=verify` → 503，验证钩子异常不会被静默放行。
- 允许路径 `finally { if (allow) e.next() }`；拒绝分支 throw 不 next（§八.20）。

### 真实 PocketBase HTTP 测试

`tests/pocketbase/agent-citations.integration.mjs` 已加入 `package.json` 的 `test:pb`
（CI PocketBase integration job 直接执行）。测试均通过**真实 HTTP 写入后重新 GET**验证：

| # | 场景 | 结果 |
| --- | --- | --- |
| 1 | 普通用户创建消息携带伪造 citations | ✅ 读回 citations 为空 |
| 2 | 合法 sourceId + 伪造 excerpt | ✅ 读回 citations 为空 |
| 3 | 普通用户修改正文 | ✅ 旧 citations 清空，正文更新 |
| 4 | 错误内部凭证 | ✅ 不写入 citations |
| 5 | 正确服务端凭证 | ✅ 持久化；普通用户列表/详情不可见，本人+内部凭证可读 |
| 6 | 普通用户读写他人消息 | ✅ 详情/列表/写入均被拒绝 |
| 7 | 钩子异常 | ✅ 503 且不落库 |

完整 `npm run test:pb`：**120 passed / 0 failed**（含以上 8 项子测试）。

## R2 历史撤权与直连边界

### 实现

- 迁移 `1798900000_agent_message_citations.js`：`citations` JSON 字段 `hidden: true`。
- `onRecordEnrich`：仅超管，或「本人记录 + 内部凭证」调用 `unhide("citations")`。
  普通用户通过 PB REST 列表/详情/实时都拿不到原始引用字段；浏览器不持有超管凭据。
- `src/lib/agent/pbInternal.ts`：服务端 PB 客户端统一补 `X-Lemo-Internal-Key`；
  chat 写入与 history 读取共用，secret 只来自服务端 env。
- `/api/agent/history` 拿到原始字段后调 `parseStoredCitations`，按当前 20 篇授权注册表
  二次校验并重建 title/href/sourceId；撤权/伪造来源丢弃，旧消息回落 `[]`。
- 权限规则未扩大：仍沿用 `agent_messages` / `agent_conversations` 的 ownerId 记录级规则
  与用户 token；超管凭据不下发浏览器。

### 撤权回归

- `tests/lib/knowledge-citations-metadata.test.ts`：用真实 `docs/help/publish-note.md` 作为存储
  来源，通过 resolver 模拟当前注册表移除该文档 → `parseStoredCitations` 返回 `[]`；
  同一份存储在撤权前仍可用，证明差异只来自当前授权结果。
- `tests/lib/knowledge-citations-metadata.test.ts` 同时验证 20 篇注册表与
  `services/knowledge/corpus/authorizations.json` 的 sourceId/title 一致。
- 真实 PB 测试 5 验证 hidden 字段在普通用户列表/详情不可见，本人+内部凭证可读。

### 撤回口径

历史引用撤回只影响来源卡片，**不等于删除或收回已经发送给用户的历史正文**；
正文与引用是同一 assistant 行的不同字段，撤权不会重写历史正文。

## R3 前端状态一致性

`src/features/agent/agentStore.ts`：

- SSE 全部按本轮新 assistant 的 `id` patch，不再依赖数组最后一项。
- 重新生成：旧回答与引用保留在 messages 中；新 streaming assistant 追加在后；
  只有 `done` 且 `messageId` 非空才移除旧回答并完成替换。
- HTTP 失败、SSE 中断、超时、用户取消：移除新占位，恢复旧回答+引用，错误横幅提示
  「已保留上一次回答」。
- 历史加载使用生命周期世代：两个历史请求乱序返回、历史响应晚于生成返回时，过期响应丢弃。
- `newChat` / `send` 推进世代；`loadConversation` 取世代并二次校验 streaming。
- 多轮 S1 各自绑定自己的 citations。

测试（`tests/lib/agent-store-citations.test.ts`，8 项）：

1. 重新生成成功：旧回答保留到完成，成功后只留新引用；
2. HTTP 失败：恢复旧回答及引用；
3. SSE 中断：恢复旧回答，不留半截新回答；
4. 用户取消：恢复旧回答并展示中断状态；
5. 两个历史请求乱序返回：后发起者胜出；
6. 历史响应晚于生成：不覆盖生成中的消息；
7. 两轮 S1 不串源；
8. 旧服务端无 citations 事件兼容。

## R4 交付口径

- 客户端引用类型移除 `indexVersion`；仅服务端审计/持久化保留（`AuditCitation`）。
- 引用摘录与实际注入证据一致：`buildCitations` 的 `excerpt` 直接取最终 `EvidenceItemOut.excerpt`，
  并有单测断言与 `renderEvidenceBlock` 一致。
- 文档明确：三种 viewport E2E 不是移动端真机验收；引用编号合法不代表语义引用正确；
  真实回答质量继续 BLOCKED；撤权无法收回已获得的历史正文。

## 验证

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1126 passed / 37 skipped**（131 文件） |
| `npm run test:pb` | **120 passed / 0 failed**（真实 PB；含 citations 8 项） |
| `node scripts/migration-drill.mjs` | **PASS**（全新库 + 存量升级 + hidden 断言 + down 1 回滚） |
| `npm run test:e2e -- --grep "P2-E 引用展示"` | **3 passed**（桌面 1280×900、iPhone 390×844、Android 412×915） |
| `npm run build` | 0 |
| `npm run verify:head` | 5/5（提交后复核） |

## 边界

未合并、未部署、未进入 P3；Hybrid v4、20 篇正式语料、模型与检索阈值不变；Docker 默认 off；
无新增常驻服务/第三方依赖；真实生成模型评测仍 BLOCKED。等待复审。

# LEMO V1.0 商用许可清单（2026-12-15）

> **状态：清单**，不是授权证明。本文只登记「许可来源 / 已有证据 / 待补证据 / 判定」，
> **不新增、不推断、不编造任何“已获授权”**。凡未在证据列写出可存档文件/链接的项，一律按“未取得”处理。
>
> **判定总则：无书面许可不得上线。** 主模型与回落模型只要缺一份覆盖“面向公众的社区站点生产使用”的
> 书面许可（合同/订单/发票+当期条款/盖章函件/可存档邮件授权），对应能力就不得开启：
> 主模型未授权 → `LEMO_AGENT_ENABLED=false`；回落未逐路径授权 → `LEMO_AI_FALLBACK_MODEL` 必须为空。
> 公开网页上的协议与价目表是**证据来源**，不等于针对本项目的**书面许可**。
>
> 核对基线：工作树 `E:\LEMO-rc`，分支 `release/v1.0-rc`，HEAD `06c7de4`（2026-12-15）。
> 本文未执行任何生产配置读取、未联系供应商、未上传任何文件；外部链接只作来源登记。

## 1. 判定规则（先看这五条）

| # | 判定项 | 通过标准（缺一即阻塞） | 阻塞时的最低动作 |
| --- | --- | --- | --- |
| J1 | 主模型商业使用 | ① 付费档/商务合同或书面授权；② 明确覆盖“LEMO 社区站点面向公众的生产使用”；③ 记录协议版本、账号主体、生效日期与存档位置 | `LEMO_AGENT_ENABLED=false`，不得以“先开着看”上线 |
| J2 | 回落模型 | 每个回落模型**单独**有同范围书面许可；无法覆盖就必须置空 | `LEMO_AI_FALLBACK_MODEL=` 并在容器内验证为空、验证 429/5xx 不回落 |
| J3 | Embedding | 许可允许商用；随镜像/权重分发保留版权与许可声明（NOTICE/LICENSE） | 补 NOTICE；补不齐不得分发含权重的镜像 |
| J4 | 站内帮助语料（`docs/help`） | 每篇有 `approved=true`、审批人、日期、许可、`content_sha256`；许可为 `project` | 缺审批记录的文档不得进索引；改动后必须重新审批 |
| J5 | 专业模型语料（`docs/models`） | 175 篇有正式审批记录 + 逐文件 SHA-256；`public-domain` 事实摘要需来源页条款复核，`project` 教程需权属确认 | 未复核的部分不得对外启用 models 库；保留单库 help 运行 |

> 术语：
> - **书面许可**：可存档、可指向本项目与本用途的授权文本（合同、订单、发票+当期条款、盖章授权函、
>   可归档的邮件确认）。**公开网页条款/价目页 ≠ 书面许可**，但它是书面许可必须覆盖的条款版本依据。
> - **免费档**：供应商条款通常只允许非商业、个人研究学习；对外运营站点不得据此上线。
> - **“已获授权”只能由证据列支撑**；本清单任何“条件放行”都不等于“已授权”。

## 2. 逐项清单

### 2.1 生成模型（智谱开放平台）

| # | 对象 | 用途/范围 | 许可来源（登记） | 已有证据（可核对） | 待补证据 | 责任人（占位） | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | 主模型 `glm-4.7-flashx` | 站内小乐对话（生产、面向登录用户） | 智谱开放平台《用户服务协议》2026-11-27 版：§五.2 付费功能在支付对价或取得授权后可按授权商用；§四.6(3) 免费服务不适用于高连续性生产环境（智谱官方条款页，链接见 `docs/audit/2026-12-08-agent-provider-license-register.md`） | `docs/audit/2026-12-08-agent-provider-license-register.md`（状态 **OPEN 未关闭**）；`docs/audit/2026-12-13-v1-production-check.md`（明确“未见商用授权凭证”）；评测用 Key 的隔离记录（`docs/audit/2026-12-10-p2g-credential-review.md`，**仅评测范围**） | ① 供应商账号主体（企业/个人）与付费开通凭证；② 合同/订单/发票或书面函件，明确覆盖“公开社区站点生产使用”；③ 协议版本与价目快照（含核对日期）；④ 存档位置（私有存储路径/编号） | 所有者（商务）/ 法务（如有） | **阻塞**：当前无书面许可证据，Agent 不得开启 |
| C2 | 生产实际模型值 | 配置一致性 | — | `src/lib/agent/providers/zhipu.ts` 代码默认 `glm-4.7-flash`；`.env.production.example` 仍写 `LEMO_AI_MODEL=glm-4.7-flash` 且注释为“免费档” | 目标机容器内 `printenv LEMO_AI_MODEL` + `/api/agent/diagnostics` 的 `fallbackModel`/模型自述；确认实际值与 C1 授权模型**逐字一致** | 运维 | **阻塞**：模板默认是免费档；未显式改成已授权模型前不得开启 Agent |
| C3 | 回落模型（若启用） | 429/5xx 时的备用模型 | 项目记录过的回落候选为 `glm-4-flash-250414`（**免费档**，见 `docs/audit/2026-12-08-knowledge-engine-baseline.md` §6.2、`docs/audit/2026-12-10-p2g-credential-review.md`） | 代码/配置层已禁止默认回落：compose `${LEMO_AI_FALLBACK_MODEL-}`、`zhipu.ts` 无默认回落、`tests/lib/agent-fallback-empty.test.ts` 证明 429/5xx 不回落；`.env.production.example` 留空 | 若启用：该模型的独立书面许可（同 J2）+ 目标机 `printenv` 为空/非空证据 + 不回落验证。**当前结论：保持空** | 所有者 / 运维 | **可上线的前提是置空**；一旦填值且无逐路径书面许可 → **阻塞** |
| C4 | 评测/对照模型（`glm-4.7-flash`、`glm-4.7-flashx` 白名单等） | 仅隔离评测，不面向生产用户 | 评测凭据与生产分账（`docs/audit/2026-12-10-p2g-credential-review.md`） | 评测报告与账本（`docs/audit/2026-12-14-p2g-formal-result.md` 等） | 明确“评测 Key 不进生产”；生产 Key 与评测 Key 的项目/权限分离证据 | 运维 / 审计 | **不适用于生产**；不得把评测授权当生产授权（本清单不据此放行 C1） |

### 2.2 Embedding（本地 ONNX，无运行时下载）

| # | 对象 | 用途/范围 | 许可来源 | 已有证据 | 待补证据 | 责任人 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | `BAAI/bge-small-zh-v1.5`（ONNX，512 维） | 站内帮助 + 专业模型两个知识库的向量化/检索 | **MIT**（HuggingFace 模型卡 `cardData.license=mit`；commit `7999e1d3359715c523056ef9478215996d62a620`） | 2026-12-15 复核 [HF 模型卡 API](https://huggingface.co/api/models/BAAI/bge-small-zh-v1.5)：`license:mit`、`sha=7999e1d3…a620`；`docs/audit/2026-12-09-knowledge-p1b-formal-acceptance.md` §3（MIT + 固定 commit + revision `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca`）；`services/knowledge/models/MANIFEST.example.json`（`license:"MIT"` + 文件哈希）；`docs/audit/2026-12-09-knowledge-p1b-real-models.md`（所有者批准下载测试、权重存 `E:\LEMO-models`、不入 Git、运行时不下载） | ① 权重目录内保留模型卡/许可文本与版权声明（MIT 要求随分发保留）；② 镜像内 `NOTICE`/`LICENSES` 清单含 BGE 的 MIT 文本；③ 权重 SHA-256 与 revision 的归档记录（不提交权重本身） | 运维 / 审计 | **条件放行**：MIT 允许商用；补 NOTICE/LICENSE 后可上线 |
| E2 | `BAAI/bge-m3`（ONNX，1024 维） | 对照实验，**不是生产模型** | MIT（同模型卡） | 同 E1 的模型对比记录（`docs/audit/2026-12-09-knowledge-p1b-model-comparison.md`） | 若未来启用：同 E1 的 NOTICE/归档；当前不启用 | 审计 | **不适用**（未启用）；启用即按 E1 补证 |
| E3 | ONNX Runtime / tokenizer | 推理运行时 | ONNX Runtime MIT（项目记录）；tokenizer 随模型分发 | `docs/audit/2026-12-08-knowledge-engine-baseline.md` §6.3（组件许可表） | 镜像内第三方许可清单（NOTICE）覆盖 Python 依赖与 ONNX Runtime | 运维 | **条件放行**：随镜像保留许可文本 |

### 2.3 语料

| # | 对象 | 规模 | 许可 | 许可来源/审批记录 | 待补证据 | 责任人 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | 站内帮助 `docs/help` | 20 篇 | `project`（项目自有） | `services/knowledge/corpus/authorizations.json`（version 1，SHA-256 `b17402edf84964da9307ebc6beba357071929083e656aa77283cf988bde046d4`）：审批人 `LEMO 所有者`、批准日 2026-12-09、scope `public-user-help`、逐篇 `content_sha256` | 所有者确认该审批清单的**归档位置**（私有存储编号）或补充一份可存档的书面授权；文档内容变更后重新审批的记录 | 所有者 / 审计 | **条件放行**：有审批记录；待所有者确认即书面许可 |
| D2 | 专业模型档案 `docs/models/profiles` | 105 篇 | `public-domain`（只登记事实） | `services/knowledge/corpus/models-authorizations.json`（version 2，SHA-256 `fd657d7302954193d0d62d35346a7f6b489019c955d5a9572dfa358f575b1e05`）：审批人 `LEMO 所有者`、批准日 2026-12-15、scope `public-model-knowledge`、逐文件 SHA-256；`license_basis` 写明“仅登记万代官方商品信息页可核对事实，未复制官方图片/说明书/介绍正文”（`docs/audit/2026-12-15-p3-formal-integration.md` §2） | ① 来源页（`manual.bandai-hobby.net` 等）**使用条款**复核记录：事实不受版权保护 ≠ 允许抓取/再利用，需确认未违反来源站条款；② 来源 URL 与核对日期记录（`docs/models/verification-batch3.md`、`verification-batch4.md` 为核对记录，但未覆盖条款）；③ 所有者对“事实摘要”口径的书面确认 | 所有者 / 法务（如有） | **待补**：缺来源页条款复核；补齐前 models 库可按“已审批语料”运行，但商用判定不得写“已完全合规” |
| D3 | 原创教程 `docs/models/guides` | 70 篇 | `project` | 同上清单（70 条 `project`）；文件首行声明 `原创整理 · 许可：project · 审核：pending · 来源：乐模编辑部`（`docs/models/README.md`） | ① 作者/编辑权属确认（雇佣/委托/原创声明），或所有者书面确认项目拥有发布权；② 正式发布以 `approved=true` 为准，正文首行 `审核：pending` 是编辑期声明，需在发布流程中更新/说明 | 所有者 | **条件放行**：有审批记录；待权属确认 |
| D4 | 未授权外部素材 | — | — | 规则：未授权素材不得进索引；importer 以授权清单 fail-closed（`services/knowledge/README.md`、`docs/audit/2026-12-15-p3-formal-integration.md` §2） | 每次扩批前复核来源与许可；不得把“诊断夹具授权”（`diagnostic-fixture-only`）当发布审批 | 审计 | **规则项**：无新增待补 |

### 2.4 第三方依赖与镜像分发（辅助项）

| # | 对象 | 许可（项目记录） | 已有证据 | 待补证据 | 责任人 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| L1 | PocketBase / Next.js / React / FastAPI / Python / SQLite / ONNX Runtime / Caddy 等 | 以各自 LICENSE 为准（宽松许可为主） | `docs/audit/2026-12-08-knowledge-engine-baseline.md` §6.3（组件许可表，部分项） | 生成一份随镜像的 `NOTICE`/`LICENSES` 清单，逐项列名称、版本、许可与链接；确认无 GPL/AGPL 类传染性依赖进入分发 | 运维 / 审计 | **条件放行**：补清单 |

> 说明：Caddy 仅在使用 `proxy` profile 时以独立容器运行，不属于 web 镜像内部代码；其许可仍应出现在部署清单里。

## 3. “无书面许可不得上线”的判定（汇总）

| 判定项 | 当前证据是否足够 | 上线影响 | 责任人（占位） | 判定 |
| --- | --- | --- | --- | --- |
| **D-01 主模型商用书面许可** | **否**（仅有公开协议与价目登记，无针对本项目的书面许可） | Agent 不得开启；`LEMO_AGENT_ENABLED=false` | 所有者（商务）/ 法务 | **阻塞上线** |
| **D-02 回落模型逐路径书面许可** | **否**（候选为免费档；当前策略是置空） | 保持 `LEMO_AI_FALLBACK_MODEL=` 并验证为空；填值即阻塞 | 所有者 / 运维 | **可上线的前提=置空** |
| **D-03 Embedding MIT 声明保留** | 许可本身足够；NOTICE 待补 | 补 NOTICE 后可上线；补不齐不得分发含权重镜像 | 运维 / 审计 | **条件放行** |
| **D-04 help 语料 project 审批** | 有清单内审批（2026-12-09），归档确认待补 | 未确认前按“有记录、待书面”处理；新增/改动必须重审 | 所有者 / 审计 | **条件放行** |
| **D-05 models 语料 public-domain/project 审批** | 有清单内审批（2026-12-15）；来源页条款复核待补 | 条款复核完成前不得宣称“完全合规”；models 库可按已审批语料运行 | 所有者 / 法务 | **待补** |
| **D-06 生产实际模型值一致** | **否**（模板仍是免费档 `glm-4.7-flash`） | 未显式设置已授权模型前不得开启 Agent | 运维 / 所有者 | **阻塞上线** |

> 一句话给上线评审：**“有协议页面”不等于“有商用许可”。D-01/D-06 未闭合前，小乐对话整体保持关闭
> 是唯一合规选项；D-03~D-05 属“补齐分发/归档证据”的条件项，不能用“已审批”替代“已归档”。**

## 4. 责任人占位与签字

| 角色 | 姓名/工号（待填） | 职责 | 日期 | 结论 |
| --- | --- | --- | --- | --- |
| 所有者 | | 最终商用判定；签署 D-01~D-06 | | |
| 法务/合规（如有） | | 协议条款复核、书面许可归档 | | |
| 运维 | | 容器内实际值留证、NOTICE/许可清单、回落置空验证 | | |
| 审计/清单维护 | | 本清单更新、证据编号与复核 | | |

## 5. 证据存放规则

- **可以进仓库**：审批清单 JSON（含审批人/日期/许可/哈希）、只读配置自述（不含密钥）、
  容器 `printenv` 的**非敏感**开关值、NOTICE 清单摘要、本清单。
- **不得进仓库**：合同/订单/发票原件或截图、账号主体与联系人信息、密钥/Token、
  供应商后台截图中的账户信息、含个人信息的授权邮件。这些放所有者私有存储，仓库只登记**编号与存放位置**。
- 每份证据登记：名称、版本/日期、SHA-256（文件类）、存放位置、访问人清单。

## 6. 变更记录

| 日期 | 变更 | 依据 |
| --- | --- | --- |
| 2026-12-15 | 建立本清单：逐项登记主模型/回落/Embedding/语料/依赖的许可来源与缺口；不新增任何“已获授权”结论 | `docs/audit/2026-12-14-v1-production-checklist.md` §3；`docs/audit/2026-12-08-agent-provider-license-register.md`；`docs/audit/2026-12-15-p3-formal-integration.md`；`services/knowledge/corpus/*.json` |

## 7. 复核提示（给审计/所有者）

1. 先看 §3：D-01/D-06 是否仍是“阻塞”。若所有者已拿到书面许可，请把证据编号填进 C1 的“待补证据”，
   **不要直接改判定**——判定由所有者根据证据在签字栏给出。
2. 检查 §2.1 C3：生产容器内 `LEMO_AI_FALLBACK_MODEL` 必须为空；命令与预期见
   `docs/audit/2026-12-14-v1-production-checklist.md` §9 第 5b 条与
   `docs/audit/2026-12-14-v1-rollback-runbook.md` §1。
3. 检查 §2.2 E1：镜像内是否有 BGE 的 MIT 文本与版权行；权重目录是否只读挂载、运行时不下载。
4. 检查 §2.3 D1/D2：授权清单的 `content_sha256` 与当前文件是否一致；任何文件改动后清单是否重新审批
   （清单变更即旧授权失效）。
5. 本清单**不构成**对任何外部主体的法律意见；条款最终解释以供应商与所有者法务确认为准。

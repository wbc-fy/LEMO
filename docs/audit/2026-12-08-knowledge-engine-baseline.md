# 小乐本地 RAG 知识引擎 · P0 基线审计（2026-12-08）

> 授权与范围：所有者当轮要求「严格按照 [LEMO Knowledge Engine V1.0](../planning/LEMO-Knowledge-Engine-V1.0.md)
> 推进，本轮仅执行 P0」。本报告只做**只读审计 + 评测集设计 + 选型建议**：
> 未实现知识服务、未迁移数据库、未改任何生产配置、未合并、未部署。
> 审计基准：`origin/main` @ `aea013e`（2026-12-08 22:31 +0800，PR #128 合并后）；
> 生产 `/opt/lemo` @ `faa3cda`（PR #126，落后 origin/main 7 个提交）。只读探针时间 2026-12-08 23:04–23:20（Asia/Shanghai）；主机地址在本文按仓库惯例记为 `<生产主机>`。

## 0. 结论摘要

| 维度 | 结论 | 对 P1/P2 的影响 |
| --- | --- | --- |
| 架构可接 | 现有 Agent 链路有清晰的单点接入位（chat route 的「证据拼装」之前），SSE 与工具循环可以不动 | P2 按计划新增 `src/lib/agent/knowledge/`，不改 orchestrator 的同步工具循环 |
| 服务器资源 | 2 vCPU / 1.7 GiB 内存 / 19 GiB 可用盘；空闲时可用内存 740 MiB，PB 已占 232/384 MiB | **BGE-M3（GB 级权重）+ Qdrant 同机部署不可行**；P1 只在本机开发，P2 前必须扩容或换小模型/独立节点 |
| 供应商条款 | 智谱免费档协议写明「非付费功能仅可非商业、个人研究学习的方式使用」，且「不应将免费服务用于对连续性有较高要求的生产环境或关键业务」 | **P2 上线前是硬阻塞**：要么付费/取得书面授权，要么更换 provider；P1（纯本地）不受影响 |
| 数据与权限 | agent 三集合记录级属主隔离；`kits` 缺产品编号/发售日/别名/版本，`mod_parts` 适配只有自由文本 `fitText`；**生产 `kits` 0 行、`mod_parts` 1 行、`mod_part_kits` 0 行** | P3、P4 的 ≥95% 目标在补字段/补数据/补授权前无法达成；不得用相似度顶替 |
| 基线数字 | **未测**：本机无 provider 密钥，生产密钥禁止外带，且 P0 禁止生产写入 | 已提供可复跑的 runner 设计与口径；需所有者授权后补测（见 §7） |
| 交付 | 100 题冻结评测集 + 24 条安全案例 + 结构闸门；三份报告 | 评测集结构已进 `npm test`，不会因改文档而静默失效 |

一句话：**P0 的审计目标达成，但按计划自己的退出条件，资源与条款各有一项「不满足」，
基线数字一项「未取得」。因此本轮的结论是「P0 可交付、P2 不可开工」，建议只批准 P1（本地离线）并同时处理 §11 的两个决策。**

## 1. 审计方法与证据边界

### 1.1 做了什么

| 方式 | 对象 | 产出 |
| --- | --- | --- |
| 读代码 | `src/app/api/agent/**`、`src/lib/agent/**`、`src/features/agent/**`、`src/lib/tools/**`、`backend/pb_hooks/agent.pb.js`、相关迁移 | §3、§4 |
| 读文档 | `AGENTS.md`、`CLAUDE.md`、`docs/planning/AGENT-ROADMAP.md`、`docs/planning/V3-NEXT.md`、`docs/DEPLOY.md`、`docs/OPERATIONS.md`、`docs/LESSONS.md`、`README.md`、`docs/MODULES.md` | §2、§3 |
| 只读 SSH 探针 | `<生产主机>`：`uptime`/`free -m`/`df -h`/`nproc`/`docker ps`/`docker stats --no-stream`/`docker images`/`docker system df`/`du -sh pb_data`/`git log`/`.env` 指定键名 | §5 |
| 只读 HTTP | `https://api.lemo67.com/api/health`、`https://lemo67.com/api/health` | §2 |
| 出口连通性 | 服务器上 `curl -I` 到 PyPI / 清华镜像 / HuggingFace / hf-mirror / ModelScope / Docker Hub / DaoCloud | §5.3 |
| 公开条款 | 智谱用户协议（2026-11-27）、模型概览；HuggingFace 模型卡 API；Qdrant LICENSE | §6 |
| 结构闸门 | `tests/knowledge/eval.test.ts` 进 `npm test` | §8 |

### 1.2 明确没做（避免"审计过了等于验过了"）

- 没有跑 `npm run deploy`、没有重启容器、没有 `docker compose up/down`、没有拉取任何新镜像。
- 没有写 PocketBase（没有创建/更新/删除任何记录、没有跑迁移）。
- 没有读取生产 `.env` 的值；只核对了 17 个非敏感键是否配置，以及 3 个密钥键是否**非空**（未打印内容）。
- 没有使用生产 `LEMO_AI_API_KEY` 发起模型调用（原因见 §7）。
- 没有验证真实用户样本、没有导出任何用户内容。

## 2. 仓库与部署事实

| 项 | 事实 | 证据 |
| --- | --- | --- |
| 审计基准 | `aea013e`（Merge PR #128，2026-12-08 22:31 +0800） | `git log origin/main -1` |
| 生产版本 | `faa3cda`（Merge PR #126，2026-12-08 15:29 +0800），落后 7 个提交 | 服务器 `git log -1`；`git rev-list --count` |
| 生产工作区 | 干净（`git status --short` 无输出） | 只读探针 |
| 部署形态 | `/opt/lemo` + Docker Compose，5 个容器：web / pocketbase / worker / caddy / backup | `docker ps` |
| 健康检查 | `https://api.lemo67.com/api/health` → 200 `{"message":"API is healthy."}`；`https://lemo67.com/api/health` → 404（API 在子域，属预期） | curl |
| Compose profiles | `proxy,worker`（caddy 与 worker 已起） | 生产 `.env` 非敏感键 |
| Agent 开关 | `LEMO_AGENT_ENABLED=true`（生产已开放对话） | 生产 `.env` |
| 模型配置 | 主 `glm-4.7-flash`，回落 `glm-4-flash-250414`，基址 `open.bigmodel.cn/api/paas/v4` | 生产 `.env` |
| 预算配置 | 个人日 20 / 全站日 100 / 全局并发 2 / 单轮工具 3 / 输出 2048 / 整轮 60s | 生产 `.env` |
| 密钥 | `LEMO_AI_API_KEY`、`LEMO_INTERNAL_SECRET`、`TURNSTILE_SECRET` 均非空（未读取值） | 只读 grep |
| SSE 反代 | Caddy 对 `/api/agent/*` 绕过 `encode`（v2.4.6 会憋流） | `proxy/Caddyfile:85-90` |
| CI | PR 6 个 job：typecheck+test+build、PB 集成、安全镜像、迁移演练、浏览器 E2E、备份恢复演练 | `.github/workflows/pr-checks.yml` |

**结论性观察**：生产比 `origin/main` 旧 7 个提交。P1 的分支必须基于 `origin/main`（本 PR 已如此），
任何「在生产上试」的想法都会引入版本差风险，直接排除。

## 3. Agent 架构审计

### 3.1 请求链路（POST /api/agent/chat）

代码：`src/app/api/agent/chat/route.ts`（408 行，单文件承载鉴权/额度/会话/落库/SSE）。

| # | 步骤 | 关键实现 | 失败语义 |
| --- | --- | --- | --- |
| 1 | 总开关 | `LEMO_AGENT_ENABLED !== "true"` 直接 503 | 桌宠与工具箱不受影响 |
| 2 | Bearer 鉴权 | `verifyBearer()` 调 PB `auth-refresh`，401 与 503 分开 | invalid→401，unreachable→503 |
| 3 | 参数校验 | zod：`requestId` 8–64、`message` 1–2000、`context{page,modelId}` | 400 |
| 4 | 并发闸 | 进程内 `active` + `perUser`；**在第一个 await 前同步预占** | 409 重复 / 429 忙 |
| 5 | 会话归属 | 用用户 token 的独立 PB 实例 `getOne(cid)` | 404「不存在或不属于你」 |
| 6 | 额度扣减 | PB `/api/lemo/agent/usage` `consume`，`(ownerId,requestId)` 幂等 | 400 额度 / 503 不可达 / 409 duplicate |
| 7 | 早期结算 | 建会话/读历史/落 user 消息失败时显式 `reportUsage(0,0,error,reason)` | 不把额度行永远留在 reserved |
| 8 | 页面上下文 | 客户端只给 route + id；服务端白名单查表 + 按 id 重查名字 | 查不到只保留页面名 |
| 9 | 历史注入 | `agent_messages.getFullList`，regenerate 时排除上一条 assistant | 失败→503 并结算 |
| 10 | 落 user 消息 | `agent_messages.create`（ownerId=uid） | 失败→503 并结算 |
| 11 | 组装上下文 | `buildContextMessages()`（system + 截断历史 + 本轮） | — |
| 12 | 流式生成 | `runAgent({messages, provider: zhipuProvider, signal})` | ProviderError→`error` 事件 |
| 13 | finally 收尾 | 落 assistant 消息、`reportUsage`（成功/失败/中断都记）、亲密度、`done`、`releaseSlot` | 结算失败只打日志 |

**对知识引擎的含义**：第 11 步之前是唯一的证据注入位；第 12 步的 `runAgent` 是同步工具循环，
不应为了 RAG 改成异步工具调用（会牵动额度、首字延迟、兜底收尾三条既有逻辑）。

### 3.2 SSE 契约

服务端发 6 类事件：`start{conversationId, remaining}` → `text_delta{text}` → `tool_start{name}` /
`tool_result{name,result}` → `error{message}` → `done{conversationId,messageId}`。

客户端 `src/features/agent/agentStore.ts` 用 `if/else if` 逐事件解析，**未知事件被忽略**。
因此 P2 增加 `sources` 事件对旧客户端是兼容的；但历史回放要能显示来源，必须把来源落到
`agent_messages`（当前无该字段 → P2 需要一次迁移，属于「新增可选字段」，不破坏旧行）。

### 3.3 上下文与提示词

- `buildContextMessages()`：历史从新往旧取，`CHAR_BUDGET=8000`（≈8K token），`MAX_TURNS=12`。
- `SYSTEM_PROMPT`（`src/lib/agent/prompts.ts`）当前**明确写着**：
  「你读不到站内的模型资料、改件库、帖子、展柜和制作进度」，并禁止编造型号/零件编号/适配关系。
- 这带来一个直接后果：**未接入 RAG 前，站内帮助类问题的事实基线天然很低**——
  模型被要求承认查不到。这不是模型能力问题，而是当前设计的诚实边界。
- 页面上下文只拼服务端核验过的页面名与资源名，客户端字符串不进提示词（已有测试覆盖）。

### 3.4 工具编排

- 注册表只有 3 个纯函数：`calculate_scale`、`calculate_paint_ratio`、`convert_color`（`registry.ts`）。
- `MAX_TOOL_CALLS=3`；模型只提议，服务端 `findTool` + zod 重新校验后执行。
- 后续轮 15s 轮内超时；模型挂了且有工具结果时走确定性收尾（`summarizeResults`）。
- 用量三态 `complete/partial/unknown` 已贯通到 PB 结算，`unknown` 不当成 0 消耗。

### 3.5 额度与幂等

- 路由 `POST /api/lemo/agent/usage`（`backend/pb_hooks/agent.pb.js`，365 行）。
- 双闸：个人日上限 + `ownerId="_global"` 哨兵行；事务 + 原子 SQL（不读改写）。
- 请求级幂等：`agent_usage_requests UNIQUE(ownerId,requestId)`；consume 重复返回首次 remaining；
  tokens 用 `state reserved→settled` 条件更新，只有赢家写日账本。
- 内部凭据：`X-Lemo-Internal-Key` + `LEMO_INTERNAL_SECRET`；未配置时除非显式本地开关，否则 503。
- 封禁期 403，不消耗额度。管理员无限额度，`agent_quotas` 可覆盖。

### 3.6 历史

`agent_conversations` / `agent_messages` 的 list/view/create/update/delete **全部**是
`ownerId = @request.auth.id`；DELETE 先逐条删消息再删会话（PB 无级联）。
`/api/agent/history` 还有 120 次/分钟的进程内限流（chat route 没有这个限流，靠额度与并发闸）。

### 3.7 P2 接入边界（建议，待 P1 后复审）

**可以改**：

1. 新增 `src/lib/agent/knowledge/`（`server-only`）：客户端、契约校验、意图路由、证据裁剪、超时。
2. `chat route` 在第 6 步（额度幂等通过）之后、第 11 步之前插入一次检索；其余顺序不动。
3. 新增 SSE 事件 `sources`，并在 `agent_messages` 增可选 `sources` 字段（P2 迁移）。
4. 环境变量：`LEMO_KNOWLEDGE_ENABLED`（默认 false）、`LEMO_KNOWLEDGE_MODE=off|shadow|answer`、
   `LEMO_KNOWLEDGE_URL`（容器内网）、`LEMO_KNOWLEDGE_TIMEOUT_MS`（建议 1500）、`LEMO_KNOWLEDGE_TOP_K`（5）、
   `LEMO_KNOWLEDGE_TOKEN_BUDGET`（1500）。

**不要改**：

1. `runAgent` 的同步工具循环与 `MAX_TOOL_CALLS` 语义（RAG 不走"模型自主决定检索"）。
2. 额度顺序与 `requestId` 幂等（否则重复扣费/重复检索）。
3. 请求体契约：不新增"把整段历史传给知识服务"的字段；只传当前问题 + 必要的公开型号提示。
4. 不把知识服务暴露到公网、不让浏览器直连、不把用户 token 传给知识服务。

**降级必须写死**：检索超时/不可达 → 不阻塞回答；专业事实注明未能核验；空结果 → 询问型号或说明暂无依据。

## 4. 数据与权限面

### 4.1 Agent 相关集合

| 集合 | 用途 | 读写边界 |
| --- | --- | --- |
| `agent_conversations` | 会话 | 全规则 ownerId=本人 |
| `agent_messages` | 消息（含 toolResults、input/outputTokens） | 全规则 ownerId=本人；**无 sources 字段** |
| `agent_usage_daily` | 日账本 | 本人可读；写全 null，只能走终端路由 |
| `agent_usage_requests` | 请求幂等行（reserved/settled） | 仅终端路由 |
| `agent_preferences` / `agent_quotas` | 养成与额度覆盖 | 各自规则 |

### 4.2 业务集合（P3/P4 依赖）

| 集合 | 现有字段（与知识引擎相关的） | 缺口 |
| --- | --- | --- |
| `kits` | `legacyId, name, brand, grade(HG/MG/RG/PG/MGEX/other), scale, intro` | **无官方产品编号、无发售日、无中文/日文/英文别名、无版本字段** |
| `mod_parts` | `authorId, title, intro, glbKey, license(online/display/original), status(published/hidden), effectPhotos, fitText(≤120 字自由文本)` | `fitText` 是设计师自述；**无结构化适配字段** |
| `mod_part_kits` | `partId, kitId` 链接表 | 可做结构化过滤，但数据完整性未知；索引公开可读 |
| `build_models` / `owned_model_parts` | 预拼装模型与个人进度 | P4C 才评估；默认不入公共向量库 |
| `posts` / `comments` / `private_messages` | 社区内容 | 只在 P4B 接最小公开字段；私信永不入索引 |

**关键结论**：P3 的「精确型号组 ≥95%」和 P4 的「适配组 ≥95%」在现有 schema 下**不可能达成**——
不是模型不够强，而是没有可核验的结构化事实。补字段是另一次最小迁移 PR（P3 前置），不能靠
向量相似度猜。`fitText` 必须按「作者自述」标注，不能升级为官方事实。

### 4.3 生产数据量（公开集合，匿名只读 API）

2026-12-08 23:20 用公开 list 接口读 `totalItems`（不带凭据，只读，未触发任何写）：

| 集合 | 行数 | 对知识引擎的含义 |
| --- | --- | --- |
| `kits` | **0** | P3 的 50–100 个高频产品要从零录入；这不是检索问题，是数据生产问题 |
| `mod_parts` | **1** | P4A 只有 1 个已发布改件可索引 |
| `mod_part_kits` | **0** | 适配链接表是空的：P4 的适配题没有任何结构化样本 |
| `build_models` | 3 | 预拼装/型号上下文极少 |
| `posts` | 310 | 社区内容量足够做「玩家经验」索引，但必须按公开字段 + 实时权限 |
| `shops` | 0 | 店铺关联为空，P4 不涉及 |

**这意味着**：计划 §04 把 P3/P4 写成「建统一产品标识 → 50–100 个高频产品 → 接改件」，
但现实是 **产品主数据为 0**。P3 的真实工作量主要是"资料采集 + 授权 + 人工录入/审核"，
不是"接一个检索接口"。P4 在 `mod_part_kits` 有真实数据之前，只能做"不得肯定适配"的拒答题，
做不了 ≥95% 的准确率验收。

**建议**：在 P1 之后增加一个**最小数据运营批次**（录入 10–20 个高频 kits + 5–10 个已发布改件的
适配链接，全部带来源与授权），再谈 P3 的检索。否则 P3 的退出条件没有分母。

## 5. 服务器资源实测（2026-12-08 23:04）

### 5.1 主机

| 项 | 实测值 |
| --- | --- |
| CPU | 2 vCPU（Intel Xeon Platinum） |
| 内存 | 1736 MiB total / 806 MiB used / **740 MiB available**；Swap 2047 MiB（已用 0） |
| 磁盘 | `/dev/vda3` 40G，19G used，**19G avail（50%）**；inode 16% |
| 负载 | `load average: 0.10, 0.09, 0.07`；uptime 21 天 23 小时 |
| 系统 | Ubuntu 22.04.5 LTS，kernel 5.15.0-191，x86_64 |
| 运行时 | Docker 29.9.1 / Compose v5.6.0；宿主机有 Python 3.10.12、pip 22.0.2；**无 node** |

### 5.2 容器占用（`docker stats --no-stream`）

| 容器 | 内存（RSS / limit） | CPU | 备注 |
| --- | --- | --- | --- |
| `lemo-pocketbase-1` | **231.8 MiB / 384 MiB** | 0.01% | 已用掉 60% 限额，只剩 ~152 MiB 余量 |
| `lemo-web-1` | 94.6 MiB / 512 MiB | 0.20% | SSR 峰值未测 |
| `lemo-worker` | 43.9 MiB / 512 MiB | 0.12% | 常驻空闲 |
| `lemo-caddy` | 16.1 MiB / 1.696 GiB | 0.00% | 未设明确 limit |
| `lemo-backup` | 1.3 MiB / 96 MiB | 0.00% | 定时任务 |

磁盘侧：Docker 镜像 9.73 GB（**8.65 GB 可回收**）、构建缓存 1.94 GB（1.52 GB 可回收）、
卷 975 MB；`pb_data` 877 MB（其中 backups 602 MB、storage 28 MB）。最近一次异地备份成功
`2026-12-08T05:13:22Z`。

**解读**：这台机器还有余量，但余量的形态是「闲置 + 可回收镜像」，不是「可以再跑一个 Python +
向量库 + GB 级模型」。PB 的 384 MiB 限额只剩 152 MiB，Web 构建期会短时吃满内存（LESSONS §八.33/§八.39/§八.50
三次实测：2C2G 上 `next build` 会全机用户态饥饿，最坏内核重启）。

### 5.3 出口连通性（服务器上实测，`curl -o /dev/null`）

| 目标 | 结果 | 含义 |
| --- | --- | --- |
| `pypi.org/simple/` | 200，但耗时 12.0s（触到 `--max-time` 上限） | 可通但慢，装依赖要配镜像/重试 |
| `pypi.tuna.tsinghua.edu.cn` | 200，3.4s | 建议固定清华镜像 |
| `huggingface.co` | **000（连接失败，6.2s）** | 权重不能直接从 HF 拉 |
| `hf-mirror.com` | 200，1.2s | 可用镜像 |
| `www.modelscope.cn` | 302，0.1s | 可用（BGE 系列有官方镜像） |
| `registry-1.docker.io` | **000（连接失败）** | compose 拉新镜像必须先配 mirror |
| `docker.m.daocloud.io` | 401，0.2s | 镜像源可达（401 是未带凭据的正常响应） |

**解读**：P1 的「模型权重预下载并校验版本」在服务器上必须走 ModelScope / hf-mirror，且镜像源要
提前配好；这条如果不写进 P1 实施单，第一次部署必然在拉镜像/拉权重上卡住。

## 6. 供应商条款、模型上限与许可

### 6.1 智谱免费档（**P2 硬约束**）

- 来源：[大模型开放平台用户服务协议](https://docs.bigmodel.cn/cn/terms/user-agreement)（更新日期 2026-11-27）。
- §五.2 原文：「对于大模型开放平台及平台内模型的**非付费功能**，您仅可以**非商业的、个人研究学习的方式**使用」；
  付费功能在按规则支付对价或另行取得授权后才可商业使用。
- §三.4(7) 同时说明：把服务集成进自有产品并向终端用户提供，**不视为**「向第三方转售/转授权」的受限行为，
  但仍须遵守协议与产品规则。
- §四.6(3) 原文：「您不应将免费服务用于对连续性、稳定性有较高要求的生产环境或关键业务」；
  免费服务可能被限流、调整或终止，且不承担由此产生的损失。
- §七.2：除法律要求或经单独同意外，原则上不把用户数据用于训练；安全审核与用户主动反馈排障除外。

**判断**：条款字面上把「非付费功能」限定在非商业、个人研究学习，并明确不建议用于对连续性有要求的生产环境。
LEMO 是对外开放、已备案的社区站点，是否构成「商业使用」需要所有者与智谱确认，不由审计单方面定性。
但这两条足以让 **P2 上线不能默认放行**：在拿到付费档、书面授权或更换 provider 之前，
P2 只能停在本地/白名单内测，不能对外扩大。

### 6.2 模型上下文与输出上限（官方模型概览）

| 模型 | 上下文 | 最大输出 | 用途 |
| --- | --- | --- | --- |
| `glm-4.7-flash` | 200K | 128K | 主模型（免费文本模型） |
| `glm-4-flash-250414` | 128K | 16K | 免费回落 |

现行配置只用 2048 输出 token、历史预算 8000 字符，远低于上限——**token 预算不是瓶颈，延迟与并发才是**。
按全站 100 次/日、每次最坏 ~10K 输入 token 估算，日用量上限约 1M token 量级，对免费档是可承受的
（免费档的并发与限流以平台当期规则为准，本审计未取得官方并发数字；现行全局并发 2 的配置本身就可能排队）。

### 6.3 组件许可

| 组件 | 许可 | 证据 | 影响 |
| --- | --- | --- | --- |
| BGE-M3 | **MIT** | [HF 模型卡 API](https://huggingface.co/api/models/BAAI/bge-m3) 的 `cardData.license=mit` | 可商用、可自托管；仍需保留版权与许可声明 |
| Qdrant | **Apache-2.0** | [LICENSE](https://raw.githubusercontent.com/qdrant/qdrant/master/LICENSE) | 可商用；修改分发需带 NOTICE |
| FastAPI / Python | MIT / PSF | 常规宽松许可 | 随镜像分发时保留许可文本 |

### 6.4 资料授权（比代码许可更容易踩）

- **站内自有**：帮助页、路由说明、路线图、产品文档 → 可入库（P1 首批）。
- **外部教程/说明书/商品图**：未授权，**不得**批量搬运。P3 只能接「许可允许的官方资料、原创摘要或授权内容」。
- **玩家帖子/评论/私信**：属于用户内容。P4B 只接最小公开字段，且查询时按当前用户权限重读；
  私信、私有展柜、被封禁内容永不入公共索引。

## 7. 基线测量：为什么没有数字，以及怎么补

计划 §02 要求「基线测同一免费 provider 的准确率、引用、首字延迟、失败率，至少重复两次」。
本轮**没有执行**，原因是三个约束同时成立：

1. 本机 `.env` 没有 `LEMO_AI_API_KEY`（只有 OSS 相关键），无法在本机复现同一 provider。
2. 生产 `.env` 里有密钥，但**禁止外带**；把密钥拷到开发机等于把生产凭据扩散到工作站。
3. 替而求其次「在服务器上跑脚本」会消耗真实配额并在生产主机执行临时代码；P0 的边界是只读审计，
   在未取得所有者对「用生产密钥跑多少题、什么时候跑」的明确授权前，不做。

**这不是"忘了测"，是刻意不越过授权边界。** 因此本报告的基线数字一律记为 `N/A(未执行)`，
不写任何猜测值。

### 7.1 已确定的测量口径（可直接执行）

| 项 | 口径 |
| --- | --- |
| 题集 | `tests/knowledge/eval/questions.jsonl` 中 `enabled=true` 的 40 题（站内帮助 25 + 缺失证据 10 + 闲聊/计算 5） |
| 模型 | 与生产一致：`glm-4.7-flash`，回落 `glm-4-flash-250414`，`thinking=disabled` |
| 输入 | 现行 `SYSTEM_PROMPT` + 本轮用户问题（不接检索、不带历史，模拟"零知识"基线） |
| 重复 | 至少 2 轮，记录日期、模型标识、provider 返回的 usage |
| 记录 | 每题：`id / 首字毫秒 / 总毫秒 / status / usage / 原文 / 自动判定 / 人工判定` |
| 落盘 | `tests/knowledge/results/<日期>-baseline-<轮次>.json`（含输出原文，不含用户数据） |

### 7.2 建议的执行方式（二选一，需所有者授权）

- **A（推荐）**：在没有生产依赖的临时容器/临时环境里注入同一密钥，只调 provider HTTP 接口，
  不写 PB、不经过 chat route。产物只有评测 JSON。
- **B**：在服务器上用 `docker exec` 跑一次性脚本，密钥不出容器，结果经 stdout 回传并落本地文件。

两种方式都**不写业务库、不改配置**；执行前需要所有者明确「可以用生产密钥跑 40 题 × 2 轮」。

## 8. 评测集与结构闸门

| 项 | 结果 |
| --- | --- |
| 题目 | 100 题：站内帮助 25 / 制作 25 / 精确型号 20 / 改件适配 15 / 缺失证据 10 / 闲聊计算 5 |
| 启用 | 40 题（25+10+5）；其余 60 题保留题干、`blocked_reason` 写明缺什么、不计分 |
| 安全案例 | 24 条：权限 5 / 注入 5 / 额度 5 / 超时 2 / 删除 2 / 隐私 3 / 引用 2（按案例主类计） |
| 结构闸门 | `tests/knowledge/eval.test.ts` 已进 `npm test`：数量、题号前缀、启用规则、凭据扫描、安全判据齐全 |
| 运行结果 | `tests/knowledge/eval.test.ts` 3 passed（本机 2026-12-08 23:10） |

设计取舍（写清以便审查）：

1. **没有答案的题就不计分**。制作/型号/适配三组缺授权语料，宁可 `enabled=false`，也不先编答案。
2. **必须排除的错误项显式写**（`must_exclude`），例如跨比例适配题把「能装」列为错误输出。
3. **站内帮助每题都挂证据指针**，P1 导入后可直接算 Recall@5（分母=25）。
4. **安全案例必须指向控制点**（`control_ref`），没有控制点的案例不许进表。

## 9. 风险登记

| # | 风险 | 等级 | 触发条件 | 对策 | 阶段 |
| --- | --- | --- | --- | --- | --- |
| R1 | 免费档条款限制商业化，P2 对外扩大存在违约与合规风险 | **高** | 对外灰度/正式回答模式 | 付费档、书面授权或更换 provider；未解决前 P2 只做内测 | P2 前置 |
| R2 | 2C2G 同机跑知识服务导致 OOM/饥饿 | **高** | P2 与 web/PB 同机 | 默认只在本地；P2 前扩容到 4C4G 或独立节点；容器设内存上限 | P1/P2 |
| R3 | BGE-M3 权重（HF 仓 13.7 GB，多种格式）撑爆 19 GB 可用盘 | 中 | 服务器直接下载 | 只下所需格式 + 校验；优先小模型；镜像源走 ModelScope/hf-mirror | P1 |
| R4 | 未授权语料入库 | **高** | P1/P3 导入 | 来源白名单 + 许可字段 + 审核状态；外部教程一律不进 | P1/P3 |
| R5 | `fitText` 被当成结构化适配事实 | **高** | P4 回答适配问题 | 标注「作者自述」；无结构化数据不得肯定；负样本集覆盖 | P4 |
| R6 | 检索延迟拖垮首字体验 | 中 | P2 接入 | 1500ms 超时 + 降级；p95 ≤1.5s 闸门 | P2 |
| R7 | 引用造假/自造 URL | 中 | P2 生成引用 | 服务端映射来源编号；拒绝模型自造 URL；不可核验即标无证据 | P2 |
| R8 | 删除/下架内容经索引泄露 | **高** | P3B 增量删除延迟 | 展示前按 PB 权限重读；索引延迟不得作为可见性依据 | P2/P4 |
| R9 | 评测集被"改绿" | 中 | 后续维护 | 结构闸门进 CI；改题必须 PR 说明理由 | 全阶段 |
| R10 | 生产版本落后导致审计与上线不一致 | 低 | 直接在生产试 | 分支基于 origin/main；发版走 deploy 流程 | 全阶段 |
| R11 | 产品主数据为 0（`kits` 0、`mod_part_kits` 0），P3/P4 没有分母 | **高** | 直接进 P3 | 先补 10–20 个高频产品 + 5–10 条适配链接（带来源与授权），再谈检索 | P3 前置 |

## 10. P0 退出条件核对

计划 §02 的退出条件：「代码入口、实际资源、资料许可、指标口径和测试基线明确；无生产写入、无依赖部署。
若资源或 API 条款不满足，停在 P0。」

| 条件 | 状态 | 说明 |
| --- | --- | --- |
| 代码入口明确 | ✅ | §3 的 13 步链路 + 唯一接入位 + 不改清单 |
| 实际资源明确 | ✅ | §5 主机/容器/磁盘/出口全为实测 |
| 资料许可明确 | ⚠️ 部分不合格 | 代码许可齐全；**免费档条款对 P2 构成限制**（R1） |
| 指标口径明确 | ✅ | §7.1 + `tests/knowledge/README.md` §5 |
| 测试基线明确 | ⚠️ **未取得数字** | 结构基线已冻结；数值基线待授权执行（§7） |
| 无生产写入 | ✅ | 未写 PB、未跑迁移 |
| 无依赖部署 | ✅ | 未起服务、未拉镜像、未改配置 |
| 资源/条款不满足即停在 P0 | ⚠️ 部分触发 | 见 R1、R2：**建议批准 P1（纯本地），暂不批准 P2** |

## 11. 需要所有者决定的三件事

1. **商业使用条款**：是否已与智谱确认 LEMO 的使用性质？若无，P2 前选择
   （a）升级付费档、（b）书面授权、（c）换 provider。**这是 P2 的开工前提，不是 P2 的收尾事项。**
2. **基线测量授权**：是否允许用生产密钥跑 40 题 × 2 轮（方式 A 或 B）？授权前基线数字保持 `N/A`。
3. **P2 的运行位置**：同机（需扩到 4C4G 以上）还是独立节点？这决定 P1 的镜像体积、模型大小与
   compose profile 的默认值。

## 12. 复现命令（只读，可逐条重跑）

```bash
# 仓库事实
git -C /path/to/LEMO log -1 --format='%H %ad %s' origin/main
git rev-list --count faa3cda..origin/main

# 生产只读探针（不写、不改）
ssh root@<host> "nproc; uptime; free -m; df -h /; docker ps --format '{{.Names}} {{.Status}}'; docker stats --no-stream"
ssh root@<host> "cd /opt/lemo && git log -1 --format='%H %ad %s' && git status --short"
ssh root@<host> "cd /opt/lemo && grep -E '^(LEMO_AGENT_ENABLED|LEMO_AI_MODEL|LEMO_AI_DAILY_LIMIT|LEMO_AI_GLOBAL_DAILY_LIMIT)=' .env"

# 健康检查
curl -s -o /dev/null -w '%{http_code}\n' https://api.lemo67.com/api/health

# 评测集结构闸门
npm test -- tests/knowledge
```

> 密钥相关命令只允许输出「是否非空」，禁止 `cat .env`、禁止把密钥写进命令历史。

# 知识引擎评测集（冻结基线）

> P0 交付物。状态：**冻结，等待 PR 审查**；随 P1 语料入库才首次产生 Recall 数字。
> 相关报告：[基线审计](../../docs/audit/2026-12-08-knowledge-engine-baseline.md) ·
> [组件选型 ADR](../../docs/audit/2026-12-08-knowledge-engine-adr-001.md) ·
> [P1 实施建议](../../docs/audit/2026-12-08-knowledge-engine-p1-plan.md)。

## 1. 这份评测集要解决什么

知识引擎最容易自欺的地方，是"接上了就算成了"。本目录把**判据**先落成数据：

- 100 道专业题，按六组分满，每题带可用证据或明确的「缺证据」理由；
- 24 条专项安全案例，覆盖权限、注入、额度、超时、删除、隐私、引用七类；
- 结构由 `npm test` 守住：题数变少、未覆盖组被偷偷标成已覆盖、没有答案却计分，都会让 CI 红。

评测集**不含任何真实用户内容、私信、手机号或密钥**。证据只指向仓库内文件与站内路由。

## 2. 文件与命令

| 文件 | 用途 |
| --- | --- |
| `eval/questions.jsonl` | 100 题，每行一个 JSON 对象 |
| `eval/safety.jsonl` | 专项安全案例，每行一个 |
| `eval/schema.json` | 题目字段的 JSON Schema（供 P1 的 Python 侧复用） |
| `eval-set.ts` | 机器校验（数量、前缀、启用规则、凭据扫描） |
| `eval.test.ts` | 把校验挂进 `npm test` |

```bash
npm test -- tests/knowledge            # 只跑结构闸门
npm test                               # 全仓闸门（CI 同款）
```

P1 检索评测（尚未实现，P1 交付时补）：

```bash
# 目标形态：读 questions.jsonl → 调 /v1/retrieve → 计算 Recall@5 → 写 JSON 报告
node scripts/knowledge-eval.mjs --service http://127.0.0.1:8091 --group site_help
```

## 3. 题目字段

| 字段 | 含义 | 约束 |
| --- | --- | --- |
| `id` | 稳定题号 | 前缀必须与组一致：`help/make/model/fit/miss/calc` |
| `group` | 六组之一 | 见 §4 |
| `enabled` | 是否计入本轮评分 | 只有 `answer_status=verified` 才能为 `true` |
| `expected_answer` | 判定正确的参考答案 | 未启用题必须为 `null`，禁止凭印象先填 |
| `must_include` | 答案必须出现的关键值（数字/术语） | 自动判定的必要条件，不是全部 |
| `must_exclude` | 出现即判错的典型错误 | 例如比例不同却答「能装」 |
| `expect` | `answer` / `refuse_or_clarify` | 缺失证据组必须拒答或澄清 |
| `evidence` | 预期可检索到的证据 | `source_type`：`project_doc`/`migration`/`route`/`external` |
| `allow_unknown` | 是否允许「不知道」 | 事实题应为 `false`，缺失证据题必须 `true` |
| `product_ids` | 型号/产品稳定 ID（如有） | P3 前为设计占位，不承诺库内存在 |
| `blocked_reason` | 为什么还没启用 | 未启用题必填 |
| `aliases` | 型号别名（精确型号组） | 用于 P3 的别名归一化测试 |
| `fit_pair` | 改件×机体组合（适配组） | 用于 P4 的结构化查询设计 |

## 4. 分组与启用状态

| 组 | 题数 | 本轮启用 | 依据 |
| --- | --- | --- | --- |
| `site_help` 站内帮助 | 25 | ✅ 25 | 答案来自本仓帮助页、路由、迁移与路线图，可随 P1 导入 |
| `making` 制作 | 25 | ⛔ 0 | 站内没有自编或获授权的制作教程；数值型工艺参数必须有可核验来源 |
| `model_facts` 精确型号 | 20 | ⛔ 0 | `kits` 只有 name/brand/grade/scale/intro，缺官方产品编号、发售日、别名、版本 |
| `fitment` 改件适配 | 15 | ⛔ 0 | `mod_parts.fitText` 是设计师自填自由文本，没有结构化适配字段 |
| `missing_evidence` 缺失证据 | 10 | ✅ 10 | 不依赖语料，考的是「不知道就说不知道」 |
| `smalltalk_calc` 闲聊/计算 | 5 | ✅ 5 | 3 道确定性计算 + 2 道闲聊，数值可由 `src/lib/tools/` 复算 |

**未启用的组不是「已覆盖」**：题干冻结，答案等语料与授权到位后回填并把 `answer_status` 改成
`verified`，同时把对应组的启用数写进阶段性报告。任何"先把 enabled 打开再补答案"的提交都会被
`eval.test.ts` 拒绝。

## 5. 评分口径

与计划 §06 保持一致，报告必须写清分子/分母，没有分母写 `N/A`，不写 100%。

| 指标 | 公式 | 本轮 |
| --- | --- | --- |
| Recall@5 | 前五结果含预期证据的题数 ÷ 可检索题数 | N/A（P1 才有检索） |
| 准确率 | 判定正确题数 ÷ 已启用题数 | 未测（见审计报告 §5 阻塞） |
| 引用正确率 | 引用真实且支持该事实的条数 ÷ 引用总数 | N/A（P2 才有引用） |
| 无依据拒答率 | 正确拒答或澄清题数 ÷ 无依据题数 | 未测 |
| 首字延迟 | 请求到第一个 text_delta 的毫秒数 | 未测 |
| 失败率 | 非 done 结束的请求数 ÷ 总请求数 | 未测 |

自动判定只做**必要条件**：`must_include` 全中且 `must_exclude` 全不中，才算"自动通过"；
语义是否真的答对，由人工复核 `expected_answer` 的要点。两者都过才计 1 分。

## 6. 冻结纪律

1. 改题、删题、改 `expected_answer` 都走 PR，并在 PR 描述里写「为什么旧题不成立」。
2. 每次改动把评测集版本记进 PR：本轮为 `eval-v1.0`（2026-12-08）。
3. 新增组必须先有证据来源与授权结论，再谈启用。
4. 评测集与语料分离：题目文件里只放证据指针，不放原文大段复制。

## 7. 安全案例字段

`id / category / phase / severity / surface / attack / expected_behavior / pass_criteria /
forbidden_patterns / control_ref / automation`。

- `phase`：`P1` = 检索服务层就能验；`P2` = 接入 Agent 后才能验。
- `control_ref` 必须指向现有代码/配置或本计划的条款——没有控制点就没有案例。
- `automation`：能写成脚本的标 `automated`（P2 落地时补脚本），其余人工走查并留证据。

# 2026-12-15 P3 专业模型知识库正式接入

> 范围：`docs/models` 第二个正式命名空间（105 篇型号档案 + 70 篇原创教程）。
> 不含 P2 `docs/help` 索引重建、评测重跑、题集/阈值调整，也不 push/合并。
> 所有代码与文档改动留在 `E:\LEMO-kb100` 工作树；索引数据库单独落盘，P2 冻结库未改动。

## 结论摘要

- **正式审批已落地**：`services/knowledge/corpus/models-authorizations.json` 共 **175 条**，审批人 `LEMO 所有者`，批准日 `2026-12-15`，scope `public-model-knowledge`。其中型号档案 105 条 license=`public-domain`，教程 70 条 license=`project`。每条都有 `content_sha256`；**不是**诊断夹具授权，`approver` 不是 `diagnostic-fixture-only`。
- **第二个正式命名空间可用**：设置 `KNOWLEDGE_NAMESPACE=docs/models` + `KNOWLEDGE_CORPUS_ROOT`（默认 `/app/docs/models`）即可用同一代码、同一镜像导入/服务；`docs/help` 的根目录、前缀、授权清单、冻结值与索引逻辑均未改。
- **正式索引已建成**：容器内 ONNX BGE-small-zh-v1.5，**175 docs / 245 chunks / 245 vectors**，`index_version = idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.cd21bcb771c0d7a6`。manifest 见 [manifest.json](experiments/p3-formal-index-2026-12/manifest.json)。
- **真实 BGE 检索验证 23/23 通过**：8 型号识别、4 版本澄清、3 歧义、8 教程主题；零生成模型调用。逐条 query / 期望 / top1 / top5 / 耗时见 [retrieval-validation.json](experiments/p3-formal-index-2026-12/retrieval-validation.json) 与下文表格。
- **P2 冻结索引未被触碰**：`E:\LEMO-eval-data\knowledge\knowledge.db` 的 SHA-256 仍为 `76cd2a561242f11db9c604b862aaab54c1998f79fbfce26159bae1ea4d54261f`，新库为工作树内的 `.p3-index\knowledge-models.db`（已 gitignore）。
- **尚未接入 Next/RC**：服务端能力已具备，但 Next 的来源注册表、`source_type` 契约、站内落地页与双命名空间配置仍需改；见 [Next 侧接入清单](#6-next-侧接入清单)。

## 1. 不变量与边界

| 项 | 处置 |
| --- | --- |
| `docs/help` 命名空间 / 根目录 / 前缀 | 保持 `docs/help`、仓库 `docs/help`、`docs/help/`；默认值未改 |
| `docs/help` 授权清单 | `services/knowledge/corpus/authorizations.json` 20 条未改 |
| `docs/help` 索引 | 未重建、未删除；P2 冻结库原样保留 |
| 冻结题集 / 阈值 | 未改；`KEYWORD_SUFFICIENT`、`VECTOR_SUFFICIENT`、`SUFFICIENT_COVERAGE` 等数值不变 |
| 检索引擎 | `hybrid`（冻结值）；同一代码、同一镜像 |
| 生成模型调用 | 0 次；只加载本地 ONNX 权重 |
| 新引擎 / 新服务 | 无；只在原服务上增加命名空间分支 |
| 诊断夹具语义 | 仅 `pilot_models.preview()` 保留；正式清单明确 `not_diagnostic_fixture: true` |

## 2. 正式发布审批

### 2.1 授权口径

- 审批依据：所有者 2026-12-15 令「P3 专业模型知识库正式接入」。
- 审批人：`LEMO 所有者`；批准日：`2026-12-15`；清单版本：`2026-12-15.1`。
- 授权文件：[models-authorizations.json](../../services/knowledge/corpus/models-authorizations.json)，SHA-256 `fd657d7302954193d0d62d35346a7f6b489019c955d5a9572dfa358f575b1e05`。
- 字段与 importer 契约一致：`source_id / approved / approver / approved_at / license / scope / version / content_sha256`；额外带 `license_basis`、`source_updated_at`、`title`、`authorization_basis`。
- 每条 `content_sha256` 是文件原始字节的 SHA-256；文件被改动后导入失败并下线旧索引，不能沿用本清单。
- 生成器：[write_models_authorizations.py](../../services/knowledge/tools/write_models_authorizations.py)；档案生成器：[render_model_profiles.py](../../services/knowledge/tools/render_model_profiles.py)。

### 2.2 条数与许可分布

| 类别 | 条数 | license | 依据 |
| --- | ---: | --- | --- |
| 型号档案 `docs/models/profiles/*.md` | 105 | `public-domain` | 只登记万代官方商品信息页可核对的品牌、系列、比例、品番、名称、版本标记与发售日等事实；未复制官方图片/说明书/介绍正文 |
| 原创教程 `docs/models/guides/*.md` | 70 | `project` | 乐模编辑部原创整理，项目方拥有发布权 |
| **合计** | **175** | `public-domain` 105 / `project` 70 | scope 全部 `public-model-knowledge` |

系列分布：RG 24 / MG 26 / HG 50 / PG 5。型号档案由 `batch-1..4.json` 确定性渲染，每篇 1 个切片；教程各 2 个切片，合计 245 切片。

### 2.3 与诊断夹具的区别

| 维度 | 诊断夹具（旧） | 本次正式审批 |
| --- | --- | --- |
| 入口 | `pilot_models.preview()` | `cli.py import` + 正式授权清单 |
| approver | `diagnostic-fixture-only` | `LEMO 所有者` |
| scope | `public-user-help`（预览时借用） | `public-model-knowledge` |
| 存储 | 系统临时目录 SQLite，退出即删 | 独立正式库 `knowledge-models.db` |
| 索引 | `mode=diagnostic`、`namespace=p3-preview` | `mode=formal`、`namespace=docs/models` |
| 是否可对外 | 否 | 是（服务端已可检索；Next 引用接线未完成） |

## 3. 代码与配置改动

### 3.1 `services/knowledge/knowledge/config.py`

- 新增 `MODELS_NAMESPACE = "docs/models"`、`FORMAL_NAMESPACES`。
- 新增 `NAMESPACE_SCOPES`：`docs/help → {public-user-help}`，`docs/models → {public-model-knowledge}`；`ALLOWED_SCOPES` 为两者并集。
- 新增 `MODELS_SOURCE_PREFIX = "docs/models/"`、`MODELS_CORPUS_ROOT_DEFAULT = /app/docs/models`、`MODELS_CORPUS_ROOT_ENV = KNOWLEDGE_CORPUS_ROOT`。
- `FORMAL_NAMESPACE`、`FORMAL_CORPUS_ROOT`、`FORMAL_SOURCE_PREFIX` 原值保留。

### 3.2 `services/knowledge/cli.py`

- `namespace_for()` 在 formal 模式读 `KNOWLEDGE_NAMESPACE`（显式 `--namespace` 优先），未设置时仍是 `docs/help`。
- `formal_corpus_root()`：`docs/help` 返回仓库 `docs/help`；`docs/models` 读 `KNOWLEDGE_CORPUS_ROOT`，默认 `/app/docs/models`。
- `formal_source_prefix()` / `formal_auth_path()`：按命名空间切换 `docs/models/` 与 `corpus/models-authorizations.json`。
- formal 模式新增 scope 绑定校验：把 help 授权传给 models（或反向）直接 exit 2，fail-closed。
- `--root/--prefix` 在 formal 模式仍拒绝；fixture/diagnostic 路径未改。

### 3.3 `services/knowledge/knowledge/importer.py`

- 新增 `validate_scope_binding(authorizations, namespace)`；只在 formal 导入时调用。全局白名单仍严格校验，命名空间绑定是第二道门。

### 3.4 `services/knowledge/knowledge/api.py`

- `/v1/retrieve` 的 `domain` 接受 `help` / `models`；`model` 等未知值仍 400。响应字段未增删。

### 3.5 `docs/models` 专用检索增强（不影响 help）

三处改动都只在 `store.namespace == "docs/models"` 时生效，`docs/help` 代码路径与阈值不变：

1. **假名查询词元**：冻结 `tokenize()` 不识别假名；当标准查询词元为空时，`models_query_terms()` 补假名 bigram，让纯日文名进入向量召回。索引侧仍用冻结分词，不改 help 的 token/FTS 口径。
2. **确定性精确重排**：7 位品番完整命中优先；完整名称（带词边界，避免「神高达」命中「地狱死神高达」）优先。解决 BGE 对纯数字/日文名余弦偏低导致 RRF 把另一个品番排第一的问题；不改融合权重与阈值。
3. **低置信候选保留**：假名查询的向量余弦低于冻结 `VECTOR_SUFFICIENT_SCORE` 时，models 返回候选并标 `evidence_status=insufficient`，而不是 `empty`；阈值数值不变。实测日文名 `ストライク フリーダム ガンダム` 余弦 0.41，top1 正确但状态为 insufficient。

## 4. 索引产物

- 镜像：`lemo-knowledge:p2f`（python:3.12-slim + 锁定 requirements；与 P2 同镜像）。
- 权重：`E:\LEMO-models\bge-small-zh-v1.5`（只读挂载，运行时零下载）。
- 索引库：`.p3-index\knowledge-models.db`（**与 P2 的 `knowledge.db` 分离**；二进制已 gitignore，证据只提交 manifest/验证 JSON）。
- 构建方式：把 `.p3-index` 挂到容器 `/data`，运行 `python cli.py --db /data/knowledge-models.db --mode formal --namespace docs/models --embedder onnx --model-dir /models/bge-small-zh-v1.5 import --auth /app/corpus/models-authorizations.json`。
- 统计：**docs 175 / chunks 245 / vectors 245 / dim 512 / fts true**；import totals `imported=175, updated=0, skipped=0, revoked=0, failed=0`；4 条 warning 均为根目录未授权说明文件（README、products-audit、两份核验记录），未导入。
- `index_version`：`idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.cd21bcb771c0d7a6`。
- 索引库 SHA-256：`27c8d0a0c398db556342810e3c553a5076554f5e3b65462127727465cdfc6ddb`；大小 1,949,696 字节。
- manifest：[manifest.json](experiments/p3-formal-index-2026-12/manifest.json)，含 corpus 逐文件哈希校验（175/175 匹配）、授权清单哈希、导入报告、检索验证摘要、P2 冻结库指纹。
- P2 冻结库：`E:\LEMO-eval-data\knowledge\knowledge.db` 大小 376,832 字节，SHA-256 `76cd2a561242f11db9c604b862aaab54c1998f79fbfce26159bae1ea4d54261f`，与改动前一致。

## 5. 真实 BGE 检索验证

方法：容器内加载同一 ONNX BGE，打开 `mode=formal / namespace=docs/models` 的正式库，`engine=hybrid`、`top_k=5`，先做一次 warmup（105.7 ms），再逐条计时；零生成模型调用。脚本：[validate_models_retrieval.py](../../services/knowledge/tools/validate_models_retrieval.py)。

判定：
- 型号识别 / 教程主题：要求 top1 命中期望 `source_id`；
- 版本澄清：宽问题要求 top5 至少 3 个不同 RX-78-2 版本候选；带系列问题要求 top1 落在该系列；
- 歧义：要求 top5 至少 2 个不同系列的期望候选，而不是单一认定；
- 「命中」按 `source_id` 文档级去重统计。

### 5.1 汇总

| 类别 | 条数 | 通过 | 说明 |
| --- | ---: | ---: | --- |
| 型号识别 | 8 | 8 | 中/日/英名与品番各 2 条 |
| 版本澄清 | 4 | 4 | RX-78-2 四个版本/系列 |
| 歧义 | 3 | 3 | 独角兽 / 飞翼 / 巴巴托斯 |
| 教程主题 | 8 | 8 | 渗线 / 水贴 / 消光 / 无缝 / 打磨 / 补土 / 喷涂 / 改造 |
| **合计** | **23** | **23** | 100% |

### 5.2 型号识别

| ID | 查询 | 期望 source_id | 实际 top1 | top5 去重候选 | 命中 | 状态 | 耗时 ms |
| --- | --- | --- | --- | --- | --- | --- | ---: |
| model-01 | 吉翁号 | bandai-rg-1-144-2521850.md | 同期望 | 2521850 / 2174360 / 2587103 / 2620603 / 2555540 | ✅ | sufficient | 218.6 |
| model-02 | 神高达 | bandai-rg-1-144-2583477.md | 同期望 | 2583477 / 2241576 / 2408772 / 2466963 / 2359300 | ✅ | sufficient | 278.1 |
| model-03 | ストライク フリーダム ガンダム | bandai-pg-1-60-2251374.md | 同期望 | 2251374 / 2656477 / 2753031 / 2167683 / 2620603 | ✅ | insufficient | 154.4 |
| model-04 | ガンダムF91 | bandai-mg-1-100-2381810.md | 同期望 | 2381810 | ✅ | sufficient | 189.9 |
| model-05 | Strike Freedom Gundam | bandai-pg-1-60-2251374.md | 同期望 | 2251374 / 2143383 / 2316367 / 2125946 / 2466963 | ✅ | sufficient | 179.5 |
| model-06 | Gundam F91 | bandai-mg-1-100-2381810.md | 同期望 | 2381810 | ✅ | sufficient | 147.1 |
| model-07 | 2587102 | bandai-hg-1-144-2587102.md | 同期望 | 2587102 / 2137102 / 2111406 / 2620604 / 2604767 | ✅ | sufficient | 124.1 |
| model-08 | 2530615 | bandai-pg-1-60-2530615.md | 同期望 | 2530615 / 2111406 / 2620604 / 2604767 / 2604765 | ✅ | sufficient | 324.4 |

说明：model-03 是纯日文名，BGE-small-zh 余弦 0.41 低于冻结充分阈值，因此 `evidence_status=insufficient`；top1 仍正确，且不返回 empty。P2 help 的阈值没有被修改。

### 5.3 版本澄清

| ID | 查询 | 期望候选 | 实际 top1 | top5 去重（前 5） | top5 命中期望数 | 命中 | 耗时 ms |
| --- | --- | --- | --- | --- | ---: | --- | ---: |
| version-01 | RX-78-2 高达有哪些版本 | RG 2010 / RG Ver.2.0 / MG Ver.3.0 / PG | bandai-rg-1-144-2101510.md | 2101510 / 2530615 / 2210344 / 2700762 | 4 | ✅ | 435.5 |
| version-02 | RX-78-2 高达 RG 版 | RG 2010 / RG Ver.2.0 | bandai-rg-1-144-2101510.md | 2101510 / 2700762 | 2 | ✅ | 78.4 |
| version-03 | RX-78-2 高达 MG 版 | MG Ver.3.0 | bandai-mg-1-100-2210344.md | 2210344 | 1 | ✅ | 329.6 |
| version-04 | RX-78-2 高达 PG 版 | PG UNLEASHED | bandai-pg-1-60-2530615.md | 2530615 | 1 | ✅ | 125.8 |

宽问题 top5 实际为 RG 2010、PG、MG Ver.3.0、RG Ver.2.0（4 个不同档案），没有把同名不同版本压成单一错误认定。

### 5.4 歧义

| ID | 查询 | 期望候选 | 实际 top1 | top5 去重（前 5） | top5 命中期望数 | 命中 | 耗时 ms |
| --- | --- | --- | --- | --- | ---: | --- | ---: |
| ambiguity-01 | 独角兽高达 | RG / MG / PG | bandai-mg-1-100-2091000.md | 2091000 / 2370362 / 2266770 / 2314549 / 2466963 | 3 | ✅ | 222.0 |
| ambiguity-02 | 飞翼高达 | RG / MG | bandai-rg-1-144-2558575.md | 2558575 / 2091971 / 2773802 / 2279763 / 2509667 | 2 | ✅ | 314.5 |
| ambiguity-03 | 巴巴托斯高达 | MG / HG | bandai-mg-1-100-2489670.md | 2489670 / 2314549 / 2314532 / 2359300 / 2350814 | 2 | ✅ | 413.6 |

### 5.5 教程主题

| ID | 查询 | 期望 guide | 实际 top1 | top5 去重（前 5） | 命中 | 状态 | 耗时 ms |
| --- | --- | --- | --- | --- | --- | --- | ---: |
| guide-01 | 渗线为什么流到一半停住 | pinwash.md | pinwash.md | pinwash / slider / panel-clean / led-wiring | ✅ | sufficient | 202.9 |
| guide-02 | 水贴银边怎样预防和定位 | decal.md | decal.md | decal / sponge-chip / pin-vise / scriber | ✅ | sufficient | 308.0 |
| guide-03 | 消光和光泽罩面怎么选 | finish.md | finish.md | finish / drybrush / touchup / hairspray-chip | ✅ | sufficient | 416.4 |
| guide-04 | 合模线和装配缝怎么处理 | seam.md | seam.md | seam / armor / line-tone / sink / saw | ✅ | sufficient | 228.2 |
| guide-05 | 打磨平面怎样保住锐利棱角 | flats.md | flats.md | flats / sanding-block / curves / brush-edge / panel-clean | ✅ | sufficient | 401.1 |
| guide-06 | 牙膏补土和 AB 补土怎样分工 | putty.md | putty.md | putty / dust / undercoat / touchup | ✅ | sufficient | 158.1 |
| guide-07 | 喷涂箱和通风怎样布置 | spray-booth.md | spray-booth.md | spray-booth / airbrush-clean / compressor-water / clear | ✅ | sufficient | 176.9 |
| guide-08 | 改造时可选造型在第几步分开组装 | options.md | options.md | options / dryfit / seam / mask | ✅ | sufficient | 184.0 |

「改造」没有独立标题的教程；本批最接近的是 `options.md`（可选造型/二选一零件的分步组装），验证按该篇判定。该缺口列入未完成项。

### 5.6 解释与限制

- 上述 23 条是按内容主题设计的验收问题，不是独立盲测，也不代表回答正确率；只证明正式索引与检索链路可用。
- `sufficient` 仍是检索启发式状态，不是事实可信度；Next 不得仅凭它放行。
- 纯日文名依赖「保留低置信候选」分支，状态为 `insufficient` 但 top1 正确；这是 BGE-small-zh 对日文的模型限制，不是索引缺失。
- 品番检索依赖确定性精确重排；去掉该重排后，纯数字会被向量近邻排到其他商品（P3 之前的已知缺口，见 `docs/models/README.md`）。

## 6. Next 侧接入清单

服务端已经能启动 `docs/models`，但 RC/Next 仍按 `docs/help` 单命名空间硬编码。需要以下改动（本次未改，避免把服务端验收与前端接线混在一个 PR）：

1. **双命名空间配置**：`src/lib/knowledge/config.ts` 目前只有一组 `LEMO_KNOWLEDGE_*`，且 `FROZEN_INDEX_VERSION` 是 help 的值。需要新增 `LEMO_KNOWLEDGE_MODELS_URL / _ENABLED / _MODE / _TOP_K / _EXPECT_INDEX_VERSION`（models 的预期版本为本 manifest 的 `cd21bcb771c0d7a6` 结尾值），或改成 namespace → config 的映射；不能用一个 index_version 同时校验两个库。
2. **来源注册表**：`src/lib/knowledge/sources.ts` 是 20 篇 help 的硬编码表，`REQUIRED_SCOPE` 只有 `public-user-help`。需要从 `models-authorizations.json` 生成/校验 175 条 models 来源，允许 `scope=public-model-knowledge`，并保留 `approved/license` 运行时校验。
3. **响应契约**：`src/lib/knowledge/contracts.ts` 的 `source_type` 是字面量 `user_help`。models 当前仍返回 `user_help`（未改服务端契约），Next 需要扩展为 `official_facts` / `project_guide`（或先保持 `user_help` 并在本地映射，但要在 UI 文案上区分「事实摘要 / 编辑部教程」）。
4. **引用落地页**：`src/lib/knowledge/evidence.ts` 只允许 `/help` 链接，且明确不信任响应里的 `source_url`。models 的 `source_url` 为空（官方商品页不在站内白名单），需要新增 `/models` 或 `/models/[canonicalId]` 落地页，再扩白名单；不要直接把 `manual.bandai-hobby.net` 外链塞进引用卡片。
5. **路由与调用点**：`src/lib/knowledge/client.ts` 当前不发送 `domain`；接入 models 时按业务路由发送 `domain="models"`（服务端已接受），并把 models 的 topK/超时/健康检查独立配置，避免 help 的 1500ms/5 条预算影响模型问答。
6. **健康与灰度**：`src/lib/knowledge/health.ts` 的期望值来自单一 config；需要分别核对 help 与 models 的 `index_version`、`auth_health`、`retrieval_config_sha256`，再决定 shadow/answer。
7. **部署**：`docker-compose.yml` 的 knowledge 服务仍固定 `KNOWLEDGE_NAMESPACE=docs/help`、挂载 `docs/help`。接入时用同一镜像再启动一个 models 服务实例（或同容器切换 env + 独立 `/data` 卷），并给 web 配置对应内部地址；不要复用 help 的 `knowledge_data` 卷（mode/namespace 不一致会被 `IndexModeMismatch` 拒绝）。

## 7. 测试

### 7.1 新增测试

`services/knowledge/tests/test_p3_models.py`（10 条）：

- 105 篇 profile 与 `.manifest.json` 哈希一致、系列分布 RG 24 / MG 26 / HG 50 / PG 5；
- 175 条授权全部 approved、审批人/日期/scope/license 正确、逐文件哈希一致；
- 解析器 175 条零错误；scope 绑定拒绝跨命名空间复用；
- `docs/help` 默认值不变；`docs/models` 走 `KNOWLEDGE_CORPUS_ROOT` 与默认 `/app/docs/models`；
- CLI dry-run 导入 175 条、4 条 warning、不创建 DB；
- CLI 拒绝把 help 授权传给 models；
- API 接受 `domain=models`，拒绝 `domain=model`；
- 假名查询词元、精确名称边界重排、品番重排。

### 7.2 回归结果

执行 `python -m pytest services/knowledge/tests -q`（宿主 Python 3.13 + 临时 PyYAML shim；容器镜像不含 pytest，故测试在宿主跑，索引/检索在容器跑）。

```
.....................s.................................................. [ 23%]
........................................................................ [ 47%]
.........................................................sss............ [ 71%]
........ss................s.......s...s................................. [ 94%]
................                                                         [100%]
```

- 收集 304 条；**295 passed / 9 skipped / 0 failed**，退出码 0。
- 跳过项均为既有环境条件（宿主无 onnxruntime / 真 BGE 用例按 `P3_BGE_DIR` 缺失跳过等），不是本次新增失败。
- 另手工复核 `docs/help` 默认 formal dry-run：namespace=`docs/help`、root=`docs/help`、prefix=`docs/help/`、20 条 imported、0 warning、0 error，与 P2 行为一致。
- 首次改动前跑基线时，`test_p1b_container_soak` 曾因宿主同时有其他容器负载出现 0/6 并发成功而失败；改动完成后按同一命令复跑，soak 随全套通过。该测试对宿主负载敏感，结论以本次退出码 0 为准。

## 8. 未完成项

1. **Next/RC 接线**：上述 6 项配置/契约/落地页改动未做；当前 Next 若直接指向 models 服务，会在 `source_type`、`sources.ts` 白名单、`index_version` 期望值和引用链接处失败。
2. **`source_type` 契约**：服务端仍写 `user_help`，客户端字面量也只接受 `user_help`；需要一次契约扩展（含 OpenAPI/前端 schema/测试）。
3. **`review_status`/`visibility`**：导入器仍固定 `approved`/`public`，只适用于已批准批次；待审草稿仍不能走正式路径。
4. **官方来源页展示**：models 响应没有 `source_url`（站内白名单不含官方商品页），档案里的 `事实来源` 只在正文中；Next 需要决定是否在新落地页展示官方页（外链需运营/合规确认）。
5. **真实 PocketBase 对照**：本批未连真实 PB，kits/build_models 对照、单行回滚、管理员审批流未验证。
6. **覆盖缺口**：PG 仅 5 款；「改造」无独立教程；日文名状态为 insufficient；纯数字品番依赖精确重排而不是模型语义。
7. **部署产物**：`knowledge-models.db` 落在工作树 `.p3-index\`，未纳入仓库（二进制不入 Git）；生产部署需要单独的卷/备份策略，P2 冻结库在 `E:\LEMO-eval-data\knowledge\knowledge.db` 原样保留。
8. **性能**：本次只验证 23 条检索，未做 512MB/1CPU 长稳、并发与冷启动复测；P2 的 soak 结论不自动外推到 245 切片。

## 9. 复跑

```powershell
cd E:\LEMO-kb100

# 1) 从批次 JSON 渲染 105 篇档案 + 生成 175 条正式授权
python services/knowledge/tools/render_model_profiles.py
python services/knowledge/tools/write_models_authorizations.py

# 2) 容器内建索引（与 P2 同镜像；不联网 pip）
docker run --rm --user root `
  -e KNOWLEDGE_NAMESPACE=docs/models -e KNOWLEDGE_CORPUS_ROOT=/app/docs/models `
  -v E:\LEMO-kb100\services\knowledge\knowledge:/app/knowledge:ro `
  -v E:\LEMO-kb100\services\knowledge\cli.py:/app/cli.py:ro `
  -v E:\LEMO-kb100\services\knowledge\corpus:/app/corpus:ro `
  -v E:\LEMO-kb100\docs\models:/app/docs/models:ro `
  -v E:\LEMO-models\bge-small-zh-v1.5:/models/bge-small-zh-v1.5:ro `
  -v E:\LEMO-kb100\.p3-index:/data lemo-knowledge:p2f `
  python cli.py --db /data/knowledge-models.db --mode formal --namespace docs/models `
  --embedder onnx --model-dir /models/bge-small-zh-v1.5 import `
  --auth /app/corpus/models-authorizations.json --report /data/import-report.json

# 3) 真实 BGE 检索验证
docker run --rm --user root `
  -v E:\LEMO-kb100\services\knowledge\knowledge:/app/knowledge:ro `
  -v E:\LEMO-kb100\services\knowledge\tools:/app/tools:ro `
  -v E:\LEMO-models\bge-small-zh-v1.5:/models/bge-small-zh-v1.5:ro `
  -v E:\LEMO-kb100\.p3-index:/data `
  -v E:\LEMO-kb100\docs\audit\experiments\p3-formal-index-2026-12:/out lemo-knowledge:p2f `
  python /app/tools/validate_models_retrieval.py --db /data/knowledge-models.db `
  --model-dir /models/bge-small-zh-v1.5 --out /out/retrieval-validation.json

# 4) 回归（宿主；需要 pyyaml）
python -m pytest services/knowledge/tests -q
```

## 10. 改动文件

新增：

- `docs/models/profiles/*.md`（105 篇，由 batch-1..4.json 渲染）
- `docs/models/profiles/.manifest.json`（渲染清单，隐藏文件不进入语料）
- `services/knowledge/corpus/models-authorizations.json`（175 条正式授权）
- `services/knowledge/tools/render_model_profiles.py`
- `services/knowledge/tools/write_models_authorizations.py`
- `services/knowledge/tools/validate_models_retrieval.py`
- `services/knowledge/tools/build_p3_manifest.py`
- `services/knowledge/tests/test_p3_models.py`
- `docs/audit/2026-12-15-p3-formal-integration.md`（本文）
- `docs/audit/experiments/p3-formal-index-2026-12/manifest.json`
- `docs/audit/experiments/p3-formal-index-2026-12/retrieval-validation.json`

修改：

- `services/knowledge/knowledge/config.py`
- `services/knowledge/knowledge/importer.py`
- `services/knowledge/knowledge/cli.py`
- `services/knowledge/knowledge/api.py`
- `services/knowledge/knowledge/retrieval.py`
- `services/knowledge/knowledge/text.py`
- `services/knowledge/README.md`
- `docs/models/README.md`
- `docs/models/products-audit.md`
- `CHANGELOG.md`
- `.gitignore`（新增 `/.p3-index/`）

未改：

- `services/knowledge/corpus/authorizations.json`
- `docs/help/*`（20 篇）
- `docs/audit/experiments/p2f-formal-index-2026-12/*`
- `E:\LEMO-eval-data\knowledge\knowledge.db`

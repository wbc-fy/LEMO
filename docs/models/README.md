# P3 选品与制作资料预览

2026-12-13 在 `f4b2ea9` 的独立工作树离线检查，2026-12-14 在功能分支的独立工作树扩到 105 款 / 70 篇。首批为 [20 款 RG](batch-1.json) 和 [10 篇制作文章](guides/)，第二批增量为 [4 款 RG 和 26 款 MG](batch-2.json)，第三批为 [50 款 HG 1/144](batch-3.json)，第四批补入 [5 款 PG 1/60](batch-4.json)，另有 60 篇原创短篇教程。合计 **105 款档案 / 70 篇文档**（RG 24 / MG 26 / HG 50 / PG 5）。口径分三级：batch-1/2 是**首发 50 款核验档案**；batch-3 是**50 款全部逐条核验一致**（见[第三批核验记录](verification-batch3.md)），未发现需要修正字段或移除的条目；batch-4 的 **5 款 PG 已逐条核对来源页一致**（见[第四批核对记录](verification-batch4.md)），但样本仅 5 款，不代表 PG 系列覆盖。选品以版本辨析和可核查程度为准，本次没有线上热度排名。

## 事实和权利边界

每个商品的 `source` 指向万代官方商品信息页。核对页面标题中的系列、比例和日文商品名，以及「品番」「発売日」。例如 [RG RX-78-2](https://manual.bandai-hobby.net/menus/detail/656) 与 [Ver.2.0](https://manual.bandai-hobby.net/menus/detail/1585) 分别对应 2101510、2700762。只登记事实，未复制说明书、图片或产品介绍。日文名去掉已单列的系列和比例，中英文和别名为编辑检索名。没有特定版号时用日本发售年标记，不推断模具、再版差异或改件兼容性。

- `releasedAt` 为日本商品发售日，`checkedAt` 为核对日，`updatedAt` 为本档案编辑日。官方页面未登记修订日时不推测。第三批 50 条的 `checkedAt` 统一为 2026-12-14，本轮已逐条打开来源页比对（其中 34 条补核于该日完成）；第四批 5 条同为 2026-12-14，每条都已比对过来源页。核验范围与结论见[第三批](verification-batch3.md)、[第四批](verification-batch4.md)记录。
- [预览清单](pilot.json) 登记文件来源、权利类型、编辑日和 UTF-8 字节归一 LF 的 SHA-256。70 篇文档为乐模编辑部原创整理，文件首行统一声明 `原创整理 · 许可：project · 审核：pending · 来源：乐模编辑部`。商品只使用事实摘要，未获得官方图文转载许可。
- 全部处于待审状态。新增资料需核对、复查同物别名与来源、登记对应文件哈希再测试。任何未登记文件不会导入，登记文件被改动会拒绝整批。

## 诊断夹具与发布审批

- 源数据固定 `rights=facts-only`、`publication=pending`，[预览清单](pilot.json) 的 `scope` 为 `diagnostic-only`；商品档案里没有也不允许伪造 `official-facts` 之类的许可。
- [preview()](../../services/knowledge/pilot_models.py) 只把资料写进系统临时目录里的 SQLite（Store `mode=diagnostic`、`namespace=p3-preview`），退出即删除。诊断库不连接 PocketBase，也不写入正式 `docs/help` 索引或生产库。
- 夹具授权记录里的 `approved=true` **只表示"允许进入本次诊断夹具"**，`approver=diagnostic-fixture-only` 是占位值；它**不构成发布审批**，不能作为上线、公开检索或对外引用的依据。
- 导入器当前固定写入 `review_status=approved`、`visibility=public`。正式导入前必须先扩展这两个字段的契约（新增待审状态与非公开可见性），这是 **P3-B 阻断项**；在该契约落地前，本批资料不得接入生产索引。

## 复用和隔离

[离线入口](../../services/knowledge/pilot_models.py) 不连网，不能指定写库位置。调用原导入、分块、BGE 与 Hybrid v4，使用系统临时目录中的 diagnostic 库，退出即清理。生产镜像未复制该入口。没有改动正式 `docs/help`、授权清单、索引、环境变量或路由。

- 商品按品牌、系列、比例和品番生成 canonicalId。系列与比例由 `SERIES_SCALE` 单一映射（`RG=1/144`、`MG=1/100`、`HG=1/144`、`PG=1/60`），canonicalId 生成与校验共用该表，系列与比例不匹配会直接拒绝。支持系列或比例前缀、全半角、大小写和连字符差异。歧义返回所有候选，如 `RG RX-178` 需要区分奥古与泰坦斯。只在唯一候选的来源切片也包含该品番时提供证据。纯数字 2555540 在混合检索中出现过其他商品排第一，禁止靠向量近邻选品。
- 制作问题使用 `--guide`，只保留首位充分命中的教程及同篇切片。商品不为教程兜底，适配意图返回冲突。精确商品入口接收完整检索名，未接入自然语言抽取。
- [kits](../../backend/pb_migrations/1793600000_create_kits_modparts_shops.js) 已有名称、厂商、等级、比例和介绍。[管理接口](../../src/lib/api/admin/content.ts) 的 KitInput 可承载预览字段。快照对照保留原 PB id，所有字段一致才复用；**未精确命中（含近似名称、近似编号或跨集合重名但未命中）一律进 `proposed` 待建**，只有同一商品命中多条 kit/model 或字段与 `KitInput` 不一致才进 `review` 人工复核。`proposed` 是待审创建建议，不能直接用作生产写入依据。真实生产数据尚未对照。
- [build_models](../../backend/pb_migrations/1796400001_create_build_models.js) 通过 modelId 关联展示和几何资产。产品事实无法证明有装配步骤、素材授权或实测难度，故仅检查潜在冲突，不创建模型。没有新增集合、迁移或改动原有权限。
- 引用使用原有编号、预算裁剪和历史重验。只有测试中注入临时来源解析，正式注册表拒绝这些待审资料。上线前还需审核并登记正式来源、补足真实落地链接与日期展示，完成增量问答与无据拒答验收。

## 已知缺口

- **PG 只有 5 款。** batch-4 的 5 条 PG 已逐条核对，但相对整个 PG 系列样本很小；另有 3 款真实 PG 商品因取说页只写到"某年某月発売"、没有日，按"只收精确到日"的规则未收录（见[第四批核对记录](verification-batch4.md#未收录)），没有用月初或月末补日期。
- **batch-3 已全量核验，但只覆盖 HG 1/144 的 50 款。** 50 条均已逐条打开官方页面比对标题、品番和发售日并一致（见[第三批核验记录](verification-batch3.md)），未发现需修正或移除的条目；样本不代表 HG 全系列覆盖率，也未核验改件适配、模具再版或盒绘内容。
- **P3-B 阻断项：`review_status`/`visibility` 契约。** 导入器只接受 `approved`/`public` 两种取值并无条件写入；在扩展出"待审 / 仅诊断"语义前，本批资料不能进入正式索引，也不能用夹具的 `approved` 冒充发布审批。
- **官方商品页不在来源卡展示。** `product_hit()` 已把 `source_url` 设为万代官方商品页，但引用层按设计只信任 `source_id` 白名单并映射站内 `/help`，不采用响应里的 `source_url`，所以官方页 URL 目前不会出现在引用卡片。
- **`source_type` 仍是 `user_help`。** 客户端契约 `knowledgeHitSchema.source_type` 是字面量 `user_help`，新增 `official_facts` 会被拒绝；待引用契约扩展后再改。
- **未连接真实 PocketBase。** 本批只做离线推演与临时 SQLite 导入；真实库写入、单行回滚、管理员审批流与线上引用均未验证。

## 复跑

在仓库根目录运行，Python 环境使用知识服务锁定的 requirements-dev.txt。将模型路径改为本机已有的经验证 ONNX 目录。快照文件为完整匿名公开行数组组成的 JSON 对象，键名为 kits 和 build_models。没有快照时省略该参数。

```powershell
$env:P3_BGE_DIR = 'E:/LEMO-models/bge-small-zh-v1.5'
python services/knowledge/pilot_models.py --model-dir $env:P3_BGE_DIR --snapshot "$env:TEMP/lemo-p3-snapshot-after.json"
python services/knowledge/pilot_models.py --model-dir $env:P3_BGE_DIR --product 'RG 海牛' --guide '水贴银边' | Set-Content -Encoding utf8 "$env:TEMP/lemo-p3-retrieval.json"
$env:P3_PREVIEW_JSON = "$env:TEMP/lemo-p3-retrieval.json"
npm test -- tests/knowledge/p3-preview.test.ts
python -m pytest services/knowledge/tests/test_pilot_models.py
```

## 离线推演记录

以下结果来自本机离线运行，**未连接真实 PocketBase**，不代表真实库写入或线上验收。前两段是 **2026-12-13、50 款 / 60 份资料时点**的记录；扩到 105 款 / 70 篇后本轮**未重跑** BGE 与快照对照（本机未提供经校验权重），旧数字只用于复现历史结论。

- 快照对照用人工构造的完整公开行数组做**离线推演**：空快照得到 50 条待审建议；把建议按原格式回填为 kits 行后再对照，得到 50 个复用 id、0 待建、0 冲突，build_models 3 行不参与写入。该推演只证明对账函数行为，不是 PB 往返。
- BGE-small-zh-v1.5 实测 60 份资料、70 个切片、70 个 512 维向量。重放跳过 60 份。按品番逐条核对 50 款，另测带系列的中英日名称和歧义。10 个制作问题均首位命中预期文章。测试问题源于内容主题，不计作独立盲测或回答正确率。
- 将实际 RG 海牛及水贴银边的检索结果输入引用测试，验证 S1、S2 生成、外部地址忽略、移除测试授权后不再展示。未调用付费模型。CI 没有 BGE 时用哈希向量验证导入契约，跳过真模型用例，引用测试默认使用契约样例。
- 2026-12-14 扩批后只跑了离线契约：105 款档案 + 70 篇文档共 175 份资料导入临时诊断库，`test_pilot_models.py` 15 passed / 1 skipped（真 BGE 用例按 `P3_BGE_DIR` 缺失跳过），`p3-preview.test.ts` 用契约样例。未在新语料上验证检索命中率。

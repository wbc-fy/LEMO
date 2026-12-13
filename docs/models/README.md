# P3 选品与制作资料预览

2026-12-13 在 `f4b2ea9` 的独立工作树验证。首批为 [20 款 RG](batch-1.json) 和 [10 篇制作文章](guides/)，增量为 [4 款 RG 和 26 款 MG](batch-2.json)。合计 50 款，尚缺目标中的 50 款和 60 篇。下一批需补充其他系列。选品以版本辨析和可核查程度为准，本次没有线上热度排名。

## 事实和权利边界

每个商品的 `source` 指向万代官方商品信息页。核对页面标题中的系列、比例和日文商品名，以及「品番」「発売日」。例如 [RG RX-78-2](https://manual.bandai-hobby.net/menus/detail/656) 与 [Ver.2.0](https://manual.bandai-hobby.net/menus/detail/1585) 分别对应 2101510、2700762。只登记事实，未复制说明书、图片或产品介绍。日文名去掉已单列的系列和比例，中英文和别名为编辑检索名。没有特定版号时用日本发售年标记，不推断模具、再版差异或改件兼容性。

- `releasedAt` 为日本商品发售日，`checkedAt` 为核对日，`updatedAt` 为本档案编辑日。官方页面未登记修订日时不推测。
- [预览清单](pilot.json) 登记文件来源、权利类型、编辑日和 UTF-8 字节归一 LF 的 SHA-256。十篇文章为乐模编辑部原创整理。商品只使用事实摘要，未获得官方图文转载许可。
- 全部处于待审状态。新增资料需核对、复查同物别名与来源、登记对应文件哈希再测试。任何未登记文件不会导入，登记文件被改动会拒绝整批。发布需另行审核。诊断授权在临时目录内生效，不能据此发布。

## 复用和隔离

[离线入口](../../services/knowledge/pilot_models.py) 不连网，不能指定写库位置。调用原导入、分块、BGE 与 Hybrid v4，使用系统临时目录中的 diagnostic 库，退出即清理。生产镜像未复制该入口。没有改动正式 `docs/help`、授权清单、索引、环境变量或路由。

- 商品按品牌、系列、比例和品番生成 canonicalId。支持系列或比例前缀、全半角、大小写和连字符差异。歧义返回所有候选，如 `RG RX-178` 需要区分奥古与泰坦斯。只在唯一候选的来源切片也包含该品番时提供证据。纯数字 2555540 在混合检索中出现过其他商品排第一，禁止靠向量近邻选品。
- 制作问题使用 `--guide`，只保留首位充分命中的教程及同篇切片。商品不为教程兜底，适配意图返回冲突。精确商品入口接收完整检索名，未接入自然语言抽取。
- [kits](../../backend/pb_migrations/1793600000_create_kits_modparts_shops.js) 已有名称、厂商、等级、比例和介绍。[管理接口](../../src/lib/api/admin/content.ts) 的 KitInput 可承载预览字段。快照对照保留原 PB id，所有字段一致才复用，近似名称、编号或跨集合重名转人工复核。proposed 是待审创建建议，不能直接用作生产写入依据。真实生产数据尚未对照。
- [build_models](../../backend/pb_migrations/1796400001_create_build_models.js) 通过 modelId 关联展示和几何资产。产品事实无法证明有装配步骤、素材授权或实测难度，故仅检查潜在冲突，不创建模型。没有新增集合、迁移或改动原有权限。
- 引用使用原有编号、预算裁剪和历史重验。只有测试中注入临时来源解析，正式注册表拒绝这些待审资料。上线前还需审核并登记正式来源、补足真实落地链接与日期展示，完成增量问答与无据拒答验收。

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

## 隔离验证记录

- 干净迁移后匿名读取 0 款 kits、3 款 build_models，得到 50 条待审建议。隔离 PB 写入后匿名读取 50 个唯一名称，逐字段一致。再对照得到 50 个 PB id、0 待建、0 冲突，build_models 仍为 3。
- BGE-small-zh-v1.5 实测 60 份资料、70 个切片、70 个 512 维向量。重放跳过 60 份。按品番逐条核对 50 款，另测带系列的中英日名称和歧义。10 个制作问题均首位命中预期文章。测试问题源于内容主题，不计作独立盲测或回答正确率。
- 将实际 RG 海牛及水贴银边的检索结果输入引用测试，验证 S1、S2 生成、外部地址忽略、移除测试授权后不再展示。未调用付费模型。CI 没有 BGE 时用哈希向量验证导入契约，跳过真模型用例，引用测试默认使用契约样例。

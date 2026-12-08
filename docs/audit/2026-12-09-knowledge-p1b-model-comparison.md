# P1-B 模型对比报告（2026-12-09）

> 结论：**未完成模型对比**。权重下载许可尚未取得，仓库不提交权重、运行时也不下载；
> 当前只完成 Embedding 接口、ONNX 加载校验与对照协议。**没有预设生产模型**。

## 1. 候选与许可

| 模型 | 维度 | 许可 | 角色 | 状态 |
| --- | --- | --- | --- | --- |
| `bge-small-zh-v1.5`（ONNX, CPU） | 512 | MIT | P1-B 默认候选 | ⛔ 权重未授权，未下载 |
| `bge-m3`（ONNX） | 1024 | MIT | 对照实验，不预设生产 | ⛔ 权重未授权，未下载 |
| `HashEmbedder`（本地 hashing） | 可配 | test-only | 管道/负例/技术债测试 | ✅ 仅测试，不参与模型选择 |

许可依据：HuggingFace 模型卡 `license: mit`（BGE 系列）。权重版本由 `MANIFEST.json` 固定
`revision`、`dim`、`license` 与每个文件的 SHA-256；加载时逐文件校验，不匹配直接拒绝。

## 2. 为什么 BLOCKED

1. 所有者尚未授予模型权重下载许可；P1-A/P1-B 任务书要求「未取得许可时保持待批准」。
2. 生产服务器直连 HuggingFace 为 000（P0 实测），权重必须离线/镜像获取，不能在容器运行时下载。
3. 20 篇正式语料也未授权；模型效果必须在正式语料上评测，否则无法给出可比较结论。

## 3. 权重到位后的对比协议（冻结）

```bash
# 1) 校验权重
cp models/MANIFEST.example.json models/MANIFEST.json   # 填 revision/license/文件 SHA-256
python -c "from knowledge.embedding import OnnxEmbedder; OnnxEmbedder('models')"

# 2) 分别建库（revision 不同 → index_version 不同）
python cli.py --db /data/diag-small.db --mode diagnostic --root ../../docs/help \
  --embedder onnx --model-dir models import --auth ../../services/knowledge/corpus/authorizations.json
# BGE-M3 换 model-dir 重复一次

# 3) 同语料/同问题/同机器跑三种引擎
python cli.py --db <db> --mode diagnostic --root ../../docs/help --embedder onnx --model-dir models \
  eval --questions ../../tests/knowledge/eval/questions.jsonl --split core --engine vector
python cli.py ... --engine hybrid
python cli.py ... eval-negative --questions ../../tests/knowledge/eval/negative.jsonl --engine hybrid

# 4) 延迟与资源
python cli.py ... bench-scale --chunks 10000 --dim 512
```

必报指标：`candidate_recall@5`、`evidence_recall@5`、`full_evidence@5`、负例三类通过率、
冷/热 p50/p95、峰值/常驻内存、模型大小、许可与 revision。记录机器规格与日期。

## 4. 选择规则（不达标不降低标准）

- 两个模型都达到 core Evidence Recall@5 ≥ 85% → 选更小/更快的（资源优先）。
- BGE-M3 领先 > 5 个百分点且内存/延迟可接受 → 选 M3，并在报告里写明代价。
- 都不达标 → 先调切片/别名/归一化/阈值，不得降低证据匹配标准，也不得修改正确答案。
- 最终由所有者确认，且必须在正式语料重新跑一次；regression 集只作回归，不作最终验收。
- 最终验收集：独立审查方在语料与实现冻结后提供的 ≥12 道 unseen 题，只跑一次。

## 5. 当前可交付的代码证据

- `knowledge/embedding.py`：`Embedder` 协议、`HashEmbedder`、`OnnxEmbedder`、`ModelManifest`。
- 校验：缺 `MANIFEST.json`/字段缺失/文件缺失/SHA-256 不符/维度异常/NaN/零向量 → 拒绝。
- `test_p1b_retrieval.py::test_model_manifest_requires_hashes` 覆盖篡改检测。
- 模型 revision 进入 `index_version`；换模型必须全量重建（Store 启动校验 model 段）。

# P1-B 模型对比报告（2026-12-09，第一轮复审后）

> 结论：**模型对比 BLOCKED**。所有者尚未批准下载 BGE 权重；仓库不提交权重、运行时也不下载。
> 本轮只完成"契约 + 指纹 + 路径边界 + 正式模式禁用 HashEmbedder"，
> 并修复了上一轮被错误归因的"向量索引为空"问题（见 [实验报告](2026-12-09-knowledge-p1b-experiment.md)）。

## 1. 候选与许可

| 模型 | 维度 | 许可 | 角色 | 状态 |
| --- | --- | --- | --- | --- |
| `bge-small-zh-v1.5`（ONNX, CPU） | 512 | MIT | P1-B 默认候选 | ⛔ 未获下载许可 |
| `bge-m3`（ONNX） | 1024 | MIT | 对照实验，不预设生产 | ⛔ 未获下载许可 |
| `HashEmbedder` | 可配 | test-only | 管道/负例/技术债测试 | ✅ 仅测试；正式模式已强制拒绝 |

## 2. 为什么仍然 BLOCKED

1. 任务书要求"获得所有者明确批准后"才下载权重；本轮复审未包含该批准。
2. 生产服务器直连 HuggingFace 为 000（P0 实测），权重必须离线/镜像获取，不能运行时下载。
3. 20 篇正式语料也未授权；模型效果必须在正式语料上评测。

## 3. 已就绪的部分（无需权重）

- `Embedder` 协议：`embed_query` / `embed_documents` 分离，查询指令只加查询。
- `ModelManifest`：revision/dim/license/pooling/output/query_instruction/document_prefix/
  max_length/normalize/export_version + 每文件 SHA-256；失败即拒绝加载。
- 路径边界：拒绝绝对路径、`..`、符号链接、越界。
- CLS/mean pooling 与官方参考逐元素一致性（假 session 测试，见
  [嵌入契约报告](2026-12-09-knowledge-p1b-embedding-contract.md)）。
- 正式模式（CLI + API）禁止 `HashEmbedder`。
- 向量一致性守卫：切片数、向量数、维度、模型版本必须一致，否则拒绝服务。

## 4. 权重到位后的实验步骤（冻结）

```bash
# 1) 下载到独立目录并核验（记录来源/revision/许可/SHA-256）
#    services/knowledge/models/bge-small-zh-v1.5/{model.onnx,tokenizer.json,MANIFEST.json}
#    services/knowledge/models/bge-m3/{...}

# 2) 与官方参考实现做向量一致性（cosine ≥ 0.999），不达标先修契约
python tools/model_consistency.py models/bge-small-zh-v1.5

# 3) 用同一份 diagnostic 语料分别建库（revision 不同 → index_version 不同）
python cli.py --db /tmp/small.db --mode diagnostic --root ../../docs/help \
  --namespace diagnostic:small --embedder onnx --model-dir models/bge-small-zh-v1.5 \
  import --auth /tmp/diagnostic-auth.json
python cli.py --db /tmp/m3.db ... --embedder onnx --model-dir models/bge-m3 ...

# 4) 同机器、同语料跑三引擎（keyword / vector / hybrid）
python tools/experiment.py /tmp/experiment-small.json   # 需把 base 的 embedder 改成 onnx
python tools/experiment.py /tmp/experiment-m3.json

# 5) 记录：candidate/evidence/full Recall@5、负例分类、冷/热延迟、RSS（cgroup）、模型大小
```

## 5. 选择规则（不降低标准）

- 两模型都达 core Evidence Recall@5 ≥ 85% → 选更小/更快的。
- BGE-M3 领先 > 5 个百分点且资源可接受 → 选 M3，并写明代价。
- 都不达标 → 先调切片/别名/归一化/阈值；**不得**降低证据匹配标准或修改正确答案。
- 最终由所有者确认，正式语料重跑一次；regression 只做回归；最终验收用独立 unseen 集（≥12 题，只跑一次）。

## 6. 需要所有者批准的事项

1. 是否允许下载 `bge-small-zh-v1.5` 与 `bge-m3` 的固定 revision 权重（MIT），存放在
   `services/knowledge/models/`（不入库）或指定目录。
2. 是否允许在 diagnostic 库上用草案语料跑真实向量实验（不写正式索引）。
3. 正式语料 20 篇的授权与 unseen 题集的提供方。

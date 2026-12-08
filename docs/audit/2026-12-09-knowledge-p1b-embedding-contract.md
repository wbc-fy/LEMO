# BGE 嵌入契约与一致性验收（2026-12-09）

> 状态：**契约已实现并测试；真实权重一致性测试 BLOCKED（未授权权重下载）**。
> 本文是"权重到位后照做即可"的验收单，不是结果报告。

## 1. 契约（已实现于 `knowledge/embedding.py`）

| 项 | 约定 | 依据 |
| --- | --- | --- |
| Pooling | **CLS**：`last_hidden_state[:, 0]`，再 L2 归一化 | BGE 官方 `sentence_transformers` 用法（`cls` + normalize） |
| 查询指令 | `为这个句子生成表示以用于检索相关文章：`（仅查询） | BGE-zh README 的 query instruction |
| 文档编码 | **不加**指令；仅可选 `document_prefix` | 同上（BGE 文档侧不加前缀） |
| 输出节点 | 优先 MANIFEST `output`；否则首个输出；2D 视为已池化 | ONNX 导出差异（有的导出直接出 `sentence_embedding`） |
| 维度 | 必须等于 `MANIFEST.dim` | 防止换模型未重建向量 |
| 归一化 | `normalize=true` → L2；NaN/Inf/零向量直接拒绝 | 余弦检索前提 |
| 截断 | `MANIFEST.max_length`（默认 512） | tokenizer 截断 |

`revision` 由以下内容哈希决定（任一变化 → 换 revision → 必须重建向量）：

```
name, export_version, dim, license,
pooling, output, query_instruction, document_prefix, max_length, normalize,
files{每个文件: sha256}
```

## 2. 已通过的测试（无需权重）

`tests/test_p1b_embedding_contract.py`（假 session/tokenizer，确定性）：

1. 查询指令只加到查询，文档不加；
2. `document_prefix` 生效；
3. **CLS pooling 与参考实现逐元素一致**（取 `hidden[0]` 后归一化）；
4. `pooling=mean` 切换与参考实现一致；
5. 指纹随 `max_length`、文件哈希变化；
6. revision 随 `export_version` 变化；
7. 输出维度与 MANIFEST 不符 → 拒绝；
8. 绝对路径 / 上级路径 / 符号链接 → 拒绝。

## 3. 权重到位后的验收（待批准）

### 3.1 下载与核验

```bash
# 目标目录：services/knowledge/models/bge-small-zh-v1.5/ 与 .../bge-m3/
# 必须固定 revision，记录来源 URL、下载日期、许可
sha256sum model.onnx tokenizer.json > files.sha256
```

`MANIFEST.json`（两模型各一份）：

```json
{
  "name": "bge-small-zh-v1.5",
  "revision": "<HF revision sha 或提交号>",
  "dim": 512,
  "license": "MIT",
  "files": {"model.onnx": "<sha256>", "tokenizer.json": "<sha256>"},
  "pooling": "cls",
  "output": "last_hidden_state",
  "query_instruction": "为这个句子生成表示以用于检索相关文章：",
  "document_prefix": "",
  "max_length": 512,
  "normalize": true,
  "export_version": "onnx-<导出日期>"
}
```

### 3.2 与官方参考实现的一致性（BGE-M3 用 1024 维）

参考实现（`sentence-transformers` 或官方 `FlagEmbedding`）与 ONNX 输出对比：

```python
# 期望：cosine(onnx_vec, reference_vec) >= 0.999，且各自 L2 范数 ≈ 1
assert 1 - float(onnx_vec @ ref_vec) < 1e-3
```

对 20 条覆盖中英日型号别名的文本执行；任何一条不达标都视为导出/契约不一致，必须先修契约，
**不得**用"效果还行"放过。该脚本落地为 `tools/model_consistency.py`（待权重到位补实测输出）。

### 3.3 记录

- provider/版本：`onnxruntime`、`tokenizers`、导出工具版本；
- 模型大小（磁盘）、加载时间、单条/批量编码耗时；
- 上述一致性差异的最小/最大值；
- 结论：一致 / 不一致（不一致写明哪一项：pooling、指令、维度、归一化）。

## 4. 当前阻塞

- 所有者尚未批准下载 BGE 权重（任务书要求明确批准后执行）。
- 无权重 → 无法产出真实向量 → 模型对比、≥85% 目标、负例的"真实向量"结论全部保持 BLOCKED。
- 本轮已将"合约 + 指纹 + 路径边界 + 正式模式禁用 HashEmbedder"全部落地并测试，
  权重到位后只需补 §3.1–§3.3 的实测。

# 模型目录（P1-B）

> 仓库**不提交权重**。本目录默认只有 `README.md` 与 `MANIFEST.example.json`；
> 真实权重由有权限的机器按许可下载、校验后放在这里（或 compose 的 `KNOWLEDGE_MODEL_DIR_HOST`）。

## 约定

- `MANIFEST.json`（由 `MANIFEST.example.json` 复制填写）必须包含：
  `name / revision / dim / license / files{文件名: sha256}`。
- `files` 里的每个文件都必须存在且 SHA-256 匹配；否则 `OnnxEmbedder` 直接拒绝加载（fail closed）。
- revision 会进入 `index_version` 的 model 段；换权重必须换 revision 并全量重建向量。
- 运行时**不下载**任何文件（服务器直连 HuggingFace 不可达；镜像与权重都由外部提供）。

## 候选模型

| 模型 | dim | 许可 | 用途 |
| --- | --- | --- | --- |
| `bge-small-zh-v1.5`（ONNX） | 512 | MIT | P1-B 默认候选，CPU 优先 |
| `bge-m3`（ONNX） | 1024 | MIT | 对照实验，不预设为生产模型 |

## 启用

```bash
cp models/MANIFEST.example.json models/MANIFEST.json   # 填入真实 revision/许可/哈希
python cli.py --db data/knowledge.db --embedder onnx --model-dir models import --auth corpus/authorizations.json
KNOWLEDGE_EMBEDDER=onnx KNOWLEDGE_MODEL_DIR=/models uvicorn --factory knowledge.api:create_app --host 127.0.0.1 --port 8091
```

权重或语料许可未到位时，P1-B 的模型对比与正式评测保持 **BLOCKED**，只跑不依赖权重的代码与 HashEmbedder 测试。

# 小乐外观精排

精排只改变 search_appearance 已有候选的顺序。品牌、比例、品类、排除项和必需特征先过滤，点名查档与比对、追问绑定 ID、价格和引用核对链保持原样。复用 clip-images.json 与 clip-zh.json，无需重算向量或重新识图。每轮只尝试一次。当前保留原候选窗口（最多 16 款），不向 CPU 服务一次提交 50～100 款。精排不能找回窗口外的商品。

在有余量的独立推理机上运行。服务只绑定回环地址，Web 进程通过同一网络命名空间的回环端口访问。跨机需预先配置受保护的本地转发，不向公网暴露端口。传输内容限当前问题（最多 320 字符，短追问会补上本轮解析条件）和公开候选摘要，不传用户 ID 或聊天历史。服务不存储请求。不要在资源紧张的业务主机上默认常驻。

## 安装与回退

使用 Python 3.13 独立虚拟环境安装 requirements.txt。准备本地目录作为下文的 MODEL_DIR。模型来自 [BGE 量化版](https://huggingface.co/onnx-community/bge-reranker-v2-m3-ONNX) 和 [Qwen 量化版](https://huggingface.co/onnx-community/Qwen3-Reranker-0.6B-ONNX)。只运行服务需 BGE。以下命令在仓库根目录运行，权重与采样不得提交。脚本只读取本地权重，启动校验 SHA-256。

```sh
python -m pip install -r services/rerank/requirements.txt
MODEL_DIR=.model-sync/rank
mkdir -p "$MODEL_DIR"
# 仅进行对比时才需要循环中的第二个模型
for name in bge-reranker-v2-m3-ONNX Qwen3-Reranker-0.6B-ONNX; do
  rev=$(python -c "import sys;sys.path.insert(0,'services/rerank');from engine import MODELS;print(next(m[1] for m in MODELS.values() if m[0]=='$name'))")
  for file in tokenizer.json onnx/model_quantized.onnx; do
    curl -fLsS "https://huggingface.co/onnx-community/$name/resolve/$rev/$file" -o "$MODEL_DIR/$name-$(basename "$file")"
  done
done
python services/rerank/server.py "$MODEL_DIR" 18654
```

服务输出 ready 后，给 Web 进程设置 LEMO_RERANK_PORT=18654 并重启。Docker 内的回环地址属于容器，不能直接访问宿主机上的服务。未设置端口、服务繁忙、超时、版本或结果不符均沿用原序。取消对话时传递取消信号。服务一次处理一个批次，批次间不排队，超过 6.3 秒停止派发下一条，Web 等待上限 6.5 秒。回滚时删除端口变量并重启 Web，无需回退向量。

## 复测

先准备已审核的本地图库、图文向量、公开档案服务 LEMO_PB_SERVER_URL。普通 CI 不下载权重，不访问真实模型。运行以下命令固定同一份样本，在独立进程顺序测量。

```sh
LEMO_RANK_SAMPLE=yes npx vitest run tests/lib/rerank-live.test.ts
LEMO_RANK_SAMPLE=yes LEMO_RANK_HOLDOUT=yes npx vitest run tests/lib/rerank-live.test.ts
mkdir -p "$MODEL_DIR/validation"
cp "$MODEL_DIR/holdout.json" "$MODEL_DIR/validation/cases.json"
for subset in . validation; do
  for model in bge qwen; do
    python services/rerank/bench.py "$MODEL_DIR" "$model" "$subset"
  done
  python services/rerank/evaluate.py "$MODEL_DIR/$subset" bge qwen
done
```

另行配置测试用 DeepSeek 凭据、公开档案地址、LEMO_KNOWLEDGE_BACKEND=public 与精排端口，设置 LEMO_LIVE_CONTINUITY=yes 和 LEMO_REQUIRE_RERANK=yes 后运行 tests/lib/player-web-live.test.ts。该步骤调用真实付费服务。不要与全量测试并发运行。核对第六轮 reranked=true 和第七轮保留的两款档案。

## 选型记录

本地 Windows i9-14900HX，ONNX Runtime CPU、两个推理线程，模型独立加载并预热，每题一次。两组各 10 题，复用相同题材，第二组将问法改为口语并以较少特征召回，模拟规划器漏词。每题候选 9～16 款，共 301 对。用原问题计算模型分数。按独立列出的目标特征核对档案摘要，题名和多图标签计 1，单图计 0.5，忽略背景配色。nDCG@5 只反映候选内文字证据次序，不代表人工审美、图片准确率或全库召回率。融合策略在这批数据上调整过，不能视为独立盲测。

| 方案 | 明确特征 | 口语组 | 单题中位耗时 | 平均 CPU 秒 | 进程峰值 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原序 | 0.9764 | 0.8872 | 无额外推理 | — | — |
| BGE 单独排序 | 0.8998 | 0.9141 | 4.16 s | 7.55 | 1118 MiB |
| Qwen 单独排序 | 0.8175 | 0.8139 | 19.02 s | 32.64 | 1883 MiB |
| BGE 保护首位融合 | 0.9650 | 0.9172 | 同 BGE | 同 BGE | 同 BGE |
| Qwen 保护首位融合 | 0.9776 | 0.9025 | 同 Qwen | 同 Qwen | 同 Qwen |

选 BGE。两种融合平均得分接近，Qwen 当前导出图会产生全词表 logits，耗时超出预算，未测试其他推理后端。原首位保留，语义首位至少有一个直接特征、且覆盖数不低于原首位时可提前到第二位。前五其余位置保留原序，之后使用两路倒数排名之和。精排不会自动把标签变成证据，最终仍由 DeepSeek 结合档案选择。数字仅适用于本机此次运行，后台工作和机器负载会影响耗时。

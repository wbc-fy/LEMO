"""仅从本地校验过的 ONNX 文件推理，不执行模型仓库脚本。"""
import hashlib
import os
from pathlib import Path

os.environ["TOKENIZERS_PARALLELISM"] = "false"
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODELS = {
    "bge": ("bge-reranker-v2-m3-ONNX", "6f5ff65298512715a1e669753bc754d2bc8f367b",
            "912fc1215c2dbff6499700534bd8d31253af01573861abbfc43afd1fab6cce5d",
            "8bf8afbfd11306bd872018c53bfdf2e160a56f8edbcf49933324404791c148d3"),
    "qwen": ("Qwen3-Reranker-0.6B-ONNX", "9995c50e2310679108a55f5ccd16ba8be9f17c20",
             "c9428382bb48bb31e01a6034647c86d6270761781735cafbf6d5cb4a396d0450",
             "aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4"),
}


class Engine:
    def __init__(self, directory, model, threads=2):
        name, _, weights, tokenizer = MODELS[model]
        self.model = model

        def checked(file, digest):
            path = Path(directory) / (name + "-" + file)
            with path.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                    raise ValueError(file)
            return str(path)

        self.t = Tokenizer.from_file(checked("tokenizer.json", tokenizer))
        self.t.no_padding()
        self.t.no_truncation()
        if model == "bge":
            self.t.enable_truncation(max_length=256)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
        opts.enable_cpu_mem_arena = False
        self.s = ort.InferenceSession(checked("model_quantized.onnx", weights),
                                      opts, providers=["CPUExecutionProvider"])

    def score(self, query, docs):
        # 逐条处理，控制全词表输出的内存峰值，不用补齐到最长档案。
        scores = []
        for doc in docs:
            if self.model == "bge":
                ids = self.t.encode(query, doc).ids
            else:
                start = ("<|im_start|>system\nJudge whether the Document meets the requirements based on the Query and the Instruct provided. "
                         'Note that the answer can only be "yes" or "no".<|im_end|>\n'
                         "<|im_start|>user\n<Instruct>: 根据用户偏好检索符合条件的模型商品\n<Query>: ")
                end = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
                encode = self.t.encode
                suffix = encode(end).ids
                ids = (encode(start).ids + encode(query.replace("<|", "")).ids[:80] +
                       encode("\n<Document>: " + doc.replace("<|", "")).ids)[:320-len(suffix)] + suffix
            x = np.array([ids], dtype=np.int64)
            feed = {"input_ids": x, "attention_mask": np.ones_like(x)}
            if self.model == "qwen":
                feed["position_ids"] = np.arange(len(ids), dtype=np.int64)[None, :]
                for i in self.s.get_inputs():
                    if i.name.startswith("past_key_values."):
                        feed[i.name] = np.empty((1, 8, 0, 128), dtype=np.float32)
            logits = self.s.run(["logits"], feed)[0]
            scores.append(float(logits[0, 0] if self.model == "bge" else
                                logits[0, -1, self.t.token_to_id("yes")] - logits[0, -1, self.t.token_to_id("no")]))
        return scores

"""仅监听回环地址。离线中文图文双塔，图像与文本共享同一投影空间。"""
import re
import base64
import hashlib
import io
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import torch
from PIL import Image
from transformers import ChineseCLIPModel, ChineseCLIPProcessor

root = Path(sys.argv[1])
revision = "36e679e65c2a2fead755ae21162091293ad37834"
with (root / "pytorch_model.bin").open("rb") as weights:
    if hashlib.file_digest(weights, "sha256").hexdigest() != "7b7b583c210c867410bc6bdb8a55fe14eec62999e0a9ea31ff222dc501f9cfbe":
        raise ValueError("中文 CLIP 权重摘要不符")
torch.set_num_threads(3)
processor = ChineseCLIPProcessor.from_pretrained(root, local_files_only=True)
model = ChineseCLIPModel.from_pretrained(root, local_files_only=True, use_safetensors=False).eval()


@torch.inference_mode()
def encode(data):
    if "image" in data:
        image = Image.open(io.BytesIO(base64.b64decode(data["image"], validate=True)))
        if image.width * image.height > 4000000:
            raise ValueError()
        features = model.get_image_features(**processor(images=image.convert("RGB"), return_tensors="pt"))
    else:
        text = data["text"]
        if not isinstance(text, str) or not 0 < len(text) <= 512:
            raise ValueError()
        features = model.get_text_features(**processor(text=[text], truncation=True, max_length=52, return_tensors="pt"))
    # 每向量独立量化，检索时余弦归一化，避免缩放影响排名。
    vector = (features * (127 / features.abs().max())).round().to(torch.int8)
    return {"model": revision, "vector": base64.b64encode(vector.numpy().tobytes()).decode()}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            if self.path != "/encode" or not 0 < size <= 4000000 or self.headers.get_content_type() != "application/json":
                raise ValueError()
            body = json.dumps(encode(json.loads(self.rfile.read(size)))).encode()
        except Exception:
            self.send_error(400)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)


def save_json(path, data):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    os.replace(tmp, path)


def checked_image(name, directories):
    if not re.fullmatch(r"[a-z0-9]{15}-[0-9a-f]{20}\.(jpg|webp|png)", name):
        raise ValueError("非法图像标识")
    for folder in directories:
        try:
            raw = (folder / name).read_bytes()
            thumb = (folder / (name.split(".")[0] + "-thumb.webp")).read_bytes()
            pair = hashlib.sha256(raw).hexdigest() + hashlib.sha256(thumb).hexdigest()
            if not hashlib.sha256(pair.encode()).hexdigest().startswith(name[16:36]):
                continue
            image = Image.open(io.BytesIO(thumb))
            if image.width * image.height <= 4000000:
                return image.convert("RGB")
        except OSError:
            continue
    return None


@torch.inference_mode()
def vocabulary(folder):
    words = json.loads((Path(__file__).resolve().parents[1] / "src/lib/knowledge/appearance-words.json").read_text(encoding="utf8"))
    text_path = folder / "clip-zh.json"
    terms = json.loads(text_path.read_text(encoding="utf8")) if text_path.exists() else {}
    known = terms.get("vectors", {}) if terms.get("model") == revision else {}
    vectors = {s: known.get(s) or encode({"text": s})["vector"] for s in words}
    if vectors != known:
        save_json(text_path, {"model": revision, "vectors": vectors})
    print("新增概念", len(words.keys() - known.keys()), "复用", len(words.keys() & known.keys()), flush=True)


@torch.inference_mode()
def batch(directories):
    # 只处理配色任务已按发布清单验证的文件，换版、撤图时不沿用旧文件。
    folder = Path(os.environ.get("LEMO_SYNC_DIR", ".model-sync")) / "public-covers"
    path = folder / "clip-images.json"
    files = json.loads((folder / "palette-v1.json").read_text(encoding="utf8"))
    previous = json.loads(path.read_text(encoding="utf8")) if path.exists() else {}
    cache = previous.get("vectors", {}) if previous.get("model") == revision else {}
    vectors = {f: cache[f] for f in files if f in cache and len(cache[f]) == 684}
    vocabulary(folder)
    todo = [name for name in files if name not in vectors]
    plan_path = folder.parent / "knowledge-plan.json"
    if plan_path.exists():
        rank = {r["id"]: r["priority"] for r in json.loads(plan_path.read_text(encoding="utf8"))["rows"]}
        todo.sort(key=lambda f: rank.get(f.split("-")[0], 1) or 4)
    limit = int(os.environ.get("LEMO_CLIP_BATCH_LIMIT", "0"))
    if limit > 0:
        todo = todo[:limit]
    expected = len(vectors) + len(todo)
    print("待处理", len(todo), "复用", len(vectors), flush=True)
    if not todo and vectors == cache and previous.get("model") == revision:
        return
    torch.set_num_threads(min(6, os.cpu_count() or 3))
    model.eval()
    for start in range(0, len(todo), 16):
        pairs = [(name, checked_image(name, directories)) for name in todo[start:start+16]]
        images = {name: img for name, img in pairs if img is not None}
        if not images:
            continue
        x = model.get_image_features(**processor(images=list(images.values()), return_tensors="pt"))
        values = (x * (127 / x.abs().amax(dim=1, keepdim=True))).round().to(torch.int8).numpy()
        for name, v in zip(images, values):
            vectors[name] = base64.b64encode(v.tobytes()).decode()
        if start % 256 == 0:
            save_json(path, {"model": revision, "vectors": vectors})
            print("已编码", len(vectors), flush=True)
    save_json(path, {"model": revision, "vectors": vectors})
    print("完成", len(vectors), "缺失", len(files)-len(vectors), flush=True)
    if expected != len(vectors):
        sys.exit(1)


if __name__ == "__main__":
    if sys.argv[2:] == ["--vocabulary"]:
        vocabulary(Path(os.environ.get("LEMO_SYNC_DIR", ".model-sync")) / "public-covers")
    elif len(sys.argv) > 3 and sys.argv[2] == "--batch":
        batch([Path(d) for d in sys.argv[3:]])
    else:
        HTTPServer(("127.0.0.1", int(os.environ.get("LEMO_CLIP_PORT", 18436))), Handler).serve_forever()

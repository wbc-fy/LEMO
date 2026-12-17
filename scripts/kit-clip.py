"""仅监听回环地址。离线中文图文双塔，图像与文本共享同一投影空间。"""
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


HTTPServer(("127.0.0.1", int(os.environ.get("LEMO_CLIP_PORT", 18436))), Handler).serve_forever()

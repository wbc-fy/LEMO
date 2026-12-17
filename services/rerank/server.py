"""小乐本机精排服务。单飞处理，过载拒绝，不记录问题和档案。"""
import json
import math
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from engine import Engine

busy = threading.Lock()


def valid(data):
    return (isinstance(data, dict) and isinstance(data.get("query"), str)
            and 0 < len(data["query"]) <= 320 and isinstance(data.get("docs"), list)
            and 2 <= len(data["docs"]) <= 24
            and all(isinstance(d, str) and 0 < len(d) <= 200 for d in data["docs"]))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def handle(self):
        try:
            super().handle()
        except (ConnectionError, TimeoutError):
            pass  # 客户端取消或超时，已由 Web 端回到原序。

    def do_POST(self):
        self.connection.settimeout(2)
        if (self.path != "/rank" or self.headers.get("Origin") is not None
                or self.headers.get_content_type() != "application/json"):
            return self.send_error(400)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 32768:
                return self.send_error(413)
            data = json.loads(self.rfile.read(length))
            if not valid(data):
                return self.send_error(400)
        except (ValueError, OSError, RecursionError):
            return self.send_error(400)
        if not busy.acquire(blocking=False):
            return self.send_error(503)
        try:
            # 与 Web 端超时配合，不让过期批次一直占用推理线程。
            end = time.monotonic() + 6.3
            scores = []
            for doc in data["docs"]:
                if time.monotonic() >= end:
                    return self.send_error(503)
                scores.extend(self.server.engine.score(data["query"], [doc]))
            if not all(map(math.isfinite, scores)):
                return self.send_error(500)
            body = json.dumps({"model": "bge-v2-m3-int8", "scores": scores}).encode()
        except Exception:
            return self.send_error(500)
        finally:
            busy.release()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", int(sys.argv[2])), Handler) as server:
        server.engine = Engine(sys.argv[1], "bge")
        print("ready", flush=True)
        server.serve_forever()

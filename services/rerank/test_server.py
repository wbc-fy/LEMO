"""本机协议检查，不加载权重，不访问外网。"""
import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from server import Handler, busy


class Fake:
    def score(self, query, docs):
        return [float(len(doc)) for doc in docs]


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.http.engine = Fake()
        cls.worker = threading.Thread(target=cls.http.serve_forever)
        cls.worker.start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.worker.join()

    def request(self, docs, **headers):
        conn = http.client.HTTPConnection(*self.http.server_address, timeout=5)
        try:
            conn.request("POST", "/rank", json.dumps({"query": "金色", "docs": docs}),
                         {"Content-Type": "application/json", **headers})
            reply = conn.getresponse()
            return reply.status, reply.read()
        finally:
            conn.close()

    def test_order_and_limits(self):
        status, body = self.request(["金色重装", "红色"])
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"model": "bge-v2-m3-int8", "scores": [4, 2]})
        self.assertEqual(self.request(["a"] * 25)[0], 400)
        self.assertEqual(self.request(["a", "b" * 201])[0], 400)
        self.assertEqual(self.request(["a", "b"], Origin="https://example.org")[0], 400)

    def test_busy(self):
        with busy:
            self.assertEqual(self.request(["a", "b"])[0], 503)
        self.assertEqual(self.request(["a", "b"])[0], 200)


if __name__ == "__main__":
    unittest.main()

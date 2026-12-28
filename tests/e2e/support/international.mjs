// 仅供双站联测。对外只暴露一个独立回环源，按生产反代规则分发网页与社区 API。
import { createServer, request } from "node:http";
import { once } from "node:events";

export async function serveInternational(port, webPort, apiPort, domestic) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(domestic)) throw Error("原站必须是本轮回环实例");
  const server = createServer((req, res) => {
    const path = req.url;
    // 与 international/Caddyfile 一致。不能让国际 Next 接管国内接口，否则会掩盖路由错误。
    const pathname = path.split("?")[0];
    if (pathname.startsWith("/api/")) {
      const image = pathname === "/api/cabinet/photos" ||
        pathname.startsWith("/api/kit-covers/") || pathname.startsWith("/api/post-cover/");
      if (image && ["GET", "HEAD"].includes(req.method))
        res.writeHead(302, { Location: domestic + path });
      else res.writeHead(404);
      return res.end();
    }
    const api = path === "/sso" || path.startsWith("/v1/");
    const upstream = request({
      host: "127.0.0.1", port: api ? apiPort : webPort,
      path, method: req.method, headers: req.headers,
    }, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server;
}

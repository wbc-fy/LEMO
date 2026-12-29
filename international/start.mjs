import { createCommunityServer } from "./server.mjs";
import { configuredStorage } from "./object-storage.mjs";
import { publicationRuntime } from "./publication-runtime.mjs";

const { PORT = "8787", DB_PATH, WEB_ORIGIN, LEMO_COMMUNITY_ORIGIN, LEMO_PB_ORIGIN, LEMO_BRIDGE_SECRET } = process.env;
const port = Number(PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("请配置有效端口");
if (!DB_PATH || DB_PATH === ":memory:") throw new Error("请指定社区数据库持久化文件");
const runtime = publicationRuntime(process.env);
let server;
try {
  server = createCommunityServer({
    database: DB_PATH,
    origin: WEB_ORIGIN,
    communityOrigin: LEMO_COMMUNITY_ORIGIN,
    issuer: LEMO_PB_ORIGIN,
    secret: LEMO_BRIDGE_SECRET,
    publicationRemote: configuredStorage(process.env),
    ...runtime.options,
  });
  server.once("close", runtime.close);
  server.listen(port, process.env.HOST || "127.0.0.1");
} catch (error) {
  if (server) server.close();
  else runtime.close();
  throw error;
}
process.once("SIGINT", () => server.close());
process.once("SIGTERM", () => server.close());

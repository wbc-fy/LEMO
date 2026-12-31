// 这个命令仅保留旧独立社区。配对站用现有 PB 镜像，禁止隐式切回旧库。
if ([process.env.LEMO_SHARED_ACCOUNT, process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT]
  .some(value => value && value !== "0")) {
  throw Error("配对完整站请使用 services/backend-global/compose.yml，禁止启动旧社区");
}

const { PORT = "8787", DB_PATH, WEB_ORIGIN, LEMO_COMMUNITY_ORIGIN, LEMO_PB_ORIGIN, LEMO_BRIDGE_SECRET } = process.env;
const port = Number(PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("请配置有效端口");
if (process.env.LEMO_EDITION !== "international")
  throw new Error("旧社区仅供归档联验，请显式指定 LEMO_EDITION=international");
if (!DB_PATH || DB_PATH === ":memory:") throw new Error("请指定社区数据库持久化文件");
const { createCommunityServer } = await import("./server.mjs");
const { configuredStorage } = await import("./object-storage.mjs");
const { publicationRuntime } = await import("./publication-runtime.mjs");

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

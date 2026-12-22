// 仅由发布脚本的隔离子进程加载。未声明的外部命令一律失败。
const cp = require("node:child_process");
const os = require("node:os");
const { syncBuiltinESMExports } = require("node:module");
const scenario = process.env.RELEASE_TEST_CASE;
const sha = "a".repeat(40);
let views = 2;
let probes = 0;
// 模拟端点同步更新视图与日志，生产等待无需计入测试时间。
global.setTimeout = (callback) => setImmediate(callback);
os.tmpdir = () => process.cwd();
cp.spawnSync = (command, args, options) => {
  const last = args.at(-1);
  const reply = (stdout = "", status = 0) => ({ stdout, stderr: "", status });
  if (command === "git") {
    if (args[0] === "rev-parse") return reply(sha);
    if (args[0] === "branch") return reply(scenario === "branch" ? "feature" : "main");
    if (["diff", "status", "fetch", "ls-files"].includes(args[0])) return reply();
    if (args[0] === "push") { console.log("MOCK_PUSH"); return reply(); }
    if (args[0] === "ls-remote") return reply(sha + "\trefs/heads/main");
  }
  if (command === "docker") return reply("1");
  if (command === "node") { console.log("MOCK_DEPLOY"); return reply(); }
  if (command === "ssh") {
    if (last.includes("127.0.0.1:8090/_/")) return reply(scenario === "adminDown" ? "503" : "200");
    if (last.includes("pgrep")) return ++probes === 2 && scenario === "offline" ? reply("", 255) : reply("IDLE");
    if (last.includes("LEMO_DOMAIN")) return reply("LEMO_DOMAIN=web.example\nLEMO_API_DOMAIN=api.example");
    if (last.includes("sh /etc/caddy/check.sh")) return reply(scenario === "missing" ? "" : "__SSH_OK__");
    if (last.includes("access-api.log")) return reply("HIT=0\nLASTHDRS=");
    if (last.includes("设置注入")) return reply("✓ 设置注入 · 日志留存 " + (scenario === "short" ? "180" : "200") + "天(logIP=true)");
    if (last.includes("--data-binary @-") && !last.includes("fixture") &&
        JSON.parse(options.input).legacyId === "fixture's-id") { views++; return reply(); }
    if (last === "echo __SSH_OK__") return reply("__SSH_OK__");
  }
  throw new Error("未定义的模拟命令 " + command + " " + args[0]);
};
syncBuiltinESMExports();
global.fetch = async (url, options) => {
  if (url.includes("/api/lemo/cabinet/")) {
    const post = url.endsWith("/photos");
    if (options.method !== (post ? "POST" : "GET")) throw new Error("照片探针方法错误");
    return { status: post && scenario === "upstream401" ? 401 : 403,
      headers: { get: name => name === "x-photo-gateway" && (post || scenario !== "upstream403") ? "denied" : "" } };
  }
  let status = 200;
  let body = "";
  if (url.startsWith("http:") || url.includes("//www.")) status = 301;
  else if (url.endsWith("/_/")) status = scenario === "adminOpen" ? 200 : 404;
  else if (url.includes("turnstile")) status = 400;
  else if (url.includes("perPage=20")) body = JSON.stringify({ items: [{ id: "abc", legacyId: "fixture's-id", views }] });
  else if (url.endsWith("/view")) views++;
  else if (url.endsWith("/records/abc")) body = JSON.stringify({ views });
  else body = "https://api.example/api/files/photo";
  return { status, headers: { get: () => "https://web.example/" }, text: async () => body };
};

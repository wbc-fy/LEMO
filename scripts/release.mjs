/**
 * 乐模 LEMO —— 分步发版编排（preflight → commit → push → deploy → gates → report）
 *
 * 为什么要有它：2026-10-28 ~ 11-16 三批发版里，链路本身是通的，出事的全在**步骤之间**——
 *   ① 别的会话有 19 项在途改动，deploy 被"工作区干净"校验拦下，事前没人盘点过归属；
 *   ② 一次 ssh 瞬时抖动让整轮发版 exit 2（脚本在点火前就退了，但没人知道它没跑）；
 *   ③ 只改 bind-mount 的 Caddyfile 时，`up -d` 判"服务定义没变"→ caddy 不重建 →
 *      **配置静默不生效**，三查也抓不到（官方镜像 run==latest 恒成立）；
 *   ④ 发版后那七条探针每次都是手敲一遍，敲错一次就差点把"grep -c 数行数"当成回归。
 * 本脚本把这四件事变成结构，不替代 deploy.mjs（它的 nohup 脱管/续接/三查自愈是十几条
 * LESSONS 换来的，直接 spawn 复用）。
 *
 * 用法：
 *   node scripts/release.mjs --host root@<IP> --files a.ts,b.yml --msg-file /tmp/msg.txt
 *   子集单跑：--only 0 / --from 4      一把梭：--yes      含写探针：--with-write-gates
 *
 * 三条硬纪律（写在代码里，不靠自觉）：
 *   - **不猜文件归属**：commit 必须显式给 --files；`-A`/`.`/`*` 一律拒绝（今天就是靠这条
 *     把别人的在途改动和一张 12 天前的截图挡在外面）。
 *   - **不打印凭据**：从服务器 .env 只取公开键（域名 + 三个 NEXT_PUBLIC_*，值本就内联进
 *     每个访客的 JS）；其余键只报"存在性计数"。
 *   - **绿灯 ≠ 验过了**：report 步永远把"仍需人工"的项打在最后，不给假收口。
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline/promises";

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const arg = (n, d = "") => {
  const i = argv.indexOf(`--${n}`);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d;
};
const has = (n) => argv.includes(`--${n}`);

const HOST = arg("host") || process.env.DEPLOY_HOST || "";
const FILES = arg("files").split(",").map((s) => s.trim()).filter(Boolean);
const MSG_FILE = arg("msg-file");
const YES = has("yes");
const WRITE_GATES = has("with-write-gates");
function stepNumber(name, fallback) {
  if (!has(name)) return fallback;
  if (!/^[0-5]$/.test(arg(name))) {
    console.error(`--${name} 需要 0 到 5 的整数`);
    process.exit(1);
  }
  return Number(arg(name));
}
const ONLY = stepNumber("only", null);
const FROM = stepNumber("from", 0);
const identity = JSON.stringify([process.cwd(), HOST, [...FILES].sort(), MSG_FILE, WRITE_GATES]);
const key = createHash("sha256").update(identity).digest("hex");
const STATE = `${tmpdir()}/lemo-release-${key}.json`;

const STEPS = ["0 preflight", "1 commit", "2 push", "3 deploy", "4 gates", "5 report"];

/* ---------- 小工具 ---------- */
const run = (cmd, a, opts = {}) => {
  const r = spawnSync(cmd, a, { encoding: "utf8", shell: false, ...opts });
  return { code: r.status ?? 1, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
};
const git = (...a) => run("git", a);
const ssh = (cmd, ms = 40000, input) => run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", HOST, cmd], { timeout: ms, input });
const one = (s) => (s.code === 0 ? s.out.split("\n")[0] : `✗ ${s.err.slice(0, 80)}`);

let bad = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) bad++;
  console.log(`  ${cond ? "PASS" : "FAIL"} ${name}${extra ? "  | " + extra : ""}`);
};

const rl = YES ? null : createInterface({ input: process.stdin, output: process.stdout });
async function confirm(step, hint) {
  if (YES) return true;
  const a = await rl.question(`\n▶ 执行「${step}」？${hint ? `（${hint}）` : ""} [y/N] `);
  return /^y(es)?$/i.test(a.trim());
}

/* 状态续跑：只存步号与本次参数，不存任何值型凭据 */
const saveState = (done) => {
  const temp = `${STATE}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify({ done, head: ctx.head, verified: ctx.verified }));
  renameSync(temp, STATE);
};
const loadState = () => {
  if (!existsSync(STATE)) return null;
  const state = JSON.parse(readFileSync(STATE, "utf8"));
  const head = git("rev-parse", "HEAD");
  if (head.code || head.out !== state.head || !Number.isInteger(state.done) ||
      state.done < 1 || state.done > 5 || !Array.isArray(state.verified)) {
    throw new Error("断点与当前现场不符，核对后用 --fresh 重新开始");
  }
  return state;
};

/* ---------- 上下文（preflight 填，后面各步共用） ---------- */
const ctx = { domain: "", apiDomain: "", head: "", originHead: "", dirty: [], others: [], verified: [] };

function remoteIdle() {
  const probe = ssh('pgrep -f "[l]emo_deploy_run.sh" >/dev/null; case $? in 0) echo RUNNING;; 1) echo IDLE;; *) exit 2;; esac');
  if (probe.code === 0 && probe.out === "IDLE") return true;
  console.error(probe.out === "RUNNING" ? "远端已有部署在运行" : "无法确认远端构建状态");
  return false;
}

/* =================== 步骤 0：preflight =================== */
async function step0() {
  console.log("\n=== 0 preflight：发版前把话说清楚 ===");
  if (!HOST) { console.error("✗ 缺 --host user@ip（或环境变量 DEPLOY_HOST）"); process.exit(1); }

  if (git("fetch", "origin", "--quiet").code) { console.error("无法刷新 origin"); return false; }
  ctx.head = one(git("rev-parse", "HEAD"));
  ctx.originHead = one(git("rev-parse", "origin/main"));
  if (![ctx.head, ctx.originHead].every(v => /^[0-9a-f]{40,64}$/.test(v))) return false;
  // 不用 slice(3) 切 porcelain：run() 对整段 stdout 做过 trim，会把第一行状态位前的空格
  // 削掉（实测把 package.json 切成 ackage.json）。改用三个只输出裸路径的命令取并集。
  const lines = (r) => r.out ? r.out.split("\n").filter(Boolean) : [];
  ctx.dirty = [...new Set([
    ...lines(git("diff", "--cached", "--name-only")),
    ...lines(git("diff", "--name-only")),
    ...lines(git("ls-files", "--others", "--exclude-standard")),
  ])];
  const want = new Set(FILES);
  ctx.others = ctx.dirty.filter((f) => !want.has(f));

  console.log(`  HEAD=${ctx.head}  origin/main=${ctx.originHead}  ${ctx.head === ctx.originHead ? "（已同步）" : "（**不一致**）"}`);
  console.log(`  工作区改动 ${ctx.dirty.length} 项：本次点名要提交 ${[...want].filter((f) => ctx.dirty.includes(f)).length} 项，**未点名 ${ctx.others.length} 项**`);
  if (ctx.others.length) {
    // 脚本判断不了归属——只报事实：这些改动不会被本次提交带走。是不是别人的在途工作，你自己知道。
    console.log("  ⚠ 以下改动**不在 --files 列表里，本次不会提交**（多会话并行时先确认它们是谁的）：");
    for (const f of ctx.others.slice(0, 25)) console.log("      ", f);
    if (ctx.others.length > 25) console.log("       …共", ctx.others.length, "项");
  }

  const dv = run("docker", ["version", "--format", "{{.Server.Version}}"]);
  ok("本机 Docker 守护进程在跑（deploy v3 镜像外运的硬前置）", dv.code === 0 && !!dv.out, dv.out || "连不上");

  const p = ssh('echo __SSH_OK__', 30000);
  ok("服务器 ssh 免密可达", p.out.includes("__SSH_OK__"));
  if (p.out.includes("__SSH_OK__")) {
    // 只取公开键：域名 + 三个构建期内联值（本就出现在每个访客的 JS 里，属公开值）
    const envOut = ssh(`cd /opt/lemo && grep -E '^(LEMO_DOMAIN|LEMO_API_DOMAIN|NEXT_PUBLIC_POCKETBASE_URL|APP_URL)=' .env; echo __SSH_OK__`);
    const kv = Object.fromEntries((envOut.out || "").split("\n").filter((l) => l.includes("=") && !l.startsWith("__")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    ctx.domain = kv.LEMO_DOMAIN || "";
    ctx.apiDomain = kv.LEMO_API_DOMAIN || "";
    ok("服务器 .env 读到域名（gates 靠它，不用你手传）", !!ctx.domain && !!ctx.apiDomain, `${ctx.domain} / ${ctx.apiDomain}`);
    // 远端已有构建在跑 → 直接停：重复点火就是 §八.39 双镜像并行饿死整机那条
    if (!remoteIdle()) return false;
  }
  console.log(`\n  判定：${bad === 0 ? "可以往下走" : "有 " + bad + " 项不过，先修再走"}`);
  return bad === 0;
}

/* 上下文未就绪时自动补跑 preflight：单跑子步骤（--only 1/2/4）若跳过 step0，
   ctx.dirty 为空会让 step1 误报"没有改动可提交"、ctx.head 为空会让 step2 的 sha 比较假失败 */
async function ensureCtx() {
  if (ctx.head) return true;
  console.log("  · 上下文未就绪，自动补跑 preflight（只读）");
  return step0();
}

/* =================== 步骤 1：commit =================== */
async function step1() {
  console.log("\n=== 1 commit：只加你点名的文件 ===");
  if (!await ensureCtx()) return false;
  if (!FILES.length) { console.error("✗ 缺 --files a,b,c（本脚本不接受 -A / . / *，防把别人在途改动或临时截图一起加进去）"); return false; }
  for (const bad1 of ["-A", ".", "*", "./"]) if (FILES.includes(bad1)) { console.error(`✗ 拒绝 --files 里的 ${bad1}：必须逐个列文件`); return false; }
  if (!MSG_FILE || !existsSync(MSG_FILE)) { console.error(`✗ 缺 --msg-file（要一个已写好的文件）。多行 message 用 -F 文件：本机 \`git commit -m "$(heredoc)"\` 会炸（LESSONS §五.9）`); return false; }

  const missing = FILES.filter((f) => !existsSync(f));
  if (missing.length) { console.error("✗ 这些路径不存在：", missing.join(", ")); return false; }
  const nothing = FILES.filter((f) => !ctx.dirty.includes(f));
  if (nothing.length === FILES.length) { console.log("· 点名的文件都没有改动，跳过提交"); return true; }

  const a = git("add", "--", ...FILES);
  if (a.code !== 0) { console.error("✗ git add 失败：", a.err.slice(0, 200)); return false; }
  // 加完先看暂存区，确认没被 git 的目录展开/规则匹配多塞东西，再提交
  const staged = git("diff", "--cached", "--name-only").out.split("\n").filter(Boolean);
  const extra = staged.filter((f) => !FILES.includes(f));
  if (extra.length) { console.error("✗ 暂存区里出现了未点名的文件，已中止（不 commit）：", extra.join(", ")); console.error("  → 先 git reset 再核对 --files 列表"); return false; }
  console.log("  暂存区核对：", staged.length, "项，全部来自 --files ✓");

  const c = git("commit", "-F", MSG_FILE);
  if (c.code !== 0) { console.error("✗ commit 失败：", (c.err || c.out).slice(0, 300)); return false; }
  ctx.head = one(git("rev-parse", "HEAD"));
  console.log("  ✓ 已提交", ctx.head, "|", one(git("log", "-1", "--pretty=%s")));
  return true;
}

/* =================== 步骤 2：push =================== */
async function step2() {
  console.log("\n=== 2 push：推完看远端事实，不看 stdout ===");
  if (!await ensureCtx()) return false;
  if (git("branch", "--show-current").out !== "main" || git("rev-parse", "HEAD").out !== ctx.head) {
    console.error("推送前校验失败：当前分支须为 main，HEAD 须与本次记录一致");
    return false;
  }
  const p = run("git", ["push", "origin", `${ctx.head}:refs/heads/main`], { stdio: "inherit" });
  if (p.code !== 0) { console.error("✗ push 失败"); return false; }
  const remote = git("ls-remote", "--heads", "origin");
  const sha = remote.out.split("\n").find((l) => l.endsWith("refs/heads/main"))?.split("\t")[0] || "";
  ok("远端 main == 本地 HEAD", sha === ctx.head, `remote=${sha.slice(0, 7)} local=${ctx.head.slice(0, 7)}`);
  return bad === 0;
}

/* =================== 步骤 3：deploy =================== */
async function step3() {
  console.log("\n=== 3 deploy：直接复用 deploy.mjs（不重写它的脱管/续接/三查自愈）===");
  if (!await ensureCtx()) return false;
  // deploy v3 前置硬校验要求工作区干净；还有别人在途改动时它会 exit 2，提前说破免得又白跑一轮
  const rest = git("status", "--porcelain").out.split("\n").filter(Boolean);
  if (rest.length) {
    console.error(`✗ 工作区仍有 ${rest.length} 项未提交（多为并行会话在途），deploy 前置校验会直接 exit 2。`);
    console.error("  选择：等那边提交后再跑本步；或 --only 3 之前先处理完。本脚本不会替你 stash/checkout。");
    return false;
  }
  // 点火前**再探一次**远端：preflight 到这里可能已经隔了几分钟，期间并行会话若刚点火，
  // 重复构建就是 §八.39 的整机饿死。这一发探测必须贴着点火做，不能只在开头做一次。
  if (!remoteIdle()) return false;
  const d = run("node", ["scripts/deploy.mjs", "--host", HOST], { stdio: "inherit" });
  if (d.code !== 0) { console.error(`✗ 发版未正常结束（exit ${d.code}）——按上方日志定位，别接着跑 gates`); return false; }
  console.log("  · 发版命令结束。**exit 0 ≠ 成功**（LESSONS §八.14），日志三段标志由下一步的探针旁证。");
  return true;
}

/* =================== 步骤 4：gates =================== */
/* 探针走 node fetch：undici 默认**不读系统代理**，正好满足 §2.26「测延迟必须直连」——
   本机挂代理时浏览器/Python 的耗时与状态码会失真，这里不会。 */
const get = async (url, opts = {}) => {
  try {
    const r = await fetch(url, { redirect: "manual", ...opts, signal: AbortSignal.timeout(20000) });
    return { status: r.status, loc: r.headers.get("location") || "", photoGateway: r.headers.get("x-photo-gateway"), body: r.status < 400 && (opts.wantBody ? await r.text() : "") };
  } catch (e) { return { status: 0, loc: "", body: "", err: String(e.message || e).slice(0, 60) }; }
};

async function step4() {
  console.log("\n=== 4 gates：反代/域名/日志这一面（后端真相面另跑 npm run verify:m1）===");
  if (!await ensureCtx()) return false;
  if (!ctx.domain) { console.error("✗ preflight 没拿到域名（服务器 .env 缺 LEMO_DOMAIN/LEMO_API_DOMAIN？）"); return false; }
  const D = `https://${ctx.domain}`, A = `https://${ctx.apiDomain}`;

  const home = await get(`${D}/`, { wantBody: true });
  ok(`主域首页 200`, home.status === 200, `status=${home.status} ${home.err || ""}`);
  const http1 = await get(`http://${ctx.domain}/`);
  ok(`http:// → https 跳转`, http1.status >= 300 && http1.status < 400 && http1.loc.startsWith(D), `${http1.status} → ${http1.loc || "(无 Location)"}`);
  const www1 = await get(`https://www.${ctx.domain}/`);
  ok(`www → 主域归一`, www1.status >= 300 && www1.status < 400 && www1.loc.startsWith(D), `${www1.status} → ${www1.loc || "(无)"}`);
  ok(`api 域 /api/health 200（走真证书校验）`, (await get(`${A}/api/health`)).status === 200);
  const admin = await get(`${A}/_/`);
  ok("公网非白名单访问后台 /_/ 返回 404", admin.status === 404, `status=${admin.status}`);
  const internal = ssh("curl --noproxy '*' -sS --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:8090/_/");
  ok("服务器回环访问后台 /_/ 返回 200", internal.code === 0 && internal.out === "200");
  // 只发匿名空请求。区分网关拒绝与应用层拒绝，避免回退到后端鉴权仍然过关。
  for (const [method, path] of [["POST", "photos"], ["GET", "read/0000000000000000000000000000"]]) {
    const probe = await get(`${A}/api/lemo/cabinet/${path}`, { method });
    ok(`照片内部接口 ${method} ${path} 由网关拒绝`, probe.status === 403 && probe.photoGateway === "denied", `status=${probe.status}`);
  }
  const ts = await get(`${D}/api/turnstile/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: "" }) });
  ok(`人机验证走 Next 且已启用（空 token 期望 400）`, ts.status === 400, `status=${ts.status}`);
  const list = await get(`${A}/api/collections/posts/records?perPage=1`);
  ok(`游客 posts list 200（访问规则能求值 + 跨源可达）`, list.status === 200, `status=${list.status}`);

  // 数据面/消费面分离（§八.41）：图片直链必须指 api 域，且不能残留明文 http
  const files = (home.body.match(new RegExp(`https://${ctx.apiDomain.replace(/\./g, "\\.")}/api/files/`, "g")) || []).length;
  ok(`首页照片直链走 api 域`, files > 0, `命中 ${files} 处`);
  const plain = (home.body.match(new RegExp(`http://${ctx.apiDomain.replace(/\./g, "\\.")}`, "g")) || []).length;
  ok(`无明文 http://api 残留（混合内容）`, plain === 0, `命中 ${plain} 处`);

  const caddyCheck = ssh("cd /opt/lemo && docker compose exec -T caddy sh /etc/caddy/check.sh && echo __SSH_OK__");
  ok("Caddy 启动配置、两站留存、敏感头过滤和磁盘余量", caddyCheck.code === 0 && caddyCheck.out.includes("__SSH_OK__"));

  /* 访问日志不落凭据：打一发带假凭据的请求，再在文件里搜那串——只搜不打印 */
  const TK = "RELEASEGATE" + Date.now();
  const logRequest = await get(`${A}/api/health`, { headers: { Authorization: `Bearer ${TK}`, Cookie: `x=${TK}` } });
  ok("访问日志探针请求已送达", logRequest.status === 200);
  await new Promise((r) => setTimeout(r, 1500));
  const logScan = ssh(`f=/var/lib/docker/volumes/lemo_caddy_logs/_data/access-api.log; [ -f "$f" ] || { echo NOFILE; echo __SSH_OK__; exit; }; echo -n 'HIT='; grep -c '${TK}' "$f"; echo -n 'LASTHDRS='; tail -1 "$f" | grep -o '"Authorization"\\|"Cookie"' | tr -d '"\\n'; echo; echo __SSH_OK__`);
  if (logScan.out.includes("NOFILE")) ok("访问日志文件存在", false, "NOFILE（caddy 未起或未配 log？）");
  else {
    const hit = logScan.code === 0 && /^HIT=0$/m.test(logScan.out);
    ok(`测试凭据未落进访问日志（filter 生效）`, hit, logScan.out.split("\n")[0]);
    ok(`日志最新行不含 Authorization/Cookie 头名`, logScan.code === 0 && /^LASTHDRS=$/m.test(logScan.out));
  }

  const inject = ssh(`cd /opt/lemo && docker compose logs --since 30m pocketbase 2>/dev/null | grep -o '✓ 设置注入.*' | tail -1; echo __SSH_OK__`);
  const line = (inject.out || "").split("\n").find((l) => l.includes("设置注入")) || "";
  const days = Number(line.match(/日志留存 (\d+)天\(logIP=true\)/)?.[1]);
  ok("后端日志留存回读至少 200 天且记录来源", inject.code === 0 && days >= 200);

  if (WRITE_GATES) {
    console.log("\n  --- 以下两条会写生产（浏览量 +1 各一次），已显式开启 ---");
    const rows = await get(`${A}/api/collections/posts/records?perPage=20`, { wantBody: true });
    const items = rows.status === 200 ? (JSON.parse(rows.body || "{}").items || []) : [];
    const p0 = items[0];
    if (!p0) ok("取到一条真帖做两源对照", false, "库里没有帖子");
    else if (typeof p0.legacyId !== "string" || !p0.legacyId.trim() ||
             !/^[A-Za-z0-9]+$/.test(p0.id) || !/^[A-Za-z0-9.-]+$/.test(ctx.apiDomain)) {
      ok("浏览量探针的记录标识与 API 域名有效", false);
    } else {
      const readOne = async () => {
        const r = await get(`${A}/api/collections/posts/records/${p0.id}`, { wantBody: true });
        return r.body ? JSON.parse(r.body).views : -1;
      };
      const v0 = p0.views ?? -1;
      const posted = await get(`${A}/api/lemo/posts/view`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ legacyId: p0.legacyId }) });
      await new Promise((r) => setTimeout(r, 1200));
      const v1 = await readOne();
      ok(`本出口 IP 浏览量（${v0}→${v1}）`, posted.status >= 200 && posted.status < 300 && v1 === v0 + 1);
      // 请求体单独走标准输入，数据库记录的内容不会进入远端 shell 命令。
      const r2 = ssh(`curl --fail --silent --show-error --max-time 10 --resolve ${ctx.apiDomain}:443:127.0.0.1 https://${ctx.apiDomain}/api/lemo/posts/view -H 'Content-Type: application/json' --data-binary @-`, 15000, JSON.stringify({ legacyId: p0.legacyId }));
      const v2 = await readOne();
      ok(`第二源(127.0.0.1)浏览量（${v1}→${v2}）`, r2.code === 0 && v2 === v1 + 1);
    }
  } else {
    console.log("\n  · 跳过两条会写生产的 trustedProxy 两源对照（加 --with-write-gates 才跑）");
  }
  return bad === 0;
}

/* =================== 步骤 5：report =================== */
async function step5() {
  console.log("\n=== 5 report ===");
  console.log(`  HEAD=${ctx.head || "本次未读取"}；成功步骤：${ctx.verified.join("、") || "无记录"}`);
  console.log(`
  ⚠ 绿灯 ≠ 验过了。以下是脚本代不了的，逐项自己确认后再对外说"发完了"：
    1) 后端真相面：LEMO_PROBE_EMAIL=… LEMO_PROBE_PASSWORD=… npm run verify:m1
    2) 画面：自己截图看过（无头 Edge 出图 → Read 看），别只看状态码
    3) 真实注册闭环：Turnstile 的 hostname 白名单只有"从新域名发出的 token"才触发校验
    4) 验证邮件实发一封，点链接确认落在 https://<域名>/verify
    5) realtime 双浏览器：A 发评论 B 即刻见；/admin 封 A 即刻被踢
  回滚口径：git log --oneline -5 → checkout 上个提交 → 重跑本脚本（钩子/前端单文件可 revert，schema 走 down 迁移）。`);
  return bad === 0;
}

/* =================== 主流程 =================== */
const FNS = [step0, step1, step2, step3, step4, step5];
if (ONLY === null && has("fresh")) rmSync(STATE, { force: true });
const st0 = ONLY === null && !has("from") ? loadState() : null;
if (st0) {
  ctx.verified = st0.verified;
  if (st0.done === 5) ctx.head = st0.head;
}
if (st0?.done && Number(st0.done) > FROM && !has("fresh") && ONLY === null) {
  console.log(`· 检测到上次停在「${STEPS[Number(st0.done)] || st0.done}」，本次从 step ${st0.done} 继续（要重跑全程加 --fresh）`);
}
const start = ONLY ?? st0?.done ?? FROM;

let resume = true;
for (let i = start; i < FNS.length && resume; i++) {
  if (ONLY !== null && i !== ONLY) break;
  if (!await confirm(STEPS[i], i >= 3 ? "生产相关步骤" : "")) { console.log("· 已取消，未执行该步及之后"); resume = false; break; }
  resume = await FNS[i]();
  if (resume) {
    ctx.verified.push(STEPS[i]);
    if (ONLY === null) {
      if (i === FNS.length - 1) rmSync(STATE, { force: true });
      else saveState(i + 1);
    }
  }
  if (!resume) console.log(`\n✗ 停在「${STEPS[i]}」。修完重跑本脚本会从这一步继续（状态 ${STATE}）。`);
}
if (rl) rl.close();
process.exit(bad === 0 && resume ? 0 : 1);

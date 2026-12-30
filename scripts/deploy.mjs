/**
 * ============================================================
 * 乐模 LEMO —— 一键远程部署脚本（批次6④ · v2 脱管串行版 2026-10-21）
 * ============================================================
 * 前提（服务器上一次性准备，见 docs/DEPLOY.md §2）：
 *   - Linux 服务器已装 git + docker（含 compose 插件）+ 可免密 ssh（密钥认证）
 *   - 仓库已 clone 到 /opt/lemo（--init 模式代劳）
 *
 * 用法：
 *   node scripts/deploy.mjs --init --host root@1.2.3.4   # 首次：clone + 生成 .env 待填
 *   node scripts/deploy.mjs --host root@1.2.3.4          # 日常：本地构镜像外运 + 脱管 up + 轮询 + 三查
 *   node scripts/deploy.mjs --host root@1.2.3.4 --server-build   # 回退：服务器自构建（2C2G ~24min）
 *   （--host 也可用环境变量 DEPLOY_HOST；--dir 覆盖远程目录，默认 /opt/lemo；
 *     --timeout-min 覆盖轮询预算，默认 90 分钟）
 *
 * 设计约束（LESSONS §八.14/§八.23/§八.33/§八.39 教训直接内建）：
 *   - **镜像外运（2026-10-23 定稿）**：web 镜像默认本地构建后 `docker save | gzip | ssh | docker load`，
 *     服务器不再跑 next build（2C2G 上 ~24min，是发版全部成本）；前置硬校验 = 工作区干净 +
 *     HEAD == origin/main（镜像必须等于已推送的 commit）；NEXT_PUBLIC_* 从服务器 .env 现取
 *     （构建期内联进 bundle，值必须同源）；pocketbase 镜像仍在服务器构建（上下文小、秒级）；
 *     `--server-build` 一键回退旧路径
 *   - docker CLI 存在 ≠ daemon 在跑；compose build 连接失败也可能 exit 0
 *     → 部署后**必须 tail 日志找 Built/ERROR**，本脚本自动做并给出判读（§八.14）；
 *   - **nohup 脱管**：远端构建不依赖本地 ssh 会话存活——本地客户端被杀（会话压缩/
 *     网络断）构建照常推进；重跑本脚本检测到远端构建仍在跑会自动进入轮询（续接），
 *     不会重复点火（§八.23 + 2026-10-21 批次12/13 发版客户端被杀实证）；
 *   - **串行构建**：先 build pocketbase 再 build web——1.7GB 轻量机双镜像并行构建
 *     会整机内存饥饿假死（ping 活/ssh banner 超时/HTTP 000 三件套），甚至内核自重启；
 *     串行 + 层缓存实测 4.5 分钟平滑收工（§八.33/§八.39）；
 *   - **轮询抗饥饿**：只用短连接 ssh + 宽超时，连不上打印饥饿提示继续等，绝不中断；
 *     饥饿超 ~70 分钟建议查云控制台（VNC/监控），别盲目强制重启；
 *   - **三查硬闸门**：构建完成后自动比对「容器运行镜像 id == 最新 tag 镜像 id」并打印
 *     git HEAD——饥饿期内核重启后 restart:unless-stopped 会拉起**旧镜像**容器，
 *     双端口 200 也是旧版本在服务（「部署成功」假象），三查不过 = 部署失败（§八.39）；
 *   - compose up 需要映射端口空闲（与 next dev/本地 serve 互斥——生产机不跑 dev，
 *     冲突即说明有残留容器，脚本提示 docker compose down）。
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildServerPreflight, buildHealthCheck, DEPLOY_EXIT, parseServerPreflight, wrapRemote } from "./lib/deploy-checks.mjs";
import { existsSync } from "node:fs";
import { readBuildSettings, webBuildSettings } from "./lib/edition-build.mjs";

/* ---------- bash 解析（镜像外运管道宿主） ----------
   Windows 上 PATH 里的 bash 常是 WSL 启动器（System32\bash.exe）——无发行版时
   execvpe(/bin/bash) 直接炸（2026-10-24 实证：本机仅 docker-desktop 发行版）；
   管道所需 docker/gzip/ssh 由 Git Bash 环境提供，显式找 Git Bash 落地路径。 */
const GIT_BASH_CANDIDATES = [
  "C:\\Program Files\\Git\\bin\\bash.exe",
  "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
  "E:\\Git\\bin\\bash.exe", /* 本机实际安装位（2026-10-24 实证，不在 PATH） */
  "D:\\Git\\bin\\bash.exe",
  `${process.env.USERPROFILE || ""}\\scoop\\apps\\git\\current\\bin\\bash.exe`,
].filter(Boolean);
const BASH =
  process.platform === "win32"
    ? GIT_BASH_CANDIDATES.find((p) => existsSync(p)) || "bash" /* 回退 PATH（找不到再报，见传输段错误提示） */
    : "bash";

/* ---------- 参数解析 ---------- */
/** 仓库根：preflight 本地模式要用；同时避免"未定义 root"的 ReferenceError（#92 P1） */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const getArg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : "";
};
const HOST = getArg("host") || process.env.DEPLOY_HOST || "";
const DIR = getArg("dir") || "/opt/lemo";
const INIT = args.includes("--init");
const SERVER_BUILD = args.includes("--server-build");
const TIMEOUT_MIN = Number(getArg("timeout-min") || 90);
/** 只跑服务器端配置体检后退出（运维预检 / 控制流测试）；不构建、不外运、不部署 */
const PREFLIGHT_ONLY = args.includes("--preflight-only");
/* 冲突参数：只体检模式必须独立、绝不允许被 skip/init 组合成"继续部署" */
if (PREFLIGHT_ONLY && (args.includes("--skip-preflight") || args.includes("--init") || args.includes("--server-build"))) {
  console.error("✗ --preflight-only 只能单独使用（不能与 --skip-preflight/--init/--server-build 组合）");
  process.exit(DEPLOY_EXIT.ssh);
}
if (args.includes("--skip-preflight") && args.includes("--init")) {
  console.error("✗ --skip-preflight 不能与 --init 组合");
  process.exit(DEPLOY_EXIT.ssh);
}
const RUN_ID = String(Date.now());
const RLOG = "/tmp/lemo_deploy.log";
const RSH = "/tmp/lemo_deploy_run.sh";

if (!HOST) {
  console.error("用法：node scripts/deploy.mjs [--init] --host user@ip [--dir /opt/lemo] [--timeout-min 90]");
  console.error("（或设置环境变量 DEPLOY_HOST=user@ip）");
  process.exit(1);
}

/** 远程执行（stdio 直通，实时看输出）；返回退出码 */
function ssh(cmd, label) {
  console.log(`\n▶ [${label}] ssh ${HOST} ${JSON.stringify(cmd).slice(0, 120)}`);
  const r = spawnSync("ssh", ["-o", "BatchMode=yes", HOST, cmd], { stdio: "inherit", shell: false });
  if (r.error) {
    console.error(`✗ ssh 执行失败：${r.error.message}（Windows 自带 OpenSSH 客户端；确认密钥免密可登）`);
    process.exit(1);
  }
  return r.status ?? 1;
}

/** 一次性短连接远程执行（轮询专用：宽超时、失败不退出、返回 stdout|null） */
/* 同步睡：本脚本的 ssh 全程 spawnSync 串行，异步 sleep() 在这些位置用不上；
   Atomics.wait 是主线程唯一可靠的同步阻塞（2026-10-28 实测一次瞬时抖动白跑一整轮发版） */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 单发 ssh；tries>1 时按 2s/4s 退避重发。
 * ⚠️ 只给**点火前的只读探针**加 tries：这类探针返回 null 会被判成"远端空闲/读不到配置"，
 *    一次瞬时抖动就能造成整轮发版作废（读 NEXT_PUBLIC_* 那发）或**双构建并行**
 *    （续接探测那发：null → 误判空闲 → 重复点火，§八.39 饿死整机的成因）。
 *    点火那一发**不要**加 tries——重发才真会重复构建；它失败后重跑本脚本会由探测逻辑自愈。
 */
function sshOnce(cmd, ms = 40000, tries = 1) {
  for (let i = 1; i <= tries; i++) {
    const r = spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", HOST, cmd], {
      encoding: "utf8", timeout: ms, shell: false, stdio: ["ignore", "pipe", "pipe"],
    });
    if (r.status === 0 && typeof r.stdout === "string" && r.stdout.includes("__SSH_OK__")) return r.stdout;
    if (i < tries) {
      console.log(`· ssh 第 ${i}/${tries} 发未成功（瞬时抖动？），${2 * i}s 后重发…`);
      sleepSync(2000 * i);
    }
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const elapsedMin = (t0) => ((Date.now() - t0) / 60000).toFixed(1);

/* ---------- 首次初始化：clone + .env 模板 ---------- */
/* ---------- 服务器端体检（在**本地构建与镜像外运之前**）----------
   检查的是目标机真实生效的 .env；只回 PASS/FAIL，密钥值不出服务器。
   init 模式（还没有 .env/仓库）跳过；--skip-preflight 可显式跳过。 */
if (!INIT && !args.includes("--skip-preflight")) {
  const check = buildServerPreflight();
  /* 远程命令统一带 __SSH_OK__：没有它 = SSH/通道失败（exit 2），不是配置失败（91） */
  const cmd = wrapRemote(
    `cd ${DIR} 2>/dev/null || { echo "✗ 远端目录不存在: ${DIR}"; echo "DEPLOY_PREFLIGHT=fail"; exit ${DEPLOY_EXIT.config}; }; ` + check
  );
  const out = sshOnce(cmd, 120000, 1);
  if (out === null || !parseServerPreflight(out).sshOk) {
    console.error(`✗ 服务器端配置体检通道失败（ssh 或远端命令未完成）——无法确认生产配置，拒绝继续`);
    process.exit(DEPLOY_EXIT.ssh);
  }
  const verdict = parseServerPreflight(out);
  console.log(verdict.text.replace(/__SSH_OK__/g, "").trim());
  if (!verdict.ok) {
    console.error(
      `\n✗ 服务器端配置体检未通过（${verdict.failed}/${verdict.total} 项）——已在构建/外运前中止（exit ${DEPLOY_EXIT.config}）`
    );
    process.exit(DEPLOY_EXIT.config);
  }
  console.log("✓ 服务器端配置体检通过（构建前）");
  if (PREFLIGHT_ONLY) {
    console.log("PREFLIGHT_ONLY=ok —— 只体检模式：不构建、不外运、不部署");
    process.exit(DEPLOY_EXIT.ok);
  }
}

if (INIT) {
  const code = ssh(
    `set -e; ` +
      `command -v git >/dev/null && command -v docker >/dev/null || { echo '✗ 服务器缺 git 或 docker，先按 DEPLOY.md §2 安装'; exit 1; }; ` +
      `if [ -d ${DIR}/.git ]; then echo '· ${DIR} 已存在，跳过 clone'; cd ${DIR} && git pull; ` +
      `else git clone https://github.com/wbc-fy/LEMO.git ${DIR}; fi; ` +
      `cd ${DIR}; ` +
      `if [ ! -f .env ]; then cp .env.production.example .env; echo '✓ 已生成 .env（模板）'; else echo '· .env 已存在，保留不动'; fi`,
    "init",
  );
  if (code !== 0) process.exit(code);
  console.log(`
────────────────────────────────────────────
下一步（必须人工完成，脚本不碰密钥）：
  1. ssh ${HOST}
  2. vim ${DIR}/.env    # 填公网 IP、强超管密码、SMTP 授权码
  3. 云控制台防火墙放行 3000/8090（或你改的 WEB_PORT/PB_PORT）
  4. 回到本机重跑：node scripts/deploy.mjs --host ${HOST}
────────────────────────────────────────────`);
  process.exit(0);
}

/* ---------- 镜像外运（默认路径）：本地构建 web → gzip 过 ssh → 服务器 docker load ----------
 * 为什么：2C2G 上 `next build` 实测 ~24min，是发版的全部成本；本地分钟级编译，
 *   服务器只做 load + up -d + 三查（LESSONS §1.8/§1.9）。
 * NEXT_PUBLIC_* 是构建期内联进 bundle 的（Dockerfile 头注），必须与服务器 .env 同值，
 *   故只取白名单中的公开配置和双版开关，与服务器构建保持一致；
 *   TURNSTILE_SECRET 等服务端密钥不进镜像、不过本脚本（运行时由 compose environment 注入）。
 * 安全阀：工作区必须干净且 HEAD == origin/main，杜绝把未提交/未推送代码装进镜像。
 * 回退：--server-build 恢复旧路径（服务器自构建，24min 那种）。 */
let webShipped = false;
let expectedHead = "";
if (!INIT && !SERVER_BUILD) {
  const gitOut = (a) => spawnSync("git", a, { encoding: "utf8", shell: false }).stdout.trim();
  if (spawnSync("git", ["fetch", "origin", "--quiet"], { shell: false, stdio: "inherit" }).status !== 0) process.exit(2);
  const dirty = gitOut(["status", "--porcelain"]);
  const head = gitOut(["rev-parse", "HEAD"]);
  const originHead = gitOut(["rev-parse", "origin/main"]);
  if (dirty) {
    console.error("✗ 外运前置：工作区有未提交改动——镜像必须等于已推送的 commit。先 commit/push 自己的改动；脏树若属别会话在途文件，用干净 worktree 外运：git worktree add --detach E:/lemo-rel-wt HEAD 后 cd 进去重跑（LESSONS §八.51）。--server-build 在 2C2G 已废（§八.50③）");
    process.exit(2);
  }
  expectedHead = head;
  if (!/^[0-9a-f]{40,64}$/.test(head) || head !== originHead) {
    console.error(`✗ 外运前置：HEAD(${head.slice(0, 7)}) != origin/main(${originHead.slice(0, 7)})。先 push；脏树用干净 worktree 外运（LESSONS §八.51）。--server-build 在 2C2G 已废（§八.50③）`);
    process.exit(2);
  }
  const dv = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { encoding: "utf8", shell: false });
  if (!dv.stdout || !dv.stdout.trim()) {
    console.error("✗ 本地 Docker 守护进程未运行：启动 Docker Desktop 后重试，或 --server-build 走服务器构建");
    process.exit(2);
  }
  const envOut = sshOnce(`cd ${DIR} && ${readBuildSettings} && echo __SSH_OK__`, 30000, 3);
  if (!envOut) {
    console.error(`✗ 读取服务器 NEXT_PUBLIC_* 失败（ssh 连发 3 发均不可达）；--server-build 可绕过`);
    process.exit(2);
  }
  let pub;
  try {
    pub = webBuildSettings(envOut);
  } catch (error) {
    console.error("✗ 网页构建配置错误：" + error.message);
    process.exit(2);
  }
  if (!pub.NEXT_PUBLIC_POCKETBASE_URL) {
    console.error("✗ 服务器 .env 缺 NEXT_PUBLIC_POCKETBASE_URL——构建期内联值不能靠猜，中止");
    process.exit(2);
  }
  console.log(`· 外运构建参数键：${Object.keys(pub).join(", ")}（值不打印；NEXT_PUBLIC_* 本就内联进访客 JS）`);
  const tb = Date.now();
  const b = spawnSync(
    "docker",
    [
      "build",
      "--build-arg", `NEXT_PUBLIC_POCKETBASE_URL=${pub.NEXT_PUBLIC_POCKETBASE_URL}`,
      "--build-arg", `NEXT_PUBLIC_LEMO_EDITION=${pub.NEXT_PUBLIC_LEMO_EDITION}`,
      "--build-arg", `NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=${pub.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT || "0"}`,
      "--build-arg", `NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN=${pub.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN}`,
      "--build-arg", `NEXT_PUBLIC_LEMO_BACKEND=${pub.NEXT_PUBLIC_LEMO_BACKEND || "auto"}`,
      "--build-arg", `NEXT_PUBLIC_TURNSTILE_SITEKEY=${pub.NEXT_PUBLIC_TURNSTILE_SITEKEY || ""}`,
      "--build-arg", `NEXT_PUBLIC_LEMO_OPERATOR=${pub.NEXT_PUBLIC_LEMO_OPERATOR || ""}`,
      "--build-arg", `NEXT_PUBLIC_ASSETS_BASE=${pub.NEXT_PUBLIC_ASSETS_BASE || ""}`,
      "--build-arg", `NEXT_PUBLIC_ASSET_PREFIX=${pub.NEXT_PUBLIC_ASSET_PREFIX || ""}`,
      "--build-arg", `NEXT_PUBLIC_PHOTO_CDN=${pub.NEXT_PUBLIC_PHOTO_CDN || ""}`,
      "--build-arg", `NEXT_PUBLIC_PHOTO_UPLOAD=${pub.NEXT_PUBLIC_PHOTO_UPLOAD || "0"}`,
      /* R-01：生产镜像绝不内联 demo 口令（服务器 .env 即使残留该键也强制清空）。 */
      "--build-arg", "NEXT_PUBLIC_LEMO_DEMO_PASSWORD=",
      "-t", "lemo-web:latest",
      ".",
    ],
    { stdio: "inherit", shell: false },
  );
  if (b.status !== 0) {
    console.error("✗ 本地 docker build 失败（看上面 BuildKit 输出）");
    process.exit(3);
  }
  console.log(`✓ 本地构建完成（${((Date.now() - tb) / 60000).toFixed(1)}min），gzip -1 过 ssh 传输中…`);
  const ts = Date.now();
  const ship = spawnSync(
    BASH,
    ["-c", `docker save lemo-web:latest | gzip -1 | ssh -o BatchMode=yes ${HOST} "gunzip | docker load"`],
    { stdio: "inherit", shell: false },
  );
  if (ship.status !== 0) {
    console.error("✗ 镜像传输或服务器 load 失败");
    if (process.platform === "win32") {
      console.error(`· 传输管道宿主 bash = ${BASH}（PATH 里的 bash 若是 WSL 启动器且无发行版会 execvpe 报错；需装 Git for Windows 或把 Git\\bin 加入 PATH）`);
    }
    process.exit(4);
  }
  console.log(`✓ 镜像已 load 到服务器（${((Date.now() - ts) / 1000).toFixed(0)}s）`);
  webShipped = true;
}

/* ---------- 远端脱管构建脚本（POSIX sh；RUN_ID 注入供人工比对） ---------- */
const remoteScript = `#!/bin/sh
echo "RUN_ID=${RUN_ID} 开始 $(date -u +%H:%M:%SZ)"
cd ${DIR} || { echo "DEPLOY_EXIT=90"; exit 90; }
[ -f .env ] || { echo "✗ 缺 .env——先跑 --init 并按提示填写"; echo "DEPLOY_EXIT=91"; exit 91; }
echo "── 核对并快进目标版本 ──"
git fetch origin main || { echo "DEPLOY_EXIT=92"; exit 92; }
target=$(git rev-parse FETCH_HEAD) || { echo "DEPLOY_EXIT=92"; exit 92; }
[ -z "${expectedHead}" ] || [ "$target" = "${expectedHead}" ] || { echo "版本在构建期间变化，中止上线"; echo "DEPLOY_EXIT=92"; exit 92; }
git diff --quiet && git diff --cached --quiet && git merge-base --is-ancestor HEAD "$target" && git merge --ff-only "$target" || { echo "DEPLOY_EXIT=92"; exit 92; }
echo "── build pocketbase（串行防饥饿 §八.39）──"
docker compose build pocketbase || { echo "DEPLOY_EXIT=93"; exit 93; }
if [ "${webShipped ? 1 : 0}" = "1" ]; then
  echo "── web 镜像已外运（本地构建 + docker load），校验服务器已收到 ──"
  docker image inspect lemo-web >/dev/null 2>&1 || { echo "✗ 服务器无 lemo-web 镜像——外运未生效；--server-build 可回退服务器构建"; echo "DEPLOY_EXIT=96"; exit 96; }
  docker image inspect -f '{{.Id}} {{.Created}}' lemo-web
else
  echo "── build web ──"
  docker compose build web || { echo "DEPLOY_EXIT=94"; exit 94; }
fi
echo "── build worker（M1-d；**仅当 compose 实际启用了 worker 服务**）──"
# 判据用 docker compose config --services（profiles 解析后的真实服务清单），
# 不是直接 grep .env 里的 COMPOSE_PROFILES——后者要自己处理 proxy,worker/空格/引号，
# 而 compose 已经算过一遍了，复用它的答案 = 单一真相源。
# ⚠ 本文件是 JS 模板字符串里的 shell 脚本：**注释里绝不能出现反引号**，
#   反引号会当场截断模板串（node --check 立刻 SyntaxError，11-04 实证踩过）。
# 不开 profile 时**完全不碰 worker**：不构建、不 up、不进三查，行为与本批之前逐字节一致。
if docker compose config --services 2>/dev/null | grep -qx worker; then
  docker compose build worker || { echo "DEPLOY_EXIT=97"; exit 97; }
else
  echo "（COMPOSE_PROFILES 未含 worker，跳过构建与检查）"
fi
services=$(docker compose config --services) || { echo "DEPLOY_EXIT=95"; exit 95; }
proxy=0
if echo "$services" | grep -qx caddy; then
  proxy=1
  docker compose run --rm --no-deps -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 ||
    { echo "Caddy 配置校验失败 DEPLOY_EXIT=98"; exit 98; }
fi
echo "── up -d（不带 build，镜像已就绪）──"
docker compose up -d || { echo "DEPLOY_EXIT=95"; exit 95; }
if [ "$proxy" = 1 ]; then
  # 目录挂载的内容变化不会触发 compose 重建。重启才能确保同路径日志 writer 更换轮转参数。
  if ! docker compose exec -T caddy sha256sum -c /tmp/lemo-caddy.sha256 >/dev/null 2>&1; then
    docker compose restart caddy || { echo "DEPLOY_EXIT=98"; exit 98; }
  fi
fi
sleep 20
echo "── compose ps ──"
docker compose ps
if [ "$proxy" = 1 ]; then
  docker compose exec -T caddy sh /etc/caddy/check.sh || { echo "DEPLOY_EXIT=98"; exit 98; }
fi
# 不把原始请求日志带回发版终端。
echo "── 三查（§八.39 旧镜像假象闸门；✗ 自愈=force-recreate 复核——§八.42 两次实证 up -d 判 Running 不 recreate，BuildKit provenance 附件令全 CACHED 构建每次也换镜像 id）──"
GATE_FAIL=0
SVCS="pocketbase web"
if docker compose config --services 2>/dev/null | grep -qx worker; then SVCS="$SVCS worker"; fi
for svc in $SVCS; do
  cid=$(docker compose ps -q $svc)
  if [ -z "$cid" ]; then echo "✗ 三查 $svc: 容器未运行"; GATE_FAIL=1; continue; fi
  run_id=$(docker inspect -f '{{.Image}}' $cid)
  img=$(docker inspect -f '{{.Config.Image}}' $cid)
  tag_id=$(docker image inspect -f '{{.Id}}' "$img" 2>/dev/null)
  created=$(docker image inspect -f '{{.Created}}' "$img" 2>/dev/null)
  if [ "$run_id" = "$tag_id" ]; then
    echo "✓ 三查 $svc: 容器镜像==最新 $img（构建于 $created）"
  else
    echo "✗ 三查 $svc: 容器在跑旧镜像 run=$run_id latest=$tag_id —— 旧镜像假象；自动 force-recreate 收口…"
    docker compose up -d --force-recreate $svc >/dev/null 2>&1
    sleep 20
    cid2=$(docker compose ps -q $svc)
    img2=$(docker inspect -f '{{.Config.Image}}' $cid2 2>/dev/null)
    run_id2=$(docker inspect -f '{{.Image}}' $cid2 2>/dev/null)
    tag_id2=$(docker image inspect -f '{{.Id}}' "$img2" 2>/dev/null)
    if [ -n "$run_id2" ] && [ "$run_id2" = "$tag_id2" ]; then
      echo "✓ 三查 $svc（force-recreate 后复核）: 容器镜像==最新 $img2"
    else
      echo "✗ 三查 $svc: force-recreate 后仍不一致 run=$run_id2 latest=$tag_id2 —— 部署失败，人工介入"
      GATE_FAIL=1
    fi
  fi
done
${buildHealthCheck()}
echo "── git HEAD ──"
git log --oneline -1
if [ "$GATE_FAIL" = "1" ]; then echo "DEPLOY_EXIT=93（三查未收口）"; exit 93; fi
echo "DEPLOY_EXIT=0"
`;

/* ---------- 点火 or 续接 ---------- */
const b64 = Buffer.from(remoteScript, "utf8").toString("base64");
// pgrep 用 [l] 括号技巧防匹配到自身命令行
const probe = sshOnce(`pgrep -f "[l]emo_deploy_run.sh" >/dev/null && echo __RUNNING__ || echo __IDLE__; echo __SSH_OK__`, 30000, 3);
if (probe === null) {
  // 三发都连不上 = 不知道远端在不在跑。此时**绝不能**当作"空闲"点火：
  // 远端若正在构建，重复点火就是 §八.39 的双镜像并行 → 2C2G 整机饿死甚至内核自重启。
  console.error(`✗ 探测远端构建状态连发 3 发均不可达——无法判断是否已有构建在跑，拒绝点火。`);
  console.error(`  等网络恢复后重跑本脚本即可（远端若在跑会自动续接轮询，不会重复构建）。`);
  process.exit(2);
}
let attached = false;
if (probe.includes("__RUNNING__")) {
  attached = true;
  console.log(`· 检测到远端脱管构建仍在进行（${RSH}），跳过点火直接进入轮询（续接模式）`);
} else {
  // 同步截断旧日志 → nohup 脱管点火（</dev/null 关键：不截断 stdin 会拖住 ssh 会话不返回）
  const kick = sshOnce(
    `: > ${RLOG}; echo ${b64} | base64 -d > ${RSH}; nohup sh ${RSH} >> ${RLOG} 2>&1 < /dev/null & echo KICKED=$!; echo __SSH_OK__`,
    30000,
  );
  if (!kick || !kick.includes("KICKED=")) {
    console.error(`✗ 点火失败——ssh 不可达（若 ping 通而 ssh banner 超时 = §八.33 整机饥饿中，等恢复后重跑本脚本即可续接）`);
    process.exit(1);
  }
  console.log(`✓ 已脱管点火（RUN_ID=${RUN_ID}），远端日志 ${RLOG}——本地被杀不影响构建，重跑本脚本自动续接`);
}

/* ---------- 轮询（短连接 + 饥饿容忍） ---------- */
const t0 = Date.now();
let consecutiveFails = 0;
let finalCode = null;
for (;;) {
  await sleep(30000);
  const out = sshOnce(`tail -c 1500 ${RLOG} 2>/dev/null; echo; echo __SSH_OK__`);
  if (out === null) {
    consecutiveFails++;
    console.log(`[${elapsedMin(t0)}min] ssh 不可达 ×${consecutiveFails}——若 ping 通 = 构建饥饿窗口（§八.33：先等别重启）${consecutiveFails >= 6 ? "；已超 ~3 分钟连不上，若持续 70 分钟+ 建议查云控制台（VNC/监控）" : ""}`);
    if ((Date.now() - t0) / 60000 > TIMEOUT_MIN) { console.error(`✗ 超轮询预算 ${TIMEOUT_MIN} 分钟，退出（远端构建不受影响，恢复后重跑续接）`); process.exit(2); }
    continue;
  }
  consecutiveFails = 0;
  const m = out.match(/DEPLOY_EXIT=(\d+)/);
  const lastLine = out.split("\n").filter((l) => l.trim() && !l.includes("__SSH_OK__")).slice(-1)[0] || "";
  if (m) { finalCode = Number(m[1]); break; }
  console.log(`[${elapsedMin(t0)}min] 构建中… ${lastLine.slice(0, 100)}`);
  if ((Date.now() - t0) / 60000 > TIMEOUT_MIN) { console.error(`✗ 超轮询预算 ${TIMEOUT_MIN} 分钟，退出（远端构建不受影响，恢复后重跑续接）`); process.exit(2); }
}

/* ---------- 拉全量日志 + 判读 ---------- */
console.log(`\n▶ 构建结束（DEPLOY_EXIT=${finalCode}，耗时 ${elapsedMin(t0)} 分钟），拉取全量日志：\n`);
ssh(`cat ${RLOG}`, "full-log");

if (finalCode !== 0) {
  console.error(`\n✗ 远端部署失败（DEPLOY_EXIT=${finalCode}）——按上面日志定位；回滚：cd ${DIR} && git log --oneline -5 && git checkout <上个提交> && 重跑本脚本`);
  process.exit(finalCode);
}

console.log(`
✓ 部署命令执行完毕。人工判读上面日志（LESSONS §八.14：exit 0 ≠ 成功）：
  - **三查两行必须全 ✓**（✗ = 容器在跑旧镜像的「部署成功」假象，§八.39）；
  - git HEAD 应为本批 commit。受控环境核对后端引导完成、迁移结果、Web 就绪和异常告警，禁止粘贴原始日志。
  - 浏览器验证：前端 https://<你的域名> · 后台 https://api.<你的域名>/_/
    （8090/3000 已只绑 127.0.0.1，公网打不通属预期，见 DEPLOY §9.3；服务器上自检走 127.0.0.1）
  异常回滚：cd ${DIR} && git log --oneline -5 && git checkout <上个提交> && 重跑本脚本`);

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
 *   node scripts/deploy.mjs --host root@1.2.3.4          # 日常：脱管构建 + 轮询 + 三查
 *   （--host 也可用环境变量 DEPLOY_HOST；--dir 覆盖远程目录，默认 /opt/lemo；
 *     --timeout-min 覆盖轮询预算，默认 90 分钟）
 *
 * 设计约束（LESSONS §八.14/§八.23/§八.33/§八.39 教训直接内建）：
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

/* ---------- 参数解析 ---------- */
const args = process.argv.slice(2);
const getArg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : "";
};
const HOST = getArg("host") || process.env.DEPLOY_HOST || "";
const DIR = getArg("dir") || "/opt/lemo";
const INIT = args.includes("--init");
const TIMEOUT_MIN = Number(getArg("timeout-min") || 90);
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
function sshOnce(cmd, ms = 40000) {
  const r = spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", HOST, cmd], {
    encoding: "utf8", timeout: ms, shell: false, stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.status === 0 && typeof r.stdout === "string" && r.stdout.includes("__SSH_OK__")) return r.stdout;
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const elapsedMin = (t0) => ((Date.now() - t0) / 60000).toFixed(1);

/* ---------- 首次初始化：clone + .env 模板 ---------- */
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

/* ---------- 远端脱管构建脚本（POSIX sh；RUN_ID 注入供人工比对） ---------- */
const remoteScript = `#!/bin/sh
echo "RUN_ID=${RUN_ID} 开始 $(date -u +%H:%M:%SZ)"
cd ${DIR} || { echo "DEPLOY_EXIT=90"; exit 90; }
[ -f .env ] || { echo "✗ 缺 .env——先跑 --init 并按提示填写"; echo "DEPLOY_EXIT=91"; exit 91; }
echo "── git pull ──"
git pull || { echo "DEPLOY_EXIT=92"; exit 92; }
echo "── build pocketbase（串行防饥饿 §八.39）──"
docker compose build pocketbase || { echo "DEPLOY_EXIT=93"; exit 93; }
echo "── build web ──"
docker compose build web || { echo "DEPLOY_EXIT=94"; exit 94; }
echo "── up -d（不带 build，镜像已就绪）──"
docker compose up -d || { echo "DEPLOY_EXIT=95"; exit 95; }
sleep 20
echo "── compose ps ──"
docker compose ps
echo "── pocketbase 日志（找 Server started / [migrate / ✓ 14 个业务集合齐备 / ERR）──"
docker compose logs --tail 40 pocketbase
echo "── web 日志（找 Ready / Error）──"
docker compose logs --tail 20 web
echo "── 三查（§八.39 旧镜像假象闸门；✗ 自愈=force-recreate 复核——§八.42 两次实证 up -d 判 Running 不 recreate，BuildKit provenance 附件令全 CACHED 构建每次也换镜像 id）──"
GATE_FAIL=0
for svc in pocketbase web; do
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
      echo "✓ 三查 $svc（force-recreate 后复核）: 容器镜像==最新 $img2；新容器日志（重新判读 Server started/Ready/ERR）："
      docker compose logs --tail 12 $svc
    else
      echo "✗ 三查 $svc: force-recreate 后仍不一致 run=$run_id2 latest=$tag_id2 —— 部署失败，人工介入"
      GATE_FAIL=1
    fi
  fi
done
echo "── git HEAD ──"
git log --oneline -1
if [ "$GATE_FAIL" = "1" ]; then echo "DEPLOY_EXIT=93（三查未收口）"; exit 93; fi
echo "DEPLOY_EXIT=0"
`;

/* ---------- 点火 or 续接 ---------- */
const b64 = Buffer.from(remoteScript, "utf8").toString("base64");
// pgrep 用 [l] 括号技巧防匹配到自身命令行
const probe = sshOnce(`pgrep -f "[l]emo_deploy_run.sh" >/dev/null && echo __RUNNING__ || echo __IDLE__; echo __SSH_OK__`, 30000);
let attached = false;
if (probe && probe.includes("__RUNNING__")) {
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
  - pocketbase 段应有「Server started at」且无 ERR/panic；本批新迁移应有「[migrate …] 就绪」直出；
    setup.mjs 段应有「✓ 14 个业务集合齐备」「✓ 设置注入」；
  - web 段应有「Ready in」；git HEAD 应为本批 commit；
  - 浏览器验证：前端 http://<公网IP>:3000 · 后台 http://<公网IP>:8090/_/
  异常回滚：cd ${DIR} && git log --oneline -5 && git checkout <上个提交> && 重跑本脚本`);

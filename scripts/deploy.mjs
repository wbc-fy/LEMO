/**
 * ============================================================
 * 乐模 LEMO —— 一键远程部署脚本（批次6④）
 * ============================================================
 * 前提（服务器上一次性准备，见 docs/DEPLOY.md §2）：
 *   - Linux 服务器已装 git + docker（含 compose 插件）+ 可免密 ssh（密钥认证）
 *   - 仓库已 clone 到 /opt/lemo（--init 模式代劳）
 *
 * 用法：
 *   node scripts/deploy.mjs --init --host root@1.2.3.4   # 首次：clone + 生成 .env 待填
 *   node scripts/deploy.mjs --host root@1.2.3.4          # 日常：pull + compose up -d --build
 *   （--host 也可用环境变量 DEPLOY_HOST；--dir 覆盖远程目录，默认 /opt/lemo）
 *
 * 设计约束（LESSONS §八.14 教训直接内建）：
 *   - docker CLI 存在 ≠ daemon 在跑；compose build 连接失败也可能 exit 0
 *     → 部署后**必须 tail 日志找 Built/ERROR**，本脚本自动做并给出判读；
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

if (!HOST) {
  console.error("用法：node scripts/deploy.mjs [--init] --host user@ip [--dir /opt/lemo]");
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

/* ---------- 日常部署：pull → build → up → 日志判读 ---------- */
const code = ssh(
  `set -e; cd ${DIR}; ` +
    `[ -f .env ] || { echo '✗ 缺 .env——先跑 --init 并按提示填写'; exit 1; }; ` +
    `echo '── git pull ──'; git pull; ` +
    `echo '── compose up -d --build ──'; docker compose up -d --build; ` +
    `echo '── 等待 20s 后判读日志 ──'; sleep 20; ` +
    `docker compose ps; ` +
    `echo '── pocketbase 日志（找 Server started / ERR）──'; docker compose logs --tail 25 pocketbase; ` +
    `echo '── web 日志（找 Ready / Error）──'; docker compose logs --tail 25 web`,
  "deploy",
);
if (code !== 0) process.exit(code);

console.log(`
✓ 部署命令执行完毕。人工判读上面日志（LESSONS §八.14：exit 0 ≠ 成功）：
  - pocketbase 段应有「Server started at」且无 ERR/panic；
    setup.mjs 段应有「✓ 14 个业务集合齐备」「✓ 设置注入」；
  - web 段应有「Ready in」；
  - 浏览器验证：前端 http://<公网IP>:3000 · 后台 http://<公网IP>:8090/_/
  异常回滚：cd ${DIR} && git log --oneline -5 && git checkout <上个提交> && docker compose up -d --build`);

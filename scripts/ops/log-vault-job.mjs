// 无默认生产路径。只有 publish 子命令显式确认后才可调用 rclone。
import { createPrivateKey, createPublicKey } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, lstat, open, readdir, statfs, realpath } from "node:fs/promises";
import { isAbsolute, join, dirname, sep, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { audit, regular, requireOk, restore, seal, validId, verifyBatch } from "./log-vault.mjs";

async function privatePath(path, directory = false) {
  const st = directory ? await lstat(path) : await regular(path);
  requireOk((!directory || st.isDirectory()) && (st.mode & 0o077) === 0, "需私有目录或文件");
}

async function pem(file, secret = false) {
  if (secret) await privatePath(file);
  const bytes = await readFile(file);
  try {
    if (secret) return createPrivateKey(bytes);
    requireOk(bytes.toString().startsWith("-----BEGIN PUBLIC KEY-----"), "需要公开 PEM");
    return createPublicKey(bytes);
  } finally { bytes.fill(0); }
}

export function transportArgs(config, remote, dir, id, check) {
  requireOk(isAbsolute(config) && isAbsolute(dir) && validId(id) &&
    /^lemo-vault:[a-z0-9][a-z0-9.-]{1,62}\/[a-zA-Z0-9_-]+$/.test(remote), "需要独立的归档远端");
  return [
    ...(check ? ["check", "--download"] : ["copy", "--immutable", "--ignore-existing"]),
    "--config", config, "--retries", "1", "--low-level-retries", "1", "--transfers", "1", "--checkers", "1",
    "--files-from-raw", "-", dir, remote + "/" + id,
  ];
}

export async function deliver({ config, remote, dir, id, count }, invoke = spawnSync) {
  const input = ["manifest.json", ...Array.from({ length: count }, (_, i) => i + ".bin")].join("\n") + "\n";
  for (const check of [false, true]) {
    const result = invoke("rclone", transportArgs(config, remote, dir, id, check), {
      shell: false, windowsHide: true, input, stdio: ["pipe", "ignore", "ignore"],
      timeout: 3600000, killSignal: "SIGKILL", env: { PATH: "/usr/local/bin:/usr/bin:/bin" },
    });
    requireOk(!result.error && result.status === 0, check ? "远端回读失败" : "传输失败");
  }
}

async function exists(file) {
  try { await lstat(file); return true; }
  catch (e) { if (e.code === "ENOENT") return false; throw e; }
}

async function readHead(file) {
  await regular(file);
  const id = (await readFile(file, "utf8")).trim();
  requireOk(validId(id) || id === "GENESIS", "无效锚点");
  return id;
}

async function updateHead(state, id) {
  const file = join(state, "HEAD.new");
  const fd = await open(file, "wx", 0o600);
  try { await fd.writeFile(id + "\n"); await fd.sync(); }
  finally { await fd.close(); }
  await rename(file, join(state, "HEAD"));
  if (process.platform !== "win32") {
    const directory = await open(state, "r");
    try { await directory.sync(); } finally { await directory.close(); }
  }
}

// 首次采样前保留两份日志库、全量访问日志和临时文件余量，避免挤占在线日志。
export async function preflight({ auxiliary, caddy, state, base }) {
  const paths = await Promise.all([dirname(auxiliary), caddy, state, base].map(p => realpath(p)));
  requireOk(paths.every((p, i) => !paths.some((q, j) => i !== j && (p + sep).startsWith(q + sep))),
    "源目录、配置目录、工作目录必须互相隔离");
  let bytes = 2 * (await regular(auxiliary)).size + 256 * 1024 ** 2;
  if (await exists(auxiliary + "-wal")) bytes += 2 * (await regular(auxiliary + "-wal")).size;
  for (const name of await readdir(caddy)) {
    if (name.startsWith("access-")) bytes += (await regular(join(caddy, name))).size;
  }
  const { blocks, bfree, bavail, bsize } = await statfs(state);
  const left = bavail * bsize - bytes;
  const used = (blocks - bfree) * bsize + bytes;
  requireOk(left >= 2 * 1024 ** 3 && Math.ceil(100 * used / (used + left)) < 85, "归档暂存空间不足");
}

// 失败保留同一批次，重试时不重复采样。只有远端逐字节回读通过才提交本机锚点。
export async function runBackup(options, send) {
  const { state, verifier } = options;
  const lock = join(state, "running");
  const pending = join(state, "pending");
  await mkdir(lock, { mode: 0o700 });
  try {
    const previous = await readHead(join(state, "HEAD"));
    if (!(await exists(pending))) {
      const work = await mkdtemp(join(state, ".seal-"));
      try {
        const id = await seal({ ...options, previous, work });
        await rename(join(work, "encrypted"), join(work, id));
        await mkdir(pending, { mode: 0o700 });
        await rename(join(work, id), join(pending, id));
      } finally { await rm(work, { recursive: true, force: true }); }
    }
    requireOk((await lstat(pending)).isDirectory(), "待传目录异常");
    const names = await readdir(pending);
    requireOk(names.length === 1 && validId(names[0]), "需核对待传目录");
    const id = names[0];
    const dir = join(pending, id);
    const data = await verifyBatch(dir, id, verifier);
    if (id !== previous) {
      requireOk(data.previous === previous, "待传批次与本机锚点不符");
      await send({ dir, id, count: data.files.length });
      await updateHead(state, id);
    }
    await rm(pending, { recursive: true, force: true });
    return id;
  } finally { await rm(lock, { recursive: true, force: true }); }
}

async function main([action, ...args]) {
  process.umask(0o077);
  if (action === "publish" && args.length === 2 && args[1] === "--confirm-locked-offsite") {
    const base = args[0];
    requireOk(process.platform === "linux" && isAbsolute(base), "仅支持 Linux 受控目录");
    await privatePath(base, true);
    const { auxiliary, caddy, state, remote } = JSON.parse(await readFile(join(base, "paths.json")));
    requireOk([auxiliary, caddy, state].every(p => isAbsolute(p)), "需要绝对路径");
    await privatePath(state, true);
    const config = join(base, "rclone.conf");
    requireOk(!(await exists(join(base, "recovery.pem"))), "恢复私钥不得放在备份端");
    await privatePath(config);
    if (!(await exists(join(state, "pending")))) await preflight({ auxiliary, caddy, state, base });
    const signer = await pem(join(base, "sign.pem"), true);
    const verifier = await pem(join(base, "verify.pem"));
    const recipient = await pem(join(base, "recipient.pem"));
    requireOk(createPublicKey(signer).equals(verifier), "签名配置不匹配");
    const head = await runBackup({ state, auxiliary, caddy, signer, verifier, recipient },
      batch => deliver({ ...batch, config, remote }));
    console.log(JSON.stringify({ verified: true, head }));
    return;
  }
  if (action === "audit" && [3, 4].includes(args.length)) {
    const [root, head, publicPath, stop] = args;
    console.log(JSON.stringify({ verified: await audit(root, head, await pem(publicPath), stop) }));
    return;
  }
  if (action === "restore" && args.length === 5) {
    const [root, id, publicPath, secretPath, parent] = args;
    await privatePath(parent, true);
    const dest = await restore({ root, id, parent, verifier: await pem(publicPath), recovery: await pem(secretPath, true) });
    console.log(JSON.stringify({ restored: true, folder: basename(dirname(dest)) }));
    return;
  }
  throw new Error("缺少参数");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch(() => {
    console.error("日志归档未确认成功。请在受控环境核对参数、锁、磁盘和可信锚点。");
    process.exitCode = 1;
  });
}

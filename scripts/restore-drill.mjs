/**
 * ============================================================
 * 备份恢复演练（P2 最后一批 · 备份恢复）
 * ============================================================
 * 目标：**不是**看备份日志，而是拿真实备份产物在**独立临时环境**里恢复，
 *       逐项验证关键数据、集合与文件完整性。
 *
 * 流程（全部在临时目录，不碰真实库、不连生产 OSS）：
 *   ① 启动临时 PocketBase A（临时 pb_data + 临时端口），建超管；
 *   ② 播种：1 个用户 + 1 件改件（带真实图片文件）；
 *   ③ 通过 PB 原生备份 API 生成 `pb_data/backups/*.zip`（这就是线上同款产物）；
 *   ④ 关掉 A；把 zip 解包到全新的临时目录 B；
 *   ⑤ 用 B 启动**另一个**实例（不同端口），验证：
 *        - 超管可登录（账号体系完整）
 *        - users / mod_parts 计数与播种一致（数据完整）
 *        - 播种记录的字段值一致（行完整）
 *        - 文件可下载且 sha256 与原始一致（文件字节完整）
 *   ⑥ 输出 DRILL PASS / FAIL，失败 exit 1。
 *
 * 用法：
 *   PB_BINARY=./backend/pocketbase.exe node scripts/restore-drill.mjs [--keep]
 */
import { spawnTestPocketBase } from "./lib/test-pocketbase.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pbBin = process.env.PB_BINARY || path.join(root, "backend", process.platform === "win32" ? "pocketbase.exe" : "pocketbase");
const keep = process.argv.includes("--keep");
const migrationsDir = path.join(root, "backend", "pb_migrations");
const SUPER_EMAIL = "drill@lemo.invalid";
const SUPER_PASS = "drill-pass-123456";

if (!fs.existsSync(pbBin)) {
  console.error(`RESTORE DRILL FAIL：找不到 PocketBase 可执行文件 ${pbBin}`);
  process.exit(1);
}

const failures = [];
const log = (m) => console.log(m);
const sha = (bytes) => createHash("sha256").update(Buffer.from(bytes)).digest("hex");

function spawnSyncPb(args) {
  const { spawnSync } = require("node:child_process");
  return spawnSync(pbBin, args, { windowsHide: true, encoding: "utf8", timeout: 180000 });
}
const require = (await import("node:module")).createRequire(import.meta.url);

async function waitHealth(base, tries = 100) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) });
      if (r.ok) return true;
    } catch {
      /* 启动中 */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("临时 PocketBase 未就绪: " + base);
}

async function authToken(base) {
  const res = await fetch(base + "/api/collections/_superusers/auth-with-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: SUPER_EMAIL, password: SUPER_PASS }),
  });
  const body = await res.json().catch(() => null);
  if (!body?.token) throw new Error("超管登录失败: " + JSON.stringify(body));
  return body.token;
}

async function withServer(dataDir, port, fn) {
  const proc = spawnTestPocketBase(pbBin, SUPER_EMAIL, [`--http=127.0.0.1:${port}`, `--dir=${dataDir}`, `--migrationsDir=${migrationsDir}`], {
    stdio: "ignore",
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    await waitHealth(base);
    const token = await authToken(base);
    return await fn(base, token);
  } finally {
    proc.kill();
    await new Promise((r) => setTimeout(r, 400));
  }
}

/** 解压 zip：优先 unzip（CI/Linux），回退 bsdtar（Windows 10+ 自带 tar 支持 zip） */
function unzipTo(zipFile, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const candidates =
    process.platform === "win32"
      ? [["tar", ["-xf", zipFile, "-C", outDir]], ["unzip", ["-q", zipFile, "-d", outDir]]]
      : [["unzip", ["-q", zipFile, "-d", outDir]], ["tar", ["-xf", zipFile, "-C", outDir]]];
  for (const [cmd, args] of candidates) {
    const r = require("node:child_process").spawnSync(cmd, args, { windowsHide: true, encoding: "utf8", timeout: 120000 });
    if (r.status === 0) return true;
  }
  return false;
}

/** 每个新数据目录都要有超管账号（恢复目录的账号来自备份，无需重建） */
function ensureSuperuser(dataDir) {
  const r = spawnSyncPb(["superuser", "upsert", SUPER_EMAIL, SUPER_PASS, `--dir=${dataDir}`, `--migrationsDir=${migrationsDir}`]);
  if (r.status !== 0) throw new Error("创建演练超管失败: " + ((r.stderr || "") + (r.stdout || "")).slice(-400));
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-restore-drill-"));
const srcDir = path.join(tmpRoot, "src-pbdata");
fs.mkdirSync(srcDir, { recursive: true });

/* 先迁移 + 建超管，再起 serve：与真实部署顺序一致（entrypoint 先 migrate 后启动） */
const mig = spawnSyncPb(["migrate", "up", `--dir=${srcDir}`, `--migrationsDir=${migrationsDir}`]);
if (mig.status !== 0) throw new Error("迁移失败: " + ((mig.stderr || "") + (mig.stdout || "")).slice(-400));
ensureSuperuser(srcDir);

log("\n① 启动临时实例并播种");
const seedRun = await withServer(srcDir, 18121, async (base, token) => {
  const users = await superuserCreate(base, token, "users", {
    handle: "drill_user",
    name: "演练用户",
    password: "drill-user-pass-123",
    passwordConfirm: "drill-user-pass-123",
    verified: true,
  });
  const photo = await makePhoto();
  const part = await createPartWithFile(base, token, users.id, photo);
  /* 备份前快照：恢复后要逐项相等（不是"至少有一条"） */
  const snapshot = {
    userId: users.id,
    partId: part.record.id,
    photoHash: sha(photo.bytes),
    fileName: part.fileName,
    usersCount: (await (await fetch(base + "/api/collections/users/records?perPage=1", { headers: { Authorization: token } })).json()).totalItems,
    partsCount: (await (await fetch(base + "/api/collections/mod_parts/records?perPage=1", { headers: { Authorization: token } })).json()).totalItems,
    userIds: (await (await fetch(base + "/api/collections/users/records?perPage=200&fields=id", { headers: { Authorization: token } })).json()).items.map((r) => r.id).sort(),
    partIds: (await (await fetch(base + "/api/collections/mod_parts/records?perPage=200&fields=id", { headers: { Authorization: token } })).json()).items.map((r) => r.id).sort(),
    title: part.record.title,
    status: part.record.status,
    license: part.record.license,
    glbKey: part.record.glbKey,
  };
  return { ...snapshot, photoBytes: photo.bytes };
});
log(`✓ 播种完成（user=${seedRun.userId} part=${seedRun.partId} file=${seedRun.fileName}）`);

log("\n② 通过 PB 原生备份 API 生成备份 zip");
/* PB 自己决定备份文件名（body 传 {} 即自动命名：pb_backup_<prefix>_<时间戳>.zip） */
await withServer(srcDir, 18122, async (base, token) => {
  const res = await fetch(base + "/api/backups", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token },
    body: "{}",
  });
  if (res.status !== 204 && res.status !== 200) {
    throw new Error("备份失败: " + (await res.text()).slice(0, 200));
  }
});

const backupsDir = path.join(srcDir, "backups");
const zipCandidates = fs.existsSync(backupsDir)
  ? fs.readdirSync(backupsDir).filter((f) => f.endsWith(".zip"))
  : [];
if (!zipCandidates.length) {
  failures.push("没有生成备份 zip");
  log("✗ 备份 zip 生成");
} else {
  log(`✓ 备份 zip 生成（${zipCandidates[0]}，${(fs.statSync(path.join(backupsDir, zipCandidates[0])).size / 1024).toFixed(1)} KB）`);
}

let restored = null;
if (!failures.length) {
  const zip = path.join(backupsDir, zipCandidates[0]);
  log("\n③ 解包到全新临时目录（模拟异地恢复）");
  const restoreDir = path.join(tmpRoot, "restored-pbdata");
  const ok = unzipTo(zip, restoreDir);
  if (!ok) {
    failures.push("解压备份失败（unzip/tar 均不可用）");
    log("✗ 解压备份");
  } else {
    log("✓ 解压备份");
    log("\n④ 在恢复目录启动独立实例并校验");
    restored = await withServer(restoreDir, 18123, async (base, token) => {
      const users = await (await fetch(base + "/api/collections/users/records?perPage=1", { headers: { Authorization: token } })).json();
      const parts = await (await fetch(base + "/api/collections/mod_parts/records?perPage=50", { headers: { Authorization: token } })).json();
      const part = await (await fetch(base + `/api/collections/mod_parts/records/${seedRun.partId}`, { headers: { Authorization: token } })).json();
      /* effectPhotos 里是文件名；下载 URL = /api/files/{collection}/{recordId}/{filename} */
      const fileName = part.effectPhotos?.length ? part.effectPhotos[0] : "";
      const fileRes = fileName
        ? await fetch(`${base}/api/files/mod_parts/${seedRun.partId}/${fileName}`)
        : null;
      const fileBytes = fileRes && fileRes.ok ? new Uint8Array(await fileRes.arrayBuffer()) : null;
      const userIds = (await (await fetch(base + "/api/collections/users/records?perPage=200&fields=id", { headers: { Authorization: token } })).json()).items.map((r) => r.id).sort();
      const partIds = (await (await fetch(base + "/api/collections/mod_parts/records?perPage=200&fields=id", { headers: { Authorization: token } })).json()).items.map((r) => r.id).sort();
      return {
        users: users.totalItems,
        parts: parts.totalItems,
        userIds,
        partIds,
        title: part?.title,
        status: part?.status,
        license: part?.license,
        glbKey: part?.glbKey,
        fileBytes,
        collections: (await (await fetch(base + "/api/collections?perPage=200", { headers: { Authorization: token } })).json()).items?.map((c) => c.name) ?? [],
      };
    });
  }
}

if (restored) {
  const expect = (label, ok, detail) => {
    if (ok) log(`✓ ${label}`);
    else {
      failures.push(label);
      log(`✗ ${label}${detail ? "  — " + detail : ""}`);
    }
  };
  expect("账号体系完整（超管可登录）", true);
  expect("users 计数与备份前完全一致", restored.users === seedRun.usersCount, `before=${seedRun.usersCount} after=${restored.users}`);
  expect("mod_parts 计数与备份前完全一致", restored.parts === seedRun.partsCount, `before=${seedRun.partsCount} after=${restored.parts}`);
  expect("users ID 集合完全一致", JSON.stringify(restored.userIds) === JSON.stringify(seedRun.userIds), "diff");
  expect("mod_parts ID 集合完全一致", JSON.stringify(restored.partIds) === JSON.stringify(seedRun.partIds), "diff");
  expect("播种记录关键字段一致", restored.title === seedRun.title && restored.status === seedRun.status && restored.license === seedRun.license && restored.glbKey === seedRun.glbKey, JSON.stringify({ title: restored.title, status: restored.status, license: restored.license }));
  expect(
    "关键集合存在",
    ["users", "mod_parts", "upload_jobs", "processing_workers", "agent_usage_requests"].every((c) => restored.collections.includes(c)),
    restored.collections.join(",")
  );
  const fileOk = restored.fileBytes && sha(restored.fileBytes) === seedRun.photoHash;
  expect("文件字节完整（sha256 一致）", Boolean(fileOk), restored.fileBytes ? "bytes=" + restored.fileBytes.length : "文件未取到");
}

if (!keep) fs.rmSync(tmpRoot, { recursive: true, force: true });
else log(`\n保留临时目录：${tmpRoot}`);

if (failures.length) {
  console.error(`\nRESTORE DRILL FAIL（${failures.length} 项）`);
  for (const f of failures) console.error(" - " + f);
  process.exit(1);
}
console.log("\nRESTORE DRILL PASS（备份产物 → 独立环境恢复 → 数据/集合/文件校验）");

/* ---------------- helpers ---------------- */
async function superuserCreate(base, token, collection, body) {
  const res = await fetch(`${base}/api/collections/${collection}/records`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (res.status !== 200) throw new Error(`创建 ${collection} 失败: ` + JSON.stringify(data));
  return data;
}

/** 1x1 PNG（真实图片字节，用于验证备份内 storage 文件） */
async function makePhoto() {
  const base64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const bytes = Buffer.from(base64, "base64");
  return { bytes };
}

async function createPartWithFile(base, token, authorId, photo) {
  const form = new FormData();
  form.set("authorId", authorId);
  form.set("title", "备份恢复演练改件");
  form.set("glbKey", "");
  form.set("status", "hidden");
  form.set("license", "online");
  const fileName = "drill-" + Date.now() + ".png";
  form.set("effectPhotos", new Blob([photo.bytes], { type: "image/png" }), fileName);
  const res = await fetch(base + "/api/collections/mod_parts/records", {
    method: "POST",
    headers: { Authorization: token },
    body: form,
  });
  const data = await res.json();
  if (res.status !== 200) throw new Error("创建改件失败: " + JSON.stringify(data));
  return { record: data, fileName };
}

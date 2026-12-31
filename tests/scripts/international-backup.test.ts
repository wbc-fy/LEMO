import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { communityStore } from "../../international/archive/store.mjs";
import { publications } from "../../international/archive/publications.mjs";
import { seal } from "../../scripts/ops/log-vault.mjs";
import { sealInternational } from "../../scripts/ops/international-backup-seal.mjs";
import { disaster, restore, transfer } from "../../scripts/ops/international-backup.mjs";

const signer = generateKeyPairSync("ed25519");
const keys = generateKeyPairSync("rsa", { modulusLength: 3072 });
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const encoded = (data: Buffer) => data.toString("base64");

async function sample(dir: string, mode = "normal") {
  const source = join(dir, "reference.db");
  communityStore(source).close();
  const db = new DatabaseSync(source);
  try {
    const subject = "a".repeat(32);
    db.prepare("INSERT INTO members VALUES (?)").run(subject);
    if (mode === "empty") {
      db.prepare("INSERT INTO members VALUES (?)").run("b".repeat(32));
      db.prepare("INSERT INTO entries(kind,author,created,title,body,status) VALUES('post',?,1,'标题','纯文字','published')").run(subject);
      db.prepare("INSERT INTO entries(kind,author,created,recipient,body,status) VALUES('message',?,2,?,'合成私信','published')")
        .run(subject, "b".repeat(32));
    }
    const save = publications(db);
    if (mode !== "empty") save({ subject, paused: false }, {
      metadata: {
        action: "submit", id: "intl_post_privateSample", coverIndex: 0,
        post: { title: "合成标题", excerpt: "合成正文", board: "广场", tags: [] },
        rights: { version: 1, origin: "own", agree: true, source: "", grant: "view" },
      },
      files: [{ mime: "image/gif", bytes: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") }],
    });
  } finally { db.close(); }
  const plain = readFileSync(source);
  const root = join(dir, "send"), target = join(dir, "receive"), config = join(dir, "fake.conf");
  for (const folder of [root, target]) mkdirSync(folder, { mode: 0o700 });
  const options = {
    root, source, sourceDigest: sha(plain), signer: signer.privateKey, recipient: keys.publicKey, offline: true,
  };
  const receipt = await sealInternational(options);
  expect(sha(readFileSync(source))).toBe(options.sourceDigest);
  let id = receipt.id;
  // 正常包由正式封装入口生成。负例只修改要验证的字段，再用合成签名模拟错误上游。
  if (["raw", "wrong", "tag"].includes(mode)) {
    const path = join(root, id);
    const outer = JSON.parse(readFileSync(join(path, "manifest.json"), "utf8"));
    const data = JSON.parse(Buffer.from(outer.body, "base64").toString());
    if (mode === "wrong") data.audience = "domestic";
    if (mode === "tag") data.files[0].tag = encoded(Buffer.alloc(16));
    if (mode === "raw") {
      writeFileSync(join(path, "0.bin"), plain);
      data.files[0].digest = sha(plain);
    }
    const body = Buffer.from(JSON.stringify(data));
    const manifest = Buffer.from(JSON.stringify({
      body: encoded(body), signature: encoded(sign(null, body, signer.privateKey)),
    }));
    writeFileSync(join(path, "manifest.json"), manifest);
    id = sha(manifest);
    renameSync(path, join(root, id));
  }
  const batch = join(root, id);
  writeFileSync(config, [
    "# private-bucket=lemo-intl-private-test", "[intl-backup]", "type = s3", "provider = Cloudflare", "access_key_id = test", "secret_access_key = test",
    "endpoint = https://" + "a".repeat(32) + ".r2.cloudflarestorage.com",
  ].join("\n"), { mode: 0o600 });
  const publish = {
    action: "publish", root, config, bucket: "lemo-intl-private-test", id, confirmed: true, verifier: signer.publicKey,
    sourceDigest: mode === "domestic" ? "0".repeat(64) : sha(plain),
  };
  const fetch = { ...publish, action: "fetch", root: target, sourceDigest: undefined };
  const offline = { root: target, source, id, verifier: signer.publicKey, recovery: keys.privateKey, offline: true };
  const remote = new Map<string, Buffer>();
  const calls: string[] = [];
  // 只在内存保存模拟对象。任何未预期命令都失败，不执行外部进程。
  function invoke(bin: string, args: string[], opts: { input: string; windowsHide: boolean; env: object }) {
    expect(bin).toBe("rclone");
    expect(opts.windowsHide).toBe(true);
    expect(Object.keys(opts.env)).toEqual(["PATH"]);
    expect(opts.input).toBe("manifest.json\n0.bin\n");
    const check = args[0] === "check";
    expect(args.slice(0, check ? 2 : 3)).toEqual(check ? ["check", "--download"] : ["copy", "--immutable", "--ignore-existing"]);
    const [a, b] = args.slice(check ? 2 : 3);
    const path = "intl-backup:lemo-intl-private-test/international/community/v1/" + id;
    const download = a === path;
    expect(download ? a : b).toBe(path);
    calls.push(download ? "fetch" : args[0]);
    for (const name of opts.input.trim().split("\n")) {
      if (download) writeFileSync(join(b, name), remote.get(name)!, { flag: "wx" });
      else if (check) {
        if (!readFileSync(join(a, name)).equals(remote.get(name)!)) return { status: 1 };
      } else if (!remote.has(name)) remote.set(name, readFileSync(join(a, name)));
    }
    return { status: 0 };
  }
  return { options, publish, fetch, offline, batch, remote, calls, invoke, plain, target, id };
}

function fixture(mode: string, run: (f: Awaited<ReturnType<typeof sample>>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "intl-backup-"));
  return sample(dir, mode).then(run).finally(() => rmSync(dir, { recursive: true, force: true }));
}

it("只上传两件密文材料，回读后在独立目录还原，拒绝覆盖或清理源", () => fixture("normal", async f => {
  await transfer(f.publish, f.invoke);
  expect(f.calls).toEqual(["copy", "check"]);
  expect(f.remote.size).toBe(2);
  expect(f.remote.get("0.bin")).toEqual(readFileSync(join(f.batch, "0.bin")));
  await transfer(f.fetch, f.invoke);
  await expect(transfer(f.fetch, f.invoke)).rejects.toThrow(/已存在/);
  await restore(f.offline);
  const output = join(f.target, f.id + ".verified.db");
  expect(readFileSync(output).equals(f.plain)).toBe(true);
  await expect(restore(f.offline)).rejects.toThrow();
  expect(readFileSync(output).equals(f.plain)).toBe(true);
  expect(readFileSync(f.offline.source).equals(f.plain)).toBe(true);
  expect(f.calls).toEqual(["copy", "check", "fetch"]);
}));

it("未授权、非专用桶、错误验签公钥、夹带原库或配置指向 OSS 时不调用传输", () => fixture("normal", async f => {
  for (const change of [{ confirmed: false }, { sourceDigest: undefined }, { bucket: "oss:domestic/db" },
    { bucket: "lemo-intl-private-other" }, { id: "../" },
    { verifier: generateKeyPairSync("ed25519").publicKey }]) {
    await expect(transfer({ ...f.publish, ...change }, f.invoke)).rejects.toThrow();
  }
  writeFileSync(f.publish.config, "[oss]\ntype = s3");
  await expect(transfer(f.publish, f.invoke)).rejects.toThrow(/专用远端/);
  writeFileSync(join(f.batch, "data.db"), f.plain);
  await expect(transfer(f.publish, f.invoke)).rejects.toThrow(/批次目录/);
  await expect(restore({ ...f.offline, offline: false })).rejects.toThrow(/未启用/);
  expect(f.calls).toEqual([]);
}));

it.each(["wrong", "raw", "domestic"])("拒绝错站或伪装为密文的原库 %s", mode => fixture(mode, async f => {
  await expect(transfer(f.publish, f.invoke)).rejects.toThrow();
  expect(f.calls).toEqual([]);
}));

it("已有对象损坏不覆盖，回读失败不交付", () => fixture("normal", async f => {
  await transfer(f.publish, f.invoke);
  const blob = f.remote.get("0.bin")!;
  blob[20] ^= 1;
  await expect(transfer(f.publish, f.invoke)).rejects.toThrow(/回读/);
  expect(f.remote.get("0.bin")).toBe(blob);
  await expect(transfer(f.fetch, f.invoke)).rejects.toThrow(/损坏/);
  expect(readdirSync(f.target)).toEqual([]);
}));

it.each(["tag", "reference", "tamper", "wal"])("认证或离线核验失败不发布恢复库 %s", mode => fixture(mode, async f => {
  await transfer(f.publish, f.invoke);
  await transfer(f.fetch, f.invoke);
  if (mode === "wal") writeFileSync(f.offline.source + "-wal", "未整合");
  if (mode === "reference") writeFileSync(f.offline.source, "不同时点");
  if (mode === "tamper") writeFileSync(join(f.target, f.id, "verified", "manifest.json"), "{}");
  await expect(restore(f.offline)).rejects.toThrow();
  expect(readdirSync(f.target)).toEqual([f.id]);
  expect(existsSync(join(f.batch, "0.bin"))).toBe(true);
}));

it("命令默认关闭，失败输出不含离线路径或私钥信息", () => {
  const path = fileURLToPath(new URL("../../scripts/ops/international-backup.mjs", import.meta.url));
  for (const action of ["publish", "fetch", "restore", "disaster"]) {
    const result = spawnSync(process.execPath, [path, action, "privatePath"], {
      windowsHide: true, timeout: 5000, encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("国际快照操作失败");
    expect(result.stdout + result.stderr).not.toMatch(/privatePath|PRIVATE KEY/);
  }
});

it("传输进程报告失败即停止，保留输入且清除临时副本", () => fixture("normal", async f => {
  let calls = 0;
  await expect(transfer(f.publish, () => {
    calls++;
    return { status: 1 };
  })).rejects.toThrow(/传输失败/);
  expect(calls).toBe(1);
  expect(readdirSync(f.publish.root)).toEqual([f.id]);
  expect(readdirSync(f.batch).sort()).toEqual(["0.bin", "manifest.json"]);
}));

it("原机和发送目录丢失后仅从外部锚点、密钥与回读包恢复，明确未对账", () => fixture("normal", async f => {
  const { id, verifier, recovery, root } = f.offline;
  const options = { root, id, verifier, recovery, offline: true, sourceDigest: sha(f.plain) };
  await transfer(f.publish, f.invoke);
  rmSync(f.offline.source);
  rmSync(f.publish.root, { recursive: true });
  await expect(disaster(options)).rejects.toThrow();
  await transfer(f.fetch, f.invoke);
  await expect(restore(f.offline)).rejects.toThrow();
  await expect(disaster({ ...options, sourceDigest: "1".repeat(64) })).rejects.toThrow(/摘要/);
  await expect(disaster({ ...options, id: "2".repeat(64) })).rejects.toThrow();
  await expect(disaster({ ...options, verifier: generateKeyPairSync("ed25519").publicKey })).rejects.toThrow(/签名/);
  await expect(disaster(options)).resolves.toMatchObject({
    restored: true, sourceCompared: false, publications: 1, attachments: 1,
  });
  expect(sha(readFileSync(join(root, id + ".disaster.db")))).toBe(options.sourceDigest);
  expect(existsSync(join(root, id + ".verified.db"))).toBe(false);
  await expect(disaster(options)).rejects.toThrow();
  expect(f.calls).toEqual(["copy", "check", "fetch"]);
}));

it.each(["tag", "blob", "manifest"])("原机丢失且回读材料损坏时拒绝灾难恢复 %s", mode => fixture(mode, async f => {
  await transfer(f.publish, f.invoke);
  await transfer(f.fetch, f.invoke);
  const { source, ...options } = f.offline;
  rmSync(source);
  if (mode !== "tag") writeFileSync(join(f.target, f.id, "verified", mode === "blob" ? "0.bin" : "manifest.json"), "损坏");
  await expect(disaster({ ...options, sourceDigest: sha(f.plain) })).rejects.toThrow();
  expect(readdirSync(f.target)).toEqual([f.id]);
}));

it.each(["CREATE TABLE _collections(id TEXT)", "UPDATE publication_inbox SET fingerprint='changed'",
  "DROP TABLE decisions"])("离线生成端拒绝混入国内表、指纹损坏和不完整国际库 %s", sql => fixture("normal", async f => {
  const db = new DatabaseSync(f.options.source);
  try { db.exec(sql); } finally { db.close(); }
  const sourceDigest = sha(readFileSync(f.options.source));
  await expect(sealInternational({ ...f.options, sourceDigest })).rejects.toThrow(/快照不可用/);
  expect(readdirSync(f.publish.root)).toEqual([f.id]);
}));

it("现有日志生成端的真实封装不能作为国际业务批次上传", () => fixture("normal", async f => {
  const work = join(f.target, "logs"), caddy = join(work, "caddy");
  mkdirSync(caddy, { recursive: true });
  for (const name of ["access-main.log", "access-api.log"]) writeFileSync(join(caddy, name), "synthetic");
  const auxiliary = join(caddy, "auxiliary.db");
  const db = new DatabaseSync(auxiliary);
  try { db.exec("CREATE TABLE _logs(data TEXT); INSERT INTO _logs VALUES ('synthetic')"); }
  finally { db.close(); }
  const id = await seal({ auxiliary, caddy, work, previous: "GENESIS", signer: signer.privateKey, recipient: keys.publicKey });
  renameSync(join(work, "encrypted"), join(f.publish.root, id));
  await expect(transfer({ ...f.publish, id }, f.invoke)).rejects.toThrow(/批次目录/);
  expect(f.calls).toEqual([]);
}));

it("离线灾难恢复命令不依赖参考库，输出不包含解密内容或路径", () => fixture("normal", async f => {
  await transfer(f.publish, f.invoke);
  await transfer(f.fetch, f.invoke);
  rmSync(f.offline.source);
  const pub = join(f.target, "verify.pem"), key = join(f.target, "restore.pem");
  writeFileSync(pub, signer.publicKey.export({ type: "spki", format: "pem" }));
  writeFileSync(key, keys.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const cli = fileURLToPath(new URL("../../scripts/ops/international-backup.mjs", import.meta.url));
  const result = spawnSync(process.execPath,
    [cli, "disaster", f.target, f.id, pub, key, sha(f.plain), "--confirm-offline"],
    { windowsHide: true, timeout: 10000, encoding: "utf8" });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ sourceCompared: false, restored: true });
  expect(result.stdout + result.stderr).not.toMatch(/restore.pem|intl-backup-|合成标题|PRIVATE KEY/);
}), 15000);

it("无图片的社区可双本恢复且不声称已验证媒体", () => fixture("empty", async f => {
  await transfer(f.publish, f.invoke);
  await transfer(f.fetch, f.invoke);
  await expect(restore(f.offline)).resolves.toMatchObject({
    restored: true, sourceCompared: true, communityRows: 4, embeddedMediaChecked: false, remoteObjectsChecked: false,
  });
}));

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuredStorage, createObjectStorage } from "../../international/archive/object-storage.mjs";

const config = {
  accountId: "a".repeat(32), bucket: "private-test", timeoutMs: 2500,
  accessKeyId: "b".repeat(32), secretAccessKey: "c".repeat(64),
};
const key = "private/original/" + "d".repeat(64);
const bytes = Buffer.from([0, 255, 13, 10, 50, 48, 48]);
const expected = { size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };

// 替换整个子进程边界，不启动 curl，不访问网络或本地凭据。
function fixture(reply) {
  const calls = [];
  const storage = createObjectStorage(config, (file, args, options, done) => {
    const stdin = new EventEmitter();
    stdin.end = body => {
      const call = { file, args, options, body };
      calls.push(call);
      reply(call, done, stdin);
    };
    return { stdin };
  });
  return { storage, calls };
}

test("私有桶条件写入，只允许一个并发写入者成功，按原始二进制验读", async () => {
  let stored;
  const { storage, calls } = fixture(({ body, args }, done) => {
    if (!body) return done(null, Buffer.concat([stored, Buffer.from("200")]));
    if (stored && args.includes("If-None-Match: *")) return done(null, Buffer.from("412"));
    stored = body;
    done(null, Buffer.from("200"));
  });
  const source = Buffer.from(bytes);
  const first = storage.put(key, source);
  source.fill(0);
  const second = storage.put(key, Buffer.from("replacement"));
  await assert.rejects(second, /已存在/);
  assert.deepEqual(await first, expected);
  assert.deepEqual(await storage.get(key, expected), bytes);
  assert.equal(calls.length, 3);
  for (const { args, options } of calls) {
    assert.equal(args[0], "--disable");
    assert.equal(args.at(-1), "https://" + config.accountId + ".r2.cloudflarestorage.com/private-test/" + key);
    assert.ok(args.includes("aws:amz:auto:s3"));
    assert.ok(!args.includes("--location") && !args.includes("--retry"));
    assert.equal(args[args.indexOf("--max-time") + 1], "2.5");
    assert.equal(options.timeout, config.timeoutMs);
    assert.equal(options.windowsHide, true);
    assert.deepEqual(Object.keys(options.env).filter(k => k !== "SystemRoot"), ["LEMO_R2_AUTH"]);
    assert.equal(options.env.LEMO_R2_AUTH, config.accessKeyId + ":" + config.secretAccessKey);
    for (const secret of [config.accessKeyId, config.secretAccessKey]) assert.ok(!args.join(" ").includes(secret));
  }
  assert.ok(calls[0].args.includes("PUT"));
  assert.ok(calls[0].args.includes("x-amz-content-sha256: " + expected.sha256));
  assert.ok(calls[0].args.includes("--data-binary"));
  assert.equal(calls[2].options.maxBuffer, bytes.length + 3);
  assert.ok(!calls[2].args.includes("PUT"));
});

test("缺配置、路径越界、空数据、超限及缺少校验依据均在启动前拒绝", async () => {
  for (const invalid of [{ accountId: "evil.invalid/" }, { bucket: "../x" }, { accessKeyId: "" },
    { secretAccessKey: "x\n" }, { timeoutMs: 0 }, { timeoutMs: Infinity }]) {
    assert.throws(() => createObjectStorage({ ...config, ...invalid }), /配置无效/);
  }
  assert.throws(() => createObjectStorage(), /配置无效/);
  const { storage, calls } = fixture((_, done) => done(new Error()));
  for (const bad of ["", "../" + key, key + "?x", key + "\n", key + "/more", "public/" + key,
    key.replace("original", ".."), key.replace("original", "%2f"), key.slice(1), [key]]) {
    await assert.rejects(storage.put(bad, bytes), /标识/);
    await assert.rejects(storage.get(bad, expected), /标识/);
  }
  for (const data of [Buffer.alloc(0), Buffer.alloc(5 * 1024 * 1024 + 1), "image"]) {
    await assert.rejects(storage.put(key, data), /内容/);
  }
  for (const metadata of [null, {}, { ...expected, size: -1 }, { ...expected, size: 1.1 },
    { ...expected, size: 5242881 }, { ...expected, sha256: "bad" }]) {
    await assert.rejects(storage.get(key, metadata), /校验信息/);
  }
  assert.equal(calls.length, 0);
});

test("错误、重定向和部分响应即使内容正确也不能通过", async () => {
  for (const status of ["000", "206", "301", "403", "404", "500"]) {
    const { storage } = fixture((_, done) => done(null, Buffer.concat([bytes, Buffer.from(status)])));
    await assert.rejects(storage.get(key, expected), /请求失败/);
    await assert.rejects(storage.put(key, bytes), /请求失败/);
  }
  for (const data of [bytes.subarray(1), Buffer.alloc(bytes.length), Buffer.alloc(bytes.length + 1)]) {
    const { storage } = fixture((_, done) => done(null, Buffer.concat([data, Buffer.from("200")])));
    await assert.rejects(storage.get(key, expected), /校验失败/);
  }
});

test("超时、子进程失败、输入管道中断均不重试，不暴露底层错误", async () => {
  const failure = new Error(config.secretAccessKey);
  for (const reply of [
    (_, done) => done(Object.assign(failure, { killed: true }), Buffer.from("200")),
    (_, done, stdin) => stdin.emit("error", failure),
    () => { throw failure; },
  ]) {
    const { storage, calls } = fixture(reply);
    await assert.rejects(storage.put(key, bytes), { message: "私有对象传输失败" });
    assert.equal(calls.length, 1);
  }
});

test("显式配置必须完整，禁止借环境变量或未知字段改变目标", t => {
  const dir = mkdtempSync(join(tmpdir(),"intl-r2-config-"));
  t.after(() => rmSync(dir,{ recursive:true, force:true }));
  const path = join(dir,"config.json");
  assert.equal(configuredStorage({ AWS_ACCESS_KEY_ID:"dummy" }),undefined);
  for (const bad of ["","relative.json",dir,path]) {
    assert.throws(() => configuredStorage({ LEMO_PUBLICATION_R2_CONFIG:bad }),/配置无效/);
  }
  const setup = data => {
    writeFileSync(path,JSON.stringify(data));
    return configuredStorage({ LEMO_PUBLICATION_R2_CONFIG:path });
  };
  assert.throws(() => setup({ ...config,endpoint:"http://localhost" }),/配置无效/);
  assert.throws(() => setup({ ...config,accessKeyId:null }),/配置无效/);
  const client = setup(config);
  assert.equal(client.destination,setup({ ...config,secretAccessKey:"d".repeat(64) }).destination);
  assert.notEqual(client.destination,setup({ ...config,bucket:"private-other" }).destination);
  assert.ok(!JSON.stringify(client).includes(config.secretAccessKey));
});

test("清理仅允许国际图文前缀，服务端未明确删除时保留重试", async () => {
  const photo = key.replace("original","intl-photo");
  const { storage,calls } = fixture(({ args },done) => {
    assert.ok(args.includes("DELETE"));
    done(null,Buffer.from(calls.length === 1 ? "403" : "204"));
  });
  await assert.rejects(storage.remove(key),/标识/);
  await assert.rejects(storage.remove(photo),/请求失败/);
  await storage.remove(photo);
  assert.equal(calls.length,2);
});

/** 仅在已安装调试包及测试 APK 的一次性无窗口 AVD 上执行。禁止访问系统默认 adb。 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, createHmac } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { startPocketBase } from "../../tests/pocketbase/instance.mjs";

const run = promisify(execFile);
const runner = "com.lemo67.app.debug.test/androidx.test.runner.AndroidJUnitRunner";
const port = process.env.ANDROID_ADB_SERVER_PORT;
const serial = process.env.LEMO_TEST_SERIAL;
const read = path => readFile(new URL(path, import.meta.url));

async function adb(...args) {
  const { stdout } = await run("adb", ["-P", port, "-s", serial, ...args], {
    windowsHide: true, timeout: 100000, encoding: "utf8",
  });
  return stdout.trim();
}

async function prepareAccounts(api, superuser, password) {
  const now = new Date().toISOString();
  const names = ["赛道之星", "武者机甲", "蓝色幻想", "彗星号"];
  const images = ["gt", "samurai", "blue", "comet"];
  for (const [handle, name, count] of [["shelfone", "阿乐", 62], ["shelftwo", "小蓝", 1], ["shelffrozen", "不可用", 0]]) {
    const user = await superuser.create("users", {
      handle, name, password, passwordConfirm: password, verified: true, youthBand: "adult",
      isBanned: !count, bannedUntil: !count ? "2099-12-31 00:00:00.000Z" : "",
    });
    if (!count) continue;
    const ownerId = user.id;
    const actor = await api.signIn("users", handle, password);
    await actor.create("collection_sets", {
      ownerId, legacyId: "set_native" + handle, title: "旅行纪念", subtitle: "我的套装", updatedAt: now,
      blocks: [{ kind: "paragraph", text: "周末的旅行" }, { kind: "models", modelIds: ["om_" + handle + (count - 1)] }],
    });
    await actor.create("virtual_collectibles", {
      ownerId, legacyId: "virtual_native" + handle, modelName: "虚拟拼装", modelId: "test1",
      mode: "quick", completedAt: now, cover: { gradient: ["#C5D6F0", "#F6FAFF"] },
    });
    for (let i = 0; i < count; i++) {
      const j = count - i - 1;
      const item = {
        ownerId, legacyId: "om_" + handle + i, modelName: count === 1 ? "乙的独有藏品" : names[j] ?? "收藏 " + (i + 1),
        status: ["display", "stash", "done", "reserved"][j % 4], addedAt: now, brand: "乐模", boxes: 1,
        note: "周末完成组装", cover: { gradient: ["#DFE9FA", "#F9F6F0"] },
      };
      if (j >= 4) {
        await actor.create("owned_models", item);
        continue;
      }
      const form = new FormData();
      for (const [k, v] of Object.entries(item)) form.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
      for (const photo of j === 0 ? ["gt", "blue"] : [images[j]]) {
        const file = await read("../../public/cabinet/" + photo + ".webp");
        form.append("photo", new Blob([file], { type: "image/webp" }), photo + ".webp");
      }
      await actor.create("owned_models", form);
    }
  }
}

test("原生展柜 · 登录、断网重启、草稿、入柜和联网续传", { timeout: 360000 }, async t => {
  assert.match(port || "", /^[1-9][0-9]{3,4}$/);
  assert.notEqual(port, "5037");
  assert.match(serial || "", /^emulator-[0-9]+$/);
  assert.equal((await adb("emu", "avd", "name")).split("\n")[0].trim(), "phase2");
  assert.equal(await adb("shell", "settings", "get", "global", "airplane_mode_on"), "1");
  assert.equal(await adb("reverse", "--list"), "");
  const secret = randomBytes(32).toString("hex");
  const sms = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const b = JSON.parse(raw);
    let data = {};
    if (req.headers["x-lemo-internal-key"] === secret) {
      if (req.url === "/api/turnstile/verify") data = { ok: true, verified: b.token === "human" };
      else if (b.action === "send" && b.purpose === "register") data = { ok: true, signName: "测试" };
      else if (b.action === "check" && b.purpose === "phone-login" && b.verifyCode === "123456") {
        data = { ok: true, receipt: "v1." + "x".repeat(96),
          phoneKey: createHmac("sha256", secret).update(b.phoneNumber).digest("hex") };
      }
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(data));
  });
  await new Promise(resolve => sms.listen(0, "127.0.0.1", resolve));
  t.after(() => { sms.close(); });
  const { api, superuser, baseUrl } = await startPocketBase(t, {
    LEMO_INTERNAL_SECRET: secret, LEMO_SMS_ENABLED: "1", TURNSTILE_SECRET: "test-only",
    LEMO_VERIFY_URL: "http://127.0.0.1:" + sms.address().port + "/api/turnstile/verify",
  });
  const password = randomBytes(14).toString("hex");
  await prepareAccounts(api, superuser, password);
  await superuser.create("users", {
    handle: "shelfwriter", name: "原生入柜", password, passwordConfirm: password, verified: true, youthBand: "adult",
  });
  const editor = await superuser.create("users", {
    handle: "shelfeditor", name: "编辑测试", password, passwordConfirm: password, verified: true, youthBand: "adult",
  });
  const actor = await api.signIn("users", "shelfeditor", password);
  await actor.create("owned_models", {
    ownerId: editor.id, legacyId: "om_existing", modelName: "原有藏品", status: "display", boxes: 1,
    addedAt: new Date().toISOString(), cover: { gradient: ["#DFE9FA", "#F9F6F0"] },
  });
  const sample = randomBytes(10).toString("hex");
  async function check(step, method, suite = "OfflineShelfTest") {
    const output = await adb("shell", "am", "instrument", "-w", "-e", "phase2", step, "-e", "fixture", password,
      "-e", "sample", sample, "-e", "class", "com.lemo67.app." + suite + "#" + method, runner);
    assert.match(output, /OK \(1 test\)/, output);
    t.diagnostic(method + " 通过");
  }
  await adb("reverse", "tcp:18724", "tcp:" + new URL(baseUrl).port);
  try {
    await check("prepare", "prepareLocalDraft", "ShelfWriteTest");
  } finally {
    await adb("reverse", "--remove", "tcp:18724");
  }
  assert.equal(await adb("reverse", "--list"), "");
  await adb("shell", "am", "force-stop", "com.lemo67.app.debug");
  await check("draft", "editDisconnected", "ShelfWriteTest");
  await adb("shell", "am", "force-stop", "com.lemo67.app.debug");
  await adb("reverse", "tcp:18724", "tcp:" + new URL(baseUrl).port);
  try {
    await check("resume", "reconnectAndRetry", "ShelfWriteTest");
    await check("existing", "syncExisting", "ExistingEditTest");
  } finally {
    await adb("reverse", "--remove", "tcp:18724");
  }
  assert.equal(await adb("reverse", "--list"), "");
  await check("webseed", "seedSynthetic", "WebEditDraftTest");
  await check("edit", "saveExistingOffline", "ExistingEditTest");
  await adb("shell", "am", "force-stop", "com.lemo67.app.debug");
  await check("webread", "readOnlyAfterRestart", "WebEditDraftTest");
  await adb("reverse", "tcp:18724", "tcp:" + new URL(baseUrl).port);
  try {
    await check("switch", "switchAndReturn", "ExistingEditTest");
  } finally {
    await adb("reverse", "--remove", "tcp:18724");
  }
  assert.equal(await adb("reverse", "--list"), "");
  await adb("shell", "am", "force-stop", "com.lemo67.app.debug");
  await check("restore", "restoreAndSubmit", "ExistingEditTest");
  await adb("shell", "am", "force-stop", "com.lemo67.app.debug");
  await adb("reverse", "tcp:18724", "tcp:" + new URL(baseUrl).port);
  try {
    await check("cover", "finishCoverOnly", "ExistingEditTest");
    const { revision } = JSON.parse(await read("../www/policies.json"));
    const send = await api.request("POST", "/api/lemo/sms/phone-send", {
      smsPhone: "13800000000", acceptedRevision: revision, turnstileToken: "human",
    });
    assert.equal(send.status, 200);
    await check("sms", "phoneAndAge");
    await check("images", "interruptedPhotoSync");
    await check("login", "accountsAndPhotos");
  } finally {
    await adb("reverse", "--remove", "tcp:18724");
  }
  assert.equal(await adb("reverse", "--list"), "");
  await adb("shell", "am", "force-stop", "com.lemo67.app.debug");
  await check("offline", "restartDisconnected");
});

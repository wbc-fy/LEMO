/** 真正的系统后台任务。只向本机临时库转发，绝不接触正式包和网页存储。 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { startPocketBase } from "../../tests/pocketbase/instance.mjs";

const run = promisify(execFile);
const app = "com.lemo67.app.synclab";
const channel = "tcp:18725";
const port = process.env.ANDROID_ADB_SERVER_PORT;
const transport = process.env.LEMO_SYNC_TRANSPORT;
const serial = process.env.LEMO_TEST_SERIAL;
const usb = process.env.LEMO_SYNC_TARGET === "usb";
const cold = process.env.LEMO_SYNC_MODE === "cold";
const manual = usb && process.env.LEMO_SYNC_RADIO === "manual";
const usbCase = process.env.LEMO_SYNC_USB_CASE || "normal";
const target = usb ? ["-t", transport] : ["-s", serial];
const profile = process.env.LEMO_SYNC_PROFILE || "normal";
const silentBoot = profile === "reboot-no-broadcast";
const hold = profile === "lock" ? Number(process.env.LEMO_SYNC_LOCK_SECONDS || "900") : 0;

async function adb(...args) {
  const { stdout } = await run("adb", ["-P", port, ...target, ...args], {
    windowsHide: true, timeout: 60000, encoding: "utf8",
  });
  return stdout.trim();
}

async function step(name) {
  const result = await adb("shell", "content", "call", "--uri", "content://" + app + ".check", "--method", name);
  const data = result.match(/sample=([a-zA-Z0-9+/=]+)/);
  assert.ok(data, "验收包未返回结果 " + name + " " + result.slice(-180));
  const state = JSON.parse(Buffer.from(data[1], "base64").toString("utf8"));
  assert.ok(!state.failure, name + " " + state.failure);
  return state;
}

async function device() {
  assert.ok(["normal", "vpn", "reboot"].includes(usbCase));
  if (usbCase !== "normal") assert.ok(manual && cold, "真机专项必须由本人操作网络和重启");
  assert.ok(["background", "cold"].includes(process.env.LEMO_SYNC_MODE));
  assert.ok(["normal", "lock", "saver", "reboot", "reboot-no-broadcast", "lost-job", "idle"].includes(profile));
  if (profile !== "normal") assert.ok(!usb && cold, "电量、进程和重启故障注入只允许在隔离模拟器进行");
  if (profile === "lock") assert.ok(Number.isInteger(hold) && hold >= 600 && hold <= 7200);
  assert.match(port || "", /^[1-9][0-9]{3,4}$/);
  if (usb) {
    assert.match(transport || "", /^[1-9][0-9]*$/);
    assert.match(await adb("shell", "getprop", "ro.kernel.qemu"), /^(0|)$/);
  } else {
    assert.equal(process.env.LEMO_SYNC_TARGET, "avd");
    assert.notEqual(port, "5037");
    assert.match(serial || "", /^emulator-[0-9]+$/);
    assert.equal((await adb("emu", "avd", "name")).split("\n")[0].trim(), "phase2");
    assert.equal(await adb("shell", "getprop", "ro.kernel.qemu"), "1");
  }
  assert.equal(await adb("shell", "pm", "list", "packages", app), "package:" + app);
  assert.ok(!(await adb("reverse", "--list")).includes(channel));
}

async function radio(offline) {
  assert.ok(!usb && serial.startsWith("emulator-") && port !== "5037");
  await adb("shell", "cmd", "connectivity", "airplane-mode", offline ? "enable" : "disable");
  await adb("shell", "svc", "wifi", offline ? "disable" : "enable");
  for (let i = 0; i < 25; i++) {
    const status = (await adb("shell", "dumpsys", "connectivity")).match(/Active default network: (\S+)/);
    if (status && (status[1] === "none") === offline) return;
    await delay(1000);
  }
  assert.fail("模拟器未切换网络");
}

// 真机由本人操作。仅检查默认网络是否存在，不记录网络名称、地址、卡号等资料。
async function waitForUserNetwork(offline, restoreUsb) {
  assert.ok(manual);
  const deadline = Date.now() + 600000;
  do {
    const line = await adb("shell", "dumpsys connectivity | grep 'Active default network:'").catch(async error => {
      if (!restoreUsb || !/no device|offline|unauthorized|transport|device .*not found/i.test(error.stderr || "")) throw error;
      await restoreUsb();
      return "";
    });
    if (/Active default network: (none|[0-9]+)/.test(line) && line.includes("none") === offline) {
      if (!offline) return;
      await delay(4500);
      if ((await adb("shell", "dumpsys connectivity | grep 'Active default network:'")).includes("none")) return;
    }
    await delay(1800);
  } while (Date.now() < deadline);
  assert.fail("真机没有在约定时间切换网络");
}

// 只等本人重启。序列号仅在内存中用于重新定位同一台设备，不输出到验收日志。
async function waitForHandset(report) {
  assert.ok(usb && manual && cold && usbCase === "reboot");
  const identity = await adb("get-serialno");
  assert.ok(identity && identity !== "unknown");
  const bootId = () => adb("shell", "cat", "/proc/sys/kernel/random/boot_id");
  const old = await bootId();
  assert.equal(old.length, 36);
  const count = Number(await adb("shell", "settings", "get", "global", "boot_count"));
  async function sameHandset(expectedBoot) {
    try {
      const { stdout } = await run("adb", ["-P", port, "devices", "-l"], { windowsHide: true, timeout: 5000 });
      const match = stdout.split("\n").find(row => row.split(/\s+/)[0] === identity && /\sdevice\s/.test(row));
      const id = match?.match(/transport_id:(\d+)/)?.[1];
      if (!id) return false;
      target[1] = id;
      if (await adb("get-serialno") !== identity) return false;
      const current = await bootId();
      return current.length === 36 && current !== old && (!expectedBoot || current === expectedBoot) &&
        await adb("shell", "getprop", "sys.boot_completed") === "1" &&
        await adb("shell", "am", "get-started-user-state", "0") === "RUNNING_UNLOCKED";
    } catch { return false; }
  }
  report("等待本人重启、授权和首次解锁，保持断网");
  await waitUntil(() => sameHandset(), "等待同一台手机重启超时", 720);
  const expectedBoot = await bootId();
  assert.ok(Number(await adb("shell", "settings", "get", "global", "boot_count")) > count);
  await device();
  assert.ok((await adb("shell", "dumpsys connectivity | grep 'Active default network:'")).includes("none"));
  report("同机启动标识改变、启动计数增加、首次解锁后仍处于断网状态");
  return async () => {
    report("验收 USB 已断开，保留临时服务，等待同机重新授权");
    await waitUntil(() => sameHandset(expectedBoot), "等待原手机恢复调试连接超时", 300);
  };
}

// 这些操作仅限独立 adb 服务上的一次性模拟器，禁止在 USB 真机上自动执行。
async function assertAvd() {
  assert.ok(!usb && port !== "5037" && /^emulator-\d+$/.test(serial));
  assert.equal((await adb("emu", "avd", "name")).split("\n")[0].trim(), "phase2");
  assert.equal(await adb("shell", "getprop", "ro.kernel.qemu"), "1");
}

async function waitUntil(check, message, seconds = 40) {
  const deadline = Date.now() + seconds * 1000;
  do {
    if (await check()) return;
    await delay(1500);
  } while (Date.now() < deadline);
  assert.fail(message);
}

async function sleeping() {
  return /mWakefulness=(Asleep|Dozing)/.test(await adb("shell", "dumpsys", "power")) &&
    /\bshowing=true/.test(await adb("shell", "dumpsys", "window", "policy"));
}

async function saving() {
  const power = await adb("shell", "dumpsys", "power");
  return power.includes("mIsPowered=false") && power.includes("mSettingBatterySaverEnabled=true") &&
    /Battery saver state machine:\s+Enabled=true\s+full=true/.test(power);
}

async function stress(t, report) {
  if (profile === "normal") return;
  await assertAvd();
  if (profile === "lost-job") {
    // 故意丢弃系统登记，不运行任务。Room 和 WorkManager 自己的数据库完整保留。
    const registered = async () => (await adb("shell", "dumpsys", "jobscheduler", app))
      .split("\n").filter(line => /JOB #/.test(line) && line.includes(app + "/") && line.includes("SystemJobService"));
    assert.ok((await registered()).length > 0, "未找到可移除的调度登记");
    await adb("shell", "cmd", "jobscheduler", "cancel", "-u", "0", app);
    assert.equal((await registered()).length, 0);
    report("已确认仅移除验收包的系统任务登记，进程仍未启动");
  } else if (profile === "reboot" || silentBoot) {
    const receivers = ["com.lemo67.app.ShelfRecovery", "androidx.work.impl.background.systemalarm.RescheduleReceiver"];
    async function verifyDisabled() {
      const dump = await adb("shell", "dumpsys", "package", app);
      const disabled = dump.match(/disabledComponents:\s*\n((?:[ \t]+[\w.$]+\s*\n)+)/)?.[1] || "";
      for (const name of receivers) assert.ok(disabled.includes(name), "未确认开机接收器保持禁用 " + name);
    }
    if (silentBoot) {
      // 仅临时模拟器、仅验收包自己的 UID。保留系统跨重启任务，单独验证无广播恢复。
      for (const receiver of receivers) {
        const component = app + "/" + receiver;
        const result = await adb("shell", "run-as", app, "pm", "disable", component);
        assert.match(result, /new state: disabled/);
        t.after(async () => {
          await assertAvd();
          await adb("shell", "run-as", app, "pm", "enable", component);
        });
      }
      // 系统异步持久化组件状态，立即重启可能丢失本次故障注入。
      await delay(20000);
      await verifyDisabled();
      report("已禁用验收包的两个开机接收器，未触发执行任务");
    }
    const bootId = () => adb("shell", "cat", "/proc/sys/kernel/random/boot_id");
    const old = await bootId();
    assert.ok(old.length >= 32);
    await adb("reboot");
    await waitUntil(async () => {
      try { return await bootId() !== old && await adb("shell", "getprop", "sys.boot_completed") === "1"; }
      catch { return false; }
    }, "等待模拟器重启超时", 360);
    await assertAvd();
    // sys.boot_completed 可能早于凭据存储解锁。等待真正完成，不能将 UNLOCKING 计为通过。
    await waitUntil(async () =>
      await adb("shell", "am", "get-started-user-state", "0") === "RUNNING_UNLOCKED",
    "用户存储在重启后仍未解锁", 120);
    assert.match(await adb("shell", "dumpsys", "connectivity"), /Active default network: none/);
    if (silentBoot) {
      await verifyDisabled();
      report("重启后已复核两个接收器仍停用");
    }
    report("已确认内核重新启动、用户存储已解锁，系统仍离线");
  } else {
    const disabled = await adb("shell", "locksettings", "get-disabled");
    assert.ok(["true", "false"].includes(disabled));
    t.after(async () => {
      await assertAvd();
      if (profile === "idle") await adb("shell", "dumpsys", "deviceidle", "unforce");
      if (profile === "saver") await adb("shell", "cmd", "power", "set-mode", "0");
      await adb("shell", "cmd", "battery", "reset");
      await adb("shell", "input", "keyevent", "KEYCODE_WAKEUP");
      if (disabled === "true") await adb("shell", "locksettings", "set-disabled", "true");
    });
    await adb("shell", "cmd", "battery", "unplug", "-f");
    await adb("shell", "cmd", "battery", "set", "status", "3");
    await adb("shell", "cmd", "battery", "set", "level", "65");
    await waitUntil(async () => (await adb("shell", "dumpsys", "power")).includes("mIsPowered=false"), "未进入非充电状态");
    if (profile === "saver") {
      await adb("shell", "cmd", "power", "set-mode", "1");
      await waitUntil(saving, "省电模式未生效");
      report("已确认非充电且开启省电模式");
    } else {
      if (disabled === "true") await adb("shell", "locksettings", "set-disabled", "false");
      await adb("shell", "input", "keyevent", "KEYCODE_SLEEP");
      await waitUntil(sleeping, "系统未锁屏");
      if (profile === "idle") {
        await adb("shell", "dumpsys", "deviceidle", "force-idle");
        assert.equal(await adb("shell", "cmd", "deviceidle", "get", "deep"), "IDLE");
        report("已确认进入深度休眠");
      } else {
        report("已确认熄屏锁定，连续离线等待 " + hold + " 秒");
        const end = Date.now() + hold * 1000;
        while (Date.now() < end) {
          await delay(Math.min(60000, end - Date.now()));
          assert.ok(await sleeping(), "等待期间未保持锁屏");
        }
        report("锁屏等待结束，将保持锁定恢复网络");
      }
    }
  }
}

const models = "/api/collections/owned_models/records";
async function gateway(baseUrl, password, t) {
  const counts = { create: 0, edit: 0, album: 0, cover: 0, lost: 0, unavailable: 0 };
  const albums = new Map();
  let seeded = false;
  let active = false;
  let first = true;
  let error;
  const server = createServer(async (req, res) => {
    try {
      if (req.url === "/lab/seed" && !seeded) {
        seeded = true;
        return res.end(JSON.stringify({ password }));
      }
      if (req.url === "/lab/ping") return res.end("{}");
      const path = new URL(req.url, baseUrl);
      if (path.origin !== baseUrl || !path.pathname.startsWith("/api/")) return res.writeHead(404).end();
      if (active) {
        if (first && !usb) {
          first = false;
          counts.unavailable++;
          return res.writeHead(503).end("{}");
        }
        // 慢响应、间歇性服务不可用、成功后的半截回包分开计数。
        await delay(220);
      }
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const bytes = Buffer.concat(parts);
      const headers = {};
      for (const name of ["authorization", "content-type"]) if (req.headers[name]) headers[name] = req.headers[name];
      let kind;
      if (path.pathname === models && req.method === "POST") kind = "create";
      if (path.pathname.startsWith(models + "/") && req.method === "PATCH") {
        if (headers["content-type"]?.startsWith("multipart/")) kind = "album";
        else kind = JSON.parse(bytes).cover ? "cover" : "edit";
      }
      if (kind) {
        counts[kind]++;
        if (kind === "album") {
          const key = path.pathname;
          albums.set(key, (albums.get(key) || 0) + 1);
        }
      }
      const reply = await fetch(path, { method: req.method, headers, redirect: "error",
        body: bytes.length ? bytes : undefined, signal: AbortSignal.timeout(15000) });
      const answer = Buffer.from(await reply.arrayBuffer());
      if (kind && reply.ok && (usb ? kind === "album" : kind === "create" || kind === "cover" && counts.cover === 1)) {
        counts.lost++;
        res.writeHead(reply.status, { "content-length": answer.length, "content-type": "application/json" });
        res.write(answer.subarray(0, 4));
        await delay(80);
        return res.destroy();
      }
      res.writeHead(reply.status, { "content-type": reply.headers.get("content-type") || "application/json" });
      res.end(answer);
    } catch (e) {
      error = e;
      res.destroy();
    }
  });
  await new Promise((ok, no) => server.once("error", no).listen(0, "127.0.0.1", ok));
  t.after(() => { server.close(); server.closeAllConnections(); });
  return {
    endpoint: "tcp:" + server.address().port, counts, albums,
    connected() { active = true; },
    disconnect() { server.closeAllConnections(); },
    check() { if (error) throw error; },
  };
}

test("原生展柜 · 后台运行、弱网、自动续传和写入计数", { timeout: (manual ? 2700000 : 1100000) + hold * 1000 }, async t => {
  await device();
  const version = await adb("shell", "getprop", "ro.build.version.sdk");
  const report = message => console.log(new Date().toISOString(), message);
  report((usb ? "USB 真机" : "隔离模拟器") + " API " + version + (cold ? " · 回收进程" : " · 普通后台"));
  const { baseUrl, api, superuser } = await startPocketBase(t);
  const password = randomBytes(18).toString("hex");
  const user = await superuser.create("users", { handle: "syncfixture", name: "同步验收", verified: true,
    password, passwordConfirm: password, youthBand: "adult" });
  const actor = await api.signIn("users", "syncfixture", password);
  const original = await actor.create("owned_models", { ownerId: user.id, legacyId: "om_existing",
    modelName: "已有模型", addedAt: new Date().toISOString(), status: "display", boxes: 1,
    cover: { gradient: ["#ffe9ee", "#edf0fa"] } });
  const proxy = await gateway(baseUrl, password, t);
  let attached = false;
  async function attach() {
    await adb("reverse", "--no-rebind", channel, proxy.endpoint);
    attached = true;
  }
  async function detach() {
    if (attached) {
      const lines = (await adb("reverse", "--list")).split("\n");
      assert.ok(lines.some(line => line.trim().endsWith(channel + " " + proxy.endpoint)));
      await adb("reverse", "--remove", channel);
      proxy.disconnect();
      attached = false;
    }
  }
  t.after(detach);
  await attach();
  assert.ok((await step("seed")).ready);
  await detach();
  if (manual) {
    report("准备完成，等待本人手动断网");
    await waitForUserNetwork(true);
  }
  if (!usb) await radio(true);
  const before = await step("enqueue");
  assert.equal(before.states.length, 2);
  assert.equal(before.count, 2);
  assert.deepEqual(before.drafts, ["另存的草稿"]);
  assert.equal(new Set(Object.values(before.files).flat()).size, 18);
  report("网络能力 " + JSON.stringify({ vpn: before.vpn, advertised: before.advertised,
    online: before.online, persisted: before.persisted, watch: !!before.events.watch }));
  assert.ok(before.persisted, "缺少系统跨重启任务");
  if (!usb || manual) {
    if (usbCase === "vpn") {
      assert.ok(before.vpn && before.advertised, "未复现 VPN 仍宣告有网络的条件");
    }
    assert.equal(before.online, false);
    assert.ok(before.persisted && before.events.watch, "离线恢复任务登记不完整");
    report("已核对 Android 无默认网络且应用离线");
  }
  report("断路提交完成，2 件待办、18 张不同图片、1 份独立草稿");
  // 仅切断本机代理时，系统仍判为联网。先让首轮短重试进入退避，再回收进程。
  await delay(usb && !manual && cold ? 11000 : 3000);
  if (cold) await adb("shell", "am", "kill", "--user", "current", app);
  await delay(2500);
  const alive = await adb("shell", "pidof", app).catch(e => {
    if (e.code === 1 && !e.stderr) return "";
    throw e;
  });
  const gone = !alive;
  if (cold) assert.ok(gone, "未能确认进程回收，不能计为冷启动");
  report(gone ? "已确认验收进程退出" : "系统保留了验收进程");
  await stress(t, report);
  const reconnect = usbCase === "reboot" ? await waitForHandset(report) : null;
  let interrupted = false;
  // 只恢复同一次开机的本机转发。断线期间已联网时仍核验数据，但不能作为唤醒计时依据。
  async function restoreUsb() {
    await reconnect();
    const lines = (await adb("reverse", "--list")).split("\n");
    if (!lines.some(line => line.trim().endsWith(channel + " " + proxy.endpoint))) {
      await device();
      await attach();
    }
    const network = await adb("shell", "dumpsys connectivity | grep 'Active default network:'");
    if (!network.includes("none")) interrupted = true;
    report(interrupted ? "转发恢复时已经联网，本轮只核对数据" : "已重新核实同机、同次开机、离线和临时转发");
  }
  const offline = await actor.list("owned_models", "");
  assert.equal(offline.length, 1);
  assert.equal(offline[0].modelName, "已有模型");
  assert.equal(proxy.counts.create + proxy.counts.edit + proxy.counts.album, 0);
  proxy.connected();
  if (usbCase !== "vpn") await attach();
  if (manual) {
    report("离线写入和隔离核对完成，等待本人手动联网");
    await waitForUserNetwork(false, reconnect ? restoreUsb : null);
    if (!attached) await attach();
  }
  if (!usb) await radio(false);
  const start = Date.now();
  report("链路已恢复，仅从临时服务端观察，未打开应用或手动触发任务");
  if (profile === "idle") {
    const phase = await adb("shell", "cmd", "deviceidle", "get", "deep");
    report("联网后深度休眠状态 " + phase + "，等待 30 秒后解除模拟休眠");
    await delay(30000);
    const endPhase = await adb("shell", "cmd", "deviceidle", "get", "deep");
    report("解除模拟休眠前状态 " + endPhase + "，已收到的写入 " + JSON.stringify(proxy.counts));
    await adb("shell", "dumpsys", "deviceidle", "unforce");
  }
  let observation = "";
  const list = () => actor.list("owned_models", "");
  const complete = rows => rows.length === 2 && rows.every(row =>
    row.photo?.length === 9 && row.cover?.photo === row.photo[6]);
  let rows;
  do {
    proxy.check();
    rows = await list();
    const summary = JSON.stringify(proxy.counts);
    if (summary !== observation) {
      report("请求观察 " + summary);
      observation = summary;
    }
    if (complete(rows)) break;
    await delay(2500);
  } while (Date.now() - start < 240000);
  report("云端写入次数 " + JSON.stringify(proxy.counts));
  if (reconnect) {
    const lines = await adb("reverse", "--list").catch(() => "");
    if (!lines.split("\n").some(line => line.trim().endsWith(channel + " " + proxy.endpoint))) {
      interrupted = true;
      await restoreUsb();
    }
  }
  // 保留临时后端以检验超时后的资料完整性。读取本机可能启动应用，后续结果只算补传。
  const timedOut = !complete(rows);
  if (timedOut && usb && manual && cold) {
    assert.ok(Date.now() - start >= 240000);
    report("自动同步已超时，开始读取本机；后续仅记录外部唤醒后的补传");
    const pending = await step("inspect");
    assert.deepEqual(pending.files, before.files);
    assert.deepEqual(pending.drafts, before.drafts);
    report("超时后两组照片哈希、顺序和草稿一致，待办 " + JSON.stringify(pending.states));
    const until = Date.now() + 120000;
    do {
      await delay(2500);
      proxy.check();
      rows = await list();
    } while (!complete(rows) && Date.now() < until);
    report("包含外部唤醒后的写入次数 " + JSON.stringify(proxy.counts));
  }
  if (profile === "lock") assert.ok(await sleeping(), "写入完成前已解除锁定");
  if (profile === "saver") assert.ok(await saving(), "写入完成前已退出省电模式");
  assert.ok(complete(rows), "自动同步未完成");
  if (cold && !timedOut && !interrupted) report("进程回收后两件藏品均已写入。若期间有外部操作拉起进程，只计为重启续传");
  const elapsed = Math.round((Date.now() - start) / 1000);
  assert.equal(rows.find(row => row.legacyId === "om_existing")?.id, original.id);
  assert.equal(new Set(rows.map(row => row.legacyId)).size, 2);
  for (const row of rows) {
    const added = row.id !== original.id;
    assert.equal(row.ownerId, user.id);
    assert.equal(row.modelName, added ? "离线新增" : "离线修改");
    assert.equal(row.note, "离线备注" + (added ? 0 : 1));
    assert.equal(row.boxes, 2);
    assert.equal(row.price, 65.5);
    const actual = [];
    for (const name of row.photo) {
      const response = await fetch(baseUrl + "/api/files/owned_models/" + row.id + "/" + encodeURIComponent(name),
        { headers: { Authorization: actor.token }, signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      actual.push(createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex"));
    }
    assert.deepEqual(actual, before.files[row.modelName]);
  }
  report("云端可见耗时 " + elapsed + " 秒，原记录 ID、文字、两组九图哈希及第七张封面一致");
  // 丢失最后一个封面响应时，云端可能先于本机确认。仍需等调度器自行完成对账。
  let state;
  do {
    await delay(4000);
    state = await step("inspect");
    if (!state.states.length && state.tasks.every(s => s === "SUCCEEDED")) break;
  } while (Date.now() - start < (timedOut ? 460000 : 340000));
  assert.deepEqual(state.states, []);
  assert.ok(state.tasks.length && state.tasks.every(s => s === "SUCCEEDED"));
  assert.equal(state.count, 2);
  assert.deepEqual(state.files, before.files);
  assert.deepEqual(state.drafts, before.drafts);
  if (gone && !silentBoot && profile !== "reboot" && usbCase !== "reboot") assert.notEqual(state.pid, before.pid);
  report("实际任务 " + JSON.stringify(state.tasks) + " 系统触发记录 " + JSON.stringify(state.events));
  if (usbCase === "vpn") {
    assert.ok(state.vpn && state.online, "恢复网络后需确认 VPN 仍连接且应用已识别联网");
  }
  if (silentBoot) {
    // 安装时系统也可能派发广播，只比较本次离线提交之后产生的事件。
    assert.equal(state.events.bootOrUpdate, before.events.bootOrUpdate);
    assert.equal(state.events.link, before.events.link);
    assert.ok(state.events.persisted && state.events.checked >= state.events.persisted &&
      state.events.persisted !== before.events.persisted, "未证明持久化系统任务执行过核对");
  }
  assert.equal(state.persisted, false, "同步完成后仍有额外的系统恢复任务");
  assert.ok(state.events.worker);
  assert.equal((await list()).length, 2);
  proxy.check();
  assert.deepEqual([...proxy.albums.values()], [1, 1]);
  assert.deepEqual(proxy.counts, { create: 1, edit: 1, album: 2, cover: 2, lost: 2, unavailable: usb ? 0 : 1 });
  report("后台任务结束，草稿未变，待办归零，无重复创建、相册或封面写入");
  await detach();
  assert.ok(!interrupted, "联网时 USB 通道中断，不能判定自动唤醒");
  assert.ok(!timedOut, "补传通过，自动唤醒未通过");
});

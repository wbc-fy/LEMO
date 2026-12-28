import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const source = readFileSync("mobile/scripts/check-native-reconnect.mjs", "utf8");

it("离线重启中 USB 换通道必须匹配原手机和同次开机，联网后断线不判唤醒通过", () => {
  const handset = source.slice(source.indexOf("async function waitForHandset"), source.indexOf("async function assertAvd"));
  expect(handset).toContain('await adb("get-serialno") !== identity');
  expect(handset).toContain("current === expectedBoot");
  expect(handset).toContain("() => sameHandset(expectedBoot)");
  const restore = source.slice(source.indexOf("async function restoreUsb"), source.indexOf("const offline = await actor.list"));
  expect(restore).toMatch(/await reconnect\(\)[\s\S]+await device\(\);\s+await attach\(\)/);
  expect(restore).toContain('if (!network.includes("none")) interrupted = true');
  expect(restore).not.toMatch(/step\(|"content"|--remove|am start/);
  expect(source).toContain("await waitForUserNetwork(false, reconnect ? restoreUsb : null)");
  expect(source).toContain('assert.ok(!interrupted, "联网时 USB 通道中断，不能判定自动唤醒")');
});

it("安卓真机后台同步只准操作明确指定的独立验收包、专属本机通道和临时后端", () => {
  for (const part of ["windowsHide: true", "startPocketBase(t)", 'app = "com.lemo67.app.synclab"',
    '["-t", transport]', '"--no-rebind"', "proxy.disconnect()", "127.0.0.1",
    "assert.ok(!usb", "if (!usb) await radio(true)", "if (!usb) await radio(false)"]) {
    expect(source).toContain(part);
  }
  expect(source).not.toMatch(/shell: true|https:\/\/|kill-server|pm clear|force-stop|am start|logcat|screencap/);
  expect(source.match(/"cmd", "jobscheduler".*/g)).toEqual(['"cmd", "jobscheduler", "cancel", "-u", "0", app);']);
  expect(source).not.toMatch(/jobscheduler.*\brun\b/);
});

it("重启和电源故障只在已核验的临时模拟器生效，联网后先读服务端，禁止探针提前启动进程", () => {
  const start = source.indexOf("async function stress(");
  const guard = source.indexOf("await assertAvd()", start);
  expect(guard).toBeGreaterThan(start);
  expect(source).toContain('if (profile !== "normal") assert.ok(!usb && cold');
  for (const injection of ['adb("reboot")', '"cmd", "battery"', '"KEYCODE_SLEEP"', '"jobscheduler", "cancel"',
    '"run-as", app, "pm", "disable"', '"run-as", app, "pm", "enable"']) {
    expect(source.indexOf(injection)).toBeGreaterThan(guard);
  }
  const observation = source.slice(source.indexOf("await stress(t, report)"), source.indexOf('state = await step("inspect")'));
  expect(observation).toContain("assert.ok(complete(rows)");
  const timeout = observation.indexOf("if (timedOut && usb && manual && cold)");
  expect(timeout).toBeGreaterThan(observation.indexOf("while (Date.now() - start < 240000)"));
  expect(observation.slice(0, timeout)).not.toContain("step(");
  expect(observation.slice(timeout)).toMatch(/assert\.ok\(Date\.now\(\) - start >= 240000\);[^{}]+await step\("inspect"\)/);
  expect(observation.match(/step\(/g)).toHaveLength(1);
  expect(source).toContain('assert.ok(!timedOut, "补传通过，自动唤醒未通过")');
  expect(source).toContain("state.events.bootOrUpdate, before.events.bootOrUpdate");
  expect(source).toContain("state.events.link, before.events.link");
  expect(source).toContain("await verifyDisabled()");
  expect(source).toContain("state.events.persisted && state.events.checked");
  const startTime = observation.indexOf("const start = Date.now()");
  expect(startTime).toBeGreaterThan(observation.indexOf("await radio(false)"));
  expect(startTime).toBeLessThan(observation.indexOf("await delay(30000)"));
  for (const flag of ["RUNNING_UNLOCKED", "mWakefulness=", "showing=true", "full=true", "boot_id", "hold >= 600"])
    expect(source).toContain(flag);
});

it("联网和开机恢复只补排当前账号的待办，不接收外部账号参数、不重置退避或直接上传", () => {
  const root = "mobile/android/app/src/";
  for (const variant of ["debug", "syncLab"]) {
    const manifest = readFileSync(root + variant + "/AndroidManifest.xml", "utf8");
    expect(manifest).toContain('android:name=".ShelfRecovery" android:exported="false"');
    expect(manifest).toContain("android.intent.action.BOOT_COMPLETED");
    expect(manifest).not.toContain("LOCKED_BOOT_COMPLETED");
  }
  expect(readFileSync(root + "main/AndroidManifest.xml", "utf8")).not.toContain("ShelfRecovery");
  const logic = readFileSync(root + "debug/java/com/lemo67/app/ShelfRecovery.kt", "utf8");
  for (const check of ["SessionVault(context).restore()?.owner", 'changes(owner, "job")', "it.state in retryStates",
    "PendingIntent.FLAG_IMMUTABLE", "registerNetworkCallback(", "unregisterNetworkCallback(",
    "chain.none { !it.state.isFinished }", "ExistingWorkPolicy.KEEP", "result.finish()"]) expect(logic).toContain(check);
  expect(logic).not.toMatch(/getStringExtra|\.drain\(|\.doWork\(|\.patch\(|requestNetwork\(|REPLACE\)/);
});

it("真机驱动仅在专项验收包启用，禁止前台界面和测试调度器代跑", () => {
  const root = "mobile/android/app/src/";
  const manifest = readFileSync(root + "syncLab/AndroidManifest.xml", "utf8");
  const driver = readFileSync(root + "syncLab/java/com/lemo67/app/SyncLabProvider.kt", "utf8");
  expect(manifest).toContain('android:permission="android.permission.DUMP"');
  expect(manifest).toContain('android:name=".ConsentActivity" tools:node="remove"');
  expect(driver).toContain("Binder.getCallingUid() == 2000");
  expect(driver).toContain('BuildConfig.NATIVE_BASE == "http://127.0.0.1:18725"');
  expect(driver).toContain("repo.saveLocal(");
  expect(driver).not.toMatch(/setAllConstraintsMet|\.drain\(|\.doWork\(|startActivity/);
  for (const target of ["debug", "main"]) {
    expect(readFileSync(root + target + "/AndroidManifest.xml", "utf8")).not.toContain("SyncLabProvider");
  }
});

it("跨重启任务仅做补排并遵守用户解锁、系统退避和停止信号", () => {
  const root = "mobile/android/app/src/";
  const pkg = root + "debug/java/com/lemo67/app/";
  const service = readFileSync(pkg + "ShelfWakeJob.kt", "utf8");
  const recovery = readFileSync(pkg + "ShelfRecovery.kt", "utf8");
  for (const variant of ["debug", "syncLab"]) {
    const manifest = readFileSync(root + variant + "/AndroidManifest.xml", "utf8");
    expect(manifest).toMatch(/android:name="\.ShelfWakeJob"[^>]*android:permission="android.permission.BIND_JOB_SERVICE"/);
  }
  expect(readFileSync(root + "main/AndroidManifest.xml", "utf8")).not.toContain("ShelfWakeJob");
  for (const part of ["setPersisted(true)", "NETWORK_TYPE_ANY", "BACKOFF_POLICY_EXPONENTIAL",
    "isUserUnlocked", "ShelfRecovery.reconcile(", "jobFinished(params,", "running?.cancel()"]) {
    expect(service).toContain(part);
  }
  expect(service).not.toMatch(/setExtras|setPeriodic|doWork\(|drain\(|NativeApi|\.patch\(/);
  expect(recovery).toContain("cancel(ShelfWakeJob.ID)");
  expect(recovery).toContain("PendingIntent.FLAG_ONE_SHOT");
  expect(recovery).toContain("first && context.online()");
  expect(recovery).toContain("alarm.cancel(current)");
  expect(recovery).toContain("ShelfOutcome.DENIED");
  expect(recovery).not.toMatch(/setExact|AllowWhileIdle|setRepeating|setInexactRepeating/);
  expect(readFileSync(pkg + "ShelfSync.kt", "utf8")).toContain("runAttemptCount == 0");
  expect(recovery).toContain("NET_CAPABILITY_NOT_VPN");
  const network = readFileSync(pkg + "ShelfNetwork.kt", "utf8");
  expect(network).not.toMatch(/bindProcessToNetwork|openConnection|requestNetwork\(/);
  for (const part of ["before.persisted && before.events.watch", "before.vpn && before.advertised",
    "state.vpn && state.online", "await waitForHandset(report)", "current !== old", "state.persisted, false"])
    expect(source).toContain(part);
});

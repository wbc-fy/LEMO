import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const source = readFileSync("mobile/scripts/check-native-reconnect.mjs", "utf8");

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
  for (const injection of ['adb("reboot")', '"cmd", "battery"', '"KEYCODE_SLEEP"', '"jobscheduler", "cancel"']) {
    expect(source.indexOf(injection)).toBeGreaterThan(guard);
  }
  const observation = source.slice(source.indexOf("await stress(t, report)"), source.indexOf('state = await step("inspect")'));
  expect(observation).toContain("assert.ok(complete(rows)");
  expect(observation).not.toContain("step(");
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

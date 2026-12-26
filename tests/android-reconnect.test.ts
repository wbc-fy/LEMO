import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const source = readFileSync("mobile/scripts/check-native-reconnect.mjs", "utf8");

it("安卓真机后台同步只准操作明确指定的独立验收包、专属本机通道和临时后端", () => {
  for (const part of ["windowsHide: true", "startPocketBase(t)", 'app = "com.lemo67.app.synclab"',
    '["-t", transport]', '"--no-rebind"', "proxy.disconnect()", "127.0.0.1",
    "assert.ok(!usb", "if (!usb) await radio(true)", "if (!usb) await radio(false)"]) {
    expect(source).toContain(part);
  }
  expect(source).not.toMatch(/shell: true|https:\/\/|kill-server|pm clear|force-stop|jobscheduler|am start|logcat|screencap/);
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

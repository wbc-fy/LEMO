import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const root = "mobile/android/app/src/";
const source = (name: string) => readFileSync(root + "debug/java/com/lemo67/app/" + name + ".kt", "utf8");
const guide = source("BackgroundGuide");

it("后台引导只能由用户进入，指南不发起上传、读取照片或更改系统策略", () => {
  expect(source("NativeActivity")).toContain("if (index == 4) GuideEntry");
  expect(source("ShelfScreen")).toContain("it.owner == account.owner && it.state in retryStates");
  expect(guide).toContain("it.owner == owner && it.kind == \"job\"");
  expect(guide).toContain("context.packageName");
  expect(guide).toContain("Lifecycle.Event.ON_RESUME");
  expect(guide).toContain("Settings.ACTION_APPLICATION_DETAILS_SETTINGS");
  expect(guide).toContain("Settings.ACTION_SETTINGS");
  expect(guide).not.toMatch(/\.put(?:Int|String)\(|ACTION_REQUEST|setComponent|setClassName|WorkManager|NativeApi|\.photo\(|\.retry\(|scheduleShelf|\.openWeb\(/);
  expect(guide.match(/\.startActivity\(/g)).toHaveLength(1);
});

it("设置向导限原生预览，无新增敏感权限、开机弹窗或强制唤醒", () => {
  for (const variant of ["debug", "main", "syncLab"]) {
    const manifest = readFileSync(root + variant + "/AndroidManifest.xml", "utf8");
    expect(manifest).not.toMatch(/REQUEST_IGNORE_BATTERY_OPTIMIZATIONS|WRITE_SETTINGS|SYSTEM_ALERT_WINDOW|QUERY_ALL_PACKAGES|SCHEDULE_EXACT_ALARM|BackgroundGuide/);
  }
  for (const component of ["ShelfRecovery", "ShelfSync", "ShelfWakeJob"]) {
    expect(source(component)).not.toMatch(/BackgroundGuide|\.startActivity\(|ACTION_APPLICATION_DETAILS_SETTINGS/);
  }
});

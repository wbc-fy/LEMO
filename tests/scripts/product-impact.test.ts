import { spawnSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../../scripts/product-impact.mjs", import.meta.url));
function run(args: string[], status: number, input = "") {
  const r = spawnSync(process.execPath, [cli, ...args], { input, encoding: "utf8", windowsHide: true, timeout: 8000 });
  expect(r.status).toBe(status);
  expect(r.stdout + r.stderr).not.toContain("private-test");
  return status === 2 ? null : JSON.parse(r.stdout);
}

it("指定单端时报告跨端影响，不能降低基础 CI 的验证等级", () => {
  const app = "mobile/android/app/src/debug/java/com/lemo67/app/";
  expect(run(["--only", "android-global", "--", "mobile/android/app/src/international/AndroidManifest.xml"], 0))
    .toMatchObject({ mode: "preview", outside: [], targets: ["android-global"] });
  expect(run(["--only", "android-global", "--", app + "BackgroundGuide.kt"], 1))
    .toMatchObject({ outside:["android-pocket"], targets:["android-global","android-pocket"], ok:false });
  expect(run(["--only", "android-global", "--", app + "LegacyProbe.kt"], 1).outside).toEqual(["web-cn", "web-global"]);
  expect(run(["--only", "android-cn", "--", "mobile/android/app/build.gradle"], 1).outside).toEqual(["android-global"]);
  const shared = run(["--only", "pwa-cn", "--", "public/lemo-push.js"], 1);
  expect(shared.outside).toContain("web-global");
  expect(run(["--only", "web-cn", "--", "backend/pb_hooks/_edition.js"], 1).ci.full).toBe(true);
  expect(run(["--", "unknown/file.mjs"], 1).unknown).toHaveLength(1);
  run(["--only", "unlisted"], 2);
});

it("随身版独立变更与共享原生依赖分别计算", () => {
  expect(run(["--only", "android-pocket", "--", "mobile/android/pocket/build.gradle"], 0).targets)
    .toEqual(["android-pocket"]);
  expect(run(["--only", "android-global", "--", "mobile/android/shared/catalog.gradle"], 1).outside)
    .toEqual(["android-pocket"]);
});

it("构建对象及媒体输入只从管道读，异常不会输出原文", () => {
  run(["--build"], 2, '{"cn":{"password":"private-test"}}');
  run(["--build"], 2, "private-test");
  run(["--build", "--media"], 2);
  const m = { key: "private-test", bytes: 1, sha256: "a".repeat(64) };
  expect(run(["--media"], 0, JSON.stringify({ source: [m], restored: [m] })).matched).toBe(1);
  expect(run(["--media"], 1, JSON.stringify({ source: [m], restored: [] })).missing).toBe(1);
});

it("流式比对独立媒体副本，拒绝同目录、嵌套和硬链接，同大小内容变动不能通过", () => {
  const dir = mkdtempSync(join(tmpdir(), "lemo-private-test-"));
  const a = join(dir, "source"), b = join(dir, "copy");
  const filename = "private-test.glb";
  const args = ["--media", "--", a, b];
  try {
    for (const path of [a, b]) {
      mkdirSync(path);
      writeFileSync(join(path, filename), "abc");
    }
    expect(run(args, 0)).toMatchObject({ ok: true, matched: 1 });
    writeFileSync(join(b, filename), "def");
    expect(run(args, 1)).toMatchObject({ ok: false, changed: 1 });
    run(["--media", "--", a, a], 2);
    run(["--media", "--", dir, b], 2);
    linkSync(join(a, filename), join(b, "alias.glb"));
    run(args, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { androidConfig } from "../../apps/android-cn";
import { guide } from "../../apps/pwa-cn/install";
import manifest from "../../apps/pwa-cn/manifest";
import routeManifest from "../../src/app/manifest";
import { guide as installGuide } from "../../src/features/pwa/platform";

it("正式壳保留原生应用身份、离线入口和唯一桥接来源", () => {
  const release = androidConfig("production");
  expect(release).toEqual({
    appId: "com.lemo67.app", appName: "乐模 LEMO", webDir: "www",
    server: {
      url: "https://lemo67.com/", androidScheme: "https", cleartext: false,
      allowNavigation: ["lemo67.com"], errorPath: "offline.html",
    },
    android: {
      allowMixedContent: false, backgroundColor: "#fafafa",
      webContentsDebuggingEnabled: false, minWebViewVersion: 80,
    },
    plugins: { CapacitorHttp: { enabled: false }, CapacitorCookies: { enabled: false } },
  });
  expect(androidConfig("production", "  https://lemo67.com/ ")).toEqual(release);
});

it("正式包拒绝其他来源、明文、路径、参数、片段和用户信息", () => {
  for (const url of [
    "invalid", "http://lemo67.com", "https://www.lemo67.com", "https://lemo67.net",
    "https://lemo67.com:8443", "https://lemo67.com/kits", "https://lemo67.com/?x",
    "https://lemo67.com/#x", "https://user@lemo67.com", "https://localhost",
  ]) expect(() => androidConfig("production", url)).toThrow();
});

it("开发联调仅扩展本机白名单，不污染下一次正式配置", () => {
  const debug = androidConfig(undefined, "http://10.0.2.2:3000/kits");
  expect(debug.server.cleartext).toBe(true);
  expect(debug.server.allowNavigation).toEqual(["lemo67.com", "10.0.2.2", "localhost", "127.0.0.1"]);
  expect(debug.android.webContentsDebuggingEnabled).toBe(true);
  expect(androidConfig("development", "https://localhost").server.cleartext).toBe(false);
  expect(() => androidConfig("development", "https://lemo67.com.invalid")).toThrow();
  expect(androidConfig("production").server.allowNavigation).toEqual(["lemo67.com"]);
});

it("网页安装入口共用清单和引导，不绑定国内域名或改动桌面深链", () => {
  expect(routeManifest).toBe(manifest);
  expect(installGuide).toBe(guide);
  expect(routeManifest()).toMatchObject({
    id: "/", name: "乐模 LEMO", lang: "zh-CN", start_url: "/", scope: "/", display: "standalone",
    shortcuts: [{ url: "/cabinet" }, { url: "/cabinet#add" }, { url: "/kits" }],
  });
  expect(guide("iPhone MicroMessenger", 1).steps[1]).toContain("Safari");
  expect(guide("Android QQ/1", 1).steps[1]).toContain("系统浏览器");
});

it("国际包沿用原壳且仅信任国际站", () => {
  const original = androidConfig("production");
  expect(androidConfig("production", undefined, "global")).toEqual({
    ...original,
    server: { ...original.server, url: "https://lemo67.net/", allowNavigation: ["lemo67.net"] },
  });
  for (const url of ["https://lemo67.com", "https://www.lemo67.net", "https://lemo67.net.evil", "http://lemo67.net"]) {
    expect(() => androidConfig("production", url, "global")).toThrow();
  }
  expect(() => androidConfig("production", undefined, "other")).toThrow();
});

it("正式包只在手动触发时按目标站同步和打包，验签通过才产生升级清单", () => {
  const workflow = readFileSync(".github/workflows/android-app.yml", "utf8");
  const [checks, release] = workflow.split("  release-apk:");
  expect(checks).toContain("options: [global, cn]");
  expect(checks).toContain(":app:verifyReleaseConfig :app:testDebugUnitTest");
  expect(release).toContain("github.event_name == 'workflow_dispatch' && github.event.inputs.build_release == 'true'");
  expect(release).toContain("LEMO_APP_TARGET: ${{ inputs.release_target }}");
  expect(release).not.toContain("LEMO_APP_URL:");
  const verify = release.indexOf("apksigner");
  const generate = release.indexOf("androidArtifact(");
  expect(verify).toBeGreaterThan(0);
  expect(generate).toBeGreaterThan(verify);
  expect(release.slice(verify, generate)).toContain("if: env.LEMO_ANDROID_KEYSTORE_BASE64 != ''");
  expect(release.indexOf("Upload release APK")).toBeGreaterThan(generate);
});

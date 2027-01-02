import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const app = "mobile/android/app/src/";
const read = (path: string) => readFileSync(app + path, "utf8");
const native = (name: string) => read("debug/java/com/lemo67/app/" + name + ".kt");

it("原生包仅提供国际版，社区入口不再回落原论坛或私信", () => {
  expect(read("debug/res/values/strings.xml")).toContain('name="app_name">乐模国际版');
  const home = native("NativeActivity");
  expect(home).toContain("InternationalCommunity(model");
  expect(home).not.toMatch(/浏览社区|消息中心|切换到国内版|to "messages"|to ""/);
  const consent = read("main/java/com/lemo67/app/ConsentActivity.java");
  expect(consent.indexOf("if (BuildConfig.DEBUG)")).toBeGreaterThan(0);
  expect(consent.indexOf("app.NativeActivity")).toBeLessThan(consent.indexOf("LemoMessages.OPEN"));
  const bridge = read("main/java/com/lemo67/app/MainActivity.java");
  expect(bridge).toContain("if (BuildConfig.DEBUG || !LemoMessages.OPEN");
  expect(bridge).not.toMatch(/"(?:messages|community)"\.equals\(section\)|lemo67\.net/);
});

it("社区仅按本人操作向原账号服务查询状态，不携带应用凭据或展柜资料换票", () => {
  const model = native("ShelfModel");
  const entry = model.slice(model.indexOf("suspend fun communityAvailable"), model.indexOf("fun openWeb"));
  expect(entry).toContain("ShelfIntegrations.available(this, vault, api, current, manage)");
  const integrations = native("ShelfIntegrations");
  const check = entry + integrations.slice(integrations.indexOf("suspend fun available("));
  expect(check).toContain("model.account !== current || model.busy");
  expect(check).toContain('api.json("/api/lemo/international/account", current.token, JSONObject().put("action", "status"))');
  expect(check).toContain("vault.restore()?.owner != current.owner");
  expect(check).toContain("account === current");
  expect(check).not.toMatch(/LegacyProbe|transfer|issue|accept|\.net/);
  const gate = native("InternationalCommunity");
  expect(gate).toContain('opt("origin") == "https://lemo67.net"');
  expect(gate).toContain("model.account !== account");
  expect(gate).toContain("Lifecycle.State.RESUMED");
  expect(gate).not.toMatch(/android\.webkit|WebView\s*\(|putExtra|\.token|Authorization|\.files|\/sso|\/v1\/|LaunchedEffect/);
  for (const component of ["ShelfSync", "ShelfRecovery", "NativeAccount", "LegacyProbe"]) {
    expect(native(component)).not.toMatch(/lemo67\.net|international\/account/);
  }
});

it("随身只装入原生展柜、模型库与本地表情，不提供社区或对话", () => {
  const root = "mobile/android/pocket/native/";
  const source = (name: string) => readFileSync(root + "src/main/java/com/lemo67/app/" + name + ".kt", "utf8");
  const home = source("NativeActivity");
  expect(home.match(/Tab\("([^"]+)"/g)).toEqual(['Tab("展柜"', 'Tab("模型库"']);
  for (const call of ["ShelfScreen(", "ShelfEditor(", "KitBrowser(", "Xiaole("]) expect(home).toContain(call);
  const pet = source("Xiaole");
  expect(pet).toContain("detectDragGestures");
  expect(pet).not.toMatch(/https?:|NativeApi|Intent|WebView|agent/i);
  const integrations = source("ShelfIntegrations");
  expect(integrations).toMatch(/fun available[^\n]+ = false/);
  expect(home + integrations).not.toMatch(/InternationalCommunity|international\/account|\/agent|LegacyProbe|WebView/);
  expect(readFileSync(root + "src/main/AndroidManifest.xml", "utf8")).not.toMatch(/SYSTEM_ALERT_WINDOW|RECORD_AUDIO/);
});

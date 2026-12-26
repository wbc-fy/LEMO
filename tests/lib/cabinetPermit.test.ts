// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { cabinetCheckKey, forgetCabinetCheck, localEditorDeadline, recordCabinetCheck } from "@/features/youth/cabinetPermit";
import type { YouthView } from "@/lib/pocketbase";

const auth = vi.hoisted(() => ({ id: "owner", saved: "owner", token: "session-a", savedToken: "session-a" }));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: auth }), sessionUserId: () => auth.id, persistedUserId: () => auth.saved,
  persistedToken: () => auth.savedToken,
}));
const ok = { band: "adult", required: false, version: "test" };
const save = (view: YouthView = ok) => recordCabinetCheck(auth.id, auth.token, view);
const read = () => localEditorDeadline(auth.id, auth.token);

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  Object.assign(auth, { id: "owner", saved: "owner", token: "session-a", savedToken: "session-a" });
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("仅在同账号、同一有效会话断网时使用最近确认，记录不含凭据或分龄", async () => {
  expect(await read()).toBe(0);
  await save();
  expect(await read()).toBeGreaterThan(Date.now());
  expect(localStorage.getItem(cabinetCheckKey)).not.toMatch(/owner|session-a|adult/);
  auth.saved = "other";
  expect(await read()).toBe(0);
  auth.id = "other";
  expect(await read()).toBe(0);
  auth.id = auth.saved = "owner";
  auth.savedToken = "session-b";
  expect(await read()).toBe(0);
  auth.token = "session-b";
  expect(await read()).toBe(0);
  await save({ ...ok, band: "" });
  expect(await read()).toBeGreaterThan(0);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  expect(await read()).toBe(0);
});

it.each([{ band: "child" }, { band: "14-15" }, { band: "16-17" }, { band: "other" },
  { required: true }, { onboarding: true }, { required: undefined }, { version: "" }])(
  "受限、待确认或状态不完整时撤回本机入口 %j", async patch => {
    await save();
    await save({ ...ok, ...patch } as YouthView);
    expect(await read()).toBe(0);
  },
);

it("撤销、令牌失效、时钟回拨和超时均阻止离线恢复，迟到的异步结果不重新开放", async () => {
  const pending = save();
  forgetCabinetCheck();
  await pending;
  expect(await read()).toBe(0);
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.now();
  await save();
  vi.setSystemTime(now - 1);
  expect(await read()).toBe(0);
  vi.setSystemTime(now + 86400000);
  expect(await read()).toBe(0);
  await save();
  auth.id = "";
  expect(await read()).toBe(0);
});

it("坏记录、存储被拒或指纹不可用时不影响联网", async () => {
  localStorage.setItem(cabinetCheckKey, "{");
  expect(await read()).toBe(0);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw Error(); } });
  await save();
  expect(await read()).toBe(0);
  vi.stubGlobal("crypto", {});
  await save();
  expect(await read()).toBe(0);
});

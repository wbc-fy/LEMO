import { buildConfig } from "@/lib/config";
import { afterEach, expect, it, vi } from "vitest";
import { remoteBoot } from "../../src/lib/api/core/session";
import { sessionKeys } from "@lemo/assembly/sessions";

const session = vi.hoisted(() => ({ owner: "alice", list: vi.fn() }));
vi.mock("../../src/lib/pocketbase", () => ({
  isServer: () => false,
  ensureSession: async () => session.owner,
  sessionUserId: () => session.owner,
  remoteAvailable: async () => true,
  pb: () => ({ collection: () => ({ getList: session.list }) }),
}));
vi.mock("../../src/lib/api/core/interaction-sync", () => ({
  observeInteractionSession: async () => {},
}));

afterEach(() => vi.unstubAllGlobals());

it.each(["同步", "切号", "本地保存"])("启动不等待慢存档，返回后校验归属和本地进度 · %s", async scenario => {
  session.owner = "alice";
  const store = new Map([["lemo.migrated.v1", "true"]]);
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent, localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  } });
  let finish!: () => void;
  session.list.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ items: [{ modelId: "kit", stepIndex: 2, updatedAt: "2026-12-18" }] });
  }));
  expect(await remoteBoot(true)).toBe(true);
  const key = sessionKeys("alice", buildConfig).file("kit");
  if (scenario === "切号") session.owner = "bob";
  if (scenario === "本地保存") store.set(key, JSON.stringify({ stepIndex: 5 }));
  finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(JSON.parse(store.get(key) ?? "{}").stepIndex).toBe(
    scenario === "同步" ? 2 : scenario === "本地保存" ? 5 : undefined
  );
  expect(dispatchEvent).toHaveBeenCalledTimes(scenario === "同步" ? 1 : 0);
});

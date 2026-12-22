import { expect, it, vi } from "vitest";
import { createTapLines } from "@/features/mascot/tapLines";
import { mascotConfig } from "@/lib/config";
import { LEVEL_NAMES } from "@/lib/agent/level";
import { readAgentState, rewardTap, tapLevel, watchTapLevel } from "@/features/agent/readState";

const send = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({
  record: { id: "a" }, isValid: true, token: "demo",
  onChange(sync: () => void) { sync(); return () => {}; },
}));
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ authStore: auth, send }) }));

it("六档各十条专属台词，通用台词保留原句，新增一百条且轮内不重复", () => {
  const all = new Set<string>();
  for (const level of LEVEL_NAMES.keys()) {
    const draw = createTapLines();
    const lines = Array.from({ length: 72 }, () => draw(level + 1));
    const tier = lines.filter((_, i) => i % 3 === 0);
    const common = lines.filter((_, i) => i % 3 !== 0);
    expect(new Set(tier.slice(0, 10)).size).toBe(10);
    expect(new Set(tier).size).toBe(10);
    expect(new Set(common).size).toBe(48);
    expect(common).toEqual(expect.arrayContaining([...mascotConfig.tapLines]));
    expect(tier[9]).not.toBe(tier[10]);
    lines.forEach(line => all.add(line));
  }
  expect(all.size).toBe(mascotConfig.tapLines.length + 100);
});

it("选句只读本人等级，切换账号立即回到初识，聊天刷新后读取新等级", async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ ok: true, level: 4, exp: 300 }));
  vi.stubGlobal("fetch", request);
  try {
    watchTapLevel();
    await vi.waitFor(() => expect(tapLevel()).toBe(4));
    for (let i = 0; i < 50; i++) expect(tapLevel()).toBe(4);
    expect(request).toHaveBeenCalledTimes(1);
    auth.record.id = "b";
    expect(tapLevel()).toBe(1);
    request.mockResolvedValueOnce(Response.json({ ok: true, level: 7, exp: 600 }));
    await readAgentState();
    expect(tapLevel()).toBe(7);
    auth.isValid = false;
    expect(tapLevel()).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("点按升级，满额后不发请求，次日重新计分，游客不计分", async () => {
  auth.record.id = "daily";
  auth.isValid = true;
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-21T15:59:59Z"));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, exp: 99 })));
  send.mockImplementation(async () => ({
    day: "2026-12-21", today: send.mock.calls.length, total: send.mock.calls.length,
  }));
  try {
    await readAgentState();
    expect(tapLevel()).toBe(1);
    await rewardTap();
    expect(tapLevel()).toBe(2);
    await Promise.all(Array.from({ length: 20 }, rewardTap));
    await rewardTap();
    expect(send).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(1000);
    await rewardTap();
    expect(send).toHaveBeenCalledTimes(6);
    auth.isValid = false;
    await rewardTap();
    expect(send).toHaveBeenCalledTimes(6);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

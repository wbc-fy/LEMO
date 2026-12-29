import { expect, it, vi } from "vitest";
import { subscribeMessages } from "@/lib/api/messages";

const fake = vi.hoisted(() => ({
  owner: "me", list: vi.fn(),
  tick: undefined as undefined | ((current: () => boolean) => Promise<void>),
}));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(), remoteBoot: async () => true,
}));
vi.mock("@/lib/api/core/site-routing", () => ({ sharedAccount: true }));
vi.mock("@/lib/api/core/site-refresh", () => ({
  watchSite(fn: typeof fake.tick) { fake.tick = fn; return () => { fake.tick = undefined; }; },
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => fake.owner, pb: () => ({ collection: () => ({ getList: fake.list }) }),
}));

it("旧私信隐藏不依赖 created 游标，分页复核只查询当前对话编号且换号后停止交付", async () => {
  const event = vi.fn();
  const ids = Array.from({ length: 52 }, (_, i) => "m" + i);
  const stop = await subscribeMessages("peer", "me", event, vi.fn(),
    { id: "latest", created: "2026-01-01 00:00:00.000Z" }, () => ids);
  fake.list.mockResolvedValueOnce({ items: [] })
    .mockResolvedValueOnce({ items: ids.slice(1, 50).map(id => ({ id })) })
    .mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [{ id: "m50" }] });
  await fake.tick!(() => true);
  await fake.tick!(() => true);
  expect(event.mock.calls.map(call => call[0])).toEqual([
    { action: "hidden", id: "m0" }, { action: "hidden", id: "m51" },
  ]);
  const options = fake.list.mock.calls[1][2];
  expect(options.fields).toBe("id");
  expect(options.filter).toContain("deletedForRecipient=false");
  expect(options.filter).toContain("deletedForSender=false");
  expect(options.filter).toContain("peer");
  expect(options.filter).not.toContain("created");
  fake.list.mockResolvedValueOnce({ items: [] }).mockImplementationOnce(async () => {
    fake.owner = "other";
    return { items: [] };
  });
  await fake.tick!(() => true);
  expect(event).toHaveBeenCalledTimes(2);
  stop?.();
  expect(fake.tick).toBeUndefined();
});

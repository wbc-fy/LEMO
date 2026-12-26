import { vi } from "vitest";
// 老的商品与小乐夹具只模拟厂商和商品集合，单独提供空的人工核验集合。
vi.mock("../../src/lib/kitTags/review.server", async (original) => ({
  ...(await original<typeof import("../../src/lib/kitTags/review.server")>()),
  readReviews: async () => ({ byEdition: new Map(), version: "empty" }),
}));

/**
 * mapPartRow 是显式字段映射（不是 spread）：新增字段忘了带过去，详情页会**整块静默消失**
 * （2026-12-19 单挂商品链接批实测：服务端有 buyUrl，详情页却没有入口）。
 */
import { describe, expect, it } from "vitest";
import { mapPartRow } from "@/lib/api/modparts/catalog";

describe("mapPartRow：商品链接字段", () => {
  it("buyUrl / buyLabel / buyNeedsReview 必须进入详情模型", () => {
    const part = mapPartRow(
      {
        id: "p1",
        authorId: "u1",
        title: "带链接改件",
        intro: "",
        category: "",
        license: "online",
        status: "published",
        glbKey: "",
        processedKey: "",
        pieceCount: 0,
        rev: 0,
        shopIds: [],
        buyUrl: "https://shop.example.com/item/1",
        buyLabel: "淘宝现货",
        buyNeedsReview: false,
        effectPhotos: [],
        fitText: "",
        fitScopes: [],
        likeCount: 0,
        favoriteCount: 0,
      },
      new Map(),
      new Map()
    );
    expect(part?.buyUrl).toBe("https://shop.example.com/item/1");
    expect(part?.buyLabel).toBe("淘宝现货");
    expect(part?.buyNeedsReview).toBe(false);
  });
});

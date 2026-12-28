import { expect, it } from "vitest";
import { imageHits, photoIdentity, splitConflictingScales } from "@/lib/photoRank.server";
import { decodeVector } from "@/lib/knowledge/clip";
import type { Kit } from "@/lib/types";
import type { Appearance } from "@/lib/kitLooks.server";

function vector(x: number, y: number) {
  const bytes = Buffer.alloc(512);
  bytes[0] = x;
  bytes[1] = y;
  return decodeVector(bytes.toString("base64"))!;
}

function gallery(...rows: Partial<Kit>[]) {
  const looks = new Map<string, Appearance>();
  for (const [i, row] of rows.entries()) {
    const id = String(i);
    const kit = { id, name: "代号 " + id, brand: "万代", ...row } as Kit;
    looks.set(id, { id, files: [id], identity: photoIdentity(kit) } as Appearance);
  }
  splitConflictingScales(looks);
  return looks;
}

it("遮挡场景允许主体补回整图未命中的候选，仍过滤两种视图都不相似的款", async () => {
  const vectorA = vector(1, 0), subject = vector(0, 1);
  const bank = new Map([["0", subject], ["1", vector(-1, -1)]]);
  const looks = gallery({}, {});
  expect(await imageHits(looks, { vector: vectorA, bank })).toEqual([]);
  expect(await imageHits(looks, { vector: vectorA, subject, bank })).toEqual([{ id: "0", reasons: ["主体相似"] }]);
});

it("识别出的品牌和完整编号只给视觉候选加分，不回显图片文字或把编号前缀当命中", async () => {
  const v = vector(1, 0);
  const looks = gallery({ name: "RG ZX-1234" }, { name: "ZX-123", brand: "寿屋" }, { name: "ZX-123 限定" });
  const bank = new Map([["0", v], ["1", vector(9, 3)], ["2", vector(0, 1)]]);
  const hits = await imageHits(looks, { vector: v, bank, words: ["ZX-123", "Kotobukiya", "private"] });
  expect(hits).toEqual([
    { id: "1", reasons: ["外观相似", "图片编号匹配", "图片品牌匹配"] },
    { id: "0", reasons: ["外观相似"] },
  ]);
});

it("整图近似时配色与构图帮助区分版本，缺配色索引仍能检索", async () => {
  const v = vector(1, 0), bank = new Map([["0", v], ["1", v]]);
  const looks = gallery({ version: "黑" }, { version: "白" });
  const grid = Buffer.alloc(192, 255);
  const grids = new Map([["0", Buffer.alloc(192)], ["1", grid]]);
  expect((await imageHits(looks, { vector: v, bank, grids, grid }))[0].id).toBe("1");
  expect((await imageHits(looks, { vector: v, bank }))[0].id).toBe("0");
});

it("先按最相似视角选代表，再归并同编号同款。不同涂装、比例、版本不得折叠", async () => {
  const base = { name: "ZX-010 Sky Warrior" };
  const looks = gallery(base, { brand: "代理商", name: "ZOIDS 1/72 ZX-010 SKY WARRIOR" },
    { name: base.name + " BLUE" }, { ...base, scale: "1/144" }, { ...base, version: "2.0" });
  const grid = Buffer.alloc(192, 120);
  const bank = new Map([...looks.keys()].map(id => [id, Buffer.alloc(192, id === "1" ? 120 : 124)]));
  const hits = await imageHits(looks, { grid, bank });
  expect(hits.map(h => h.id)).toEqual(["1", "2", "3", "4"]);
  expect(hits[0].reasons).toContain("同款已归并");
  const conflict = gallery(base, { name: "ZOIDS 1/72 " + base.name }, { name: "ZOIDS 1/100 " + base.name });
  expect(await imageHits(conflict, { grid, bank })).toHaveLength(3);
});

it("相同条码合并，同名无产品标识保留，翻版版本独立", () => {
  const jan = "4006381333931";
  const looks = gallery({ jan }, { jan }, { jan, version: "再版" }, { name: "未知" }, { name: "未知" });
  expect(new Set([...looks.values()].map(row => row.identity!.group)).size).toBe(4);
});

it("同一配色换底仍能区分不同颜色的模型", async () => {
  const color = (red: number, blue: number, bg: number) => {
    const grid = Buffer.alloc(192, bg);
    for (let y = 1; y < 7; y++) for (let x = 2; x < 6; x++) {
      grid.set([red, 30, blue], 3 * (y * 8 + x));
    }
    return grid;
  };
  const grid = color(220, 40, 15);
  const v = vector(1, 0), bank = new Map([["0", v], ["1", v]]);
  const grids = new Map([["0", color(40, 220, 250)], ["1", color(200, 45, 250)]]);
  expect((await imageHits(gallery({}, {}), { grid, grids, bank, vector: v }))[0].id).toBe("1");
});

it("重排前后顺序稳定，限制返回数并尊重取消信号", async () => {
  const looks = gallery(...Array.from({ length: 110 }, () => ({})));
  const v = vector(1, 1);
  const bank = new Map([...looks.keys()].map(id => [id, v]));
  const hits = await imageHits(looks, { vector: v, bank });
  expect(hits).toHaveLength(12);
  expect(await imageHits(new Map([...looks].reverse()), { vector: v, bank })).toEqual(hits);
  await expect(imageHits(looks, { vector: v, bank }, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
});

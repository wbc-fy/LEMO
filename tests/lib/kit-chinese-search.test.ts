import { expect, it, vi } from "vitest";
import { POST } from "../../src/app/api/search/kits/route";
import { catalogNote } from "../../src/lib/catalogNote.server";

it("世界树中文名、玩家昵称与装备在模型库和全站搜索中精确召回", async () => {
  const ids = ["auto07361125df9", "autoddd2c37052a", "auto71481829176",
    "auto376ac2b0b23", "autoac5e2e1d1b5", "auto8241237d74c"];
  const rows = ids.map(id => {
    const { brand, name, url } = catalogNote(id)!;
    return { id, brand, name, sourceUrl: url, updated: "1" };
  });
  rows.push({ ...rows[0], id: "auto000fd79e170", name: "BUSTER DOLL TANK" });
  rows.sort((a, b) => a.id.localeCompare(b.id));
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://localhost:19800");
  vi.stubGlobal("fetch", async (url: string) => Response.json({
    items: url.includes("/kit_tag_decisions/") ? [] : rows, totalPages: 1, totalItems: rows.length,
  }));
  try {
    for (const [keyword, expected] of [
      ["战术机娘", ids], ["拿着枪的战术科幻风机娘", ids], ["树屋世界树臭柚", ids.slice(0, 3)],
      ["臭鼬", ids.slice(0, 3)], ["斯库尔神射手暴风", [ids[4], ids[5]]], ["加姆撕裂者雪崩", [ids[1], ids[2]]], ["斯库尔", ids.slice(3)],
      ["狙击枪机娘", ids.slice(3)], ["突击步枪机娘", ids.slice(0, 3)],
      ["SKOLL TEMPEST", [ids[4], ids[5]]], ["重型护臂", [ids[0]]],
    ] as const) {
      for (const view of ["summary", "library"]) {
        const response = await POST(new Request("http://localhost/api/search/kits", {
          method: "POST", body: JSON.stringify({ view, keyword, page: 1, brand: "", grade: "", scale: "" }),
        }));
        const data = await response.json();
        expect(data.kind, keyword).toBe("exact");
        expect((data.facets ?? data.items).map((k: { id: string }) => k.id).sort(), keyword).toEqual([...expected].sort());
      }
    }
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

import "./fixtures/emptyKitReviews";
import { POST } from "../src/app/api/search/kits/route";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { GET } from "../src/app/api/kit-titles/route";
import { liveNotes } from "../src/lib/liveNotes.server";
import { matchesTitle, withKitTitle } from "../src/lib/kitTitles";
import { displayKitTitle } from "../src/lib/kitText";
import { kitReference } from "../src/lib/kitReferences";
import { matchesKit } from "../src/lib/kitMatching";

it("单品补译优先于只翻译了配色和品类的旧译表", () => {
  const kit = { id: "autode41dfb4314", brand: "Jada Toys", sourceUrl: "",
    name: "1:12 Dhalsim SDCC Special Color Action Figure" };
  const row = withKitTitle(kit, { [kit.id]: { ...kit, title: "1:12 达尔锡姆 SDCC 特别配色" } });
  expect(displayKitTitle(row)).toContain("达尔锡姆");
  for (const keyword of ["达尔锡姆", kit.name]) {
    expect(matchesKit(row, { keyword, grade: "", scale: "", brand: "" })).toBe(true);
  }
});

it("增量资料可直接更新，按厂商、原名、出处核对，列表不加载正文", async () => {
  const folder = await mkdtemp(join(tmpdir(), "kit-notes-"));
  vi.stubEnv("LEMO_SYNC_DIR", folder);
  const kit = { id: "auto12345678901", brand: "厂牌", name: "Orb II", sourceUrl: "https://example.org/2" };
  const note = { ...kit, title: "球形机甲二号", url: kit.sourceUrl,
    text: "球形机甲二号配有机械手臂，能在维修站中协助驾驶员装配背部推进器。" };
  try {
    expect(await liveNotes()).toEqual({});
    await mkdir(join(folder, "public-covers"));
    const path = join(folder, "public-covers/kit-notes.json");
    await writeFile(path, JSON.stringify({
      [kit.id]: note, auto12345678902: { ...note, url: "javascript:1" },
      auto12345678903: { ...note, url:"https://www.hpoi.net/hobby/1" },
      auto12345678904: { ...note, sourceUrl:"https://hpoi.net/hobby/2" },
    }));
    const data = await liveNotes();
    expect(Object.keys(data)).toEqual([kit.id]);
    const titles = await (await GET(new Request("http://localhost/api/kit-titles"))).json();
    expect(Object.keys(titles)).toEqual([kit.id]);
    expect(titles[kit.id]).not.toHaveProperty("text");
    const row = withKitTitle(kit, titles);
    expect(displayKitTitle(row)).toBe("球形机甲二号 · Orb II");
    expect(row.name).toBe(kit.name);
    expect(matchesTitle("球形机甲", titles)).toBe(true);
    for (const keyword of ["球形机甲", "Orb"]) {
      expect(matchesKit(row, { keyword, grade: "", scale: "", brand: "" })).toBe(true);
    }
    expect(kitReference(row, [], data[kit.id])?.text).toBe(note.text);
    for (const changes of [{ name: "Orb I" }, { brand: "别厂" }, { sourceUrl: "https://example.org/1" }]) {
      const changed = { ...kit, ...changes };
      expect(withKitTitle(changed, titles)).toBe(changed);
      expect(kitReference(changed, [], data[kit.id])?.specific).toBeFalsy();
    }
    vi.stubEnv("LEMO_PB_SERVER_URL", "http://localhost:19800");
    vi.stubGlobal("fetch", async () => Response.json({ items: [{ ...kit, updated: 1 }], totalItems: 1 }));
    const search = async () => (await POST(new Request("http://localhost/api/search/kits", {
      method: "POST", body: JSON.stringify({ keyword: "球形机甲", page: 1, brand: "", grade: "", scale: "" }),
    }))).json();
    expect(await search()).toEqual({ ids: [kit.id], total: 1 });
    // 新一批把相同译名分配给另一条记录，旧结果不能跨批次沿用。
    await writeFile(path, JSON.stringify({ auto12345678903: { ...note, name: "Orb III" } }));
    expect(await search()).toEqual({ ids: [], total: 0 });
    await writeFile(path, "{");
    expect(await liveNotes()).toEqual({});
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  }
});

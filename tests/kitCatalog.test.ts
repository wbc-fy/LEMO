import { expect, it } from "vitest";
import { catalogNote } from "../src/lib/catalogNote.server";
import entries from "../src/lib/kitCatalogNotes.json";
import { kitReference } from "../src/lib/kitReferences";
import { kitTitle } from "../src/lib/kitText";
import type { Kit } from "../src/lib/types";

it("单品资料按档案匹配，每款有独立中文正文和可追溯的来源", () => {
  const texts = new Set<string>();
  for (const [id, entry] of Object.entries(entries)) {
    const kit = { id, name: entry.name, brand: entry.brand, sourceUrl: entry.url };
    const ref = kitReference(kit, [], catalogNote(id));
    expect(ref?.specific, id).toBe(true);
    expect(kitTitle(kit.name).replaceAll("版", ""), id).toMatch(/[一-龥]/);
    expect(ref?.text, id).toMatch(/[一-龥]{2}/);
    expect(new URL(entry.url).protocol, id).toBe("https:");
    texts.add(entry.text.trim());
  }
  expect(texts.size).toBe(Object.keys(entries).length);
});

it("不把同名异厂、改名或旧版的介绍带给新档案，优先使用站内中文原文", () => {
  const id = "auto000fd79e170";
  const entry = catalogNote(id)!;
  const kit: Kit = { id, name: entry.name, brand: entry.brand };
  expect(kitReference(kit, [], entry)?.text).toContain("炎兔儿");
  expect(kitReference({ ...kit, brand: "其他厂商" }, [], entry)?.specific).toBeFalsy();
  expect(kitReference({ ...kit, name: kit.name + " 限定版" }, [], entry)?.specific).toBeFalsy();
  expect(kitReference({ ...kit, intro: "已有中文原文" }, [], entry)).toBeUndefined();
  expect(catalogNote("__proto__")).toBeUndefined();
});

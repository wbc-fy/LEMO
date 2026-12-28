import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { mockKits } from "../src/lib/mock/kits";
import { catalogNote } from "../src/lib/catalogNote.server";
import { kitReference } from "../src/lib/kitReferences";
import type { Kit } from "../src/lib/types";

const read = (path: string) => readFileSync(path, "utf8");
const migration = read("backend/pb_migrations/1800014900_retire_hpoi.js");
const originals = ["1799200000_domestic_models", "1799500000_verified_kit_catalog"]
  .flatMap(file => read("backend/pb_migrations/" + file + ".js").split("\n"))
  .filter(line => line.includes("www.hpoi.net/hobby/"))
  .map(line => JSON.parse(line.trim().replace(/,$/, "")) as Kit);

function apply(rows: Kit[]) {
  const saved: string[] = [];
  const app = {
    findRecordsByFilter(collection: string, _query: string, _sort: string, _limit: number, _offset: number,
      params: {id:string; old:string}) {
      expect(collection).toBe("kits");
      return rows.filter(k => k.id === params.id && k.sourceUrl === params.old).map(kit => ({
        id:kit.id,
        getString: (key:keyof Kit) => kit[key] ?? "",
        set(key:string, value:string) {
          expect(["sourceUrl","productType"]).toContain(key);
          Object.assign(kit, {[key]:value});
        },
      }));
    },
    save: (row:Kit) => saved.push(row.id),
  };
  runInNewContext(migration, {migrate:(up:(db:typeof app)=>void) => up(app)});
  return saved;
}

it("61 个原 ID 原位处理，介绍同步换源，无新出处则留空，重复迁移不再写入", () => {
  const rows = structuredClone(originals);
  expect(new Set(originals.map(k=>k.id)).size).toBe(61);
  expect(apply(rows)).toHaveLength(61);
  expect(apply(rows)).toEqual([]);
  expect(rows.filter(k => k.sourceUrl)).toHaveLength(27);
  for (const k of rows) {
    const source = k.sourceUrl || "";
    expect(source).not.toContain("hpoi");
    const note = catalogNote(k.id);
    const ref = kitReference(k, [], note);
    if (source) expect(ref?.url, k.id).toBe(source);
    else expect(note, k.id).toBeUndefined();
    const mock = mockKits.find(m => m.id === k.id);
    if (k.id.startsWith("cnmodel")) {
      expect(mock).toBeDefined();
      expect(mock?.sourceUrl ?? "").toBe(source);
    }
    if (note) expect(kitReference({...k,sourceUrl:""}, [], note)?.specific).toBeFalsy();
  }
});

it("不改管理员换过的链接，改版时不沿用原产品介绍，跳过不存在的记录", () => {
  const edited = {...originals[0], sourceUrl:"https://example.org/reviewed"};
  const renamed = {...originals.find(k=>k.id==="cnmodel00000013")!, name:"改版"};
  expect(apply([edited, renamed])).toEqual([renamed.id]);
  expect(edited.sourceUrl).toBe("https://example.org/reviewed");
  expect(renamed.sourceUrl).toBe("");
});

it("型号与价格任务不请求停用站点，历史报价留档不参与汇总", () => {
  for (const path of ["model-sync.mjs","lib/model-sources.mjs","price-tiers.mjs","lib/guide-retry.mjs"])
    expect(read("scripts/" + path)).not.toMatch(/hpoi|hp-audit\.json|catalogCny/i);
});

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { it, expect } from "vitest";
import { kitChangeForEdit, quickBinding } from "@lemo/cabinet/links";

const a = "kit:sitefixture0001";
const b = "kit:sitefixture0002";
const link = (id:string, modPartId:string) => ({id,modPartId});

it("更换带上读取时的行号，保留隐藏关联只提交行号，单条解除仍走原渠道", () => {
  const old = [link("x",a),link("other","part:sitefixture0002")];
  expect(kitChangeForEdit(old, "", [b])).toEqual({expected:["x"],next:b,keep:""});
  expect(kitChangeForEdit(old, "common", [])).toEqual({expected:["x"],next:"",keep:""});
  expect(kitChangeForEdit([], "", [a])).toEqual({expected:[],next:a,keep:""});
  expect(kitChangeForEdit(old, "", [a])).toBeUndefined();
  expect(kitChangeForEdit(old, "", [])).toBeUndefined();
  expect(kitChangeForEdit([link("x","hidden-kit:x"),link("y","hidden-kit:y")], "", ["hidden-kit:x"]))
    .toEqual({expected:["x","y"],next:"",keep:"x"});
  expect(() => kitChangeForEdit([], "", ["hidden-kit:y"])).toThrow();
  expect(() => kitChangeForEdit(old, "common", [a])).toThrow();
  expect(() => quickBinding("other", true, "common", [])).toThrow();
  expect(quickBinding("common", true, "common", [])).toBe("catalog");
});

it("迁移保留历史多关联，禁止新冲突且不影响备注、改件和无关文字更新，可回退", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE owned_models(id TEXT PRIMARY KEY,kitId TEXT, modelName TEXT);
      CREATE TABLE owned_model_parts(id TEXT PRIMARY KEY,ownedModelId TEXT,siteRef TEXT,note TEXT);
      INSERT INTO owned_models VALUES ('old','common','旧藏品'), ('new','','新藏品');
      INSERT INTO owned_model_parts VALUES ('a','old','kit:a',''),('b','old','kit:b','');`);
    const app = { db:() => ({newQuery:(sql:string) => ({execute:() => db.exec(sql)})}) };
    type Migration = (instance:typeof app) => void;
    let down!: Migration;
    runInNewContext(readFileSync("backend/pb_migrations/1800016100_cabinet_kit.js","utf8"), {
      migrate:(up:Migration, rollback:Migration) => {up(app);down=rollback;},
    });
    db.exec("UPDATE owned_models SET modelName='更新',kitId=kitId WHERE id='old'");
    expect(db.prepare("SELECT COUNT(*) AS n FROM owned_model_parts WHERE ownedModelId='old'").get()?.n).toBe(2);
    const insert = (id:string,parent:string,ref:string) => db.prepare("INSERT INTO owned_model_parts VALUES (?,?,?,'')").run(id,parent,ref);
    expect(() => insert("c","old","kit:c")).toThrow();
    insert("c","new","kit:c");
    insert("p","new","part:d");
    insert("n","new","");
    expect(() => insert("d","new","kit:d")).toThrow();
    expect(() => db.exec("UPDATE owned_models SET kitId='common' WHERE id='new'")).toThrow();
    expect(() => db.exec("UPDATE owned_model_parts SET siteRef='kit:d' WHERE id='p'")).toThrow();
    expect(() => db.exec("UPDATE owned_model_parts SET ownedModelId='new' WHERE id='a'")).toThrow();
    db.exec("DELETE FROM owned_model_parts WHERE id='c'; UPDATE owned_models SET kitId='common' WHERE id='new'");
    expect(() => insert("x","new","kit:x")).toThrow();
    down(app);
    insert("x","new","kit:x");
  } finally { db.close(); }
});

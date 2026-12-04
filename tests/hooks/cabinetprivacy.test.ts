/**
 * 公开展柜私有字段（backend/pb_hooks/cabinetprivacy.pb.js）离线契约。
 * schema 层把 price/note/buildLog 标 hidden（迁移 1797800000），enrich 钩子只向
 * 本人与超管 unhide；游客与其他账号必须拿不到，且任何身份都不得截断钩子链。
 */
import { describe, expect, it } from "vitest";
import { handlerOf, loadHook, makeApp, makeEnrichEvent, MockRecord } from "./_harness";

const FILE = "cabinetprivacy.pb.js";
const OWNER = "usr0000000001";
const PRIVATE = ["price", "note", "buildLog"];

/** 钩子只消费 auth 的 id / isSuperuser() / collection().name —— 按真实 JSVM 形状给最小 mock */
type AuthLike = { id: string; isSuperuser: () => boolean; collection: () => { name: string } };
const userAuth = (id: string): AuthLike => ({ id, isSuperuser: () => false, collection: () => ({ name: "users" }) });
const superAuth = (): AuthLike => ({ id: "su0000000001", isSuperuser: () => true, collection: () => ({ name: "_superusers" }) });

function privateRow(): MockRecord {
  return new MockRecord({
    id: "row0000000001",
    collection: "owned_models",
    data: { ownerId: OWNER, price: 1200, note: "私密备注", buildLog: ["制作日志"] },
  });
}

function enrich(auth: AuthLike | null) {
  const rec = privateRow();
  const { e, nextCount } = makeEnrichEvent({ app: makeApp(), record: rec, auth });
  handlerOf(loadHook(FILE), "onRecordEnrich", "owned_models")(e);
  return { rec, next: nextCount() };
}

describe("公开展柜私有字段：只向本人/超管恢复", () => {
  it("游客：三个字段都不恢复，且续链", () => {
    const { rec, next } = enrich(null);
    expect(rec.unhidden).toEqual([]);
    expect(next).toBe(1);
  });

  it("其他账号：同样只拿到公开字段", () => {
    const { rec, next } = enrich(userAuth("usr0000000002"));
    expect(rec.unhidden).toEqual([]);
    expect(next).toBe(1);
  });

  it("本人：恢复入手价、备注与制作日志", () => {
    const { rec, next } = enrich(userAuth(OWNER));
    expect(rec.unhidden).toEqual(PRIVATE);
    expect(next).toBe(1);
  });

  it("超管：运营代改可读全字段", () => {
    const { rec, next } = enrich(superAuth());
    expect(rec.unhidden).toEqual(PRIVATE);
    expect(next).toBe(1);
  });
});

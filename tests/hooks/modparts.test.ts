/**
 * M1-b 身份守卫（backend/pb_hooks/modparts.pb.js）离线契约测试。
 * 测真实钩子文件本体（harness 在 vm 沙箱里跑源码），不是抄一份出来测。
 * 覆盖面 = 可离线断言的四件事：盖身份 / 回滚归属 / 超管豁免 / 恒续链；
 * 真 DB 的越权 404、realtime 广播仍走 REST 探针。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const f = "modparts.pb.js";
const ADMIN_ID = "adm0000000001";
const OTHER_ID = "oth0000000001";

/** 请求体声称作者是别人（冒名投稿）的一行 */
function claimingOther(authorId: string) {
  return new MockRecord({
    collection: "mod_parts",
    data: { title: "探针改件", authorId, status: "draft", license: "online" },
  });
}

describe(`注册面：${f} 只占 Create/Update Request × mod_parts`, () => {
  it("两个 handler、tag 恰为 mod_parts（铁律②按 (事件,tag) 判，防与 guard/moderation 抢单注册）", () => {
    const h = loadHook(f);
    expect(h.hooks.map((x) => [x.event, x.tags])).toEqual([
      ["onRecordCreateRequest", ["mod_parts"]],
      ["onRecordUpdateRequest", ["mod_parts"]],
    ]);
    expect(h.routes).toHaveLength(0);
    expect(h.crons).toHaveLength(0);
  });
});

describe("create：服务端盖身份", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_parts");

  it("普通用户自带他人 authorId → 一律改写成申请人本人（决策1 开闸后的冒名防线）", () => {
    const rec = claimingOther(OTHER_ID);
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({ id: ADMIN_ID }, { id: "usr0000000001" }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe("usr0000000001");
    expect(rec.sets).toEqual([["authorId", "usr0000000001"]]);
    expect(nextCount()).toBe(1);
  });

  it("超管豁免：运营/ setup 可代他人建行（唯一身份重建通道）", () => {
    const rec = claimingOther(OTHER_ID);
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({}, { id: ADMIN_ID, superuser: true }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe(OTHER_ID);
    expect(rec.sets).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("匿名（钩子先于 API 规则执行）不改写、不报错，交给 createRule 拒", () => {
    const rec = claimingOther(OTHER_ID);
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: null });
    fn()(e);
    expect(rec.getString("authorId")).toBe(OTHER_ID);
    expect(nextCount()).toBe(1);
  });
});

describe("create：glbKey 前缀守卫（M1-c 职责二）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_parts");
  const ME = "usr0000000001";

  const withKey = (glbKey: string) =>
    new MockRecord({
      collection: "mod_parts",
      data: { title: "探针", authorId: ME, status: "draft", license: "online", glbKey },
    });

  it("本人前缀下的键放行，且照常盖 authorId", () => {
    const rec = withKey(`mod-parts/${ME}/abc123.glb`);
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
    expect(rec.getString("authorId")).toBe(ME);
  });

  it("空键放行（草稿可以先不带文件）", () => {
    const rec = withKey("");
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("写别人的前缀 → 抛错拒绝，**且不续链**（§八.20：拒绝分支无广播义务，续链等于照样入库）", () => {
    const rec = withKey("mod-parts/oth0000000001/stolen.glb");
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("前缀只写一半（mod-parts/ 根下）也算越界", () => {
    const rec = withKey("mod-parts/root.glb");
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("超管不受前缀约束（worker/运营代传他人文件是职能）", () => {
    const rec = withKey("mod-parts/oth0000000001/x.glb");
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({}, { id: ADMIN_ID, superuser: true }),
    });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

describe("update：glbKey 前缀复校（M1-c 职责二）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_parts");
  const ME = "usr0000000001";

  it("作者把自己行的键改成别人前缀 → 拒绝且不续链", () => {
    const rec = new MockRecord({
      id: "part000000001",
      collection: "mod_parts",
      data: { authorId: ME, glbKey: `mod-parts/oth0000000001/x.glb` },
      original: { authorId: ME, glbKey: `mod-parts/${ME}/old.glb` },
    });
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("本人前缀内的键改动放行，authorId 仍回滚", () => {
    const rec = new MockRecord({
      id: "part000000001",
      collection: "mod_parts",
      data: { authorId: OTHER_ID, glbKey: `mod-parts/${ME}/new.glb`, status: "published" },
      original: { authorId: ME, glbKey: `mod-parts/${ME}/old.glb`, status: "draft" },
    });
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(rec.getString("glbKey")).toBe(`mod-parts/${ME}/new.glb`);
    expect(rec.getString("authorId")).toBe(ME);
    expect(rec.getString("status")).toBe("published");
    expect(nextCount()).toBe(1);
  });
});

describe("update：authorId 不可改（改值续行静默回滚）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_parts");

  const row = () =>
    new MockRecord({
      id: "part000000001",
      collection: "mod_parts",
      data: { title: "改了标题", authorId: OTHER_ID, status: "published" },
      original: { title: "原标题", authorId: "usr0000000001", status: "draft" },
    });

  it("作者本人把归属转给别人 → 回滚成库里原值，其余字段照常生效", () => {
    const rec = row();
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({ id: "usr0000000001" }, { id: "usr0000000001" }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe("usr0000000001");
    expect(rec.getString("title")).toBe("改了标题"); // 静默回滚只针对归属，不误伤正常编辑
    expect(nextCount()).toBe(1);
  });

  it("管理员（isAdmin，非超管）同样回滚——身份重建不是运营职能", () => {
    const rec = row();
    const { e } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({ isAdmin: true }, { id: ADMIN_ID }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe("usr0000000001");
  });

  it("超管可重建归属", () => {
    const rec = row();
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({}, { id: ADMIN_ID, superuser: true }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe(OTHER_ID);
    expect(nextCount()).toBe(1);
  });
});

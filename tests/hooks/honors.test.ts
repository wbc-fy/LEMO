import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord } from "./_harness";

const grant = { owner: "designer", code: "certified", on: true };
const review = { ...grant, code: "work", part: "model", rev: 2, updated: "today" };

function setup(primary = "head", certified = false, flags = { isAdmin: true, isBanned: false }) {
  const { routes } = loadHook("honors.pb.js", { env: { ADMIN_USER_ID: primary } });
  const auth = authOf(flags, { id: "head" });
  const work = new MockRecord({ collection: "mod_parts", id: "model", data: {
    authorId: "designer", status: "published", rev: 2, updated: "today",
  } });
  const app = makeApp({
    byId: (collection, id) => collection === "mod_parts" ? work : id === auth.id ? auth : authOf({}, {id}),
    byFilter: (_table, _filter, _sort, _limit, _offset, params) =>
      certified && params.kind === "certified" ? [auth] : app.saved.filter(r => r.get("code") === params.kind),
  });
  function post(body: Record<string, unknown>) {
    return routes.find(r => r.method === "POST")!.fn(makeRouteEvent({app, auth, body}));
  }
  return { post, app, work };
}

describe("设计师荣誉与收录", () => {
  it("普通管理员、未绑定主管理员、被封禁或卸任的主管理员都不能颁发", () => {
    for (const {post, app} of [setup("other"), setup(""), setup("head",false,{isAdmin:false,isBanned:false}),
      setup("head",false,{isAdmin:true,isBanned:true})]) {
      expect(() => post(grant)).toThrow("仅主管理员");
      expect(app.saved).toHaveLength(0);
    }
  });
  it("头衔白名单、重复颁发幂等、记录颁发人", () => {
    const {post,app} = setup();
    expect(() => post({...grant,code:"admin"})).toThrow("无效");
    post(grant);
    post(grant);
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].get("issuer")).toBe("head");
  });
  it("只收录已认证作者当前版本的公开作品", () => {
    expect(() => setup().post(review)).toThrow("请先认证");
    const {post,app,work} = setup("head",true);
    expect(() => post({...review,rev:1})).toThrow("请重新审核");
    expect(() => post({...review,updated:"yesterday"})).toThrow("请重新审核");
    expect(() => post({...review,owner:"other"})).toThrow("请重新审核");
    work.set("status","hidden");
    expect(() => post(review)).toThrow("请重新审核");
    work.set("status","published");
    post(review);
    expect(app.saved[0].get("revision")).toBe(2);
  });
  it("撤销认证一并结束作品收录，保留独立荣誉", () => {
    const {post,app} = setup("head",true);
    post({...grant,on:false});
    expect(app.queries[0].sql).toContain("code IN ('certified','work')");
    expect(app.queries[0].sql).toContain("owner={:owner}");
  });
});

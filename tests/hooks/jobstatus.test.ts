import { expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord } from "./_harness";

function request(admin = false, history = false) {
  const route = loadHook("jobstatus.pb.js").routes.find((r) => r.path === "/api/lemo/job-status");
  if (!route) throw new Error("缺少服务端任务摘要路由");
  const job = new MockRecord({ id: "job1", collection: "upload_jobs", data: {
    partId: "part1", status: "failed", stage: "download", attempts: 2, originalBytes: 120,
    inputKey: "private-input", outputKey: "private-output", error: "HEAD 404 private detail",
  } });
  const scopes: Array<[string, Record<string, unknown>]> = [];
  const app = makeApp({
    byFilter: (_collection, filter, _sort, _limit, _offset, params) => {
      scopes.push([filter, params]);
      return [job];
    },
  });
  const auth = Object.assign(authOf({ isAdmin: admin }, { id: "u1" }), { collection: () => ({ name: "users" }) });
  const result = route.fn(makeRouteEvent({
    app, auth, query: history ? { mode: "history" } : { partId: "part1" },
  })) as { status: number; data: Record<string, unknown> };
  return { result, scopes };
}

it("作者摘要按服务端身份过滤，只返回白名单和分类错误", () => {
  const { result, scopes } = request();
  expect(result.status).toBe(200);
  expect(scopes).toEqual([["ownerId = {:owner} && partId = {:part}", { owner: "u1", part: "part1" }]]);
  expect(result.data).toEqual({
    ok: true,
    items: [{ id: "job1", partId: "part1", status: "failed", stage: "download", attempts: 2, updated: "", failKind: "missing_object" }],
  });
});

it("管理员看摘要可跨作者，个人统计仍按账号读取", () => {
  expect(request(true).scopes).toEqual([["partId = {:part}", { part: "part1" }]]);
  const { result, scopes } = request(true, true);
  expect(scopes).toEqual([["ownerId = {:owner}", { owner: "u1" }]]);
  expect(result.data).toEqual({ ok: true, items: [{ partId: "part1", status: "failed", originalBytes: 120 }] });
});

it("游客和加工账号不能调用站内摘要路由", () => {
  const route = loadHook("jobstatus.pb.js").routes[0];
  const app = makeApp({ byFilter: () => { throw new Error("拒绝应发生在数据库查询前"); } });
  const worker = Object.assign(authOf(), { collection: () => ({ name: "processing_workers" }) });
  expect(route.fn(makeRouteEvent({ app }))).toMatchObject({ status: 401 });
  expect(route.fn(makeRouteEvent({ app, auth: worker }))).toMatchObject({ status: 403 });
});

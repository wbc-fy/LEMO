/**
 * worker.pb.js job-retry 契约测试（B2 运营显式重试）
 * 断言物：准入（游客 401/其他作品 404/他集合拒绝）、状态闸（pending/running/succeeded/swept）、
 * 去重闸（同 part+inputKey 活跃任务）、failed 重置三字段 + attempts 保留、缺参/查无。
 */
import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord, type AppMock } from "./_harness";

const PATH = "/api/lemo/job-retry";

function jobRow(status: string, extra: Record<string, unknown> = {}): MockRecord {
  return new MockRecord({
    id: "job_1",
    collection: "upload_jobs",
    data: { ownerId: "u_owner", partId: "part_1", inputKey: "mod-parts/u_owner/x.glb", status, stage: "optimize", attempts: 2, error: "boom", ...extra },
  });
}

function call(app: AppMock, body: Record<string, unknown>, auth: MockRecord | null) {
  const h = loadHook("worker.pb.js");
  const route = h.routes.find((r) => r.method === "POST" && r.path === PATH);
  if (!route) throw new Error("job-retry 路由未注册");
  const model = auth && Object.assign(Object.create(auth), { collection: () => ({ name: auth.collection }) });
  return route.fn(makeRouteEvent({ app, auth: model, body })) as { status: number; data: Record<string, unknown> };
}

function appWith(job: MockRecord | undefined, dup: MockRecord[] = [], meAdmin = true): AppMock {
  return makeApp({
    byId: (coll, id) => {
      if (coll === "users" && id === "u_admin") return new MockRecord({ id: "u_admin", collection: "users", data: { isAdmin: meAdmin } });
      if (coll === "users" && id === "u_owner") return new MockRecord({ id, collection: "users" });
      return undefined;
    },
    byFilter: (coll, filter) => {
      if (coll === "upload_jobs") return filter === "id={:id}" ? job ? [job] : [] : dup;
      if (coll === "mod_parts") return [new MockRecord({ id: "part_1" })];
      return [];
    },
  });
}

describe("注册面", () => {
  it("GET asset-reference + POST job-retry", () => {
    const h = loadHook("worker.pb.js");
    expect(h.routes.map((r) => [r.method, r.path])).toEqual([
      ["GET", "/api/lemo/worker/asset-reference"],
      ["POST", PATH],
    ]);
  });
});

describe("准入", () => {
  it("游客 401", () => {
    expect(call(appWith(jobRow("failed")), { jobId: "job_1" }, null).status).toBe(401);
  });
  it("普通用户不能重试他人任务，也不获知任务存在", () => {
    expect(call(appWith(jobRow("failed"), [], false), { jobId: "job_1" }, authOf({}, { id: "u_admin" })).status).toBe(404);
  });
  it("他集合身份 403", () => {
    const app = makeApp({ byId: () => undefined });
    const auth = new MockRecord({ id: "worker_x", collection: "worker_accounts" });
    expect(call(app, { jobId: "job_1" }, auth).status).toBe(403);
  });
  it("作者能重试自己仍在使用的暂时失败文件，坏文件和超过次数被拒绝", () => {
    const auth = authOf({}, { id: "u_owner" });
    expect(call(appWith(jobRow("failed", { error: "OSS HEAD 失败 status=503 key=mod-parts/u_owner/x.glb" })), { jobId: "job_1" }, auth).status).toBe(200);
    expect(call(appWith(jobRow("failed", { error: "OSS HEAD 失败 status=404 key=mod-parts/u_owner/x.glb" })), { jobId: "job_1" }, auth).status).toBe(400);
    expect(call(appWith(jobRow("failed", { error: "invalid glTF" })), { jobId: "job_1" }, auth).status).toBe(400);
    expect(call(appWith(jobRow("failed", { attempts: 5 })), { jobId: "job_1" }, auth).status).toBe(400);
  });
  it("超管放行", () => {
    expect(call(appWith(jobRow("failed")), { jobId: "job_1" }, authOf({}, { id: "su", superuser: true })).status).toBe(200);
  });
});

describe("状态闸与去重闸", () => {
  it("缺 jobId 400 / 查无 404", () => {
    expect(call(appWith(jobRow("failed")), {}, authOf({}, { id: "u_admin" })).status).toBe(400);
    expect(call(appWith(undefined), { jobId: "ghost" }, authOf({}, { id: "u_admin" })).status).toBe(404);
  });
  it("pending/running 400 已在队列", () => {
    for (const st of ["pending", "running"]) {
      const res = call(appWith(jobRow(st)), { jobId: "job_1" }, authOf({}, { id: "u_admin" }));
      expect(res.status).toBe(400);
      expect(String(res.data.error)).toContain("队列");
    }
  });
  it("succeeded 400 只有失败可重试", () => {
    expect(call(appWith(jobRow("succeeded")), { jobId: "job_1" }, authOf({}, { id: "u_admin" })).status).toBe(400);
  });
  it("swept 400 指回重新上传", () => {
    const res = call(appWith(jobRow("swept")), { jobId: "job_1" }, authOf({}, { id: "u_admin" }));
    expect(res.status).toBe(400);
    expect(String(res.data.error)).toContain("重新上传");
  });
  it("同 part+inputKey 活跃任务 400 去重", () => {
    const res = call(appWith(jobRow("failed"), [jobRow("pending", { id: "job_2" })]), { jobId: "job_1" }, authOf({}, { id: "u_admin" }));
    expect(res.status).toBe(400);
    expect(String(res.data.error)).toContain("同文件");
  });
});

describe("failed 重置", () => {
  it("status=pending/stage=download/error 清空，attempts 保留", () => {
    const job = jobRow("failed");
    const app = appWith(job);
    const res = call(app, { jobId: "job_1" }, authOf({}, { id: "u_admin" }));
    expect(res.status).toBe(200);
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].getString("status")).toBe("pending");
    expect(app.saved[0].getString("stage")).toBe("download");
    expect(app.saved[0].getString("error")).toBe("");
    expect(app.saved[0].getInt("attempts")).toBe(2);
  });
});

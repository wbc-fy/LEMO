/**
 * worker.pb.js job-retry 契约测试（B2 运营显式重试）
 * 断言物：准入（游客 401/非管理员 403/他集合 401）、状态闸（pending/running/succeeded/swept）、
 * 去重闸（同 part+inputKey 活跃任务）、failed 重置三字段 + attempts 保留、缺参/查无。
 */
import { describe, expect, it } from "vitest";
import { authOf, loadHook, makeApp, makeRouteEvent, MockRecord, type AppMock } from "./_harness";

const PATH = "/api/lemo/job-retry";

function jobRow(status: string, extra: Record<string, unknown> = {}): MockRecord {
  return new MockRecord({
    id: "job_1",
    collection: "upload_jobs",
    data: { partId: "part_1", inputKey: "mod-parts/u1/x.glb", status, stage: "optimize", attempts: 2, error: "boom", ...extra },
  });
}

function call(app: AppMock, body: Record<string, unknown>, auth: MockRecord | null) {
  const h = loadHook("worker.pb.js");
  const route = h.routes.find((r) => r.method === "POST" && r.path === PATH);
  if (!route) throw new Error("job-retry 路由未注册");
  return route.fn(makeRouteEvent({ app, auth, body })) as { status: number; data: Record<string, unknown> };
}

function appWith(job: MockRecord | undefined, dup: MockRecord[] = [], meAdmin = true): AppMock {
  return makeApp({
    byId: (coll, id) => {
      if (coll === "upload_jobs" && id === "job_1") return job;
      if (coll === "users" && id === "u_admin") return new MockRecord({ id: "u_admin", collection: "users", data: { isAdmin: meAdmin } });
      return undefined;
    },
    byFilter: (coll) => (coll === "upload_jobs" ? dup : []),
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
  it("非管理员 403", () => {
    expect(call(appWith(jobRow("failed"), [], false), { jobId: "job_1" }, authOf({}, { id: "u_admin" })).status).toBe(403);
  });
  it("他集合身份（worker token 查 users 无行）401", () => {
    const app = makeApp({ byId: () => undefined });
    expect(call(app, { jobId: "job_1" }, authOf({}, { id: "worker_x" })).status).toBe(401);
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

describe("R-23：内部异常不回传 String(err)", () => {
  it("去重查询抛错 → 500 固定中文文案", () => {
    const app = makeApp({
      byId: (coll, id) => {
        if (coll === "upload_jobs" && id === "job_1") return jobRow("failed");
        if (coll === "users" && id === "u_admin") {
          return new MockRecord({ id: "u_admin", collection: "users", data: { isAdmin: true } });
        }
        return undefined;
      },
      byFilter: () => {
        throw new Error("mock: 查询崩溃");
      },
    });
    const res = call(app, { jobId: "job_1" }, authOf({ isAdmin: true }, { id: "u_admin" }));
    expect(res.status).toBe(500);
    expect(res.data.error).toBe("操作失败，请稍后重试");
    expect(String(res.data.error)).not.toContain("mock:");
  });
});
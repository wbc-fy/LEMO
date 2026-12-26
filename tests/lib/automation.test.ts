import { afterEach, expect, it, vi } from "vitest";
import { control, snapshot } from "@/features/admin/automation";

vi.mock("@/lib/agent/auth", () => ({
  bearerFrom: (req: Request) => req.headers.get("authorization")?.slice(7),
  pbBase: () => "http://127.0.0.1",
}));
vi.mock("node:net", () => ({
  createConnection: vi.fn(() => {
    throw Error("offline");
  }),
}));
import { createConnection } from "node:net";
import { GET, POST } from "@/app/api/admin/automation/route";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const url = "http://localhost/api/admin/automation";
const req = (key: string) =>
  new Request(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer test",
      "Content-Type": "application/json",
      "X-Lemo-Automation": "1",
    },
    body: JSON.stringify({ key, action: "run" }),
  });

it("未登录、非管理员、封禁和已撤权均无法接触宿主机", async () => {
  expect((await GET(new Request(url))).status).toBe(401);
  for (const flags of [
    { isAdmin: false },
    { isAdmin: true, isBanned: true },
    { isAdmin: true, isBanned: false, bannedUntil: "2099-01-01T00:00:00Z" },
  ]) {
    vi.stubGlobal("fetch", async () => Response.json(flags));
    expect((await POST(req("catalog"))).status).toBe(403);
  }
  expect(createConnection).not.toHaveBeenCalled();
});
it("禁止管理备份、拼入命令或传任意参数，未部署时诚实返回不可用", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ isAdmin: true, isBanned: false }));
  for (const id of ["images", "backup-retention", "release-archive", "market run", "worker"])
    expect((await POST(req(id))).status).toBe(400);
  expect(createConnection).not.toHaveBeenCalled();
  expect(control.safeParse({ key: "catalog", action: "pause", cmd: "invalid" }).success).toBe(false);
  expect((await POST(req("market"))).status).toBe(503);
  expect(createConnection).toHaveBeenCalledTimes(1);
});
it("快照只保留公开定义的字段，未知与零分开", () => {
  expect(snapshot.parse({ at: 1, tasks: [], secret: "private", errors: 0, inserted: null })).toEqual({
    at: 1,
    tasks: [],
    errors: 0,
    inserted: null,
  });
});

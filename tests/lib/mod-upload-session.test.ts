import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { signUploadForm } from "@/lib/oss";
import { deleteModPart, attachModPartModel, putGlbToOss, requestGlbTicket } from "@/lib/api/modparts/authoring";

const mock = vi.hoisted(() => ({ paired: false, owner: "alice", token: "t1", send: vi.fn(), update: vi.fn(), boot: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/config", async original => ({ ...await original<typeof import("@/lib/config")>(), get internationalEdition() { return !mock.paired; } }));
vi.mock("@/lib/api/core/site-routing", async original => ({
  ...await original<typeof import("@/lib/api/core/site-routing")>(), get sharedAccount() { return mock.paired; },
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: mock.boot, rk: () => null }));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => mock.owner,
  pb: () => ({ authStore: { token: mock.token, record: { id: mock.owner } }, collection: () => ({ update: mock.update, delete: mock.remove }) }),
}));

const file = new File(["model"], "原型.GLB");
const key = "mod-parts/alice/ticket-abc.glb";
const contentType = "model/gltf-binary";
function ticket() {
  return { ok: true, key, contentType, uploadUrl: "https://fixture.oss-cn-beijing.aliyuncs.com/",
    expiresAt: Math.floor(Date.now() / 1000) + 900,
    fields: { key, "Content-Type": contentType, "x-oss-forbid-overwrite": "true", policy: "p", Signature: "s", OSSAccessKeyId: "a" } };
}
beforeEach(() => {
  mock.paired = false;
  mock.boot.mockResolvedValue(true);
  vi.stubGlobal("fetch", mock.send);
  mock.owner = "alice";
  mock.token = "t1";
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it("删除旧改件的连接等待期内换号或重签，均须重新确认", async () => {
  mock.boot.mockImplementationOnce(async () => { mock.owner = "admin"; return true; });
  expect((await deleteModPart("work")).ok).toBe(false);
  mock.boot.mockImplementationOnce(async () => { mock.token = "t2"; return true; });
  expect((await deleteModPart("work")).ok).toBe(false);
  expect(mock.remove).not.toHaveBeenCalled();
  expect((await deleteModPart("work")).ok).toBe(true);
  expect(mock.remove).toHaveBeenCalledExactlyOnceWith("work");
});

it("绑定只接受当前会话已完成的原文件与原作品，网络失败可用同票重试", async () => {
  mock.send.mockResolvedValueOnce(Response.json(ticket())).mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const t = (await requestGlbTicket(file, "work")).data!;
  const link = (part = "work") => attachModPartModel(part, key, 2, undefined, undefined, t);
  expect((await link()).ok).toBe(false);
  expect((await putGlbToOss(t, new File(["other"], file.name))).ok).toBe(false);
  expect((await putGlbToOss({ ...t }, file)).ok).toBe(false);
  expect((await putGlbToOss(t, file)).ok).toBe(false);
  expect((await putGlbToOss(t, file)).ok).toBe(true);
  expect(mock.send).toHaveBeenCalledTimes(3);
  expect(mock.send.mock.calls[2][1]).toMatchObject({ credentials: "omit", redirect: "error" });
  expect((await link("other")).ok).toBe(false);
  mock.update.mockResolvedValueOnce({ rev: 3 });
  expect(await link()).toEqual({ ok: true, data: { rev: 3 } });
  mock.token = "t2";
  expect((await link()).ok).toBe(false);
  expect(mock.update).toHaveBeenCalledTimes(1);
});

it("签发和直传途中切换账号均不允许继续", async () => {
  mock.send.mockImplementationOnce(() => { mock.owner = "bob"; return Response.json(ticket()); });
  expect((await requestGlbTicket(file, "work")).ok).toBe(false);
  mock.owner = "alice";
  mock.send.mockResolvedValueOnce(Response.json(ticket())).mockImplementationOnce(() => {
    mock.token = "replacement";
    return new Response(null, { status: 204 });
  });
  const t = (await requestGlbTicket(file, "work")).data!;
  expect((await putGlbToOss(t, file)).ok).toBe(false);
  expect((await putGlbToOss(t, file)).ok).toBe(false);
  expect(mock.send).toHaveBeenCalledTimes(3);
});

it("过期、异主、错误类型和外站地址不能用于上传", async () => {
  for (const changed of [{ expiresAt: 1 }, { key: key.replace("alice", "bob") },
    { contentType: "model/stl" }, { uploadUrl: "https://example.invalid/" }, { fields: {} }]) {
    mock.send.mockResolvedValueOnce(Response.json({ ...ticket(), ...changed }));
    expect((await requestGlbTicket(file, "work")).ok).toBe(false);
  }
});

it("共享账号完整站仅接收当前会话签发的原站表单", async () => {
  mock.paired = true;
  const form = signUploadForm({ bucket: "fixture", endpoint: "oss-cn-beijing.aliyuncs.com", ak: "a", sk: "b" },
    key, contentType, file.size);
  const issue = async () => {
    mock.send.mockResolvedValueOnce(Response.json({ ok: true, ...form }));
    return (await requestGlbTicket(file, "work")).data!;
  };
  const first = await issue();
  expect(first.key).toBe(key);
  mock.token = "t2";
  expect((await putGlbToOss(first, file)).ok).toBe(false);
  expect(mock.send).toHaveBeenCalledTimes(1);
  const next = await issue();
  mock.send.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect((await putGlbToOss(next, file)).ok).toBe(true);
});

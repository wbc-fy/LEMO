import { afterEach, expect, it, vi } from "vitest";
import { modStorage, signModel } from "../../src/lib/server/r2";
import { createModelUpload } from "../../packages/mod-parts/model-upload";

afterEach(() => vi.unstubAllEnvs());
const endpoint = "https://" + "a".repeat(32) + ".r2.cloudflarestorage.com";
const key = "mod-parts/owner/ticket-123.stl";
function setup() {
  vi.stubEnv("R2_ENDPOINT", endpoint);
  vi.stubEnv("R2_MODS_BUCKET", "lemo-intl-mods");
  vi.stubEnv("R2_MODS_AK", "a".repeat(32));
  vi.stubEnv("R2_MODS_SK", "b".repeat(64));
  const store = modStorage();
  if (!store || store === "oss") throw Error();
  return store;
}

it("私有模型配置不全或错桶时拒绝签发，不回落 OSS", async () => {
  const store = setup();
  for (const name of ["R2_ENDPOINT", "R2_MODS_BUCKET", "R2_MODS_AK", "R2_MODS_SK"]) {
    vi.stubEnv(name, "");
    expect(modStorage()).toBeNull();
    setup();
  }
  vi.stubEnv("R2_MODS_BUCKET", "lemo-intl-media");
  expect(modStorage()).toBeNull();
  await expect(signModel(store, "../bad.stl")).rejects.toThrow();
  const link = new URL((await signModel(store, key)).url);
  expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(link.pathname).toBe("/lemo-intl-mods/" + key);
});

it("签名绑定字节数、类型和禁止覆盖，直传不带账号票；切号和换桶拒绝", async () => {
  const file = new File(["abc"], "a.stl");
  const contentType = "model/stl";
  const link = await signModel(setup(), key, { bytes: file.size, contentType });
  const ticket = { key, verifyUrl: (await signModel(setup(), key, "verify")).url, ok: true, contentType, method: "PUT", fields: {}, uploadUrl: link.url, expiresAt: link.expiresAt };
  let token = "user-one";
  const fetch = vi.fn(async (url, _init?: RequestInit) =>
    url === link.url ? new Response() : Response.json(ticket));
  const upload = createModelUpload({ strict: () => true, sessionUserId: () => "owner", tokenNow: () => token,
    remoteBoot: async () => true, businessApi: x => x, modModelExt: () => ".stl", modModelContentType: () => contentType,
    prefixOf: () => "mod-parts", fetch });
  const grant = (await upload.requestGlbTicket(file, "p")).data!;
  expect(grant).toBeDefined();
  expect((await upload.putGlbToOss(grant, file)).ok).toBe(true);
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: "PUT", credentials: "omit", redirect: "error",
    headers: { "Content-Type": contentType, "If-None-Match": "*" } });
  expect(upload.canAttachModel(grant, key, "p")).toBe(true);
  token = "next";
  expect(upload.canAttachModel(grant, key, "p")).toBe(false);
  expect((await upload.putGlbToOss(grant, file)).ok).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
  ticket.uploadUrl = link.url.replace("intl-mods", "intl-media");
  expect((await upload.requestGlbTicket(file)).ok).toBe(false);
});

it("PUT 成功但回执丢失，复核原票相同文件后恢复，拒绝换号、换作品或相同长度的错件", async () => {
  const contentType = "model/stl";
  const file = new File(["abc"], "a.stl");
  const store = setup();
  const link = await signModel(store, key, { bytes: file.size, contentType });
  const verifyUrl = (await signModel(store, key, "verify")).url;
  const ticket = { key, verifyUrl, ok: true, contentType, method: "PUT", fields: {}, uploadUrl: link.url, expiresAt: link.expiresAt };
  for (const mode of ["ok", "wrong", "switch"]) {
    let token = "one";
    let writes = 0;
    const fetch = vi.fn(async (url, init?: RequestInit) => {
      if (url === link.url) {
        if (++writes === 1) throw Error("回执丢失");
        return new Response(null, { status: 412 });
      }
      if (url === verifyUrl) {
        expect(init).toMatchObject({ method: "GET", credentials: "omit", redirect: "error" });
        if (mode === "switch") token = "two";
        return new Response(mode === "wrong" ? "xyz" : "abc", {
          headers: { "Content-Length": "3", "Content-Type": contentType },
        });
      }
      return Response.json(ticket);
    });
    const upload = createModelUpload({ strict: () => true, sessionUserId: () => "owner", tokenNow: () => token,
      remoteBoot: async () => true, businessApi: x => x, modModelExt: () => ".stl", modModelContentType: () => contentType,
      prefixOf: () => "mod-parts", fetch });
    const grant = (await upload.requestGlbTicket(file, "p")).data!;
    expect((await upload.putGlbToOss(grant, file)).ok).toBe(false);
    expect(upload.canAttachModel(grant, key, "p")).toBe(false);
    expect((await upload.putGlbToOss(grant, file)).ok).toBe(mode === "ok");
    expect(upload.canAttachModel(grant, key, "p")).toBe(mode === "ok");
    expect(upload.canAttachModel(grant, key, "other")).toBe(false);
    if (mode === "ok") expect((await upload.putGlbToOss(grant, file)).ok).toBe(true);
    expect(writes).toBe(2);
  }
});

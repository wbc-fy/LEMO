import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearUserCover, getCurrentUser, saveUserAvatarPreset, updateMyProfile, uploadUserAvatar, uploadUserCover } from "@/lib/api/users";
import { deriveAvatarCover } from "@/lib/api/core/media";
import { compressImageFile } from "@/lib/image";

const fixture = vi.hoisted(() => ({
  site: "s".repeat(15), owner: "a".repeat(15), token: "tool", update: vi.fn(), read: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({ sharedAccount: true }));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(), remoteBoot: async () => true,
}));
vi.mock("@/lib/image", () => ({ compressImageFile: vi.fn(async file => file) }));
vi.mock("@/lib/pocketbase", () => ({
  currentUserRecord: () => ({ id: fixture.site, name: "本地占位", handle: "lm_random" }),
  sessionUserId: () => fixture.site,
  toolUserId: () => fixture.owner,
  toolToken: () => fixture.token,
  toolPb: () => ({ collection: () => ({ update: fixture.update, getOne: fixture.read }) }),
  pb: () => ({ authStore: { token: "site" } }),
  toolPublic: () => ({ files: { getURL: ({ id }: {id:string}, name: string) => "https://tools.invalid/api/files/users/" + id + "/" + name } }),
}));
const profile = { id: fixture.owner, name: "原站名", handle: "original", avatar: "portrait.jpg", cover: "cover.webp" };
beforeEach(() => {
  fixture.token = "tool";
  fixture.read.mockResolvedValue(profile);
  fixture.update.mockResolvedValue(profile);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, isAdmin: false })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("本人资料取自国内，保留社区编号和权限，保存、换头像和封面都使用国内主键", async () => {
  const me = await getCurrentUser();
  expect(me).toMatchObject({ id: fixture.site, name: profile.name, handle: profile.handle, isAdmin: false });
  expect(me.avatar.url).toBe("https://tools.invalid/api/files/users/" + fixture.owner + "/portrait.jpg");
  expect(fixture.read.mock.calls[0][0]).toBe(fixture.owner);
  await updateMyProfile({ name: "原站名", bio: "", gender: "保密", region: "" }, fixture.site);
  await saveUserAvatarPreset({ gradient: ["#fff", "#000"], url: "https://untrusted.invalid" }, fixture.site);
  expect(fixture.update.mock.calls[1][1]).toEqual({ avatar: null, avatarStyle: { gradient: ["#fff", "#000"] } });
  const file = new File(["data"], "image.webp", { type: "image/webp" });
  await expect(uploadUserAvatar(file, fixture.site)).resolves.toContain("/portrait.jpg");
  await expect(uploadUserCover(file, fixture.site)).resolves.toContain("/cover.webp");
  await clearUserCover(fixture.site);
  expect(fixture.update).toHaveBeenCalledTimes(5);
  for (const [id] of fixture.update.mock.calls) expect(id).toBe(fixture.owner);
});

it("图片压缩期间更换令牌不能上传，编辑旧账号资料拒绝写入", async () => {
  vi.mocked(compressImageFile).mockImplementationOnce(async file => {
    fixture.token = "new";
    return file;
  });
  await expect(uploadUserAvatar(new File(["x"], "x.webp"), fixture.site)).rejects.toThrow();
  await expect(clearUserCover("wrong")).rejects.toThrow();
  expect(fixture.update).not.toHaveBeenCalled();
});

it("同步头像只接受工具端真实文件定位，拒绝任意 URL 和目录跳转", () => {
  for (const file of ["../secret", "https://other.invalid/a", "data:image/png;base64,xx"]) {
    expect(deriveAvatarCover({ avatarStyle: { sourceAvatar: { id: fixture.owner, file }, url: file } }).url).toBeUndefined();
  }
});

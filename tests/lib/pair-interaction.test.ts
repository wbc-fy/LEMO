// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { privatePicture } from "@/lib/api/privatePictures";
import { subscribeComments } from "@/lib/api/posts/comments";

const pair = vi.hoisted(() => {
  const client = (name: string) => ({
    authStore: { token: name },
    buildURL: (path: string) => "https://" + name + ".invalid" + path,
  });
  return {
    site: client("site"), tools: client("tools"), page: vi.fn(),
    tick: undefined as undefined | ((current: () => boolean) => Promise<void>),
  };
});
vi.mock("@/lib/pocketbase", () => ({ pb: () => pair.site, toolPb: () => pair.tools }));
vi.mock("@/lib/api/core/site-routing", async () => ({
  ...await import("@lemo/api-client/site-routing"), sharedAccount: true,
}));
vi.mock("@/lib/api/core", async original => ({
  ...await original<typeof import("@/lib/api/core")>(), remoteBoot: async () => true,
}));
vi.mock("@/lib/api/core/records", async original => ({
  ...await original<typeof import("@/lib/api/core/records")>(), listPage: pair.page,
}));
vi.mock("@/lib/api/core/site-refresh", () => ({
  watchSite(fn: typeof pair.tick) { pair.tick = fn; return () => { pair.tick = undefined; }; },
}));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); pair.tools.authStore.token = "tools"; });

it("审核相对路径按归属构造，绝对地址不能跨站借票，撤权后不显示迟到的图片", async () => {
  const call = vi.fn(async () => new Response("fixture", {headers: {"Content-Type":"image/png"}}));
  vi.stubGlobal("fetch", call);
  const signal = new AbortController().signal;
  const album = "/api/lemo/patrol/album/abc/preview.png";
  const post = "/api/files/posts/abc/post.jpg";
  for (const [path, name] of [[album, "tools"], [post, "site"]]) {
    const url = await privatePicture(path, signal);
    URL.revokeObjectURL(url);
    expect(call).toHaveBeenLastCalledWith(new URL("https://" + name + ".invalid" + path),
      expect.objectContaining({ headers:{Authorization:name}, credentials:"omit", redirect:"error" }));
  }
  await expect(privatePicture("https://site.invalid" + album, signal)).rejects.toThrow();
  await expect(privatePicture("https://tools.invalid" + post, signal)).rejects.toThrow();
  expect(call).toHaveBeenCalledTimes(2);
  const late = privatePicture(album, signal);
  pair.tools.authStore.token = "other";
  await expect(late).rejects.toThrow(/切换/);
});

it("长讨论复核已加载的旧页，移出首屏不算删除，真正删除才更新，换票中断交付", async () => {
  const dropped = vi.fn();
  const stop = await subscribeComments("target", vi.fn(), dropped, "post", () => ["older", "gone"]);
  const first = {items: [{id:"same"}], totalPages:2};
  pair.page.mockResolvedValueOnce(first).mockResolvedValueOnce(first)
    .mockResolvedValueOnce({items:[{id:"older"}]});
  await pair.tick!(() => true);
  await pair.tick!(() => true);
  expect(pair.page.mock.calls[2][3]).toMatchObject({fields:"id", filter:expect.stringContaining("older")});
  expect(dropped.mock.calls).toEqual([["gone"]]);
  let active = true;
  pair.page.mockResolvedValueOnce(first).mockImplementationOnce(() => { active = false; return {items:[]}; });
  await pair.tick!(() => active);
  expect(dropped).toHaveBeenCalledOnce();
  stop();
});

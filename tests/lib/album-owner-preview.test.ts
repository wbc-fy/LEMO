import { afterEach, expect, it, vi } from "vitest";
import { resolvePicture } from "@/lib/api/privatePictures";

const client = vi.hoisted(() => ({
  authStore: { token: "session-a" },
  files: { getToken: vi.fn() },
  buildURL: (path: string) => "https://pb.example.invalid" + path,
}));
vi.mock("@/lib/pocketbase", () => ({ pb: () => client }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("图集缩略图与原图同时验证文件和会话，长时间浏览或换账号重新取凭证", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { location: { href: "https://app.example.invalid/" } });
  const requests: string[][] = [];
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    requests.push([url.searchParams.get("token") ?? "", new Headers(init.headers).get("authorization") ?? ""]);
    return new Response("photo", {headers:{"content-type":"image/webp"}});
  });
  client.files.getToken.mockResolvedValueOnce("file-a").mockResolvedValueOnce("renew").mockResolvedValueOnce("file-b");
  const c = new AbortController();
  const read = (query = "") => resolvePicture("https://pb.example.invalid/api/files/owned_albums/id/a.webp"+query+"#lemo-review", c.signal);
  try {
    await Promise.all([read("?thumb=320x320"),read()]);
    await vi.advanceTimersByTimeAsync(60000);
    await read();
    client.authStore.token = "session-b";
    await read();
    expect(requests).toEqual([["file-a","session-a"],["file-a","session-a"],["renew","session-a"],["file-b","session-b"]]);
  } finally { c.abort(); }
});

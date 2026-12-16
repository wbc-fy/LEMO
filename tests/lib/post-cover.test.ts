import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { GET } from "../../src/app/api/post-cover/[id]/[file]/route";
import { parsePostRows } from "../../src/lib/api/posts/photos";

const id = "abc123456789xyz";
const file = "train_a7b8c9.webp";
const input = readFileSync("public/note-covers/train.webp");
const get = (name = file) => GET(new Request("http://localhost/"), {
  params: Promise.resolve({ id, file: name }),
});
const original = () => new Response(input, { headers: {
  "content-length": String(input.length), "content-type": "image/webp",
} });

afterEach(() => vi.unstubAllGlobals());

it("只处理标准 WebP 文件名，不接受路径或参数", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  for (const name of ["../a.webp", "a.webp?token=1", "a.gif", "x%2fy.webp"]) {
    expect((await get(name)).status).toBe(404);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it("相同封面合并请求，小图比原图小，命中后仍匿名确认可读", async () => {
  const fetcher = vi.fn().mockImplementationOnce(original)
    .mockImplementationOnce(original).mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const results = await Promise.all(Array.from({ length: 10 }, () => get()));
  expect(fetcher).toHaveBeenCalledTimes(1);
  const bytes = Buffer.from(await results[0].arrayBuffer());
  expect(bytes.length).toBeLessThan(input.length);
  expect(bytes.length).toBeLessThan(96 * 1024);
  expect((await sharp(bytes).metadata()).width).toBeLessThanOrEqual(480);
  expect((await get()).status).toBe(200);
  expect(fetcher.mock.calls[1][1].method).toBe("HEAD");
  expect((await get()).status).toBe(302);
});

it("回源过大或不可达时沿用文件直链", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { headers: {
    "content-type": "image/webp", "content-length": "9000000",
  } })).mockRejectedValueOnce(new Error("offline")));
  for (const name of ["large.webp", "offline.webp"]) {
    const response = await get(name);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/api/files/posts/" + id + "/" + name);
  }
});

it("列表使用真实记录 ID，详情图和原图保留原地址", () => {
  const [post] = parsePostRows([{ id, legacyId: "post_old", collectionId: "posts", collectionName: "posts",
    board: "广场", kind: "text", title: "测试封面", time: "2026-12-16", authorId: "test",
    lastReplyTime: "", authorName: "作者", views: 0, likes: 0, repliesCount: 0, photo: [file], covers: [] }]);
  expect(post.covers[0].url).toBe("/api/post-cover/" + id + "/" + file);
  expect(post.photoFull).toContain("/api/files/posts/" + id + "/" + file);
  expect(post.photoLg).toBe(post.photoFull);
});

it("协商缓存仅在源站确认可读后返回空体，撤回不可继续命中", async () => {
  const name = "cached.webp";
  vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(original).mockImplementationOnce(original)
    .mockResolvedValueOnce(new Response(null, { status: 404 })));
  const tag = (await get(name)).headers.get("etag")!;
  expect(tag).toBeTruthy();
  const conditional = () => GET(new Request("http://localhost/", { headers: { "if-none-match": "W/" + tag } }),
    { params: Promise.resolve({ id, file: name }) });
  const hit = await conditional();
  expect(hit.status).toBe(304);
  expect(hit.body).toBeNull();
  expect((await conditional()).status).toBe(302);
});

import { uploadBackup } from "../../services/backend-global/backup.mjs";
import { expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { mediaStore, reconcile } from "../../services/backend-global/media.mjs";

it("未配置清缓存权限时拒绝启动", () => {
  expect(() => mediaStore({})).toThrow();
});

it("只发授权的静态衍生图，状态变化前后复核，删除与清缓存失败可重试", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-thumbs-"));
  const id = "abcdefghijklmn1";
  const row = { id, rev: 1, license: "original", usageGrant: "print", status: "published",
    rightsPaused: false, rightsReview: "", effectPhotos: ["one.jpg", "secret.stl"] };
  const source = await sharp({ create: { width: 900, height: 800, channels: 3, background: "red" } })
    .withMetadata().jpeg().toBuffer();
  const read = vi.fn(async () => row);
  const image = vi.fn(async () => source);
  const store = vi.fn(async (_hash: string, _data?: Buffer) => {});
  const sync = () => reconcile(dir, store, id, read, image);
  try {
    for (const change of [{ status: "pending" }, { status: "hidden" }, { rightsPaused: true },
      { rightsReview: "match" }, { license: "online" }, { license: "display" }, { usageGrant: "" }]) {
      read.mockResolvedValueOnce({ ...row, ...change });
      await sync();
    }
    expect(image).not.toHaveBeenCalled();
    await sync();
    await sync();
    expect(store).toHaveBeenCalledTimes(1);
    const [hash, bytes] = store.mock.calls[0];
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(640);
    expect(meta.exif).toBeUndefined();
    row.status = "hidden";
    store.mockRejectedValueOnce(Error("purge"));
    await expect(sync()).rejects.toThrow("purge");
    await sync();
    expect(store.mock.calls.slice(-2)).toEqual([[hash], [hash]]);
    row.status = "published";
    store.mockImplementationOnce(async () => { row.status = "hidden"; });
    await sync();
    expect(store).toHaveBeenLastCalledWith(hash);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("备份拒绝明文和误配公开桶", async () => {
  const env = { R2_BUCKET: "lemo-intl-backup", R2_BACKUP_AK: "a".repeat(32), R2_BACKUP_SK: "b".repeat(64),
    R2_BACKUP_ENDPOINT: "https://" + "c".repeat(32) + ".r2.cloudflarestorage.com" };
  await expect(uploadBackup(env, Buffer.alloc(512))).rejects.toThrow();
  await expect(uploadBackup({ ...env, R2_BUCKET: "lemo-intl-media" },
    Buffer.from("HK01" + "a".repeat(512)))).rejects.toThrow();
});

it("删除对象后按裸地址和两个跨域来源精确清缓存，不接受 HTTP 200 的失败响应", async () => {
  const store = mediaStore({
    R2_ENDPOINT: "https://" + "1".repeat(32) + ".r2.cloudflarestorage.com",
    R2_MEDIA_BUCKET: "lemo-intl-media", R2_MEDIA_PUBLIC_URL: "https://media.lemo67.net",
    R2_MEDIA_AK: "2".repeat(32), R2_MEDIA_SK: "3".repeat(64),
    CF_ZONE_ID: "4".repeat(32), CF_PURGE_TOKEN: "5".repeat(40),
  });
  const remove = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request && input.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ success: false });
  });
  vi.stubGlobal("fetch", remove);
  try {
    const hash = "a".repeat(64);
    const url = "https://media.lemo67.net/mod-thumbs/" + hash + ".webp";
    await expect(store(hash)).rejects.toThrow("缓存清理未完成");
    expect(remove).toHaveBeenCalledTimes(2);
    expect((remove.mock.calls[0][0] as Request).method).toBe("DELETE");
    expect(JSON.parse(String(remove.mock.calls[1][1]?.body))).toEqual({ files: [
      { url }, { url, headers: { Origin: "https://lemo67.net" } },
      { url, headers: { Origin: "https://www.lemo67.net" } },
    ] });
  } finally { vi.unstubAllGlobals(); }
});

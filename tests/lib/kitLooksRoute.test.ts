import { it, expect, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GET } from "@/app/api/kits/similar/route";
import { resolveTags } from "@/lib/kitTags/model";
import { pictureBank } from "@/lib/knowledge/clip";
const { looks } = vi.hoisted(() => ({ looks: new Map() }));
vi.mock("@/lib/kitIndex.server", () => ({ kitIndex: async () => ({ looks }) }));
it("用既有 CLIP 文件检索，坏向量、错版本与撤图时不沿用旧关联，也不返回原始向量", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-looks-"));
  const folder = join(dir, "public-covers");
  await mkdir(folder);
  vi.stubEnv("LEMO_SYNC_DIR", dir);
  try {
    const a = "a".repeat(15),
      b = "b".repeat(15),
      c = "c".repeat(15);
    for (const id of [a, b, c])
      looks.set(id, {
        id,
        brand: id,
        key: "key",
        name: "测试",
        kind: "",
        files: [id],
        tags: resolveTags(id, "1", []),
      });
    const v = Buffer.alloc(512, 1).toString("base64");
    const path = join(folder, "clip-images.json");
    const read = async () =>
      (
        await GET(new Request("http://localhost/api/kits/similar?id=" + a))
      ).json();
    await writeFile(
      path,
      JSON.stringify({
        model: "36e679e65c2a2fead755ae21162091293ad37834",
        vectors: { [a]: v, [b]: v, [c]: "bad" },
      }),
    );
    const [first, second] = await Promise.all([pictureBank(), pictureBank()]);
    expect(first).toBe(second);
    const response = await read();
    expect(response.items).toMatchObject([
      { id: b, visual: true, verified: [] },
    ]);
    expect(JSON.stringify(response)).not.toContain(v);
    await writeFile(
      path,
      JSON.stringify({ model: "other", vectors: { [a]: v, [b]: v } }),
    );
    expect((await read()).items).toEqual([]);
    await rm(path);
    expect((await read()).items).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

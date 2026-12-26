import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/kits/trends/route";

it("热门趋势只接受完整且唯一的百款名单，换榜无须等待报价", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-hot-kits-"));
  vi.stubEnv("LEMO_PRICE_DIR", dir);
  try {
    const ids = Array.from({ length: 100 }, (_, i) => String(i).padStart(15, "0"));
    const publish = (data: string[]) => writeFile(join(dir, "hot-kits.json"), JSON.stringify(data));
    expect((await GET()).status).toBe(503);
    await publish(ids);
    expect(await (await GET()).json()).toEqual(ids);
    const rest = ids.slice(1);
    for (const invalid of [rest, [...rest, ids[1]], [...rest, "错误型号"], [...ids, "a".repeat(15)]]) {
      await publish(invalid);
      expect((await GET()).status).toBe(503);
    }
    const updated = [...rest, "b".repeat(15)];
    await publish(updated);
    expect(await (await GET()).json()).toEqual(updated);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

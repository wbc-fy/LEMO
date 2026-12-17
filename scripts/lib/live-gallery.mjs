import { readFileSync } from "node:fs";
import { join } from "node:path";
import { catalogSource, sources } from "../../src/lib/catalogRegistry.mjs";
import { hash } from "./kit-palette.mjs";

// 与 allCovers 相同的优先级。已有指针损坏时中止，避免用不完整清单覆盖旧索引。
export function liveGallery(root) {
  let digest;
  try {
    digest = readFileSync(join(root, "live.sha256"), "utf8").trim();
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error("增量图库版本无效");
  const raw = readFileSync(join(root, "live-" + digest + ".json"));
  if (hash(raw) !== digest) throw Error("增量图库摘要不符");
  const rows = JSON.parse(raw.toString());
  for (const [id, row] of Object.entries(rows)) {
    const source = catalogSource(row.page);
    if (
      !/^auto[a-f0-9]{11}$/.test(id) ||
      !row.name ||
      !row.brand ||
      !source ||
      sources[source][2] !== row.site ||
      !Array.isArray(row.gallery) ||
      !row.gallery.length ||
      [row.file, ...row.gallery].some(
        (f) =>
          typeof f !== "string" ||
          !f.startsWith(id + "-") ||
          !/^[a-z0-9]{15}-[a-f0-9]{20}\.(jpg|png|webp)$/.test(f),
      )
    )
      throw Error("增量图库来源或图片标识不符");
  }
  return rows;
}

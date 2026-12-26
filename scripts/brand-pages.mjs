import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  rmdirSync,
} from "node:fs";
import { join } from "node:path";
import { reader } from "./lib/player-reviews.mjs";
import { makerDigest } from "../src/lib/makerRelease.ts";
import { hash } from "./lib/kit-palette.mjs";
import { identify, channel, parseBrand } from "./lib/brand-pages.mjs";
const dir = process.env.LEMO_SYNC_DIR || ".model-sync";
function manifest(file, digest) {
  const b = readFileSync(join(dir, "public-covers", file));
  if (hash(b) !== digest) throw Error("图库摘要不一致");
  return JSON.parse(b.toString());
}
const base = readFileSync(
  new URL("../src/lib/publicKitCovers.ts", import.meta.url),
  "utf8",
).match(/coverDigest = "([a-f0-9]{64})"/)?.[1];
const catalog = {
  ...manifest("makers-" + makerDigest + ".json", makerDigest),
  ...manifest("catalog-gallery.json", base),
};
const plan = JSON.parse(readFileSync(join(dir, "knowledge-plan.json"), "utf8"));
const file = join(dir, "brand-pages.json");
mkdirSync(file + ".lock");
try {
  let rows = {};
  try {
    rows = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const save = () => {
    writeFileSync(file + ".tmp", JSON.stringify(rows), { mode: 0o600 });
    renameSync(file + ".tmp", file);
  };
  const work = new Map();
  for (const { id, priority, pictures, updated } of plan.rows) {
    const k = catalog[id];
    if (!priority || !pictures || !k || !channel(k)) continue;
    const prev = rows[id];
    if (
      prev?.key === identify(k) &&
      prev.updated === updated &&
      Date.now() - prev.time < 6 * 86400000
    )
      continue;
    const origin = new URL(k.page).origin;
    const group = work.get(origin) || [];
    group.push({ k, id, updated });
    work.set(origin, group);
  }
  await Promise.all(
    [...work].map(async ([origin, group]) => {
      let n = 0;
      try {
        const get = await reader(origin);
        for (const { k, id, updated } of group.slice(
          0,
          process.argv.includes("--backfill") ? 180 : 40,
        )) {
          let facts;
          try {
            facts = parseBrand(k, await get(k.page));
          } catch (e) {
            if (/^访问受限 (30[12378]|404|410)$/.test(e.message))
              rows[id] = { key: identify(k), time: Date.now(), updated };
            throw e;
          }
          rows[id] = { key: identify(k), time: Date.now(), updated, facts };
          if (++n % 10 === 0) save();
        }
      } catch (e) {
        console.warn(origin, e.message);
        process.exitCode = 1;
      }
      console.log(origin, n, group.length);
    }),
  );
  save();
  console.log("有效资料", Object.values(rows).filter((x) => x.facts).length);
} finally {
  rmdirSync(file + ".lock");
}

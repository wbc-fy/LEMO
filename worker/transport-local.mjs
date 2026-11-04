/**
 * M1-d worker —— 本地文件 transport（**只给 e2e 与离线排障用，不进生产路径**）
 * 与 transport-oss.mjs 同形（get/put），让队列逻辑与加工链在没有桶权限的环境里也能端到端验。
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export function makeLocalTransport({ inDir, outDir }) {
  const safe = (key) => {
    const p = resolve(inDir, key);
    if (!p.startsWith(resolve(inDir)) && !p.startsWith(resolve(outDir))) throw new Error("键越出本地沙箱: " + key);
    return p;
  };
  return {
    name: `local:${inDir}`,
    async get(key) {
      const p = safe(key);
      if (!existsSync(p)) throw new Error(`本地没有该对象: ${p}`);
      return new Uint8Array(readFileSync(p));
    },
    async put(key, bytes) {
      const p = join(resolve(outDir), key);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, bytes);
      return key;
    },
  };
}

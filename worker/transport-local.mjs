/**
 * M1-d worker —— 本地文件 transport（**只给 e2e 与离线排障用，不进生产路径**）
 * 与 transport-oss.mjs 同形（head/get/put），让队列逻辑与加工链在没有桶权限的环境里也能端到端验。
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export function makeLocalTransport({ inDir, outDir }) {
  const inRoot = resolve(inDir);
  const outRoot = resolve(outDir);
  // 读侧与写侧各自夹在自己的根里：get 的键来自任务行（超管可直造任意键），
  // put 的键由它派生，两侧都不该能用 ../ 走出沙箱
  const safeIn = (key) => {
    const p = resolve(inRoot, key);
    if (!p.startsWith(inRoot)) throw new Error("键越出本地沙箱（读）: " + key);
    return p;
  };
  const safeOut = (key) => {
    const p = resolve(outRoot, key);
    if (!p.startsWith(outRoot)) throw new Error("键越出本地沙箱（写）: " + key);
    return p;
  };
  return {
    name: `local:${inDir}`,
    async head(key) {
      const p = safeIn(key);
      if (!existsSync(p)) throw new Error(`本地没有该对象: ${p}`);
      return { size: statSync(p).size };
    },
    async del(key) {
      const p = safeIn(key);
      if (existsSync(p)) unlinkSync(p);
      return 204;
    },
    async get(key) {
      const p = safeIn(key);
      if (!existsSync(p)) throw new Error(`本地没有该对象: ${p}`);
      return new Uint8Array(readFileSync(p));
    },
    /** 运维用：列举输出目录下的对象（孤儿清理演练 / 测试） */
    async list(prefix = "") {
      const root = outRoot;
      const scan = (dir) => {
        if (!existsSync(dir)) return [];
        const out = [];
        for (const name of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, name.name);
          if (name.isDirectory()) out.push(...scan(full));
          else {
            const key = relative(root, full).split(sep).join("/");
            if (!prefix || key.startsWith(prefix)) {
              const st = statSync(full);
              out.push({ key, size: st.size, lastModified: st.mtime.toISOString() });
            }
          }
        }
        return out;
      };
      return scan(root);
    },
    async put(key, bytes) {
      const p = safeOut(key);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, bytes);
      return key;
    },
  };
}

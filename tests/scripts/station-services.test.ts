// @vitest-environment node
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { productScope } from "../../scripts/lib/product-scope.mjs";

const read = (file: string) => readFileSync(file, "utf8").replaceAll("\r", "");
const rules = (file: string) => read(file).split("\n").map(line => line.trim()).filter(line => line && !line.startsWith("#"));

it("Compose 从仓库根构建，加工上下文只开放实际运行源码和独立依赖清单", () => {
  const worker = read("docker-compose.yml").split("\n  worker:\n")[1].split(/\n  [\w-]+:\n/)[0];
  expect(worker).toMatch(/build:\s+(?:#[^\n]*\s+)?context: \.\s+dockerfile: worker\/Dockerfile/);
  expect(worker).toContain('profiles: ["worker"]');
  const image = rules("worker/Dockerfile");
  expect(image).toContain("WORKDIR /app/worker");
  expect(image).toContain("USER node");
  expect(image).toContain('CMD ["node", "index.mjs"]');
  expect(image.filter(x => /^(COPY|ADD) /.test(x))).toEqual([
    "COPY worker/package.json worker/package-lock.json ./",
    "COPY worker/*.mjs ./",
    "COPY services/model-worker/*.mjs /app/services/model-worker/",
  ]);
  const [ignore, ...only] = rules("worker/Dockerfile.dockerignore");
  expect(ignore).toBe("**");
  const entries = new Set(only.map(pattern => {
    expect(pattern).toMatch(/^!(?:worker\/package(?:-lock)?\.json|(?:worker|services\/model-worker)\/[a-z-]+\.mjs)$/);
    return pattern.slice(1);
  }));
  const lock = JSON.parse(read("worker/package-lock.json"));
  const manifest = JSON.parse(read("worker/package.json"));
  expect(manifest.dependencies).toEqual(lock.packages[""].dependencies);
  expect(manifest.scripts.start).toBe("node index.mjs");
  for (const name of ["worker/package.json", "worker/package-lock.json", "worker/index.mjs", "worker/task-child.mjs"]) {
    expect(entries.has(name), name).toBe(true);
  }
  // 使用模块的真实相对路径。跨过 worker 目录就不能假设能解析其 node_modules。
  for (const file of entries) {
    if (!file.endsWith(".mjs")) continue;
    for (const { fileName: spec } of ts.preProcessFile(read(file), true, true).importedFiles) {
      if (spec.startsWith("node:")) continue;
      if (spec.startsWith(".")) {
        const target = posix.join(posix.dirname(file), spec);
        expect(entries.has(target), file + " → " + spec).toBe(true);
      } else {
        expect(file).toBe("worker/codecs.mjs");
        expect(manifest.dependencies).toHaveProperty(spec);
      }
    }
  }
  for (const name of ["worker/", "services/model-worker/", "services/moderation/"]) {
    expect(rules(".dockerignore")).toContain(name);
  }
});

it("加工实现和兼容入口按同一服务核对，审核命令和判定协议覆盖两站", () => {
  for (const file of ["worker/index.mjs", "services/model-worker/index.mjs", "worker/codecs.mjs"]) {
    expect(productScope([file])).toMatchObject({ targets: ["worker"], unknown: [] });
  }
  for (const file of ["scripts/green-review.mjs", "scripts/lib/green-protocol.mjs",
    "services/moderation/green-review.mjs", "services/moderation/green-protocol.mjs"]) {
    expect(productScope([file])).toMatchObject({
      targets: expect.arrayContaining(["web-cn", "web-global", "community"]), unknown: [],
    });
  }
});

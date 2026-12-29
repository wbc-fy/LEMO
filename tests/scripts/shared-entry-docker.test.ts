import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("原站构建与独立运行层传入同一组共享账号公开参数，默认关闭", () => {
  const docker = readFileSync("Dockerfile", "utf8").replace(/\\\r?\n\s*/g, " ");
  const stages = docker.split(/^FROM .+ AS /m);
  const build = stages.find(stage => stage.startsWith("build\n") || stage.startsWith("build\r\n"));
  const runner = stages.find(stage => stage.startsWith("runner\n") || stage.startsWith("runner\r\n"));
  expect(build).toContain("RUN npm run build");
  expect(runner).toContain('CMD ["node", "server.js"]');
  for (const stage of [build!.split("RUN npm run build")[0], runner!]) {
    const lines = stage.split(/\r?\n/);
    for (const [key, fallback] of Object.entries({
      NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "0",
      NEXT_PUBLIC_LEMO_TOOL_PB_URL: "",
      NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN: "",
    })) {
      const arg = lines.indexOf("ARG " + key + "=" + fallback);
      expect(arg).toBeGreaterThanOrEqual(0);
      const assignments = lines.filter(line => line.startsWith("ENV ") && line.includes(key + "="));
      expect(assignments).toHaveLength(1);
      expect(lines.indexOf(assignments[0])).toBeGreaterThan(arg);
      expect(assignments[0].split(/\s+/)).toContain(key + "=$" + key);
    }
  }
});

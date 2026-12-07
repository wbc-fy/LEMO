/**
 * minSdk 23 兼容性静态门：Android 4.x-5.x 运行时没有 Java 9+ 的集合工厂等 API。
 * 本测试直接扫壳层 Java 源码，防止 `Set.of` 这类“JVM 单测通过、旧手机崩溃”的写法回流。
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "mobile", "android", "app", "src", "main", "java", "com", "lemo67", "app");
const FORBIDDEN = [
  /\bSet\.of\s*\(/,
  /\bList\.of\s*\(/,
  /\bMap\.of\s*\(/,
  /\bList\.copyOf\s*\(/,
  /\bMap\.copyOf\s*\(/,
  /\bObjects\.requireNonNullElse\s*\(/,
  /\bString\.repeat\s*\(/,
  /\bInputStream\.readAllBytes\s*\(/,
  /\bOptional\.isEmpty\s*\(/,
  /\bjava\.time\./,
];

function javaFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return javaFiles(full);
    return entry.name.endsWith(".java") ? [full] : [];
  });
}

describe("Android minSdk 23 兼容性", () => {
  it("壳层 Java 源码不使用 Java 9+ 集合工厂/API", () => {
    const files = javaFiles(SRC);
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const pattern of FORBIDDEN) {
        if (pattern.test(text)) hits.push(`${file}: ${pattern}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("variables.gradle 仍以 minSdk 23 / targetSdk 35 为基线", () => {
    const gradle = readFileSync(join(process.cwd(), "mobile", "android", "variables.gradle"), "utf8");
    expect(gradle).toContain("minSdkVersion = 23");
    expect(gradle).toContain("targetSdkVersion = 35");
  });
});

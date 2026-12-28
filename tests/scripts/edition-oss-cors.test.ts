import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

function plan(bucket: string, input: string) {
  return spawnSync(process.platform === "win32" ? "python" : "python3",
    ["-B", "scripts/edition-oss-cors.py", bucket], { input, encoding: "utf8", windowsHide: true });
}
const domestic = "<AllowedOrigin>https://lemo67.com</AllowedOrigin>";
const hk = "<AllowedOrigin>https://lemo67.net</AllowedOrigin>";
const rule = "<CORSRule>" + domestic + "<AllowedMethod>POST</AllowedMethod><AllowedMethod>PUT</AllowedMethod>" +
  "<AllowedHeader>content-type</AllowedHeader></CORSRule>";
const get = "<CORSRule>" + domestic + "<AllowedMethod>GET</AllowedMethod></CORSRule>";
const xml = "<CORSConfiguration>" + rule + get + "<ResponseVary>true</ResponseVary></CORSConfiguration>";

it.each(["photos", "mods"])("离线补齐 %s，保留已有规则，重复执行不再添加", bucket => {
  const result = plan(bucket, xml);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(rule + get);
  expect(result.stdout).toContain(rule.replace(domestic, hk).replace("<AllowedMethod>PUT</AllowedMethod>", ""));
  expect(result.stdout.includes(get.replace(domestic, hk))).toBe(bucket === "mods");
  expect(result.stdout).toContain("<ResponseVary>true</ResponseVary>");
  expect(plan(bucket, result.stdout).stdout).toBe(result.stdout);
});

it("不覆盖残缺规则，不扩散通配来源或已有的额外权限", () => {
  for (const input of ["", xml.replace(get, ""), xml.replace(domestic, "<AllowedOrigin>*</AllowedOrigin>"),
    xml.replace(get, get + rule.replace(domestic, hk))]) {
    const result = plan("mods", input);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
  }
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// 比对路由契约。构建散列、资源文件名和跨站响应头由部署环境决定。
export function routeContract(directory) {
  const read = file => JSON.parse(readFileSync(join(directory, file), "utf8"));
  const paths = read("app-path-routes-manifest.json");
  const { staticRoutes, dynamicRoutes, redirects, rewrites } = read("routes-manifest.json");
  assert.ok(Object.values(paths).includes("/kits") && Object.values(paths).includes("/api/kits/similar"),
    "构建缺少型号库或相似款接口");
  for (const routes of [staticRoutes, dynamicRoutes, redirects]) assert.ok(Array.isArray(routes));
  assert.ok(rewrites && typeof rewrites === "object");
  return { paths, staticRoutes, dynamicRoutes, redirects, rewrites };
}

export function assertRouteParity(domestic, international) {
  const expected = routeContract(domestic);
  const actual = routeContract(international);
  for (const key of Object.keys(expected))
    assert.deepStrictEqual(actual[key], expected[key], "两端路由不一致 " + key);
  return Object.keys(expected.paths).length;
}

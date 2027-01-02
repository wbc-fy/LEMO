// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { assertRouteParity } from "../../scripts/lib/route-parity.mjs";
import { catalogAccess, sessionAccess } from "@/lib/edition/access";
import { catalogRequest, searchPolicy } from "@/lib/api/kits/search-access";

const mode = vi.hoisted(() => ({ paired: false }));
vi.mock("@/lib/api/core/site-routing", () => ({ get sharedAccount() { return mode.paired; } }));

it.each([true, false])("目录来源、凭据、统计及离线关联按同一身份边界处理，配对 %s", paired => {
  mode.paired = paired;
  const id = "gallerykit00001";
  const request = new Request("https://fixture.invalid", { headers: { Authorization: "Bearer test" } });
  expect(catalogRequest(request, "library")).toBe(paired ? request : undefined);
  expect(catalogRequest(request, "library", true)).toBeUndefined();
  expect(catalogRequest(new Request(request.url), "library")).toBeUndefined();
  expect(catalogRequest(request, "summary")).toBeUndefined();
  expect(searchPolicy().recordDemand).toBe(!paired);
  expect(searchPolicy(request).withScores).toBe(false);
  expect(catalogAccess.acceptsKit("kit:" + id)).toBe(paired);
  expect(catalogAccess.acceptsKit("kit:bad")).toBe(false);
  expect(catalogAccess.forOwner("a.guest")).toBe(false);
  expect(catalogAccess.canUpload(undefined, ["part:" + id])).toBe(paired);
  expect(catalogAccess.canUpload(undefined, [id])).toBe(!paired);
  expect(catalogAccess.canUpload(undefined, [id, "part:" + id])).toBe(false);
  const rows = [{ownerId:"a",ownerHandle:"old"}, {ownerId:"b",ownerHandle:"now"}];
  expect(sessionAccess.ownCollections(rows, "a", "now")).toEqual(paired ? [{ownerId:"a",ownerHandle:"now"}] : rows);
  expect(sessionAccess.canEdit("old", "new")).toBe(!paired);
  expect(sessionAccess.canEdit("old", "old")).toBe(true);
});

it("构建核对允许跨站响应头不同，拦截路径、重定向和重写漂移", () => {
  const dirs = [0, 1].map(() => mkdtempSync(join(tmpdir(), "lemo-routes-")));
  try {
    const paths = { page: "/kits", route: "/api/kits/similar", detail: "/kits/[id]" };
    const rules = { staticRoutes: [], dynamicRoutes: [], redirects: [], rewrites: [] };
    const save = (dir: string, file: string, data: unknown) =>
      writeFileSync(join(dir, file + ".json"), JSON.stringify(data));
    for (const dir of dirs) {
      save(dir, "app-path-routes-manifest", paths);
      save(dir, "routes-manifest", { ...rules, headers: [dir] });
    }
    const compare = () => assertRouteParity(dirs[0], dirs[1]);
    expect(compare()).toBe(3);
    for (const key of Object.keys(rules)) {
      save(dirs[1], "routes-manifest", { ...rules, [key]: [{ page: "/other" }] });
      expect(compare).toThrow(key);
    }
    save(dirs[1], "routes-manifest", rules);
    save(dirs[1], "app-path-routes-manifest", { ...paths, detail: "/other" });
    expect(compare).toThrow("paths");
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  }
});

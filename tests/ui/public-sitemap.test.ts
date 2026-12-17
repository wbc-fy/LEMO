import { expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";

const index = vi.hoisted(() => ({ modPartsIndex: true }));
vi.mock("@/lib/config", () => ({ featureFlags: index }));
vi.mock("@/lib/api", () => ({ listModPartsPage: async () => ({
  parts: [{ id:"public", authorHandle:"maker" }], totalPages:1,
}) }));

it.each([true, false])("公开资料库始终可发现，改件目录和作品遵守同一开关 %s", async enabled => {
  index.modPartsIndex = enabled;
  const paths = (await sitemap()).map(entry => new URL(entry.url).pathname);
  expect(paths).toContain("/kits");
  expect(paths.includes("/mod-parts")).toBe(enabled);
  expect(paths.includes("/mod-parts/public")).toBe(enabled);
  expect(paths).not.toContain("/cabinet");
});

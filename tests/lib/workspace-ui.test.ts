import { expect, it } from "vitest";
import { resolveDrawerDrag, type DrawerLevel } from "@lemo/ui/drawerGesture";
import { resolveDrawerDrag as legacy } from "@/components/ui/drawerGesture";

it("旧入口直接复用公共抽屉判定", () => {
  expect(legacy).toBe(resolveDrawerDrag);
});

it("快速甩动仍需越过起步死区，速度恰好达标时换档", () => {
  const level: DrawerLevel = "open";
  expect(resolveDrawerDrag(level, 13, 0)).toBe("open");
  expect(resolveDrawerDrag(level, -14, 0)).toBe("full");
  expect(resolveDrawerDrag(level, 22, 40)).toBe("collapsed");
  expect(resolveDrawerDrag(level, 22, 41)).toBe("open");
});

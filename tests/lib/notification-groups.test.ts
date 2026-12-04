import { expect, it } from "vitest";
import { notificationGroups } from "../../src/features/notifications/notification-groups";
import type { NotificationItem } from "../../src/lib/api/notifications";

it("按本地日期与通知展示时间分组，保留失效记录，不修改分页顺序", () => {
  const makeItem = (id: string, time: string): NotificationItem => ({
    id, kind: "system", text: "测试通知", time, created: "2026-12-03 01:00:00.000Z", target: null,
  });
  const source = [
    makeItem("old", "2026-12-03T21:00:00"),
    makeItem("first", "2026-12-04T08:00:00"),
    makeItem("latest", "2026-12-04T09:00:00"),
  ];
  const groups = notificationGroups(source, new Date(2026, 11, 4, 10));
  expect(groups.map(({ label, items }) => [label, items.map(({ id }) => id)])).toEqual([
    ["今天", ["latest", "first"]], ["昨天", ["old"]],
  ]);
  expect(source.map(({ id }) => id)).toEqual(["old", "first", "latest"]);
  expect(groups[1].items[0].target).toBeNull();
});

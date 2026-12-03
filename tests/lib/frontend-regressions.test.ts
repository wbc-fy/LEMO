import { describe, expect, it } from "vitest";
import { getNotificationHref } from "../../src/lib/api/notifications";
import { notificationSchema } from "../../src/lib/schemas";
import { shouldSubmitOnEnter } from "../../src/lib/keyboard";
import { postFeedFilters } from "../../src/lib/api/posts/queries";

describe("首页频道筛选", () => {
  it("使用相同语义组合分类和作者/标题搜索", () => {
    expect(postFeedFilters("  RX-78  ", "机甲")).toEqual([
      expect.stringContaining("tags~"),
      '(title~"RX-78" || authorName~"RX-78")',
    ]);
  });
});

describe("评论输入", () => {
  it("输入法确认和 Shift+Enter 都保留给输入框", () => {
    const enter = { key: "Enter", shiftKey: false, nativeEvent: { isComposing: false, keyCode: 13 } };
    expect(shouldSubmitOnEnter(enter)).toBe(true);
    expect(shouldSubmitOnEnter({ ...enter, shiftKey: true })).toBe(false);
    expect(shouldSubmitOnEnter({ ...enter, nativeEvent: { isComposing: true, keyCode: 13 } })).toBe(false);
    expect(shouldSubmitOnEnter({ ...enter, nativeEvent: { isComposing: false, keyCode: 229 } })).toBe(false);
  });
});

describe("评论通知入口", () => {
  const base = { id: "notif", kind: "comment", text: "新评论", time: "2026-12-03", postId: "target-id" };

  it("保留旧评论通知的帖子链接并将改件评论指向改件评论区", () => {
    expect(getNotificationHref(notificationSchema.parse(base))).toBe("/posts/target-id#lm-comments");
    expect(getNotificationHref(notificationSchema.parse({ ...base, targetType: "" }))).toBe("/posts/target-id#lm-comments");
    expect(getNotificationHref(notificationSchema.parse({ ...base, targetType: "mod_part" })))
      .toBe("/mod-parts/target-id#lm-comments");
    expect(getNotificationHref(notificationSchema.parse({ ...base, postId: "" }))).toBeUndefined();
  });
});

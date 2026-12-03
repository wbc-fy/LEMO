import { describe, expect, it } from "vitest";
import { mergeChatMessages, startsChatTimeGroup } from "../../src/features/messages/chat-timeline";
import type { PrivateMessageRow } from "../../src/lib/types";

function message(id: string, created: string): PrivateMessageRow {
  return {
    id,
    created,
    senderId: "author",
    recipientId: "reader",
    text: "测试消息",
    read: false,
    deletedForSender: false,
    deletedForRecipient: false,
  };
}

describe("私信会话时间线", () => {
  it("按时间和 ID 合并历史及乱序实时事件，并去除发送回包的重复消息", () => {
    const newest = message("z", "2026-12-03 10:24:00.000Z");
    const sameTime = message("a", newest.created);
    const older = message("b", "2026-12-03 10:22:00.000Z");
    const merged = mergeChatMessages([newest], [sameTime, newest, older]);
    expect(merged.map(({ id }) => id)).toEqual(["b", "a", "z"]);
    expect(mergeChatMessages(merged, [newest])).toBe(merged);
  });

  it("首条消息、跨天或间隔达到五分钟时显示时间分组", () => {
    const previous = { created: "2026-12-03T10:24:00" };
    expect(startsChatTimeGroup(previous)).toBe(true);
    expect(startsChatTimeGroup({ created: "2026-12-03T10:28:59" }, previous)).toBe(false);
    expect(startsChatTimeGroup({ created: "2026-12-03T10:29:00" }, previous)).toBe(true);
    expect(startsChatTimeGroup({ created: "2026-12-04T00:01:00" }, { created: "2026-12-03T23:59:00" })).toBe(true);
  });
});

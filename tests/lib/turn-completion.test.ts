import { expect, it, vi } from "vitest";
import type PocketBase from "pocketbase";
import { completeAnswer } from "../../services/ai/chat/turn";
import { expGain } from "@lemo/mascot/level";

function setup() {
  const messages = { delete: vi.fn().mockRejectedValueOnce(new Error("已删除")) };
  const prefs = { getFirstListItem: vi.fn(), update: vi.fn(), create: vi.fn() };
  const pb = {
    collection: (name: string) => name === "agent_messages" ? messages : prefs,
    filter: vi.fn(() => "本人"),
  } as unknown as PocketBase;
  return { pb, messages, prefs };
}
const turn = { uid: "owner", isRegen: true, supersededIds: ["old", "older"], messageId: "", toolCount: 2 };

it("重新生成必须等新回答保存成功再移除旧回答，失败继续清理，不记奖励", async () => {
  const { pb, messages, prefs } = setup();
  await completeAnswer(pb, turn);
  expect(messages.delete).not.toHaveBeenCalled();
  await completeAnswer(pb, { ...turn, messageId: "saved" });
  expect(messages.delete.mock.calls).toEqual([["old"], ["older"]]);
  expect(prefs.getFirstListItem).not.toHaveBeenCalled();
});

it("正常对话只更新本人，奖励写入失败仍能结束请求", async () => {
  const { pb, prefs } = setup();
  prefs.getFirstListItem.mockResolvedValueOnce({ id: "pref", exp: 7, chatCount: 9 });
  prefs.update.mockRejectedValueOnce(new Error("离线"));
  await completeAnswer(pb, { ...turn, isRegen: false, supersededIds: [] });
  expect(pb.filter).toHaveBeenCalledWith("ownerId = {:u}", { u: "owner" });
  expect(prefs.update).toHaveBeenCalledWith("pref", expect.objectContaining({ exp: 7 + expGain(2), chatCount: 10 }));
  expect(prefs.create).not.toHaveBeenCalled();
});

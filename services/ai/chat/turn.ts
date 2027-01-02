import type PocketBase from "pocketbase";
import { expGain } from "@lemo/mascot/level";

// 仅在成功结算后调用，继续使用请求所属账号的客户端。
export async function completeAnswer(pb: PocketBase, {
  uid, isRegen, supersededIds, messageId, toolCount,
}: {
  uid: string;
  isRegen: boolean;
  supersededIds: readonly string[];
  messageId: string;
  toolCount: number;
}) {
  /* 重新生成成功：删除本轮问题之后的全部旧 assistant（与前端替换范围一致），
     历史里只留最新一条；新回答没落库则不删。 */
  if (supersededIds.length > 0 && messageId) {
    for (const id of supersededIds) {
      try {
        await pb.collection("agent_messages").delete(id);
      } catch {
        /* 旧回答已不在，忽略 */
      }
    }
  }
  /* 养成记账：亲密度+心情+累计对话（单人并发=1，读改写安全；失败不挡对话）。
     重新生成不算新对话，不刷亲密度/次数，避免连点刷级。 */
  if (!isRegen) {
    try {
      const prefs = pb.collection("agent_preferences");
      let pref: { id: string; exp?: number; chatCount?: number } | null = null;
      try {
        pref = await prefs.getFirstListItem(pb.filter("ownerId = {:u}", { u: uid }));
      } catch {
        pref = null;
      }
      const gain = expGain(toolCount);
      const now = new Date().toISOString();
      if (pref) {
        await prefs.update(pref.id, {
          exp: (pref.exp ?? 0) + gain,
          mood: "happy",
          chatCount: (pref.chatCount ?? 0) + 1,
          lastInteractAt: now,
        });
      } else {
        await prefs.create({ ownerId: uid, exp: gain, mood: "happy", chatCount: 1, lastInteractAt: now });
      }
    } catch {
      /* 养成记账失败不挡对话 */
    }
  }
}

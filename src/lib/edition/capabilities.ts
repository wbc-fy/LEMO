import { toolsOnly } from "@/lib/api/core/site-routing";
import { pairingRequested } from "./product";
import { domesticEdition } from "@/lib/config";

// 只负责产品裁剪。服务端授权、用户状态和原有功能开关仍须逐项检查。
// 未配对的国内构建也要限制写入，不能把两个条件合并成同一个区域判断。
export const capabilities = {
  get assistantChat() { return !toolsOnly; },
  get communityPages() { return !toolsOnly; },
  get communityPosts() { return !toolsOnly; },
  get communityDrafts() { return !toolsOnly; },
  get socialProfile() { return !toolsOnly; },
  get memberPartPublishing() { return !toolsOnly; },
  get showSharedServiceNotice() { return pairingRequested(); },
  get managePairing() { return domesticEdition; },
  get editNotes() { return !domesticEdition; },
  get communityFeed() { return !toolsOnly; },
  get communitySearch() { return !toolsOnly; },
  get discussion() { return !toolsOnly; },
  get follow() { return !toolsOnly; },
  get guestbook() { return !toolsOnly; },
  get mascotInteraction() { return !toolsOnly; },
  get messageInbox() { return !toolsOnly; },
  get reactions() { return !toolsOnly; },
  get socialNotifications() { return !toolsOnly; },
  get guestbookWrite() { return !domesticEdition; },
  get privateMessages() { return !domesticEdition; },
  get reply() { return !domesticEdition; },
  get stickers() { return !domesticEdition; },
};

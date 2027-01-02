import { sharedAccount } from "../api/core/site-routing";
import { pb, toolToken } from "../pocketbase";

export const conversationSession = {
  pb: () => pb(),
  toolToken: () => toolToken(),
  sharedAccount: () => sharedAccount,
};

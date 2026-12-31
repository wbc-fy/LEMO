import { configuredRoutes, sharedAccount } from "@/lib/api/core/site-routing";
import { createChatRequest } from "../../../../services/ai/chat/request";

export const {readChatRequest,resolvePageContext} = createChatRequest(sharedAccount, () => configuredRoutes()?.pb.tools);

import { createConversationStore, type UiMessage as Message } from "@lemo/mascot/conversation";
import { businessApi } from "@/lib/edition/business";
import { readAgentState } from "./readState";
export type { AgentState } from "./readState";
import { pb, toolToken } from "@/lib/pocketbase";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { cabinetClient, cabinetOwner, checkedRead } from "@/lib/api/cabinet/identity";
import { readCabinet } from "@/lib/agent/cabinet";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { normalizeClientCitations, type CitationSource } from "@/lib/knowledge/citation-types";
import { uid } from "@/lib/utils";
import { mascotReact } from "@/features/mascot/mascotStore";
import { readEntryContext } from "./entry";

export type { ConversationRow, ToolCard } from "@lemo/mascot/conversation";
export type UiMessage = Message<CitationSource>;

export const useAgentStore = createConversationStore<CitationSource>({
  pb: () => pb(), toolToken: () => toolToken(), sharedAccount: () => sharedAccount,
  cabinetSummary: keyword => checkedRead(() =>
    readCabinet(cabinetClient(), cabinetOwner(pb().authStore.record?.id ?? ""), keyword)),
  businessApi: path => businessApi(path), uid: prefix => uid(prefix),
  timeoutSignal: ms => timeoutSignal(ms),
  normalizeClientCitations: raw => normalizeClientCitations(raw),
  readEntryContext: () => readEntryContext(), readAgentState: () => readAgentState(),
  mascotReact: (mood, ms) => mascotReact(mood, ms),
});

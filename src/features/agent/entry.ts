import { storageKeys } from "@/lib/config";
import { readEntryContext as read } from "@lemo/mascot/entry";

export type { EntryContext } from "@lemo/mascot/entry";
export const readEntryContext = () => read(storageKeys.agentEntry);

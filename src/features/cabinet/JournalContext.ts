"use client";

import { createContext } from "react";
import type { OwnedModel, User } from "@/lib/types";
import type { CabinetDataApi } from "./useCabinetData";
import type { useJournal } from "./useJournal";

export type Ctx = ReturnType<typeof useJournal> & {
  pendingIds?: string[];
  references?: (OwnedModel | import("@/lib/types").VirtualCollectible)[];
  updateStage: (ids: string[]) => Promise<void>;
  stage: string[];
  owner: User;
  data: CabinetDataApi;
  own: boolean;
};
export const JournalContext = createContext<Ctx | null>(null);

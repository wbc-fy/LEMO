import { createAgentProgress } from "@lemo/mascot/progress";
import { businessApi } from "@/lib/edition/business";
import { pb } from "@/lib/pocketbase";
import { recordPetTap } from "@/lib/api/growth";

export type { AgentState } from "@lemo/mascot/progress";
export const { tapLevel, rewardTap, readAgentState, watchTapLevel } = createAgentProgress(
  () => pb(), path => businessApi(path), () => recordPetTap(),
);

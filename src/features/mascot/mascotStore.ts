import { createMascotStore } from "@lemo/mascot/store";
import { storageKeys } from "@/lib/config";

export type { MascotMood, MascotPos } from "@lemo/mascot/store";
export const { useMascotStore, mascotReact, MASCOT_WELCOMED_KEY } = createMascotStore(storageKeys);

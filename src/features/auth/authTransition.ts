import type { User } from "@/lib/types";
import {
  clearedForIdentityChange as clearIdentity,
  type AuthSnapshot as Snapshot,
} from "@lemo/auth/authTransition";

export type AuthSnapshot = Snapshot<User>;
export const clearedForIdentityChange = clearIdentity<User>;

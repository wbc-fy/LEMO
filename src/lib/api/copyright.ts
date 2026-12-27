import { pb } from "@/lib/pocketbase";

export function copyrightRequest<T>(body: Record<string, unknown>) {
  return pb().send<T>("/api/lemo/copyright", { method: "POST", body, requestKey: null });
}
export type StrikeHistory = { count: number; partsUntil: number; allUntil: number };
export type RightsNotice = { seq: number; caseId: string; message: string; created: number; seen: number };
export type Inbox = {
  notices: RightsNotice[];
  pending: number;
  overdue: number;
  files: number;
  history: StrikeHistory;
};

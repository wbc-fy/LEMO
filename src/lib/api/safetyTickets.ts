import { pb } from "@/lib/pocketbase";

const path = "/api/lemo/safety";

export function submitSafetyTicket<T>(body: object) {
  return pb().send<T>(path, { method: "POST", body, requestKey: null });
}

export function reviewSafetyTickets<T>(body: object) {
  return pb().send<T>(path + "/review", { method: "POST", body, requestKey: null });
}

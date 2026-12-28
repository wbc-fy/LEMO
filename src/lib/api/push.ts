import { pb } from "@/lib/pocketbase";

export type Channels = { inbox: boolean; activity: boolean };
type Update = { endpoint: string } & ((Channels & { previous?: string; remove?: boolean }) | { remove: true });

function device(body: Update | { endpoint: string; status: true }) {
  return pb().send<Channels>("/api/lemo/push/device", { method: "POST", body, requestKey: null });
}

export function getDeviceChannels(endpoint: string) {
  return device({ endpoint, status: true });
}

export function changeDeviceChannels(body: Update) {
  return device(body);
}

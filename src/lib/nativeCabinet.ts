import { apiConfig } from "./config";

type State = { state?: "queued" | "missing" | "done" };
type Capacitor = {
  isPluginAvailable?: (name: string) => boolean;
  nativePromise: (plugin: string, method: string, data: object) => Promise<State | undefined>;
};

export function cabinetBridge() {
  if (typeof window === "undefined" || apiConfig.backend === "mock" || !navigator.userAgent.includes("LemoAndroid/")) return;
  const cap = (window as Window & { Capacitor?: Capacitor }).Capacitor;
  if (!cap?.isPluginAvailable?.("CabinetQueue")) return;
  return (op: string, data: object = {}) => cap.nativePromise("CabinetQueue", "submit", { ...data, op });
}

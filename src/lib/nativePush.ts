type Device = { available: boolean; allowed: boolean; changed?: boolean; endpoint?: string };
type Native = { nativePromise: (name: string, method: string, params: object) => Promise<Device> };

export function androidBridge() {
  if (typeof window === "undefined" || !navigator.userAgent.includes("LemoAndroid/")) return null;
  const cap = (window as Window & { Capacitor?: Native }).Capacitor;
  return cap?.nativePromise ? (method: "status" | "subscribe" | "bind" | "disable", data = {}) =>
    cap.nativePromise("LemoPush", method, data) : null;
}

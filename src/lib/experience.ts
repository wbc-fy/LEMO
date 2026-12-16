const key = "lemo.experience.v1";
export const defaults = { liveAlerts: false, hideAds: false, saver: false, continuous: true, quiet: false, diagnostics: false };
export type Preferences = typeof defaults;

export function preferences(): Preferences {
  const result = { ...defaults };
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}");
    for (const field of Object.keys(defaults) as (keyof Preferences)[]) {
      if (typeof raw?.[field] === "boolean") result[field] = raw[field];
    }
  } catch { /* 存储受限时使用默认值 */ }
  return result;
}

export function setPreference(field: keyof Preferences, value: boolean) {
  localStorage.setItem(key, JSON.stringify({ ...preferences(), [field]: value }));
  window.dispatchEvent(new Event("lemo:preferences"));
}

export function watchPreferences(sync: () => void) {
  const storage = (event: StorageEvent) => {
    if (!event.key || event.key === key) sync();
  };
  window.addEventListener("storage", storage);
  window.addEventListener("lemo:preferences", sync);
  sync();
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("lemo:preferences", sync);
  };
}

export function conserveData() {
  const connection = (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean }
  }).connection;
  return preferences().saver || navigator.onLine === false || !!connection?.saveData ||
    ["slow-2g", "2g"].includes(connection?.effectiveType ?? "");
}

export function reactionFeedback(button: HTMLElement, active: boolean) {
  if (preferences().quiet || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  button.querySelector("svg")?.animate?.(
    [{ scale: 1 }, { scale: active ? 1.36 : .8 }, { scale: .96 }, { scale: 1 }],
    { duration: active ? 300 : 180, easing: "ease-out" }
  );
}

import { create } from "zustand";

/** 桌宠表情状态（与 public/mascot/<state>.webp 一一对应） */
export type MascotMood =
  | "idle"
  | "greet"
  | "happy"
  | "wink"
  | "proud"
  | "wow"
  | "shy"
  | "thinking"
  | "answer"
  | "confused"
  | "sleep"
  | "guide";

export type MascotPos = { x: number; y: number; edge?: "left" | "right" };

export function createMascotStore(storageKeys: {
  mascotPos: string;
  mascotEnabled: string;
  mascotWelcomed: string;
}) {
  const POS_KEY = storageKeys.mascotPos;
  const ENABLED_KEY = storageKeys.mascotEnabled;
  const MASCOT_WELCOMED_KEY = storageKeys.mascotWelcomed;

  function readPos(): MascotPos | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw) as MascotPos;
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null;
      return {x:p.x, y:p.y, edge:p.edge==="left" || p.edge==="right" ? p.edge : undefined};
    } catch {
      return null;
    }
  }

  function readEnabled(): boolean {
    if (typeof window === "undefined") return true;
    try { return window.localStorage.getItem(ENABLED_KEY) !== "0"; }
    catch { return true; }
  }

  type MascotStore = {
    mood: MascotMood;
    agentMood: string | null;
    composer: HTMLElement | null;
    /** null = 默认侧挂锚点（CSS right/bottom）；有值 = 用户拖过的 left/top 像素 */
    pos: MascotPos | null;
    enabled: boolean;
    bubble: string | null;
    setMood: (m: MascotMood) => void;
    setPos: (p: MascotPos | null) => void;
    setEnabled: (v: boolean) => boolean;
    setBubble: (t: string | null) => void;
  };

  const useMascotStore = create<MascotStore>((set) => ({
    mood: "idle",
    agentMood: null,
    composer: null,
    pos: readPos(),
    enabled: true,
    bubble: null,
    setMood: (mood) => set({ mood }),
    setPos: (pos) => {
      if (typeof window !== "undefined") {
        try {
          if (pos) window.localStorage.setItem(POS_KEY, JSON.stringify(pos));
          else window.localStorage.removeItem(POS_KEY);
        } catch { /* 禁用本地存储时仍可在当前会话拖动 */ }
      }
      set({ pos });
    },
    setEnabled: (enabled) => {
      set({ enabled });
      try {
        window.localStorage.setItem(ENABLED_KEY, enabled ? "1" : "0");
        return true;
      } catch {
        // 浏览器禁止存储时，当前会话仍能收起或唤回。
        return false;
      }
    },
    setBubble: (bubble) => set({ bubble }),
  }));

  // Zustand 用 getInitialState 水合服务端 HTML。初始快照保持一致，
  // 本地偏好只写入实时状态，避免刷新后设置开关仍显示服务端默认值。
  if (typeof window !== "undefined" && !readEnabled()) {
    useMascotStore.setState({ enabled: false });
  }

  let revertTimer = 0;
  /** 对话表情只覆盖对话页，流式生成期间由请求负责结束。 */
  function mascotReact(agentMood: string | null, ms = 2600) {
    useMascotStore.setState({ agentMood });
    if (typeof window === "undefined") return;
    window.clearTimeout(revertTimer);
    if (agentMood && ms > 0) {
      revertTimer = window.setTimeout(() => useMascotStore.setState({ agentMood: null }), ms);
    }
  }
  return { useMascotStore, mascotReact, MASCOT_WELCOMED_KEY };
}

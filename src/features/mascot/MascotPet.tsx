"use client";

/**
 * 小乐桌宠：全站侧挂、可拖拽、位置记忆。
 * 状态机纯前端（不调 AI）；对话页通过 mascotReact 联动表情。
 * 隐藏规则：全屏路由（复用 isFullscreenRoute）+ 登录页 + 软键盘弹起 + 用户关闭。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { featureFlags, isFullscreenRoute, mascotConfig } from "@/lib/config";
import { cn } from "@/lib/utils";
import MascotBubble from "./MascotBubble";
import { MASCOT_WELCOMED_KEY, mascotReact, useMascotStore } from "./mascotStore";

const SLEEP_AFTER_MS = mascotConfig.sleepAfterMs;
const DRAG_THRESHOLD = mascotConfig.dragThresholdPx;
const HINT = mascotConfig.hintText;

export default function MascotPet() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const mood = useMascotStore((s) => s.mood);
  const pos = useMascotStore((s) => s.pos);
  const enabled = useMascotStore((s) => s.enabled);
  const bubble = useMascotStore((s) => s.bubble);
  const setPos = useMascotStore((s) => s.setPos);
  const setEnabled = useMascotStore((s) => s.setEnabled);
  const setBubble = useMascotStore((s) => s.setBubble);
  const setMood = useMascotStore((s) => s.setMood);

  const [mounted, setMounted] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [tap, setTap] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const sleepTimer = useRef(0);
  const hintRef = useRef(false);

  useEffect(() => setMounted(true), []);

  /* 软键盘：useKeyboardInset 写 html 上的 CSS 变量，这里观察变量值决定隐藏 */
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const v = parseFloat(getComputedStyle(root).getPropertyValue("--lemo-keyboard-inset")) || 0;
      setKeyboardOpen(v > 0);
    };
    sync();
    const ob = new MutationObserver(sync);
    ob.observe(root, { attributes: true, attributeFilter: ["style"] });
    return () => ob.disconnect();
  }, []);

  const clamp = useCallback((x: number, y: number) => {
    const el = rootRef.current;
    const w = el?.offsetWidth ?? 88;
    const h = el?.offsetHeight ?? 88;
    const cs = getComputedStyle(document.documentElement);
    const nav = parseFloat(cs.getPropertyValue("--lemo-bottomnav-h")) || 60;
    const safe = parseFloat(cs.getPropertyValue("--lemo-bottom-safe")) || 0;
    const mobile = window.matchMedia("(max-width: 959px)").matches;
    const reserve = mobile ? nav + safe + 8 : 8;
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - reserve)),
    };
  }, []);

  /* 待机休眠 + 唤醒 */
  const armSleep = useCallback(() => {
    window.clearTimeout(sleepTimer.current);
    sleepTimer.current = window.setTimeout(() => {
      const s = useMascotStore.getState();
      if (s.mood === "idle") s.setMood("sleep");
    }, SLEEP_AFTER_MS);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    armSleep();
    return () => window.clearTimeout(sleepTimer.current);
  }, [mounted, armSleep, mood]);

  /* 首次进入欢迎气泡（一次） */
  useEffect(() => {
    if (!mounted) return;
    if (window.localStorage.getItem(MASCOT_WELCOMED_KEY)) return;
    window.localStorage.setItem(MASCOT_WELCOMED_KEY, "1");
    setMood("greet");
    setBubble(mascotConfig.welcomeText);
    const t = window.setTimeout(() => {
      setBubble(null);
      const s = useMascotStore.getState();
      if (s.mood === "greet") s.setMood("idle");
    }, 6000);
    return () => window.clearTimeout(t);
  }, [mounted, setBubble, setMood]);

  /* 表情图按需预载（首屏只加载 idle） */
  useEffect(() => {
    if (!mounted) return;
    const t = window.setTimeout(() => {
      for (const n of ["greet", "happy", "thinking", "answer", "confused", "guide", "sleep"]) {
        const img = new Image();
        img.src = `/mascot/${n}.webp`;
      }
    }, 1500);
    return () => window.clearTimeout(t);
  }, [mounted]);

  /* 视口变化时把拖过的位置重新夹回可视区 */
  useEffect(() => {
    const onResize = () => {
      const p = useMascotStore.getState().pos;
      if (p) setPos(clamp(p.x, p.y));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clamp, setPos]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".lm-mascot__close")) return;
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
    el.setPointerCapture(e.pointerId);
    setMood(useMascotStore.getState().mood === "sleep" ? "idle" : useMascotStore.getState().mood);
    armSleep();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    d.moved = true;
    setDragPos(clamp(d.ox + dx, d.oy + dy));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.id !== e.pointerId) return;
    if (d.moved) {
      const el = rootRef.current;
      const r = el?.getBoundingClientRect();
      setPos(clamp(r?.left ?? d.ox, r?.top ?? d.oy));
      setDragPos(null);
      return;
    }
    setDragPos(null);
    setTap(true);
    window.setTimeout(() => setTap(false), 200);
    mascotReact("happy", 1200);
    router.push("/agent");
  };

  const onPointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    armSleep();
    const s = useMascotStore.getState();
    if (s.mood === "sleep") s.setMood("idle");
    if (e.pointerType === "mouse" && !s.bubble && s.mood === "idle") {
      hintRef.current = true;
      setBubble(HINT);
    }
  };

  const onPointerLeave = () => {
    if (hintRef.current) {
      hintRef.current = false;
      setBubble(null);
    }
  };

  if (!featureFlags.mascot || !mounted || !enabled) return null;
  const hidden =
    isFullscreenRoute(pathname) ||
    pathname.startsWith("/login") ||
    mascotConfig.hideRoutes.some((p) => pathname === p || pathname.startsWith(p + "/")) ||
    keyboardOpen;
  if (hidden) return null;

  const placed = dragPos ?? pos;
  return (
    <div
      ref={rootRef}
      className={cn(
        "lm-mascot",
        placed && "lm-mascot--placed",
        placed && placed.x < 240 && "lm-mascot--left",
        dragRef.current?.moved && "lm-mascot--drag",
        tap && "lm-mascot--tap",
        mood === "sleep" && "lm-mascot--sleep",
      )}
      style={placed ? { left: placed.x, top: placed.y } : undefined}
      role="button"
      tabIndex={0}
      aria-label="小乐桌面宠物，点击打开模型助手"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
        setDragPos(null);
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          router.push("/agent");
        }
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-mascot__img" src={`/mascot/${mood}.webp`} alt="" draggable={false} />
      {bubble ? <MascotBubble text={bubble} /> : null}
      <button
        type="button"
        className="lm-mascot__close"
        aria-label="收起小乐桌宠"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setEnabled(false);
        }}
      >
        ×
      </button>
    </div>
  );
}
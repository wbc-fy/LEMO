"use client";

/**
 * 小乐桌宠：全站侧挂、可拖拽、位置记忆。
 *
 * 2026-12-02 站长口令改版：待机点击不再立刻跳 /agent，而是先给一次可爱反馈——
 * 随机表情（happy/greet/answer/guide）+ 随机台词气泡 + 爱心粒子 + 小跳一下；
 * 气泡里「聊两句」进对话、「收起」收桌宠（触屏没有 hover，关闭入口必须可达）。
 * 拖拽仍按 6px 判别；拖动结束不触发反馈。
 *
 * 全站显示，用户可随时收起，软键盘弹起时临时避让。
 * 位置：默认右侧探身；有悬浮按钮时向上避让，避免覆盖「添加藏品」。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { featureFlags, isFullscreenRoute, mascotConfig, storageKeys } from "@/lib/config";
import { cn } from "@/lib/utils";
import MascotBubble from "./MascotBubble";
import { useMascotStore, type MascotMood, type MascotPos } from "./mascotStore";

const SLEEP_AFTER_MS = mascotConfig.sleepAfterMs;
const DRAG_THRESHOLD = mascotConfig.dragThresholdPx;
/** 待机点击随机表情池：都带「开心」语义，避免点出 confused 像报错 */
const TAP_MOODS: MascotMood[] = ["happy", "greet", "answer", "guide"];
const REACT_BUBBLE_MS = 5_200;
/** 沿扇面分配落点，只在触发时取随机值，避免重渲染改变飞行轨迹。 */
function makeHearts(id: number, left = "50%", top = "48%") {
  const particles = [0, -1, 1, -0.5, 0.5, -0.8, 0.8].map((lane, i) => {
    const spark = i >= 5;
    const x = lane * (34 + Math.random() * 14) + Math.random() * 10 - 5;
    const rise = 86 - Math.abs(lane) * 36 + Math.random() * 18;
    return {
      spark,
      style: {
        "--fly-x": x + "px",
        "--fly-y": -rise + "px",
        "--tilt": x * 0.65 + "deg",
        fontSize: i === 0 ? 23 : (spark ? 9 : 13) + Math.random() * 6,
        animationDelay: (spark ? 40 : i * 42) + Math.random() * 30 + "ms",
        animationDuration: (spark ? 480 : 880) + Math.random() * 230 + "ms",
      } as React.CSSProperties,
    };
  });
  return { id, left, top, particles };
}
/** 表情图分两档预载：1.5s 后只补最常用的一张（约 47KB），其余等首次接触再取。
 *  以前无条件预载 7 张约 342KB，等于每个访客每次进站都白拉一批装饰图；
 *  仅预载点击反馈需要的 happy，其他表情在首次交互时加载。 */
const EAGER_STATES = ["happy"] as const;
const LAZY_STATES = ["greet", "thinking", "answer", "confused", "guide", "sleep"] as const;

function preloadStates(names: readonly string[]) {
  for (const n of names) {
    const img = new Image();
    img.src = `/mascot/${n}.webp`;
  }
}

type Bubble = { kind: "hint" | "react"; text: string };

export default function MascotPet() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const mood = useMascotStore((s) => s.mood);
  const pos = useMascotStore((s) => s.pos);
  const enabled = useMascotStore((s) => s.enabled);
  const setPos = useMascotStore((s) => s.setPos);
  const setEnabled = useMascotStore((s) => s.setEnabled);
  const setMood = useMascotStore((s) => s.setMood);

  const [mounted, setMounted] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const sync = () => setPaused(document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [tap, setTap] = useState(false);
  const [bursts, setBursts] = useState<ReturnType<typeof makeHearts>[]>([]);
  const burstId = useRef(0);
  const scatter = useCallback((left?: string, top?: string) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const burst = makeHearts(++burstId.current, left, top);
    setBursts((prev) => [...prev.slice(-2), burst]);
  }, []);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  /** 收起后的唤回胶囊：15s 内可在原地把桌宠叫回来（站长反馈「关了找不到」） */
  const [recall, setRecall] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const sleepTimer = useRef(0);
  const bubbleTimer = useRef(0);
  const moodTimer = useRef(0);
  const recallTimer = useRef(0);
  const prevPath = useRef(pathname);

  /* 挂载时机（2026-12-07 首屏性能批）：桌宠是装饰层，不进首屏关键路径。等首帧绘制
     完成后在主线程空闲时再挂——此前挂载即渲染 + 读 localStorage + 挂 4 个监听器 +
     请求表情图，全部挤在水合窗口里。慢机/长任务时最多等 2s，不会永久不出现。 */
  useEffect(() => {
    let idleId: number | undefined;
    let timer: number | undefined;
    const activate = () => {
      setMounted(true);
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === "function") {
      idleId = ric(activate, { timeout: 2_000 });
      return () => {
        if (idleId !== undefined) cic?.(idleId);
      };
    }
    timer = window.setTimeout(activate, 1_200);
    return () => window.clearTimeout(timer);
  }, []);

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

  const clamp = useCallback((x: number, y: number, edge?: MascotPos["edge"]) => {
    const el = rootRef.current;
    const w = el?.offsetWidth ?? 88;
    const h = el?.offsetHeight ?? 88;
    const cs = getComputedStyle(document.documentElement);
    const nav = parseFloat(cs.getPropertyValue("--lemo-bottomnav-h")) || 60;
    const safe = parseFloat(cs.getPropertyValue("--lemo-bottom-safe")) || 0;
    const mobile = window.matchMedia("(max-width: 959px)").matches;
    const reserve = mobile ? nav + safe + 8 : 8;
    const right = Math.max(0, document.documentElement.clientWidth - w);
    const fab = document.querySelector(".lm-fab")?.getBoundingClientRect();
    const bottom = edge==="right" && fab?.width ? Math.min(fab.top-8,window.innerHeight-reserve) : window.innerHeight-reserve;
    return {
      edge,
      x: edge==="left" ? 0 : edge==="right" ? right : Math.max(0,Math.min(x,right)),
      y: Math.min(Math.max(8, y), Math.max(8, bottom - h)),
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

  /** 冒泡：ms=0 表示常驻（悬停提示），由相应事件收起 */
  const showBubble = useCallback((kind: Bubble["kind"], text: string, ms: number) => {
    setBubble({ kind, text });
    window.clearTimeout(bubbleTimer.current);
    if (ms > 0) bubbleTimer.current = window.setTimeout(() => setBubble(null), ms);
  }, []);

  const revertMoodAfter = useCallback((next: MascotMood, ms: number) => {
    window.clearTimeout(moodTimer.current);
    moodTimer.current = window.setTimeout(() => {
      const s = useMascotStore.getState();
      if (s.mood === next) s.setMood("idle");
    }, ms);
  }, []);

  /** 待机点击：可爱反馈（表情 + 台词 + 爱心 + 小跳），不离开当前页 */
  const react = useCallback((left?: string, top?: string) => {
    const s = useMascotStore.getState();
    const sleeping = s.mood === "sleep";
    const kit = document.querySelector<HTMLElement>("main[data-kit-reaction]")?.dataset.kitReaction;
    const line = kit ?? (sleeping
      ? mascotConfig.wakeText
      : mascotConfig.tapLines[Math.floor(Math.random() * mascotConfig.tapLines.length)]);
    const nextMood: MascotMood = sleeping ? "greet" : TAP_MOODS[Math.floor(Math.random() * TAP_MOODS.length)];
    s.setMood(nextMood);
    revertMoodAfter(nextMood, REACT_BUBBLE_MS);
    showBubble("react", line, REACT_BUBBLE_MS);
    scatter(left, top);
    setTap(true);
    window.setTimeout(() => setTap(false), 220);
    armSleep();
  }, [armSleep, revertMoodAfter, scatter, showBubble]);

  /* 爱心粒子播完即卸 */
  useEffect(() => {
    if (!bursts.length) return;
    const t = window.setTimeout(() => setBursts([]), 1_400);
    return () => window.clearTimeout(t);
  }, [bursts]);

  /* 换页收起气泡 */
  useEffect(() => {
    if (prevPath.current === pathname) return;
    prevPath.current = pathname;
    window.clearTimeout(recallTimer.current);
    setRecall(false);
    setBubble(null);
  }, [pathname]);

  useEffect(() => {
    if (!enabled) setBubble(null);
    else setRecall(false);
  }, [enabled]);


  /* 表情图预载（首屏只加载 idle）：挂载后等主线程空闲补最常用的一张；
     其余在首次指针接触/点击时才取，弱网下不抢首屏带宽。 */
  useEffect(() => {
    if (!mounted) return;
    let idleId: number | undefined;
    let timer: number | undefined;
    const run = () => preloadStates(EAGER_STATES);
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === "function") idleId = ric(run, { timeout: 3_000 });
    else timer = window.setTimeout(run, 3_000);
    return () => {
      if (idleId !== undefined) cic?.(idleId);
      if (timer) window.clearTimeout(timer);
    };
  }, [mounted]);

  const lazyPreloaded = useRef(false);
  const preloadLazy = useCallback(() => {
    if (lazyPreloaded.current) return;
    lazyPreloaded.current = true;
    preloadStates(LAZY_STATES);
  }, []);

  /* 恢复历史位置、旋转屏幕或切换端布局时，以当前视口重算贴边位置。 */
  useLayoutEffect(() => {
    if (!mounted || !enabled || keyboardOpen) return;
    const onResize = () => {
      const p = useMascotStore.getState().pos;
      if (!p || !rootRef.current) return;
      const next = clamp(p.x,p.y,p.edge);
      if (next.x!==p.x || next.y!==p.y) setPos(next);
    };
    onResize();
    // 跨断点时媒体查询可能晚于窗口 resize，实际尺寸变化后再校准。
    const observer = new ResizeObserver(onResize);
    if (rootRef.current) observer.observe(rootRef.current);
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [clamp, setPos, mounted, enabled, keyboardOpen, pathname]);

  useEffect(
    () => () => {
      window.clearTimeout(sleepTimer.current);
      window.clearTimeout(bubbleTimer.current);
      window.clearTimeout(moodTimer.current);
      window.clearTimeout(recallTimer.current);
    },
    [],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    preloadLazy();
    const el = rootRef.current;
    if (!el || !e.isPrimary || e.button!==0) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    armSleep();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!d.moved) setBubble(null);
    d.moved = true;
    setDragging(true);
    setDragPos(clamp(d.ox + dx, d.oy + dy));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (d.moved) {
      // 以松手坐标结算，避免快速甩动时读到上一帧的位置。
      const x = d.ox + e.clientX - d.sx;
      const y = d.oy + e.clientY - d.sy;
      const right = document.documentElement.clientWidth - e.currentTarget.offsetWidth;
      const edge = x <= 16 ? "left" : x >= right-16 ? "right" : undefined;
      setPos(clamp(x,y,edge));
      setDragPos(null);
      return;
    }
    setDragPos(null);
    const rect = e.currentTarget.getBoundingClientRect();
    react(e.clientX - rect.left + "px", e.clientY - rect.top + "px");
  };

  const onPointerCancel = () => {
    dragRef.current = null;
    setDragging(false);
    setDragPos(null);
  };

  const onPointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    preloadLazy();
    armSleep();

  };

  const onPointerLeave = () => {
    setBubble((prev) => (prev?.kind === "hint" ? null : prev));
  };

  const openChat = () => {
    setBubble(null);
    /* 交接入口页：/agent 是全屏路由，进去后读不到「从哪来」。只记路径，
       文案和资源名都由服务端白名单重查（路线图 D1）。 */
    try {
      window.sessionStorage.setItem(storageKeys.agentEntry, pathname);
    } catch {
      /* 隐私模式禁写：退化为无上下文，不影响对话 */
    }
    router.push("/agent");
  };

  /** 收起桌宠（气泡内「收起」按钮）：出 15s 唤回胶囊 */
  const closePet = () => {
    setBubble(null);
    setEnabled(false);
    setRecall(true);
    window.clearTimeout(recallTimer.current);
    recallTimer.current = window.setTimeout(() => setRecall(false), 15_000);
  };

  /** 气泡右上角裸 ×：只关气泡，桌宠留在原地（2026-12-02 与「收起」互换） */
  const collapseBubble = () => setBubble(null);

  const recallPet = () => {
    window.clearTimeout(recallTimer.current);
    setRecall(false);
    setEnabled(true);
    setMood("greet");
    revertMoodAfter("greet", 2_600);
    showBubble("react", "我回来啦！", REACT_BUBBLE_MS);
    armSleep();
  };

  // 表单和个人中心按可见控件让位，不改用户保存的停靠位置。
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || dragging || !enabled || keyboardOpen ||
        !/^\/(me|kits|publish|messages|search|u)(\/|$)/.test(pathname)) return;
    let frame = 0;
    let shift = 0;
    function avoid() {
      if (!root || dragRef.current || root.querySelector(".lm-mascot__bubble")) return;
      const rect = root.getBoundingClientRect();
      const original = rect.top - shift;
      const controls = document.querySelectorAll<HTMLElement>(
        "main :is(button,input,textarea,summary,[role=button],a:not(.lm-library-open,.lm-note,.lm-card))"
      );
      const blocked = Array.from(controls, el => el.getBoundingClientRect()).filter(r =>
        r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.left < rect.right && r.right > rect.left);
      const top = document.querySelector(".lm-topbar")?.getBoundingClientRect().bottom ?? 0;
      const bottom = document.querySelector(".lm-bottomnav")?.getBoundingClientRect().top || innerHeight;
      const targets = [original, ...blocked.flatMap(r => [r.top - rect.height - 4, r.bottom + 4])];
      const y = targets.sort((a,b) => Math.abs(a-original) - Math.abs(b-original))
        .find(y => y >= top && y + rect.height <= bottom &&
          !blocked.some(r => r.bottom > y && r.top < y + rect.height));
      shift = y == null ? 0 : y - original;
      root.style.translate = "0 " + shift + "px";
      root.style.visibility = y == null ? "hidden" : "";
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(avoid);
    }
    avoid();
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      root.style.translate = root.style.visibility = "";
    };
  }, [pathname, mounted, enabled, keyboardOpen, dragging, pos]);

  // 全屏工作台、对话不重复展示桌宠。
  if (!featureFlags.mascot || !mounted || keyboardOpen || pathname === "/agent" ||
      pathname.startsWith("/build/")) return null;

  /* 收起态：15s 内左下角给一个「唤回小乐」胶囊；错过也不怕——/agent 头部有「唤回桌宠」，
     /me「小乐与工具」也保留稳定入口 */
  const raised = isFullscreenRoute(pathname) || pathname === "/kits" || pathname.startsWith("/kits/");
  if (!enabled) {
    if (!recall) return null;
    return (
      <div className={cn("lm-mascot-recall", raised && "lm-mascot--raised")}>
        <button type="button" className="lm-mascot-recall__btn" onClick={recallPet}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mascot/avatar.webp" alt="" />
          <span>唤回小乐</span>
        </button>
        <button
          type="button"
          className="lm-mascot-recall__close"
          aria-label="关闭提示"
          onClick={() => setRecall(false)}
        >
          ×
        </button>
      </div>
    );
  }

  const placed = dragPos ?? pos;
  const edge = dragging ? undefined : pos ? pos.edge : "right";
  const left = placed ? placed.x < (document.documentElement.clientWidth - (rootRef.current?.offsetWidth ?? 88))/2 : false;
  return (
    <div
      ref={rootRef}
      className={cn(
        "lm-mascot",
        pathname === "/me/settings" && "lm-mascot--settings",
        raised && "lm-mascot--raised",
        placed && "lm-mascot--placed",
        left && "lm-mascot--left",
        placed && placed.y < 160 && "lm-mascot--below",
        dragging && "lm-mascot--drag",
        tap && "lm-mascot--tap",
        paused && "lm-mascot--paused",
      )}
      data-edge={edge}
      style={placed ? {
        top: placed.y,
        left: edge ? undefined : placed.x,
        "--pet-x": edge ? undefined : placed.x+"px",
      } as React.CSSProperties : undefined}
    >
      <div
        className="lm-mascot__pet"
        role="button"
        tabIndex={0}
        aria-label="小乐，点击互动，拖动展开或靠边收起"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            preloadLazy();
            react();
          }
        }}
      >
        <span className="lm-mascot__pose">
          <span className="lm-mascot__img" data-mood={mood}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/mascot/${mood}.webp`}
              alt=""
              draggable={false}
              decoding="async"
              /* 装饰图：别和封面/LCP 图抢带宽（挂载已推迟，这里再降一级优先级） */
              fetchPriority="low"
            />
          </span>
        </span>
        {bursts.map(({ id, left, top, particles }) => (
          <span key={id} className="lm-mascot__hearts" style={{ left, top }} aria-hidden>
            {particles.map(({ spark, style }, i) => (
              <i key={i} className="lm-mascot__heart" style={style}>
                {spark ? "✦" : "♥"}
              </i>
            ))}
          </span>
        ))}
      </div>

      {bubble ? (
        <MascotBubble
          text={bubble.text}
          kind={bubble.kind}
          chatCta={mascotConfig.chatCta}
          closeCta={mascotConfig.closeCta}
          bubbleCloseLabel={mascotConfig.bubbleCloseLabel}
          petCloseLabel={mascotConfig.petCloseLabel}
          onChat={openChat}
          onCollapse={collapseBubble}
          onClose={closePet}
        />
      ) : null}
    </div>
  );
}

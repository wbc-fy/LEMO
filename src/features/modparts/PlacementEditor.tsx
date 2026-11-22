"use client";

/**
 * M1-g 摆位编辑器：设计师把自己的件摆位，存 transform 进 mod_parts.placement
 *   （展示方式两选项：直接展示 / 虚拟模特方块参照，displayBody 同页可选可存）。
 *   - 操作形态（11-11 王睿定）：七根滑杆（位移 xyz / 旋转 xyz / 等比缩放）+ 数值直读，
 *     两端同形态可测可复现；拖拽 gizmo 不做（移动端触控精度不够，桌面端滑杆也够快）。
 *   - 旋转在 UI 上走角度、存储走弧度（人读角度，three 吃弧度，边界在 placement.ts）。
 *   - 保存 = pb update 本行 placement（写规则=本人，迁移 1793770001）；跳过/返回不留脏状态。
 *   - 所见即所存——消费端 ModPartViewer 用同一套常量复现。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useRouter } from "next/navigation";

import Button from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { apiConfig } from "@/lib/config";
import { persistedToken } from "@/lib/pocketbase";
import { fetchModPlayUrl, type ModPlayLink } from "@/lib/api/modparts";
import type { ModDisplayBody, ModPlacement } from "@/lib/types";
import { DisplayBody, DisplayModeField } from "./displayBodies";
import { FitToView, ModelScene } from "./glbScene";
import { PartInspectPanel } from "./PartInspect";
import { DEFAULT_PLACEMENT, SLIDER_BOUNDS, STAND_VERSION, degToRad, radToDeg } from "./placement";

interface SliderSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get: (pl: ModPlacement) => number;
  set: (pl: ModPlacement, v: number) => ModPlacement;
  fmt: (v: number) => string;
}

const withP = (i: number, v: number) => (pl: ModPlacement): ModPlacement => {
  const p = [...pl.p];
  p[i] = v;
  return { ...pl, p };
};
const withR = (i: number, deg: number) => (pl: ModPlacement): ModPlacement => {
  const r = [...pl.r];
  r[i] = degToRad(deg);
  return { ...pl, r };
};

const SLIDERS: SliderSpec[] = [
  { key: "px", label: "左右 X", min: SLIDER_BOUNDS.pX[0], max: SLIDER_BOUNDS.pX[1], step: 0.01, get: (pl) => pl.p[0], set: (pl, v) => withP(0, v)(pl), fmt: (v) => v.toFixed(2) },
  { key: "py", label: "高低 Y", min: SLIDER_BOUNDS.pY[0], max: SLIDER_BOUNDS.pY[1], step: 0.01, get: (pl) => pl.p[1], set: (pl, v) => withP(1, v)(pl), fmt: (v) => v.toFixed(2) },
  { key: "pz", label: "前后 Z", min: SLIDER_BOUNDS.pZ[0], max: SLIDER_BOUNDS.pZ[1], step: 0.01, get: (pl) => pl.p[2], set: (pl, v) => withP(2, v)(pl), fmt: (v) => v.toFixed(2) },
  { key: "rx", label: "俯仰 X", min: SLIDER_BOUNDS.deg[0], max: SLIDER_BOUNDS.deg[1], step: 1, get: (pl) => radToDeg(pl.r[0]), set: (pl, v) => withR(0, v)(pl), fmt: (v) => `${Math.round(v)}°` },
  { key: "ry", label: "转向 Y", min: SLIDER_BOUNDS.deg[0], max: SLIDER_BOUNDS.deg[1], step: 1, get: (pl) => radToDeg(pl.r[1]), set: (pl, v) => withR(1, v)(pl), fmt: (v) => `${Math.round(v)}°` },
  { key: "rz", label: "侧倾 Z", min: SLIDER_BOUNDS.deg[0], max: SLIDER_BOUNDS.deg[1], step: 1, get: (pl) => radToDeg(pl.r[2]), set: (pl, v) => withR(2, v)(pl), fmt: (v) => `${Math.round(v)}°` },
  { key: "s", label: "大小", min: SLIDER_BOUNDS.s[0], max: SLIDER_BOUNDS.s[1], step: 0.01, get: (pl) => pl.s, set: (pl, v) => ({ ...pl, s: v }), fmt: (v) => `×${v.toFixed(2)}` },
];

const canon = (x: ModPlacement) => JSON.stringify([x.p, x.r, x.s, x.standV]);

export default function PlacementEditor({ partId }: { partId: string }) {
  const router = useRouter();
  const [pl, setPl] = useState<ModPlacement>(DEFAULT_PLACEMENT);
  const [saved, setSaved] = useState<string>("");
  const [savedPl, setSavedPl] = useState<ModPlacement>(DEFAULT_PLACEMENT);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const [body, setBody] = useState<ModDisplayBody | "">("");
  const [savedBody, setSavedBody] = useState<ModDisplayBody | "">("");
  const [link, setLink] = useState<ModPlayLink | null>(null);
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "forbidden">("loading");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => canon(pl) !== saved || body !== savedBody, [pl, saved, body, savedBody]);

  /* B2/批1：仅有未保存修改才提示离开（浏览器关页/刷新腿；站内返回腿在 leave） */
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    // 静态预渲染页首帧 useParams 可能为空：空 id 跳过，且每次重跑重置 phase——
    // 否则首跑 getOne(undefined) 404 会把 forbidden 锁死（二跑成功也不复位，11-23 生产实证）
    if (!partId) return;
    let dead = false;
    setPhase("loading");
    setMsg("");
    (async () => {
      try {
        const token = persistedToken() ?? "";
        const res = await fetch(`${apiConfig.pbUrl}/api/collections/mod_parts/records/${encodeURIComponent(partId)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw Object.assign(new Error("getOne"), { status: res.status });
        const row = (await res.json()) as { placement?: ModPlacement; displayBody?: ModDisplayBody | "" };
        if (dead) return;
        const stored = row.placement ?? null;
        if (stored) {
          setPl(stored);
          setSavedPl(stored);
          setSaved(canon(stored));
        } else {
          setSaved(canon(DEFAULT_PLACEMENT));
        }
        const b = row.displayBody ?? "";
        setBody(b);
        setSavedBody(b);
      } catch (e) {
        if (!dead) {
          setPhase("forbidden");
          setMsg(`读取失败（${(e as { status?: number })?.status ?? "网络"}）`);
        }
        return;
      }
      const first = await fetchModPlayUrl(partId, "processed");
      if (dead) return;
      if (first.ok) {
        setLink(first.link);
        return;
      }
      const second = await fetchModPlayUrl(partId, "original");
      if (dead) return;
      if (second.ok) setLink(second.link);
      else {
        setPhase("error");
        setMsg(second.error);
      }
    })();
    return () => {
      dead = true;
    };
  }, [partId]);

  if (phase === "forbidden") {
    return <EmptyState text={`看不到这件改件：它可能已被删除，或不属于当前账号。${msg ? `（${msg}）` : ""}`} />;
  }
  if (phase === "error") {
    return <EmptyState text={msg || "模型没加载出来"} />;
  }

  const save = async () => {
    setSaving(true);
    setMsg("");
    try {
      const token = persistedToken() ?? "";
      const res = await fetch(`${apiConfig.pbUrl}/api/collections/mod_parts/records/${encodeURIComponent(partId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          placement: { p: pl.p, r: pl.r, s: pl.s, standV: STAND_VERSION },
          displayBody: body,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSavedPl({ p: pl.p, r: pl.r, s: pl.s, standV: STAND_VERSION });
      setSaved(canon(pl));
      setSavedBody(body);
    } catch {
      setMsg("保存没成功，请稍后再试");
    }
    setSaving(false);
  };

  const leave = () => {
    if (dirty && !window.confirm("摆位有未保存的修改，确定离开吗？")) return;
    router.push("/me/parts");
  };

  return (
    <div className="lm-place">
      <div className="lm-place__view">
        {link ? (
          <Canvas dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
            <ambientLight intensity={1.1} />
            <directionalLight position={[2, 3, 2]} intensity={1.6} />
            <Stage pl={pl} body={body} url={link.url} onOk={() => setPhase("ready")} onFail={() => setPhase("error")} onLoaded={setObj} />
            {/* 操作契约与预拼装/预览同款（2026-11-14 王睿令）：左键旋转 / 中键拖动=平移 / 右键平移 / 滚轮缩放 */}
            <OrbitControls
              ref={controlsRef}
              makeDefault
              enablePan
              mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
              enableDamping
            />
          </Canvas>
        ) : null}
        {phase === "loading" ? <span className="lm-modviewer__hint">模型加载中…</span> : null}
      </div>

      <div className="lm-col" style={{ gap: 8 }}>
        <PartInspectPanel object={obj} />
        <label className="lm-place__row">
          <span className="lm-meta">展示方式</span>
          <DisplayModeField value={body} onChange={setBody} />
        </label>
        {SLIDERS.map((sp) => (
          <label key={sp.key} className="lm-place__row">
            <span className="lm-meta">{sp.label}</span>
            <input
              className="lm-slider"
              type="range"
              min={sp.min}
              max={sp.max}
              step={sp.step}
              value={sp.get(pl)}
              aria-label={sp.label}
              onChange={(e) => setPl(sp.set(pl, Number(e.target.value)))}
            />
            <span className="lm-meta">{sp.fmt(sp.get(pl))}</span>
          </label>
        ))}
        <div className="lm-row" style={{ gap: 8, marginTop: 8 }}>
          <Button size="sm" variant="primary" loading={saving} disabled={!dirty || saving} onClick={save}>
            保存摆位
          </Button>
          <Button size="sm" variant="soft" disabled={!dirty || saving} onClick={() => { setPl(savedPl); setBody(savedBody); }}>
            恢复摆位
          </Button>
          <Button size="sm" variant="soft" onClick={() => controlsRef.current?.reset()}>
            复位视角
          </Button>
          <Button size="sm" variant="soft" onClick={leave}>
            返回
          </Button>
        </div>
        {msg ? <p className="lm-meta" style={{ margin: 0 }}>{msg}</p> : null}
        <p className="lm-meta" style={{ margin: 0 }}>
          恢复摆位=回到最后一次成功保存；复位视角=只回初始相机、不改摆位数值。摆位与展示方式会展示在改件详情页在线预览与体验浮层里；虚拟模特是平台生成的方块参照，只作背景不进下载件。
        </p>
      </div>
    </div>
  );
}

/** 虚拟模特参照（可选）+ 件同场景；取景按合并包围盒（所见即所存）。
 *  GLB 落地后 remount FitToView 重取一次景：首帧只有参照的包围盒，不重取会把件甩出画框。 */
function Stage({
  pl,
  body,
  url,
  onOk,
  onFail,
  onLoaded,
}: {
  pl: ModPlacement;
  body: ModDisplayBody | "";
  url: string;
  onOk: () => void;
  onFail: () => void;
  onLoaded?: (o: THREE.Object3D) => void;
}) {
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const [fitKey, setFitKey] = useState(0);
  return (
    <group
      ref={(g) => {
        if (g && g !== group) setGroup(g);
      }}
    >
      <DisplayBody kind={body} />
      <group position={[pl.p[0], pl.p[1], pl.p[2]]} rotation={[pl.r[0], pl.r[1], pl.r[2]]} scale={pl.s}>
        <ModelScene
          url={url}
          onOk={() => {
            onOk();
            setFitKey((k) => k + 1);
          }}
          onFail={onFail}
          onLoaded={onLoaded}
        />
      </group>
      {group ? <FitToView key={fitKey} object={group} /> : null}
    </group>
  );
}

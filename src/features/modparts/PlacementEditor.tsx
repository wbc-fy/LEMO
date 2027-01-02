"use client";

import { canPublish } from "@/lib/phoneGate";
import { confirmAction } from "@/components/ui/ActionDialog";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import WebGL from "three/examples/jsm/capabilities/WebGL.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import { fetchModPlayUrl, getMyModPart, saveModPartPlacement, type ModPlayLink } from "@/lib/api/modparts";
import { persistedToken } from "@/lib/pocketbase";
import type { ModDisplayBody, ModPart, ModPlacement } from "@/lib/types";
import { DisplayBody, DisplayModeField } from "./displayBodies";
import { FitToView, ModelScene } from "./glbScene";
import { modPartCover } from "@/lib/modPartCover";
import { PartInspectPanel } from "./PartInspect";
import { clampPlacement, DEFAULT_PLACEMENT, SLIDER_BOUNDS, STAND_VERSION, degToRad, radToDeg } from "./placement";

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

const sections = [
  { label: "位置", sliders: SLIDERS.slice(0, 3) },
  { label: "旋转", sliders: SLIDERS.slice(3, 6) },
  { label: "缩放", sliders: SLIDERS.slice(6) },
];

const samePlacement = (a: ModPlacement, b: ModPlacement) =>
  a.s === b.s && a.p.every((v, axis) => v === b.p[axis]) && a.r.every((v, axis) => v === b.r[axis]);

export default function PlacementEditor({ partId }: { partId: string }) {
  const [part, setPart] = useState<ModPart | null>(null);
  const [readError, setReadError] = useState("");
  const [readAttempt, setReadAttempt] = useState(0);
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    if (!partId) return;
    const activeSession = persistedToken();
    setNeedsLogin(!activeSession);
    if (!activeSession) return;
    let active = true;
    setReadError("");
    void getMyModPart(partId).then((result) => {
      if (!active) return;
      if (result.data) setPart(result.data);
      else setReadError(result.error || "读取作品失败，请重试。");
    });
    return () => { active = false; };
  }, [partId, readAttempt]);

  if (part?.glbKey) return <PlacementWorkspace part={part} />;
  const returnLink = <Link className="lm-btn lm-btn--soft" href="/me/parts">返回我的投稿</Link>;
  return (
    <>
      <TopBar title="编辑摆位" showBack backHref="/me/parts" immersive />
      <div className="lm-page">
        {needsLogin ? (
          <EmptyState text="登录后才能编辑摆位。" action={
            <Link className="lm-btn lm-btn--primary" href={"/login?returnTo=" + encodeURIComponent("/me/parts/" + partId + "/place")}>去登录</Link>
          } />
        ) : readError ? (
          <EmptyState text={readError} action={
            <div className="lm-row">
              <Button type="button" onClick={() => setReadAttempt((value) => value + 1)}>重试读取</Button>
              {returnLink}
            </div>
          } />
        ) : part ? (
          <EmptyState text="这件作品还没有 3D 文件，补传后即可编辑摆位。" action={returnLink} />
        ) : <p className="lm-meta" role="status">正在读取作品…</p>}
      </div>
    </>
  );
}

type Draft = { placement: ModPlacement; body: ModDisplayBody | "" };
type ModelState = "loading" | "ready" | "failed" | "unsupported";

function PlacementWorkspace({ part }: { part: ModPart }) {
  const [saved, setSaved] = useState<Draft>(() => ({
    placement: part.placement ? clampPlacement(part.placement) : DEFAULT_PLACEMENT,
    body: part.displayBody ?? "",
  }));
  const [draft, setDraft] = useState(saved);
  const [rev, setRev] = useState(part.rev ?? 0);
  const [model, setModel] = useState<ModelState>("loading");
  const [link, setLink] = useState<ModPlayLink | null>(null);
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [prefer, setPrefer] = useState<"processed" | "original">("processed");
  const [section, setSection] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const controls = useRef<OrbitControlsImpl | null>(null);

  const dirty = !samePlacement(draft.placement, saved.placement) || draft.body !== saved.body;
  const ready = model === "ready";
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  useEffect(() => {
    let active = true;
    if (!WebGL.isWebGL2Available()) {
      setModel("unsupported");
      return;
    }
    void (async () => {
      const preferred = await fetchModPlayUrl(part.id, prefer);
      const result = preferred.ok || !active || prefer === "original" ? preferred : await fetchModPlayUrl(part.id, "original");
      if (!active) return;
      if (result.ok) setLink(result.link);
      else setModel("failed");
    })();
    return () => { active = false; };
  }, [part.id, attempt, prefer]);

  function updateDraft(next: Draft) {
    setDraft(next);
    setError("");
    setNotice("");
  }

  function loadModel(kind: "processed" | "original") {
    setLink(null);
    setObj(null);
    setModel("loading");
    setPrefer(kind);
    setAttempt((value) => value + 1);
  }

  function resetCamera() {
    const orbit = controls.current;
    if (!orbit) return;
    // 先清除拖动惯性，再回到取景时保存的相机位置。
    orbit.enableDamping = false;
    orbit.update();
    orbit.reset();
    orbit.enableDamping = true;
  }

  async function save() {
    if (!dirty || !ready || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if ((part.status === "published") && !(await canPublish())) return;
      const result = await saveModPartPlacement(part.id, { ...draft.placement, standV: STAND_VERSION }, draft.body, rev);
      if (!result.data) {
        setError(result.error || "保存失败，当前调整仍保留，可以重试。");
        return;
      }
      const savedDraft = { placement: clampPlacement(result.data.placement), body: result.data.displayBody };
      setSaved(savedDraft);
      setDraft(savedDraft);
      setRev(result.data.rev);
      setNotice("摆位已保存");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const saveDisabled = !dirty || !ready || saving;

  return (
    <>
      <TopBar title={<><span>编辑摆位</span><span className="lm-placement__title">{part.title}</span></>}
        showBack backHref="/me/parts" immersive className="lm-placement__bar"
        canGoBack={async () => !busy.current && (!dirty || await confirmAction("放弃修改", "摆位有未保存的修改，确定离开吗？"))}>
        <Button type="button" variant="soft" disabled={saveDisabled} onClick={() => void save()}>保存</Button>
      </TopBar>
      <div className="lm-page lm-placement">
        <div className="lm-placement__view" aria-label="模型预览" aria-busy={model === "loading"}>
          {!ready ? <Cover cover={modPartCover(part)} height="100%" fit="contain" className="lm-placement__poster" /> : null}
          {link && (model === "loading" || ready) ? (
            <PreviewBoundary key={attempt} onError={() => setModel("failed")}>
              <Canvas dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
                <ContextLoss onLost={() => setModel("failed")} />
                <ambientLight intensity={1.1} />
                <directionalLight position={[2, 3, 2]} intensity={1.6} />
                <Stage pl={draft.placement} body={draft.body} url={link.url}
                  onOk={() => setModel("ready")} onFail={() => {
                    if (link.kind === "processed") loadModel("original");
                    else setModel("failed");
                  }} onLoaded={setObj} />
                <OrbitControls ref={controls} makeDefault enablePan
                  mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
                  enableDamping />
              </Canvas>
            </PreviewBoundary>
          ) : null}
          {ready ? (
            <>
              <Button type="button" variant="secondary" className="lm-placement__camera" onClick={resetCamera}>复位视角</Button>
              <p className="lm-placement__hint">拖动旋转 · 双指或滚轮缩放</p>
            </>
          ) : (
            <div className="lm-placement__message">
              {model === "loading" ? <p role="status">正在加载模型…</p> : (
                <>
                  <p role="alert">{model === "unsupported" ? "当前浏览器无法使用 WebGL，已显示作品效果图。" : "模型加载失败，已显示作品效果图。"}</p>
                  {model === "failed" ? <Button type="button" variant="soft" onClick={() => loadModel("processed")}>重试加载模型</Button> : null}
                </>
              )}
            </div>
          )}
        </div>
        <div className="lm-placement__panel">
          <div className="lm-placement__sections" role="group" aria-label="摆位参数">
            {sections.map(({ label }, index) => (
              <button type="button" key={label} aria-pressed={section === index} onClick={() => setSection(index)}>{label}</button>
            ))}
          </div>
          <fieldset className="lm-placement__controls" disabled={!ready || saving}>
            <legend className="lm-sr-only">{sections[section].label}参数</legend>
            {sections[section].sliders.map((sp) => (
              <label key={sp.key} className="lm-placement__row">
                <span>{sp.label}</span>
                <input className="lm-slider" type="range" min={sp.min} max={sp.max} step={sp.step}
                  value={sp.get(draft.placement)}
                  onChange={(event) => updateDraft({ ...draft, placement: sp.set(draft.placement, Number(event.target.value)) })} />
                <output>{sp.fmt(sp.get(draft.placement))}</output>
              </label>
            ))}
            <div className="lm-placement__reset">
              <Button type="button" variant="secondary" onClick={() => updateDraft({ ...draft, placement: DEFAULT_PLACEMENT })}>恢复默认摆位</Button>
              {dirty ? <Button type="button" variant="soft" onClick={() => updateDraft(saved)}>撤销未保存修改</Button> : null}
            </div>
            <details className="lm-placement__display">
              <summary>展示方式</summary>
              <DisplayModeField value={draft.body} onChange={(body) => updateDraft({ ...draft, body })} />
            </details>
          </fieldset>
          {ready ? <PartInspectPanel object={obj} /> : null}
        </div>
      </div>
      <footer className="lm-placement__save">
        <div className="lm-placement__save-inner">
          {error ? <p role="alert">{error}</p> : <p role="status">{notice || (dirty ? "有未保存的修改" : "")}</p>}
          <Button type="button" block loading={saving} disabled={saveDisabled} onClick={() => void save()}>保存摆位</Button>
        </div>
      </footer>
    </>
  );
}

class PreviewBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch() { this.props.onError(); }

  render() { return this.state.failed ? null : this.props.children; }
}

function ContextLoss({ onLost }: { onLost: () => void }) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, [canvas, onLost]);
  return null;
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

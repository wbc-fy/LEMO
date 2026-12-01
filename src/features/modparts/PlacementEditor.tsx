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
import Link from "next/link";

import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconSliders } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { apiConfig } from "@/lib/config";
import { persistedToken, persistedUserId } from "@/lib/pocketbase";
import { fetchModPlayUrl, getMyModPart, type ModPlayLink } from "@/lib/api/modparts";
import type { ModDisplayBody, ModPart, ModPlacement } from "@/lib/types";
import { authoringCover } from "./authoringPresentation";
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

const PLACEMENT_TABS = [
  { key: "p", label: "位置" },
  { key: "r", label: "旋转" },
  { key: "s", label: "缩放" },
] as const;

function hasWebGL() {
  try {
    const context = document.createElement("canvas").getContext("webgl2");
    if (!context) return false;
    context.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export default function PlacementEditor({ partId }: { partId: string }) {
  const [part, setPart] = useState<ModPart | null>(null);
  const [accessError, setAccessError] = useState("");
  const [pl, setPl] = useState<ModPlacement>(DEFAULT_PLACEMENT);
  const [saved, setSaved] = useState<ModPlacement>(DEFAULT_PLACEMENT);
  const [body, setBody] = useState<ModDisplayBody | "">("");
  const [savedBody, setSavedBody] = useState<ModDisplayBody | "">("");
  const [link, setLink] = useState<ModPlayLink | null>(null);
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "unsupported">("loading");
  const [previewIssue, setPreviewIssue] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [accessAttempt, setAccessAttempt] = useState(0);
  const [tab, setTab] = useState<(typeof PLACEMENT_TABS)[number]["key"]>("p");
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const saveRef = useRef(false);
  const dirty = useMemo(() => canon(pl) !== canon(saved) || body !== savedBody, [pl, saved, body, savedBody]);
  const canSave = dirty && !saving && phase === "ready";

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!partId) return;
    const owner = persistedUserId();
    if (!owner) {
      setAccessError("请先登录后编辑摆位。");
      return;
    }
    let active = true;
    setAccessError("");
    setPart(null);
    void getMyModPart(partId).then((result) => {
      if (!active) return;
      if (!result.ok || !result.data) {
        setAccessError(result.error || "读取作品失败。");
        return;
      }
      if (result.data.authorId !== owner) {
        setAccessError("只能编辑自己名下作品的摆位。");
        return;
      }
      const placement = result.data.placement ?? DEFAULT_PLACEMENT;
      const modelBody = result.data.displayBody ?? "";
      setPl(placement);
      setSaved(placement);
      setBody(modelBody);
      setSavedBody(modelBody);
      setPart(result.data);
    });
    return () => { active = false; };
  }, [partId, accessAttempt]);

  useEffect(() => {
    if (!part?.glbKey) return;
    setLink(null);
    setObj(null);
    setPreviewIssue("");
    if (!hasWebGL()) {
      setPhase("unsupported");
      return;
    }
    let active = true;
    setPhase("loading");
    void (async () => {
      const processed = await fetchModPlayUrl(part.id, "processed");
      if (!active) return;
      const result = processed.ok ? processed : await fetchModPlayUrl(part.id, "original");
      if (!active) return;
      if (result.ok) setLink(result.link);
      else {
        setPhase("error");
        setPreviewIssue(result.error);
      }
    })();
    return () => { active = false; };
  }, [part, previewAttempt]);

  const save = async () => {
    if (!canSave || saveRef.current) return;
    saveRef.current = true;
    setSaving(true);
    setSaveMessage("");
    try {
      const token = persistedToken() ?? "";
      if (!token) throw new Error("登录状态已失效，请重新登录。");
      const placement = { p: pl.p, r: pl.r, s: pl.s, standV: STAND_VERSION };
      const response = await fetch(`${apiConfig.pbUrl}/api/collections/mod_parts/records/${encodeURIComponent(partId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ placement, displayBody: body }),
      });
      if (!response.ok) throw new Error("摆位保存失败，请重试。");
      const stored = await response.json() as { placement?: ModPlacement; displayBody?: ModDisplayBody | "" };
      const savedPlacement = stored.placement ?? placement;
      const savedDisplay = stored.displayBody ?? body;
      setSaved(savedPlacement);
      setPl(savedPlacement);
      setSavedBody(savedDisplay);
      setBody(savedDisplay);
      setSaveMessage("摆位已保存");
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "摆位保存失败，请重试。");
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  };

  const confirmLeave = () => !saving && (!dirty || window.confirm("摆位有未保存的修改，确定离开吗？"));

  return (
    <>
      <TopBar title="编辑摆位" showBack backHref="/me/parts" beforeBack={confirmLeave}>
        {part?.glbKey ? <button type="button" className="lm-v31-task-action" disabled={!canSave} onClick={() => void save()}>保存</button> : null}
      </TopBar>
      <div className="lm-page lm-v31-placement lm-v31-composer">
        {accessError ? (
          <EmptyState text={accessError} action={<Button type="button" variant="secondary" onClick={() => setAccessAttempt((value) => value + 1)}>重试</Button>} />
        ) : !part ? <p className="lm-meta" role="status">正在读取作品…</p> : !part.glbKey ? (
          <EmptyState text="这件作品是图文展示，添加模型后可编辑摆位。" action={<Link href="/me/parts" className="lm-btn lm-btn--secondary">返回我的投稿</Link>} />
        ) : (
          <div className="lm-place">
            <section className="lm-v31-placement__stage" aria-label={part.title}>
              <p className="lm-meta lm-ellipsis-1">{part.title}</p>
              <div className="lm-place__view lm-v31-placement__view">
                {phase !== "ready" && part.effectPhotos[0] ? (
                  <Cover className="lm-v31-placement__poster" cover={authoringCover(part)} height="100%" fit="contain" />
                ) : null}
                {link && phase !== "error" && phase !== "unsupported" ? (
                  <Canvas key={previewAttempt} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
                    <ambientLight intensity={1.1} />
                    <directionalLight position={[2, 3, 2]} intensity={1.6} />
                    <Stage pl={pl} body={body} url={link.url} onOk={() => setPhase("ready")} onFail={() => {
                      setPhase("error");
                      setPreviewIssue("模型加载失败，请重试。");
                    }} onLoaded={setObj} />
                    <OrbitControls ref={controlsRef} makeDefault enablePan enableDamping
                      mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }} />
                  </Canvas>
                ) : null}
                {phase === "ready" ? (
                  <>
                    <button type="button" className="lm-icon-btn lm-v31-placement__camera" aria-label="复位视角" title="复位视角"
                      onClick={() => controlsRef.current?.reset()}><IconSliders size={19} aria-hidden /></button>
                    <span className="lm-modviewer__hint">拖动旋转 · 双指或滚轮缩放</span>
                  </>
                ) : phase === "loading" ? <span className="lm-modviewer__hint" role="status">模型加载中…</span> : null}
              </div>
              {phase === "error" ? (
                <div className="lm-v31-creator__notice" role="alert">
                  <p>{previewIssue || "暂时无法预览模型。"}</p>
                  <Button type="button" size="sm" variant="secondary" onClick={() => setPreviewAttempt((value) => value + 1)}>重试加载</Button>
                </div>
              ) : phase === "unsupported" ? (
                <div className="lm-v31-creator__notice"><p>当前设备无法使用 WebGL，暂不能编辑摆位。</p>
                  <Link href="/me/parts" className="lm-btn lm-btn--secondary">返回我的投稿</Link>
                </div>
              ) : null}
            </section>

            {phase === "ready" ? (
              <div className="lm-v31-placement__settings">
                <div className="lm-v31-creator__tabs" aria-label="摆位参数">
                  {PLACEMENT_TABS.map((item) => (
                    <button key={item.key} type="button" aria-pressed={tab === item.key} onClick={() => setTab(item.key)}>{item.label}</button>
                  ))}
                </div>
                <fieldset className="lm-v31-placement__sliders" disabled={saving}>
                  {SLIDERS.filter((slider) => slider.key.startsWith(tab)).map((slider) => (
                    <label key={slider.key} className="lm-place__row">
                      <span className="lm-meta">{slider.label}</span>
                      <input className="lm-slider" type="range" min={slider.min} max={slider.max} step={slider.step}
                        value={slider.get(pl)} aria-label={slider.label}
                        onChange={(event) => setPl(slider.set(pl, Number(event.currentTarget.value)))} />
                      <span className="lm-meta">{slider.fmt(slider.get(pl))}</span>
                    </label>
                  ))}
                </fieldset>
                <Button type="button" variant="secondary" block disabled={saving} onClick={() => setPl(DEFAULT_PLACEMENT)}>恢复默认摆位</Button>
                <details className="lm-v31-placement__extra">
                  <summary>展示方式与模型信息</summary>
                  <div className="lm-v31-placement__settings">
                    <DisplayModeField value={body} onChange={setBody} />
                    <PartInspectPanel object={obj} />
                  </div>
                </details>
                {saveMessage ? <p className="lm-meta" role="status">{saveMessage}</p> : null}
                <div className="lm-v31-compose-actions">
                  <Button type="button" className="lm-v3-publish__submit" block loading={saving} disabled={!canSave} onClick={() => void save()}>保存摆位</Button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </>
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

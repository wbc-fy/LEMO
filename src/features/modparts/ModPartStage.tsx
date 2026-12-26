"use client";

/**
 * 改件 3D 舞台（M1-f 加载链 + M1-g 支架的共享渲染核；M2-a 抽出来给体验浮层复用）。
 *   - 取链 processed → original 回落、DRACO 自托管解码、clampPlacement 三道防线：
 *     全部与条目页播放器同源码（ModPartViewer 现在也是本组件的壳）。
 *   - onStatus 把 {phase, link, msg} 上抛：壳各自决定怎么展示（条目页出 meta 行、
 *     体验浮层出信标与脚注），本组件不写产品文案以外的 UI。
 *   - onInteract = OrbitControls  onStart（第一次旋转/平移/缩放）：M2-a 体验完成口径
 *     的交互支路（≥3s 或一次交互，王睿 11-12 拍）。
 */
import { Suspense, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as Orbit } from "three-stdlib";

import { fetchModPlayUrl, type ModPlayLink } from "@/lib/api/modparts";
import type { ModDisplayBody, ModPlacement } from "@/lib/types";
import { DisplayBody } from "./displayBodies";
import { FitToView, ModelScene } from "./glbScene";
import { PartInspectPanel } from "./PartInspect";
import { clampPlacement } from "./placement";

export interface ModPartStageStatus {
  phase: "loading" | "ready" | "error";
  link: ModPlayLink | null;
  msg: string;
}

export default function ModPartStage({
  partId,
  placement,
  body,
  poster,
  className = "lm-modviewer",
  onStatus,
  onInteract,
  showHint = true,
}: {
  partId: string;
  placement?: ModPlacement;
  /** 展示方式：none/空=直接展示；mech/human/vehicle=虚拟模特参照 */
  body?: ModDisplayBody | "";
  className?: string;
  poster?: string;
  onStatus?: (s: ModPartStageStatus) => void;
  onInteract?: () => void;
  showHint?: boolean;
}) {
  const [link, setLink] = useState<ModPlayLink | null>(null);
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [msg, setMsg] = useState("");
  const stageRef = useRef<THREE.Group>(null);
  const orbit = useRef<Orbit>(null);
  const gesture = useRef(false);
  const [interacted, setInteracted] = useState(false);
  const [failedPoster, setFailedPoster] = useState("");
  const alive = useRef(true);
  const pl = placement ? clampPlacement(placement) : undefined;

  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;
  useEffect(() => {
    statusRef.current?.({ phase, link, msg });
  }, [phase, link, msg]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let dead = false;
    (async () => {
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

  const onGlbFail = () => {
    if (link && link.kind === "processed") {
      setLink(null);
      setPhase("loading");
      fetchModPlayUrl(partId, "original").then((r) => {
        if (!alive.current) return;
        if (r.ok) setLink(r.link);
        else {
          setPhase("error");
          setMsg(r.error);
        }
      });
      return;
    }
    setPhase("error");
    setMsg("模型加载失败：文件可能损坏，或当前网络取不到字节");
  };

  return (
    <>
    <div className={className} role="group" aria-label="改件 3D 在线预览">
      {link ? (
        <Canvas dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
          <ambientLight intensity={1.1} />
          <directionalLight position={[2, 3, 2]} intensity={1.6} />
          <group ref={stageRef}>
            <DisplayBody kind={body ?? ""} />
            <group
              position={pl ? [pl.p[0], pl.p[1], pl.p[2]] : [0, 0, 0]}
              rotation={pl ? [pl.r[0], pl.r[1], pl.r[2]] : [0, 0, 0]}
              scale={pl ? pl.s : 1}
            >
              <Suspense fallback={null}>
                <ModelScene url={link.url} onOk={() => setPhase("ready")} onFail={onGlbFail} onLoaded={setObj} />
              </Suspense>
            </group>
          </group>
          {obj && stageRef.current ? <FitToView object={stageRef.current} /> : null}
          {/* 操作契约与预拼装 Viewport3D 同款（2026-11-14 王睿令「预览逻辑跟预拼装一样」）：
              左键旋转 / 中键(按住滚轮)拖动=平移 / 右键平移 / 滚轮缩放。
              OrbitControls 的 MIDDLE 默认是 DOLLY，不改成 PAN 就没有「按住滚轮拖视角」。 */}
          <OrbitControls
            ref={orbit}
            makeDefault
            enablePan
            mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
            enableDamping
            onStart={() => { gesture.current = true; onInteract?.(); }}
            onChange={() => { if (gesture.current) setInteracted(true); }}
            onEnd={() => { gesture.current = false; }}
          />
        </Canvas>
      ) : null}
      {phase === "loading" && poster && poster !== failedPoster && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img className="lm-modviewer__poster" src={poster} alt="" onError={() => setFailedPoster(poster)} />
      )}
      {phase === "loading" ? <span className="lm-modviewer__hint"><span className="lm-modviewer__caption">模型加载中…</span></span> : null}
      {phase === "error" ? <span className="lm-modviewer__hint">{msg}</span> : null}
      {phase === "ready" && (
        <div className="lm-modviewer__tools">
          {showHint && !interacted && <span className="lm-modviewer__caption">
            <span className="lm-modviewer__mouse">拖动旋转 · 滚轮缩放</span>
            <span className="lm-modviewer__touch">单指旋转 · 双指平移缩放</span>
          </span>}
          {interacted && <button type="button" className="lm-btn lm-btn--secondary" onClick={() => {
            const controls = orbit.current;
            if (!controls) return;
            controls.enableDamping = false;
            controls.update();
            controls.reset();
            controls.enableDamping = true;
          }}>回到作者视角</button>}
        </div>
      )}
    </div>
    <PartInspectPanel object={obj} />
    </>
  );
}

"use client";

/**
 * 改件条目页 3D 在线预览（M1-f；M1-g 起有摆位时上通用支架）。
 * 取链走自家路由 /api/mod-parts/play-url（签名字节不出服务端）；
 * 加工件（DRACO 压缩）优先，**加载失败自动回落原始件再试一次**——
 * 解码器起不来 / 加工产物损坏时用户仍能看到设计师的原始几何，
 * 两次都败才给错误文案，不把服务端判定伪装成"网络不好"一种说法。
 * M1-g：有 placement = DisplayStand + 件按 transform 进场景（先 clampPlacement，
 * REST 能写任何数字，场景不能被一行脏数据带崩），取景按合并包围盒；
 * 无 placement = 存量形态"无支架自取景"。
 * 加载器/取景共享件在 glbScene.tsx（摆位编辑器共用），别各抄一份。
 */
import { Suspense, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";

import { fetchModPlayUrl, type ModPlayLink } from "@/lib/api/modparts";
import type { ModPlacement } from "@/lib/types";
import DisplayStand from "./DisplayStand";
import { FitToView, GlbScene } from "./glbScene";
import { clampPlacement } from "./placement";

export default function ModPartViewer({ partId, placement }: { partId: string; placement?: ModPlacement }) {
  const [link, setLink] = useState<ModPlayLink | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [msg, setMsg] = useState("");
  const stageRef = useRef<THREE.Group>(null);
  const alive = useRef(true);
  const pl = placement ? clampPlacement(placement) : undefined;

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
      <div className="lm-modviewer" role="img" aria-label="改件 3D 在线预览">
        {link ? (
          <Canvas dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
            <ambientLight intensity={1.1} />
            <directionalLight position={[2, 3, 2]} intensity={1.6} />
            <group ref={stageRef}>
              {pl ? <DisplayStand /> : null}
              <group
                position={pl ? [pl.p[0], pl.p[1], pl.p[2]] : [0, 0, 0]}
                rotation={pl ? [pl.r[0], pl.r[1], pl.r[2]] : [0, 0, 0]}
                scale={pl ? pl.s : 1}
              >
                <Suspense fallback={null}>
                  <GlbScene url={link.url} onOk={() => setPhase("ready")} onFail={onGlbFail} />
                </Suspense>
              </group>
            </group>
            {stageRef.current ? <FitToView object={stageRef.current} /> : null}
            <OrbitControls makeDefault enableDamping />
          </Canvas>
        ) : null}
        {phase === "loading" ? <span className="lm-modviewer__hint">模型加载中…</span> : null}
        {phase === "error" ? <span className="lm-modviewer__hint">{msg}</span> : null}
      </div>
      {phase === "ready" && link ? (
        <p className="lm-meta" style={{ marginTop: 8 }}>
          在线预览 · {link.kind === "processed" ? "加工件（DRACO 压缩）" : "原始件"} ·{" "}
          {link.via === "cdn_auth" ? "CDN 分发" : "签名直传"}
          {pl ? " · 支架摆位" : ""}
        </p>
      ) : null}
    </>
  );
}

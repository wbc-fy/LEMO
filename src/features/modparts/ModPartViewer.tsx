"use client";

/**
 * 改件条目页 3D 在线预览（M1-f）。
 * 取链走自家路由 /api/mod-parts/play-url（签名字节不出服务端）；
 * 加工件（DRACO 压缩）优先，**加载失败自动回落原始件再试一次**——
 * 解码器起不来 / 加工产物损坏时用户仍能看到设计师的原始几何，
 * 两次都败才给错误文案，不把服务端判定伪装成"网络不好"一种说法。
 * 解码器自托管在 /draco/（three 包内 wasm 拷进 public）：drei 默认的 gstatic
 *  CDN 在国内不可达，外部依赖一律不进这条链（与"不引 web font"同精神）。
 * 手动 GLTFLoader 而非 useGLTF：Suspense 只接挂起不接失败，兜底重试需要一个
 * 显式的 onError 出口，error boundary 包 Canvas 会把整页拖进去。
 */
import { Suspense, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { fetchModPlayUrl, type ModPlayLink } from "@/lib/api/modparts";

/** 按包围球摆相机：设计师件的尺度从天到米都有可能，不_fit 就是空场景 */
function FitToView({ object }: { object: THREE.Object3D }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    if (!Number.isFinite(size.length()) || size.length() <= 0) return;
    // 按包围盒最长边 + 视口纵横比取景：包围球会被细长比例撑大（模型缩成一小团），
    // 设计师件尺度从天到米都有可能，不 fit 就是空场景
    const cam = camera as THREE.PerspectiveCamera;
    const vFov = (cam.fov * Math.PI) / 180;
    const fitH = size.y / (2 * Math.tan(vFov / 2));
    const fitW = size.x / (2 * Math.tan(vFov / 2) * Math.max(0.1, cam.aspect));
    const dist = Math.max(fitH, fitW, size.z) * 1.3;
    const dir = new THREE.Vector3(0.6, 0.35, 1).normalize();
    cam.position.copy(center.clone().add(dir.multiplyScalar(dist)));
    cam.near = Math.max(0.01, dist / 1000);
    cam.far = dist * 100;
    cam.updateProjectionMatrix();
    if (controls) {
      controls.target.copy(center);
      controls.update();
    }
  }, [object, camera, controls]);
  return null;
}

function GlbScene({ url, onOk, onFail }: { url: string; onOk: () => void; onFail: () => void }) {
  const [scene, setScene] = useState<THREE.Group | null>(null);
  useEffect(() => {
    let dead = false;
    const draco = new DRACOLoader();
    draco.setDecoderPath("/draco/");
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    loader.load(
      url,
      (g) => {
        if (dead) return;
        setScene(g.scene);
        onOk();
      },
      undefined,
      () => {
        if (!dead) onFail();
      }
    );
    return () => {
      dead = true;
      draco.dispose();
    };
    // onOk/onFail 由父组件随渲染重建，进依赖会每次渲染重拉模型
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  if (!scene) return null;
  return (
    <>
      <FitToView object={scene} />
      <primitive object={scene} />
    </>
  );
}

export default function ModPartViewer({ partId }: { partId: string }) {
  const [link, setLink] = useState<ModPlayLink | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [msg, setMsg] = useState("");
  const alive = useRef(true);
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
            <Suspense fallback={null}>
              <GlbScene url={link.url} onOk={() => setPhase("ready")} onFail={onGlbFail} />
            </Suspense>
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
        </p>
      ) : null}
    </>
  );
}

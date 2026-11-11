"use client";

/**
 * 改件 3D 场景共享件（M1-f 播放器 / M1-g 摆位编辑器共用）：
 *   - GlbScene：手动 GLTFLoader + DRACOLoader（解码器自托管 /draco/）。
 *     不用 useGLTF/Suspense 的理由在 ModPartViewer 头注：Suspense 只接挂起不接失败，
 *     兜底重试需要显式 onError 出口。
 *   - FitToView：按包围盒最长边 + 视口纵横比取景（包围球会被细长比例撑大）。
 * 两处都是"加载器产出的结构"契约，改这里 = 两个消费面一起改，别各抄一份。
 */
import { useEffect, useState } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export function FitToView({ object }: { object: THREE.Object3D }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    if (!Number.isFinite(size.length()) || size.length() <= 0) return;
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

export function GlbScene({ url, onOk, onFail }: { url: string; onOk: () => void; onFail: () => void }) {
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
  return <primitive object={scene} />;
}

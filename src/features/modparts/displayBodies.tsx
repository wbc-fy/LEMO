"use client";

/**
 * 展示形体（2026-11-13 王睿拍：「支架作用基本为 0」→ 形体取代 M1-g 通用支架）。
 *   高达/机甲改件配模糊机甲人型、机娘改件配人型、载具件配载具——**模糊**是产品语义：
 *   低面数块面 + 半透明哑光灰，只作"件装在什么上"的参照，不抢件、不冒充资产；
 *   机甲形体不碰任何商标特征（无 V 字天线/面罩/肩章造型），泛比例块面绕开 IP
 *   （PLAN §2 决策11 的绕开思路延续，几何仍程序化生成、零资产管线）。
 *   脚/轮落 y=0 地平面 + 一枚接触影圆盘；参照高度语义沿用 placement.ts 的 STAND.ringY
 *   （默认摆位 p[1]=1.2 ≈ 机甲胸位 / 人型胸位）。
 */
import type { ModDisplayBody } from "@/lib/types";

export const DISPLAY_BODY_ITEMS = [
  { key: "mech", label: "机甲人型" },
  { key: "human", label: "人型（机娘）" },
  { key: "vehicle", label: "载具" },
  { key: "none", label: "无" },
];

const GHOST = {
  color: "#8d939c",
  roughness: 0.95,
  metalness: 0,
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
} as const;

function Mech() {
  return (
    <group>
      {[-0.15, 0.15].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.36, 0]}>
            <boxGeometry args={[0.16, 0.72, 0.22]} />
            <meshStandardMaterial {...GHOST} />
          </mesh>
          <mesh position={[x, 0.04, 0.04]}>
            <boxGeometry args={[0.18, 0.08, 0.3]} />
            <meshStandardMaterial {...GHOST} />
          </mesh>
          <mesh position={[x * 2.4, 1.32, 0]}>
            <boxGeometry args={[0.2, 0.2, 0.26]} />
            <meshStandardMaterial {...GHOST} />
          </mesh>
          <mesh position={[x * 2.53, 0.98, 0]}>
            <boxGeometry args={[0.11, 0.52, 0.13]} />
            <meshStandardMaterial {...GHOST} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.8, 0]}>
        <boxGeometry args={[0.42, 0.16, 0.26]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
      <mesh position={[0, 1.12, 0]}>
        <boxGeometry args={[0.52, 0.46, 0.3]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
      <mesh position={[0, 1.46, 0]}>
        <boxGeometry args={[0.16, 0.16, 0.18]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
    </group>
  );
}

function Human() {
  return (
    <group>
      {[-0.09, 0.09].map((x) => (
        <mesh key={x} position={[x, 0.34, 0]}>
          <cylinderGeometry args={[0.055, 0.055, 0.68, 10]} />
          <meshStandardMaterial {...GHOST} />
        </mesh>
      ))}
      {[-0.19, 0.19].map((x) => (
        <mesh key={x} position={[x, 1.08, 0]}>
          <cylinderGeometry args={[0.04, 0.04, 0.48, 10]} />
          <meshStandardMaterial {...GHOST} />
        </mesh>
      ))}
      <mesh position={[0, 0.82, 0]}>
        <cylinderGeometry args={[0.13, 0.3, 0.28, 12]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
      <mesh position={[0, 1.12, 0]}>
        <cylinderGeometry args={[0.105, 0.13, 0.42, 12]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
      <mesh position={[0, 1.44, 0]}>
        <sphereGeometry args={[0.105, 12, 10]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
    </group>
  );
}

function Vehicle() {
  return (
    <group>
      <mesh position={[0, 0.28, 0]}>
        <boxGeometry args={[1.15, 0.22, 0.5]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
      <mesh position={[-0.12, 0.46, 0]}>
        <boxGeometry args={[0.45, 0.18, 0.4]} />
        <meshStandardMaterial {...GHOST} />
      </mesh>
      {[-0.38, 0.38].map((x) =>
        [-0.27, 0.27].map((z) => (
          <mesh key={`${x}${z}`} position={[x, 0.15, z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.15, 0.15, 0.09, 12]} />
            <meshStandardMaterial {...GHOST} />
          </mesh>
        )),
      )}
    </group>
  );
}

export function DisplayBody({ kind }: { kind: ModDisplayBody | "" }) {
  if (!kind || kind === "none") return null;
  return (
    <group>
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.55, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.1} depthWrite={false} />
      </mesh>
      {kind === "mech" ? <Mech /> : kind === "human" ? <Human /> : <Vehicle />}
    </group>
  );
}

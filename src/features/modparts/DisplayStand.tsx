"use client";

/**
 * 通用展示支架（M1-g，PLAN §2 决策11）：抽象形体绕开 IP，程序化生成零资产管线。
 * 三段：底座圆盘 / 立杆 / 顶部托环——托环心 = 摆位原点语义的参照高度（STAND.ringY），
 * 设计师把件摆到环上即"装在支架上"。几何常量集中在 placement.ts，改形体只改一处。
 */
import { STAND } from "./placement";

export default function DisplayStand() {
  return (
    <group>
      <mesh position={[0, STAND.baseHeight / 2, 0]}>
        <cylinderGeometry args={[STAND.baseRadius, STAND.baseRadius * 1.08, STAND.baseHeight, 32]} />
        <meshStandardMaterial color="#3a3a3a" roughness={0.7} />
      </mesh>
      <mesh position={[0, STAND.baseHeight + (STAND.rodTop - STAND.baseHeight) / 2, 0]}>
        <cylinderGeometry args={[0.03, 0.03, STAND.rodTop - STAND.baseHeight, 16]} />
        <meshStandardMaterial color="#8a8a8a" metalness={0.4} roughness={0.5} />
      </mesh>
      <mesh position={[0, STAND.ringY, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.12, 0.02, 12, 32]} />
        <meshStandardMaterial color="#8a8a8a" metalness={0.4} roughness={0.5} />
      </mesh>
    </group>
  );
}

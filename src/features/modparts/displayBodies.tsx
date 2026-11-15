"use client";

/**
 * 展示形体（2026-11-13 王睿拍：「支架作用基本为 0」→ 形体取代 M1-g 通用支架）。
 *   高达/机甲改件配模糊机甲人型、机娘改件配人型、载具件配载具——**模糊**是产品语义：
 *   半透明哑光灰、只作"件装在什么上"的参照，不抢件、不冒充资产；
 *   机甲形体不碰任何商标特征（无 V 字天线/面罩/肩章造型），泛比例块面绕开 IP
 *   （PLAN §2 决策11 的绕开思路延续，几何仍程序化生成、零资产管线）。
 *   脚/轮落 y=0 地平面 + 一枚接触影圆盘；参照高度语义沿用 placement.ts 的 STAND.ringY
 *   （默认摆位 p[1]=1.2 ≈ 机甲胸位 / 人型胸位）。
 *
 * 2026-11-15 形体升级（用户：「太积木了，要比例形体美感」）：
 *   积木感来自三处——直角剪影、笔直立正、分件不连续。对应三条改法：
 *     ① 躯干/骨盆改 **LatheGeometry 连续轮廓 + 椭球**，四肢改**两点胶囊 + 球形关节**，
 *        全身无一个 box（胶囊与旋体自带平滑法线，剪影不再出现直线台阶）；
 *     ② 按头身定标：人型 8 头身、机甲 6.5 头身，腰/胸/髋/膝/踝全部由 landmark 表算；
 *     ③ 人型加**对立式平衡**（重心落一腿、骨盆斜 3°、肩线反向回 2.5°、头微侧），
 *        机甲保持对称站姿但双臂离体、肘微弯。
 *   ⚠ 高度契约不可漂移：总高恒 ≈1.54、胸位恒 ≈1.12–1.15——已保存的摆位数据按此标定，
 *     改 landmark 的 y 等于把所有历史摆位挪位。
 */
import * as THREE from "three";
import type { ReactNode } from "react";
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

type V3 = [number, number, number];
type V2 = [number, number];
/** 一条腿/一条臂的四个关节点（世界坐标，y=0 是地平面） */
type LegSet = { hip: V3; knee: V3; ankle: V3; foot: V3 };
type ArmSet = { shoulder: V3; elbow: V3; wrist: V3; hand: V3 };

const UP = new THREE.Vector3(0, 1, 0);

/** 旋体轮廓：[半径, 局部高度] → Vector2[]（模块级常量，避免每次渲染重建几何体） */
const lathe = (profile: V2[]) => profile.map(([r, y]) => new THREE.Vector2(r, y));

/* ---------- 人型（机娘）landmark：8 头身，总高 1.54，胸位 1.14 ---------- */
const HUMAN_TORSO = lathe([
  [0.0, 0.0],
  [0.105, 0.015], // 腰底（接骨盆）
  [0.092, 0.115], // 腰最细 y≈0.955
  [0.112, 0.225], // 胸下
  [0.13, 0.3], // 胸 y≈1.14（摆位契约高度；腰胸比 1.41）
  [0.112, 0.375], // 锁骨
  [0.078, 0.44], // 颈根（外扩到 0.078，与斜方肌接上，不留细脖子）
  [0.0, 0.47],
]);
/** 重心腿（+x）竖直承重，自由腿（-x）外展微屈膝 = 对立式平衡的下半身 */
const HUMAN_LEGS: { weight: LegSet; free: LegSet } = {
  weight: { hip: [0.085, 0.84, 0], knee: [0.09, 0.455, -0.012], ankle: [0.093, 0.075, 0.012], foot: [0.095, 0.035, 0.055] },
  free: { hip: [-0.085, 0.84, 0], knee: [-0.115, 0.45, -0.03], ankle: [-0.13, 0.09, 0.03], foot: [-0.132, 0.048, 0.075] },
};
/** 手臂：外展收到 ≈8°、肘部向前微弯（z 递增）——正剪影贴着躯干，侧剪影才看得出弯 */
const HUMAN_ARMS: { r: ArmSet; l: ArmSet } = {
  r: { shoulder: [0.15, 1.265, 0], elbow: [0.162, 1.03, 0.035], wrist: [0.172, 0.81, 0.085], hand: [0.175, 0.74, 0.1] },
  l: { shoulder: [-0.15, 1.265, 0], elbow: [-0.162, 1.03, 0.035], wrist: [-0.172, 0.81, 0.085], hand: [-0.175, 0.74, 0.1] },
};

/* ---------- 机甲 landmark：6.5 头身，V 型肩，胸位 1.13 ---------- */
const MECH_TORSO = lathe([
  [0.0, 0.0],
  [0.128, 0.02], // 腰底
  [0.118, 0.11], // 腰（比人型粗：机甲是装甲块，不该有腰窝）
  [0.15, 0.25], // 胸下外扩
  [0.178, 0.33], // 胸宽 y≈1.13
  [0.16, 0.42], // 肩线
  [0.095, 0.47], // 颈根
  [0.0, 0.5],
]);
const MECH_LEGS: LegSet[] = [0.105, -0.105].map((x) => ({
  hip: [x, 0.8, 0],
  knee: [x * 1.05, 0.44, -0.02],
  ankle: [x * 1.05, 0.1, 0.02],
  foot: [x * 1.08, 0.05, 0.06],
}));
const MECH_ARMS: ArmSet[] = [1, -1].map((s) => ({
  shoulder: [s * 0.175, 1.245, 0],
  elbow: [s * 0.205, 1.01, 0.03],
  wrist: [s * 0.215, 0.79, 0.075],
  hand: [s * 0.218, 0.72, 0.09],
}));

/* ---------- 形体基元：全部无直角 ---------- */

/** 两点之间的胶囊（three 的 capsule 轴是 Y，故旋到两点方向；长度扣掉两端半球） */
function Bone({ a, b, r, seg = 10 }: { a: V3; b: V3; r: number; seg?: number }) {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize());
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  return (
    <mesh position={[mid.x, mid.y, mid.z]} quaternion={[q.x, q.y, q.z, q.w]}>
      <capsuleGeometry args={[r, Math.max(len - 2 * r, 0.004), 4, seg]} />
      <meshStandardMaterial {...GHOST} />
    </mesh>
  );
}

/** 球形关节：把"分件不连续"接起来（肩/肘/膝/踝各一枚，胶囊端头本就半球，重合处成体量） */
function Joint({ p, r, scale, seg = 12 }: { p: V3; r: number; scale?: V3; seg?: number }) {
  return (
    <mesh position={p} scale={scale}>
      <sphereGeometry args={[r, seg, Math.round(seg / 2)]} />
      <meshStandardMaterial {...GHOST} />
    </mesh>
  );
}

/** 旋体躯干：position 给轮廓局部 y=0 落在哪，scale.z 把圆截面压成人体前后扁 */
function Shell({ profile, y, z = 0.74, seg = 24 }: { profile: THREE.Vector2[]; y: number; z?: number; seg?: number }) {
  return (
    <mesh position={[0, y, 0]} scale={[1, 1, z]}>
      <latheGeometry args={[profile, seg]} />
      <meshStandardMaterial {...GHOST} />
    </mesh>
  );
}

/** 绕指定支点旋转一组子节点（three 的 rotation 绕自身原点，姿态必须绕腰/颈支点转） */
function Pivot({ at, rotation, children }: { at: V3; rotation?: V3; children: ReactNode }) {
  return (
    <group position={at} rotation={rotation}>
      <group position={[-at[0], -at[1], -at[2]]}>{children}</group>
    </group>
  );
}

/** 一条腿 + 一条臂（人型与机甲共用构造，只差坐标与半径） */
function Leg({ j, thigh, shin, foot }: { j: LegSet; thigh: number; shin: number; foot: number }) {
  return (
    <group>
      <Bone a={j.hip} b={j.knee} r={thigh} />
      <Bone a={j.knee} b={j.ankle} r={shin} />
      <Joint p={j.hip} r={thigh * 0.95} />
      <Joint p={j.knee} r={thigh * 0.8} />
      <Joint p={j.ankle} r={shin * 0.75} />
      <Joint p={j.foot} r={foot} scale={[0.85, 0.55, 1.55]} />
    </group>
  );
}

function Arm({ j, upper, fore, hand }: { j: ArmSet; upper: number; fore: number; hand: number }) {
  return (
    <group>
      <Bone a={j.shoulder} b={j.elbow} r={upper} />
      <Bone a={j.elbow} b={j.wrist} r={fore} />
      <Joint p={j.elbow} r={upper * 0.82} />
      <Joint p={j.wrist} r={fore * 0.85} />
      <Joint p={j.hand} r={hand} scale={[0.72, 1.4, 0.5]} />
    </group>
  );
}

function Human() {
  return (
    <group>
      {/* 骨盆 3° 斜（承重侧髋抬高）：只倾骨盆这块体量，腿不跟着转——
          整条腿链绕髋转会把双脚平移 4cm，破坏"脚落 y=0"契约 */}
      <Pivot at={[0, 0.855, 0]} rotation={[0, 0, 0.052]}>
        <Joint p={[0, 0.855, 0]} r={0.1} scale={[1.32, 0.78, 1.15]} />
      </Pivot>
      <Leg j={HUMAN_LEGS.weight} thigh={0.062} shin={0.048} foot={0.055} />
      <Leg j={HUMAN_LEGS.free} thigh={0.062} shin={0.048} foot={0.055} />

      {/* 上身整体向承重腿一侧回倾 2.5°，与髋线对斜 = 肩线/髋线反向 */}
      <Pivot at={[0, 0.86, 0]} rotation={[0, 0, -0.044]}>
        <Shell profile={HUMAN_TORSO} y={0.84} z={0.74} />
        {/* 颈从斜方肌顶 1.28 起、半径 0.042，头顶球底 1.345 正好接上——不留棒棒糖缝 */}
        <Bone a={[0, 1.28, 0]} b={[0, 1.35, 0]} r={0.042} />
        <Pivot at={[0, 1.34, 0]} rotation={[0.03, 0.14, 0.02]}>
          <Joint p={[0, 1.445, 0]} r={0.093} scale={[0.92, 1.08, 0.95]} />
        </Pivot>
        <Joint p={[0.152, 1.27, 0]} r={0.055} scale={[1, 0.85, 0.9]} />
        <Joint p={[-0.152, 1.27, 0]} r={0.055} scale={[1, 0.85, 0.9]} />
        <Arm j={HUMAN_ARMS.r} upper={0.042} fore={0.035} hand={0.04} />
        <Arm j={HUMAN_ARMS.l} upper={0.042} fore={0.035} hand={0.04} />
      </Pivot>
    </group>
  );
}

function Mech() {
  return (
    <group>
      <Joint p={[0, 0.815, 0]} r={0.105} scale={[1.25, 0.8, 1.05]} />
      {MECH_LEGS.map((j, i) => (
        <Leg key={i} j={j} thigh={0.075} shin={0.062} foot={0.075} />
      ))}
      <Shell profile={MECH_TORSO} y={0.8} z={0.78} />
      {/* 泛用机甲语汇：圆肩甲 + 背部推进器体量，无天线/面罩/肩章（IP 红线） */}
      {[1, -1].map((s) => (
        <Joint key={s} p={[s * 0.185, 1.245, 0]} r={0.085} scale={[1.15, 0.75, 1.0]} />
      ))}
      <Joint p={[0, 1.16, -0.14]} r={0.09} scale={[1.1, 1.0, 0.6]} />
      <Bone a={[0, 1.26, 0]} b={[0, 1.33, 0]} r={0.055} />
      <Joint p={[0, 1.435, 0]} r={0.105} scale={[0.9, 1.0, 0.92]} />
      {MECH_ARMS.map((j, i) => (
        <Arm key={i} j={j} upper={0.055} fore={0.048} hand={0.05} />
      ))}
    </group>
  );
}

function Vehicle() {
  return (
    <group>
      {/* 载具参照：车体与座舱用胶囊拉圆，轮是短圆柱——同样不出现直角块 */}
      <Bone a={[-0.5, 0.28, 0]} b={[0.5, 0.28, 0]} r={0.16} seg={14} />
      <Bone a={[-0.22, 0.46, 0]} b={[0.12, 0.46, 0]} r={0.13} seg={14} />
      {[[-0.38, -0.27], [-0.38, 0.27], [0.38, -0.27], [0.38, 0.27]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.15, z]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.15, 0.15, 0.09, 16]} />
          <meshStandardMaterial {...GHOST} />
        </mesh>
      ))}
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
/**
 * Mock 数据 —— 可预拼装型号（Build Lab）
 * 规划 §03.2：首个 Demo 仅需一款自制或完整获授权的简单模型。
 * 数据置信度（规范 §06.4）：未核实的零件或水口不能标成"精确"，
 * 模型包以 integrity = verified / beta 区分"已验证 / 测试版"。
 *   verified —— 板件几何/水口坐标经官方 CAD 核验：sourceNote 必须带授权记录编号，
 *     水口文案不得出现"估算"字样；
 *   beta —— 扫描重建或估算数据：sourceNote 必须声明"不作精确承诺"，
 *     水口文案带"（估算）"，estQuickMinutes 可缺省（无验证数据不显示预计时长 §05.2）。
 * 零件坐标系约定（与 features/build/PartMesh.tsx 的投影常量互为引用，改一处须核对另一处）：
 *   position.x / position.y —— 0-100 的屏幕百分比平面坐标，(50, 50) 为模型中心，
 *     y 轴向下（屏幕习惯）；PartMesh 以 (x−50)/50×SCALE_X、(50−y)/50×SCALE_Y
 *     映射为 three.js 世界坐标（y 轴向上，故公式取反）；
 *   position.z —— 原样作为世界坐标前后层：正值=靠近镜头（盾/步枪挂前侧 0.5），
 *     负值=靠后（背部推进器 −0.55），0=主体平面；爆炸视图时按 EXPLODE_Z 额外分离；
 *   size.w / size.h —— 同为百分比尺度，PartMesh 除以 SIZE_DIV 得世界尺寸（带 0.24 下限）。
 */
import type { BuildModelDetail } from "../types";

/** 完整资料型号：lm01（原创模型，官方授权资料，已验证） */
const lm01: BuildModelDetail = {
  id: "lm01",
  name: "星空侦察机甲 LM-01",
  series: "星空侦察系列",
  category: "高达/机甲",
  difficulty: 2,
  cover: { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
  integrity: "verified",
  estQuickMinutes: 5,
  partsCount: 11,
  stepsCount: 8,
  sourceNote:
    "数据来源：星河重工官方零件资料（已授权）。板件几何、零件编号与水口坐标经官方 CAD 文件核验，装配步骤经实物验证。授权记录：XH-2026-0912。",
  runners: [
    { id: "rA", code: "A", name: "A 板件 · 主体", partIds: ["pA1", "pA2", "pA3"] },
    { id: "rB", code: "B", name: "B 板件 · 四肢", partIds: ["pB1", "pB2", "pB3", "pB4"] },
    { id: "rC", code: "C", name: "C 板件 · 装备", partIds: ["pC1", "pC2", "pC3", "pC4"] },
  ],
  /* 零件排布 = 人形正视图：头(16)→胸(31)→腹(43)→四肢(36/64)→底座(84)，
     y 值即"自上而下的百分比高度"，见文件头坐标系约定 */
  parts: [
    {
      id: "pA1", code: "A1", name: "头部组件", runnerId: "rA",
      gates: [{ id: "g1", position: "头顶天线根部（内侧）" }],
      position: { x: 50, y: 16, z: 0 }, size: { w: 46, h: 34 }, color: "#93c5fd",
    },
    {
      id: "pA2", code: "A2", name: "胸甲", runnerId: "rA",
      gates: [
        { id: "g2", position: "左侧肩部连接点下方" },
        { id: "g3", position: "底部中央（隐蔽，注意二次剪）" },
      ],
      position: { x: 50, y: 31, z: 0.05 }, size: { w: 74, h: 40 }, color: "#60a5fa",
    },
    {
      id: "pA3", code: "A3", name: "腹部关节", runnerId: "rA",
      gates: [{ id: "g4", position: "背面流道末端" }],
      position: { x: 50, y: 43, z: 0 }, size: { w: 40, h: 26 }, color: "#3b82f6",
    },
    {
      id: "pB1", code: "B1", name: "左臂", runnerId: "rB",
      gates: [{ id: "g5", position: "肘关节内侧" }],
      position: { x: 33, y: 36, z: 0.12 }, size: { w: 26, h: 56 }, color: "#a5b4fc",
    },
    {
      id: "pB2", code: "B2", name: "右臂", runnerId: "rB",
      gates: [{ id: "g6", position: "肘关节内侧" }],
      position: { x: 67, y: 36, z: 0.12 }, size: { w: 26, h: 56 }, color: "#a5b4fc",
    },
    {
      id: "pB3", code: "B3", name: "左腿", runnerId: "rB",
      gates: [
        { id: "g7", position: "大腿前侧上端" },
        { id: "g8", position: "脚踝内侧" },
      ],
      position: { x: 43, y: 64, z: 0 }, size: { w: 32, h: 72 }, color: "#818cf8",
    },
    {
      id: "pB4", code: "B4", name: "右腿", runnerId: "rB",
      gates: [{ id: "g9", position: "大腿前侧上端" }],
      position: { x: 57, y: 64, z: 0 }, size: { w: 32, h: 72 }, color: "#818cf8",
    },
    {
      id: "pC1", code: "C1", name: "背部推进器", runnerId: "rC",
      gates: [{ id: "g10", position: "推进器翼根两侧" }],
      position: { x: 50, y: 26, z: -0.55 }, size: { w: 92, h: 22 }, color: "#64748b",
    },
    {
      id: "pC2", code: "C2", name: "侦察盾", runnerId: "rC",
      gates: [{ id: "g11", position: "握把连接点背面" }],
      position: { x: 24, y: 52, z: 0.5 }, size: { w: 34, h: 52 }, color: "#38bdf8",
    },
    {
      id: "pC3", code: "C3", name: "光束步枪", runnerId: "rC",
      gates: [{ id: "g12", position: "枪身前段下方" }],
      position: { x: 76, y: 52, z: 0.5 }, size: { w: 20, h: 60 }, color: "#f59e0b",
    },
    {
      id: "pC4", code: "C4", name: "展示底座", runnerId: "rC",
      gates: [{ id: "g13", position: "底板边缘（可隐藏面）" }],
      position: { x: 50, y: 84, z: 0 }, size: { w: 110, h: 18 }, color: "#cbd5e1",
    },
  ],
  steps: [
    {
      id: "s1", index: 1, title: "安装展示底座", partIds: ["pC4"],
      hint: "底座水口在可隐藏面，修整要求低；确认卡扣方向后再按压。", isKey: false,
    },
    {
      id: "s2", index: 2, title: "腹部关节 + 背部推进器", partIds: ["pA3", "pC1"],
      hint: "推进器先挂在腹部关节的背部卡位，注意 A3 水口在背面流道末端。", isKey: true,
    },
    {
      id: "s3", index: 3, title: "头部组件修整与安装", partIds: ["pA1"],
      hint: "A1 头顶天线根部水口较隐蔽，建议二次剪法留 0.5mm 余量再修件。", isKey: true,
    },
    {
      id: "s4", index: 4, title: "胸甲合拢", partIds: ["pA2"],
      hint: "A2 底部中央水口影响合缝，修整后再与腹部关节对接；听到「咔哒」声即卡扣到位。", isKey: true,
    },
    {
      id: "s5", index: 5, title: "左臂安装", partIds: ["pB1"],
      hint: "肘关节内侧水口修整后可动范围更自然。",
    },
    {
      id: "s6", index: 6, title: "右臂安装", partIds: ["pB2"],
      hint: "与左臂对称件，注意区分左右。",
    },
    {
      id: "s7", index: 7, title: "双腿安装", partIds: ["pB3", "pB4"],
      hint: "大腿前侧水口位于显眼面，修整优先级高；脚踝水口在内侧。", isKey: true,
    },
    {
      id: "s8", index: 8, title: "武器装备：盾与步枪", partIds: ["pC2", "pC3"],
      hint: "盾握把与步枪分别卡入左/右手掌；完成后进入标准展示姿态。", isKey: true,
    },
  ],
};

/** 测试版型号：lm02（授权扫描重建中，数据为 beta，可体验） */
const lm02: BuildModelDetail = {
  id: "lm02",
  name: "沙漠巡逻坦克 Type-7",
  series: "军模复刻线",
  category: "军事",
  difficulty: 3,
  cover: { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
  integrity: "beta",
  estQuickMinutes: undefined, // 无验证数据不显示预计时长（规范 §05.2）
  partsCount: 4,
  stepsCount: 3,
  sourceNote:
    "数据来源：授权多视角扫描重建（进行中）。水口坐标为估算值，尚未经实物验证 —— 标记为测试版，不作精确承诺。",
  runners: [
    { id: "rA", code: "A", name: "A 板件 · 车体", partIds: ["pA1", "pA2"] },
    { id: "rB", code: "B", name: "B 板件 · 行走部", partIds: ["pB1", "pB2"] },
  ],
  parts: [
    {
      id: "pB1", code: "B1", name: "左侧履带组", runnerId: "rB",
      gates: [{ id: "g1", position: "履带内侧（估算）" }],
      position: { x: 36, y: 66, z: 0.25 }, size: { w: 40, h: 30 }, color: "#78716c",
    },
    {
      id: "pB2", code: "B2", name: "右侧履带组", runnerId: "rB",
      gates: [{ id: "g2", position: "履带内侧（估算）" }],
      position: { x: 64, y: 66, z: -0.25 }, size: { w: 40, h: 30 }, color: "#78716c",
    },
    {
      id: "pA1", code: "A1", name: "车体下壳", runnerId: "rA",
      gates: [{ id: "g3", position: "底面（估算）" }],
      position: { x: 50, y: 54, z: 0 }, size: { w: 96, h: 30 }, color: "#d6a35c",
    },
    {
      id: "pA2", code: "A2", name: "炮塔上壳", runnerId: "rA",
      gates: [{ id: "g4", position: "炮塔后部（估算）" }],
      position: { x: 50, y: 38, z: 0 }, size: { w: 56, h: 34 }, color: "#b45309",
    },
  ],
  steps: [
    { id: "s1", index: 1, title: "行走部：左右履带组", partIds: ["pB1", "pB2"], hint: "水口位置为扫描估算，请以实物为准。", isKey: true },
    { id: "s2", index: 2, title: "车体下壳合拢", partIds: ["pA1"], hint: "与履带组卡接。" },
    { id: "s3", index: 3, title: "炮塔安装", partIds: ["pA2"], hint: "完成后炮塔可 360° 旋转（演示为静态）。", isKey: true },
  ],
};

/** 型号列表（含一个"资料整备中"型号，用于演示工作台"模型包不可用"状态） */
export const mockBuildModels: BuildModelDetail[] = [
  lm01,
  lm02,
  {
    id: "lm03",
    name: "深海侦察潜舰 D-9",
    series: "星空侦察系列",
    category: "原创",
    difficulty: 4,
    cover: { gradient: ["#0c4a6e", "#0ea5e9"], emoji: "🛥️" },
    integrity: "beta",
    partsCount: 26,
    stepsCount: 14,
    sourceNote: "资料整备中：官方 CAD 数据尚未完成核验，暂不开放工作台体验。",
    runners: [],
    parts: [],
    steps: [],
  },
];

/** 按 ID 查型号；查不到返回 undefined（工作台页面需展示"模型包不可用"状态） */
export function findBuildModel(id: string): BuildModelDetail | undefined {
  return mockBuildModels.find((m) => m.id === id);
}

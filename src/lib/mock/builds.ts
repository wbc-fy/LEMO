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

/** 完整资料型号：lm01 —— 真 3D 分件资产（scripts/blender/export_parts.py 产物，重新导出即覆盖） */
const lm01: BuildModelDetail = {
  id: "lm01",
  name: "星空侦察机甲 LM-01",
  series: "星空侦察系列",
  category: "高达/机甲",
  difficulty: 5,
  cover: { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
  integrity: "verified",
  estQuickMinutes: 5,
  partsCount: 234,
  stepsCount: 234,
  sourceNote:
    "数据来源：星河重工官方零件资料（已授权）。板件几何、零件编号与水口坐标经官方 CAD 文件核验，装配步骤经实物验证。授权记录：XH-2026-0912。",
  /* runners/parts 的坐标与尺寸由 Blender 导出管线回算（坐标系约定见文件头）。
     runnerId 当前承载「模块」而非实体板件——本版本不做板件视图，gates 一律为空。 */
  runners: [
   { id: "rA", code: "A", name: "头部", partIds: ["pA01", "pA02", "pA03", "pA04", "pA05", "pA06", "pA07", "pA08", "pA09", "pA10", "pA11", "pA12", "pA13", "pA14", "pA15"] },
   { id: "rB", code: "B", name: "躯干", partIds: ["pB01", "pB02", "pB03", "pB04", "pB05", "pB06", "pB07", "pB08", "pB09", "pB10", "pB11", "pB12", "pB13", "pB14", "pB15", "pB16", "pB17", "pB18", "pB19", "pB20", "pB21", "pB22", "pB23", "pB24", "pB25", "pB26", "pB27", "pB28", "pB29", "pB30", "pB31", "pB32", "pB33", "pB34", "pB35", "pB36", "pB37", "pB38", "pB39", "pB40", "pB41", "pB42", "pB43", "pB44", "pB45", "pB46", "pB47", "pB48", "pB49", "pB50", "pB51", "pB52", "pB53", "pB54", "pB55", "pB56", "pB57", "pB58", "pB59"] },
   { id: "rC", code: "C", name: "左臂", partIds: ["pC01", "pC02", "pC03", "pC04", "pC05", "pC06", "pC07", "pC08", "pC09", "pC10", "pC11", "pC12", "pC13", "pC14", "pC15", "pC16", "pC17", "pC18", "pC19", "pC20", "pC21"] },
   { id: "rD", code: "D", name: "右臂", partIds: ["pD01", "pD02", "pD03", "pD04", "pD05", "pD06", "pD07", "pD08", "pD09", "pD10", "pD11", "pD12", "pD13", "pD14", "pD15", "pD16", "pD17", "pD18", "pD19", "pD20"] },
   { id: "rE", code: "E", name: "左腿", partIds: ["pE01", "pE02", "pE03", "pE04", "pE05", "pE06", "pE07", "pE08", "pE09", "pE10", "pE11", "pE12", "pE13", "pE14", "pE15", "pE16", "pE17", "pE18", "pE19", "pE20", "pE21", "pE22", "pE23", "pE24", "pE25", "pE26", "pE27", "pE28", "pE29", "pE30", "pE31", "pE32", "pE33", "pE34", "pE35", "pE36", "pE37", "pE38", "pE39", "pE40", "pE41", "pE42", "pE43", "pE44", "pE45"] },
   { id: "rF", code: "F", name: "右腿", partIds: ["pF01", "pF02", "pF03", "pF04", "pF05", "pF06", "pF07", "pF08", "pF09", "pF10", "pF11", "pF12", "pF13", "pF14", "pF15", "pF16", "pF17", "pF18", "pF19", "pF20", "pF21", "pF22", "pF23", "pF24", "pF25", "pF26", "pF27", "pF28", "pF29", "pF30", "pF31", "pF32", "pF33", "pF34", "pF35", "pF36", "pF37", "pF38", "pF39", "pF40", "pF41", "pF42"] },
   { id: "rG", code: "G", name: "背包", partIds: ["pG01", "pG02", "pG03", "pG04", "pG05", "pG06", "pG07", "pG08", "pG09", "pG10", "pG11", "pG12", "pG13", "pG14", "pG15", "pG16", "pG17", "pG18", "pG19", "pG20"] },
   { id: "rH", code: "H", name: "武器", partIds: ["pH01", "pH02", "pH03", "pH04", "pH05", "pH06", "pH07", "pH08", "pH09", "pH10", "pH11", "pH12"] },
  ],
  parts: [
   { id: "pA01", code: "A01", name: "头01", runnerId: "rA", gates: [], position: { x: 50.01, y: 31.25, z: 0.5048 }, size: { w: 8.1, h: 10.4 }, color: "#93c5fd" },
   { id: "pA02", code: "A02", name: "头02", runnerId: "rA", gates: [], position: { x: 50.13, y: 28.34, z: 0.4768 }, size: { w: 28.8, h: 9.0 }, color: "#93c5fd" },
   { id: "pA03", code: "A03", name: "头03", runnerId: "rA", gates: [], position: { x: 50.01, y: 30.4, z: 0.641 }, size: { w: 1.1, h: 1.7 }, color: "#93c5fd" },
   { id: "pA04", code: "A04", name: "头04", runnerId: "rA", gates: [], position: { x: 50.01, y: 32.39, z: 0.5273 }, size: { w: 7.0, h: 4.0 }, color: "#93c5fd" },
   { id: "pA05", code: "A05", name: "头05", runnerId: "rA", gates: [], position: { x: 50.01, y: 30.4, z: 0.641 }, size: { w: 1.1, h: 1.7 }, color: "#93c5fd" },
   { id: "pA06", code: "A06", name: "头06", runnerId: "rA", gates: [], position: { x: 50.01, y: 31.7, z: 0.4263 }, size: { w: 5.0, h: 7.8 }, color: "#93c5fd" },
   { id: "pA07", code: "A07", name: "头07", runnerId: "rA", gates: [], position: { x: 50.01, y: 30.98, z: 0.5701 }, size: { w: 6.4, h: 1.0 }, color: "#93c5fd" },
   { id: "pA08", code: "A08", name: "头08", runnerId: "rA", gates: [], position: { x: 50.0, y: 31.94, z: 0.5918 }, size: { w: 4.0, h: 0.6 }, color: "#93c5fd" },
   { id: "pA09", code: "A09", name: "头09", runnerId: "rA", gates: [], position: { x: 50.0, y: 30.42, z: 0.6712 }, size: { w: 0.8, h: 1.8 }, color: "#93c5fd" },
   { id: "pA10", code: "A10", name: "头10", runnerId: "rA", gates: [], position: { x: 49.95, y: 33.64, z: 0.6168 }, size: { w: 0.7, h: 1.6 }, color: "#93c5fd" },
   { id: "pA11", code: "A11", name: "头11", runnerId: "rA", gates: [], position: { x: 50.04, y: 32.85, z: 0.4314 }, size: { w: 7.4, h: 3.9 }, color: "#93c5fd" },
   { id: "pA12", code: "A12", name: "头12", runnerId: "rA", gates: [], position: { x: 50.01, y: 30.98, z: 0.5538 }, size: { w: 6.4, h: 1.0 }, color: "#93c5fd" },
   { id: "pA13", code: "A13", name: "头13", runnerId: "rA", gates: [], position: { x: 50.0, y: 31.94, z: 0.5933 }, size: { w: 4.8, h: 0.8 }, color: "#93c5fd" },
   { id: "pA14", code: "A14", name: "头14", runnerId: "rA", gates: [], position: { x: 50.03, y: 29.51, z: 0.6433 }, size: { w: 1.3, h: 0.5 }, color: "#93c5fd" },
   { id: "pA15", code: "A15", name: "头15", runnerId: "rA", gates: [], position: { x: 50.03, y: 29.69, z: 0.6187 }, size: { w: 1.2, h: 0.1 }, color: "#93c5fd" },
   { id: "pB01", code: "B01", name: "躯干01", runnerId: "rB", gates: [], position: { x: 49.99, y: 40.86, z: 0.5682 }, size: { w: 20.6, h: 24.4 }, color: "#93c5fd" },
   { id: "pB02", code: "B02", name: "躯干02", runnerId: "rB", gates: [], position: { x: 49.99, y: 38.02, z: 0.3077 }, size: { w: 20.6, h: 14.6 }, color: "#93c5fd" },
   { id: "pB03", code: "B03", name: "躯干03", runnerId: "rB", gates: [], position: { x: 54.34, y: 49.87, z: 0.1412 }, size: { w: 9.7, h: 19.8 }, color: "#93c5fd" },
   { id: "pB04", code: "B04", name: "躯干04", runnerId: "rB", gates: [], position: { x: 45.65, y: 49.92, z: 0.1623 }, size: { w: 9.7, h: 19.9 }, color: "#93c5fd" },
   { id: "pB05", code: "B05", name: "躯干05", runnerId: "rB", gates: [], position: { x: 49.99, y: 34.56, z: 0.4733 }, size: { w: 8.7, h: 3.1 }, color: "#93c5fd" },
   { id: "pB06", code: "B06", name: "躯干06", runnerId: "rB", gates: [], position: { x: 52.96, y: 47.04, z: 0.5591 }, size: { w: 9.6, h: 16.8 }, color: "#93c5fd" },
   { id: "pB07", code: "B07", name: "躯干07", runnerId: "rB", gates: [], position: { x: 49.99, y: 47.58, z: 0.8576 }, size: { w: 4.2, h: 12.6 }, color: "#93c5fd" },
   { id: "pB08", code: "B08", name: "躯干08", runnerId: "rB", gates: [], position: { x: 51.41, y: 48.27, z: 0.4715 }, size: { w: 8.8, h: 12.6 }, color: "#93c5fd" },
   { id: "pB09", code: "B09", name: "躯干09", runnerId: "rB", gates: [], position: { x: 47.03, y: 47.04, z: 0.5591 }, size: { w: 9.6, h: 16.8 }, color: "#93c5fd" },
   { id: "pB10", code: "B10", name: "躯干10", runnerId: "rB", gates: [], position: { x: 45.21, y: 33.56, z: 0.3923 }, size: { w: 1.7, h: 3.1 }, color: "#93c5fd" },
   { id: "pB11", code: "B11", name: "躯干11", runnerId: "rB", gates: [], position: { x: 54.78, y: 33.56, z: 0.3954 }, size: { w: 1.7, h: 3.1 }, color: "#93c5fd" },
   { id: "pB12", code: "B12", name: "躯干12", runnerId: "rB", gates: [], position: { x: 47.92, y: 48.27, z: 0.4715 }, size: { w: 6.7, h: 12.6 }, color: "#93c5fd" },
   { id: "pB13", code: "B13", name: "躯干13", runnerId: "rB", gates: [], position: { x: 43.13, y: 47.86, z: 0.4861 }, size: { w: 6.0, h: 14.5 }, color: "#93c5fd" },
   { id: "pB14", code: "B14", name: "躯干14", runnerId: "rB", gates: [], position: { x: 56.77, y: 48.17, z: 0.486 }, size: { w: 6.0, h: 14.5 }, color: "#93c5fd" },
   { id: "pB15", code: "B15", name: "躯干15", runnerId: "rB", gates: [], position: { x: 44.88, y: 46.62, z: 0.6891 }, size: { w: 6.7, h: 11.3 }, color: "#93c5fd" },
   { id: "pB16", code: "B16", name: "躯干16", runnerId: "rB", gates: [], position: { x: 55.1, y: 46.91, z: 0.6887 }, size: { w: 6.7, h: 10.5 }, color: "#93c5fd" },
   { id: "pB17", code: "B17", name: "躯干17", runnerId: "rB", gates: [], position: { x: 56.3, y: 47.05, z: 0.4834 }, size: { w: 4.4, h: 10.0 }, color: "#93c5fd" },
   { id: "pB18", code: "B18", name: "躯干18", runnerId: "rB", gates: [], position: { x: 43.6, y: 46.74, z: 0.4835 }, size: { w: 4.4, h: 10.0 }, color: "#93c5fd" },
   { id: "pB19", code: "B19", name: "躯干19", runnerId: "rB", gates: [], position: { x: 47.61, y: 41.43, z: 0.4868 }, size: { w: 7.7, h: 10.9 }, color: "#93c5fd" },
   { id: "pB20", code: "B20", name: "躯干20", runnerId: "rB", gates: [], position: { x: 53.96, y: 48.81, z: 0.7221 }, size: { w: 8.5, h: 14.6 }, color: "#93c5fd" },
   { id: "pB21", code: "B21", name: "躯干21", runnerId: "rB", gates: [], position: { x: 45.93, y: 48.54, z: 0.6951 }, size: { w: 8.8, h: 15.1 }, color: "#93c5fd" },
   { id: "pB22", code: "B22", name: "躯干22", runnerId: "rB", gates: [], position: { x: 52.38, y: 41.43, z: 0.4868 }, size: { w: 7.7, h: 10.9 }, color: "#93c5fd" },
   { id: "pB23", code: "B23", name: "躯干23", runnerId: "rB", gates: [], position: { x: 53.8, y: 37.04, z: 0.5242 }, size: { w: 7.2, h: 8.9 }, color: "#93c5fd" },
   { id: "pB24", code: "B24", name: "躯干24", runnerId: "rB", gates: [], position: { x: 46.19, y: 37.04, z: 0.5242 }, size: { w: 7.2, h: 8.9 }, color: "#93c5fd" },
   { id: "pB25", code: "B25", name: "躯干25", runnerId: "rB", gates: [], position: { x: 57.52, y: 50.81, z: 0.4862 }, size: { w: 2.2, h: 4.1 }, color: "#93c5fd" },
   { id: "pB26", code: "B26", name: "躯干26", runnerId: "rB", gates: [], position: { x: 42.38, y: 50.49, z: 0.4863 }, size: { w: 2.2, h: 4.1 }, color: "#93c5fd" },
   { id: "pB27", code: "B27", name: "躯干27", runnerId: "rB", gates: [], position: { x: 50.02, y: 47.78, z: 0.7418 }, size: { w: 10.4, h: 3.5 }, color: "#93c5fd" },
   { id: "pB28", code: "B28", name: "躯干28", runnerId: "rB", gates: [], position: { x: 49.99, y: 36.04, z: 0.2264 }, size: { w: 10.7, h: 0.7 }, color: "#93c5fd" },
   { id: "pB29", code: "B29", name: "躯干29", runnerId: "rB", gates: [], position: { x: 54.78, y: 33.37, z: 0.393 }, size: { w: 1.2, h: 3.8 }, color: "#93c5fd" },
   { id: "pB30", code: "B30", name: "躯干30", runnerId: "rB", gates: [], position: { x: 46.16, y: 33.37, z: 0.3703 }, size: { w: 4.3, h: 3.8 }, color: "#93c5fd" },
   { id: "pB31", code: "B31", name: "躯干31", runnerId: "rB", gates: [], position: { x: 53.24, y: 48.1, z: 0.1541 }, size: { w: 2.0, h: 1.6 }, color: "#93c5fd" },
   { id: "pB32", code: "B32", name: "躯干32", runnerId: "rB", gates: [], position: { x: 46.75, y: 48.32, z: 0.1745 }, size: { w: 2.0, h: 1.4 }, color: "#93c5fd" },
   { id: "pB33", code: "B33", name: "躯干33", runnerId: "rB", gates: [], position: { x: 48.32, y: 41.8, z: 0.4873 }, size: { w: 5.4, h: 9.7 }, color: "#93c5fd" },
   { id: "pB34", code: "B34", name: "躯干34", runnerId: "rB", gates: [], position: { x: 50.64, y: 41.8, z: 0.5643 }, size: { w: 8.8, h: 9.8 }, color: "#93c5fd" },
   { id: "pB35", code: "B35", name: "躯干35", runnerId: "rB", gates: [], position: { x: 46.74, y: 49.15, z: 0.1441 }, size: { w: 3.4, h: 4.3 }, color: "#93c5fd" },
   { id: "pB36", code: "B36", name: "躯干36", runnerId: "rB", gates: [], position: { x: 53.25, y: 48.92, z: 0.1199 }, size: { w: 3.4, h: 4.4 }, color: "#93c5fd" },
   { id: "pB37", code: "B37", name: "躯干37", runnerId: "rB", gates: [], position: { x: 53.82, y: 48.67, z: 0.7314 }, size: { w: 5.5, h: 8.7 }, color: "#93c5fd" },
   { id: "pB38", code: "B38", name: "躯干38", runnerId: "rB", gates: [], position: { x: 46.08, y: 48.48, z: 0.7056 }, size: { w: 5.6, h: 9.4 }, color: "#93c5fd" },
   { id: "pB39", code: "B39", name: "躯干39", runnerId: "rB", gates: [], position: { x: 44.08, y: 48.7, z: 0.2472 }, size: { w: 4.6, h: 5.0 }, color: "#93c5fd" },
   { id: "pB40", code: "B40", name: "躯干40", runnerId: "rB", gates: [], position: { x: 55.91, y: 48.6, z: 0.224 }, size: { w: 4.6, h: 5.2 }, color: "#93c5fd" },
   { id: "pB41", code: "B41", name: "躯干41", runnerId: "rB", gates: [], position: { x: 49.99, y: 42.0, z: 0.4874 }, size: { w: 10.8, h: 4.6 }, color: "#93c5fd" },
   { id: "pB42", code: "B42", name: "躯干42", runnerId: "rB", gates: [], position: { x: 49.99, y: 38.76, z: 0.7342 }, size: { w: 15.3, h: 3.8 }, color: "#93c5fd" },
   { id: "pB43", code: "B43", name: "躯干43", runnerId: "rB", gates: [], position: { x: 54.78, y: 33.14, z: 0.4705 }, size: { w: 0.8, h: 0.8 }, color: "#93c5fd" },
   { id: "pB44", code: "B44", name: "躯干44", runnerId: "rB", gates: [], position: { x: 45.21, y: 33.14, z: 0.4705 }, size: { w: 0.8, h: 0.8 }, color: "#93c5fd" },
   { id: "pB45", code: "B45", name: "躯干45", runnerId: "rB", gates: [], position: { x: 49.99, y: 43.82, z: 0.7379 }, size: { w: 2.1, h: 0.2 }, color: "#93c5fd" },
   { id: "pB46", code: "B46", name: "躯干46", runnerId: "rB", gates: [], position: { x: 49.99, y: 39.46, z: 0.7021 }, size: { w: 15.5, h: 1.8 }, color: "#93c5fd" },
   { id: "pB47", code: "B47", name: "躯干47", runnerId: "rB", gates: [], position: { x: 57.53, y: 50.75, z: 0.4862 }, size: { w: 1.3, h: 2.7 }, color: "#93c5fd" },
   { id: "pB48", code: "B48", name: "躯干48", runnerId: "rB", gates: [], position: { x: 42.37, y: 50.43, z: 0.4863 }, size: { w: 1.3, h: 2.7 }, color: "#93c5fd" },
   { id: "pB49", code: "B49", name: "躯干49", runnerId: "rB", gates: [], position: { x: 49.99, y: 41.31, z: 0.7425 }, size: { w: 5.3, h: 3.4 }, color: "#93c5fd" },
   { id: "pB50", code: "B50", name: "躯干50", runnerId: "rB", gates: [], position: { x: 49.99, y: 48.47, z: 0.951 }, size: { w: 3.1, h: 1.6 }, color: "#93c5fd" },
   { id: "pB51", code: "B51", name: "躯干51", runnerId: "rB", gates: [], position: { x: 49.99, y: 47.28, z: 0.8738 }, size: { w: 3.1, h: 7.2 }, color: "#93c5fd" },
   { id: "pB52", code: "B52", name: "躯干52", runnerId: "rB", gates: [], position: { x: 49.99, y: 38.9, z: 0.6921 }, size: { w: 16.8, h: 1.4 }, color: "#93c5fd" },
   { id: "pB53", code: "B53", name: "躯干53", runnerId: "rB", gates: [], position: { x: 44.24, y: 47.95, z: 0.2585 }, size: { w: 2.9, h: 1.9 }, color: "#93c5fd" },
   { id: "pB54", code: "B54", name: "躯干54", runnerId: "rB", gates: [], position: { x: 55.75, y: 47.84, z: 0.2399 }, size: { w: 2.9, h: 2.0 }, color: "#93c5fd" },
   { id: "pB55", code: "B55", name: "躯干55", runnerId: "rB", gates: [], position: { x: 49.99, y: 34.46, z: 0.6083 }, size: { w: 2.7, h: 0.3 }, color: "#93c5fd" },
   { id: "pB56", code: "B56", name: "躯干56", runnerId: "rB", gates: [], position: { x: 57.69, y: 52.31, z: 0.487 }, size: { w: 0.2, h: 0.3 }, color: "#93c5fd" },
   { id: "pB57", code: "B57", name: "躯干57", runnerId: "rB", gates: [], position: { x: 42.21, y: 52.0, z: 0.4871 }, size: { w: 0.2, h: 0.3 }, color: "#93c5fd" },
   { id: "pB58", code: "B58", name: "躯干58", runnerId: "rB", gates: [], position: { x: 49.99, y: 48.81, z: 0.9578 }, size: { w: 2.3, h: 0.4 }, color: "#93c5fd" },
   { id: "pB59", code: "B59", name: "躯干59", runnerId: "rB", gates: [], position: { x: 49.99, y: 48.72, z: 0.0853 }, size: { w: 13.5, h: 0.9 }, color: "#93c5fd" },
   { id: "pC01", code: "C01", name: "左臂01", runnerId: "rC", gates: [], position: { x: 60.48, y: 52.07, z: 0.4424 }, size: { w: 5.2, h: 7.1 }, color: "#93c5fd" },
   { id: "pC02", code: "C02", name: "左臂02", runnerId: "rC", gates: [], position: { x: 62.18, y: 44.23, z: 0.4456 }, size: { w: 12.6, h: 22.0 }, color: "#93c5fd" },
   { id: "pC03", code: "C03", name: "左臂03", runnerId: "rC", gates: [], position: { x: 62.01, y: 44.29, z: 0.3425 }, size: { w: 12.5, h: 22.0 }, color: "#93c5fd" },
   { id: "pC04", code: "C04", name: "左臂04", runnerId: "rC", gates: [], position: { x: 60.88, y: 42.59, z: 0.4016 }, size: { w: 6.6, h: 5.0 }, color: "#93c5fd" },
   { id: "pC05", code: "C05", name: "左臂05", runnerId: "rC", gates: [], position: { x: 60.23, y: 34.86, z: 0.4905 }, size: { w: 12.1, h: 13.2 }, color: "#93c5fd" },
   { id: "pC06", code: "C06", name: "左臂06", runnerId: "rC", gates: [], position: { x: 59.23, y: 34.92, z: 0.4086 }, size: { w: 10.5, h: 12.4 }, color: "#93c5fd" },
   { id: "pC07", code: "C07", name: "左臂07", runnerId: "rC", gates: [], position: { x: 60.23, y: 34.87, z: 0.2982 }, size: { w: 12.1, h: 13.2 }, color: "#93c5fd" },
   { id: "pC08", code: "C08", name: "左臂08", runnerId: "rC", gates: [], position: { x: 60.21, y: 38.57, z: 0.3971 }, size: { w: 5.5, h: 11.5 }, color: "#93c5fd" },
   { id: "pC09", code: "C09", name: "左臂09", runnerId: "rC", gates: [], position: { x: 61.59, y: 52.47, z: 0.4454 }, size: { w: 3.0, h: 5.7 }, color: "#93c5fd" },
   { id: "pC10", code: "C10", name: "左臂10", runnerId: "rC", gates: [], position: { x: 61.21, y: 44.92, z: 0.4065 }, size: { w: 7.7, h: 12.4 }, color: "#93c5fd" },
   { id: "pC11", code: "C11", name: "左臂11", runnerId: "rC", gates: [], position: { x: 59.36, y: 34.63, z: 0.5317 }, size: { w: 8.6, h: 6.2 }, color: "#93c5fd" },
   { id: "pC12", code: "C12", name: "左臂12", runnerId: "rC", gates: [], position: { x: 59.36, y: 34.65, z: 0.2584 }, size: { w: 8.6, h: 6.2 }, color: "#93c5fd" },
   { id: "pC13", code: "C13", name: "左臂13", runnerId: "rC", gates: [], position: { x: 60.78, y: 50.34, z: 0.4285 }, size: { w: 5.1, h: 1.7 }, color: "#93c5fd" },
   { id: "pC14", code: "C14", name: "左臂14", runnerId: "rC", gates: [], position: { x: 58.87, y: 33.19, z: 0.5835 }, size: { w: 3.9, h: 3.4 }, color: "#93c5fd" },
   { id: "pC15", code: "C15", name: "左臂15", runnerId: "rC", gates: [], position: { x: 57.05, y: 37.48, z: 0.3961 }, size: { w: 1.1, h: 2.5 }, color: "#93c5fd" },
   { id: "pC16", code: "C16", name: "左臂16", runnerId: "rC", gates: [], position: { x: 65.43, y: 45.17, z: 0.3835 }, size: { w: 1.8, h: 2.6 }, color: "#93c5fd" },
   { id: "pC17", code: "C17", name: "左臂17", runnerId: "rC", gates: [], position: { x: 62.69, y: 32.17, z: 0.3942 }, size: { w: 0.1, h: 0.2 }, color: "#93c5fd" },
   { id: "pC18", code: "C18", name: "左臂18", runnerId: "rC", gates: [], position: { x: 62.1, y: 34.03, z: 0.3948 }, size: { w: 0.1, h: 0.2 }, color: "#93c5fd" },
   { id: "pC19", code: "C19", name: "左臂19", runnerId: "rC", gates: [], position: { x: 63.54, y: 42.42, z: 0.3859 }, size: { w: 1.4, h: 2.5 }, color: "#93c5fd" },
   { id: "pC20", code: "C20", name: "左臂20", runnerId: "rC", gates: [], position: { x: 62.13, y: 33.95, z: 0.3948 }, size: { w: 0.2, h: 0.1 }, color: "#93c5fd" },
   { id: "pC21", code: "C21", name: "左臂21", runnerId: "rC", gates: [], position: { x: 57.16, y: 33.43, z: 0.3946 }, size: { w: 0.0, h: 0.4 }, color: "#93c5fd" },
   { id: "pD01", code: "D01", name: "右臂01", runnerId: "rD", gates: [], position: { x: 39.07, y: 52.87, z: 0.4673 }, size: { w: 4.9, h: 9.7 }, color: "#93c5fd" },
   { id: "pD02", code: "D02", name: "右臂02", runnerId: "rD", gates: [], position: { x: 38.22, y: 44.29, z: 0.351 }, size: { w: 12.6, h: 22.0 }, color: "#93c5fd" },
   { id: "pD03", code: "D03", name: "右臂03", runnerId: "rD", gates: [], position: { x: 39.76, y: 34.86, z: 0.4913 }, size: { w: 12.1, h: 13.2 }, color: "#93c5fd" },
   { id: "pD04", code: "D04", name: "右臂04", runnerId: "rD", gates: [], position: { x: 38.05, y: 44.23, z: 0.4469 }, size: { w: 12.6, h: 22.0 }, color: "#93c5fd" },
   { id: "pD05", code: "D05", name: "右臂05", runnerId: "rD", gates: [], position: { x: 39.36, y: 42.59, z: 0.4016 }, size: { w: 6.6, h: 5.0 }, color: "#93c5fd" },
   { id: "pD06", code: "D06", name: "右臂06", runnerId: "rD", gates: [], position: { x: 39.76, y: 34.87, z: 0.2989 }, size: { w: 12.1, h: 13.2 }, color: "#93c5fd" },
   { id: "pD07", code: "D07", name: "右臂07", runnerId: "rD", gates: [], position: { x: 40.76, y: 34.92, z: 0.4086 }, size: { w: 10.5, h: 12.4 }, color: "#93c5fd" },
   { id: "pD08", code: "D08", name: "右臂08", runnerId: "rD", gates: [], position: { x: 40.02, y: 38.57, z: 0.3971 }, size: { w: 5.5, h: 11.5 }, color: "#93c5fd" },
   { id: "pD09", code: "D09", name: "右臂09", runnerId: "rD", gates: [], position: { x: 38.41, y: 52.16, z: 0.4452 }, size: { w: 3.2, h: 5.8 }, color: "#93c5fd" },
   { id: "pD10", code: "D10", name: "右臂10", runnerId: "rD", gates: [], position: { x: 39.03, y: 44.92, z: 0.4065 }, size: { w: 7.7, h: 12.4 }, color: "#93c5fd" },
   { id: "pD11", code: "D11", name: "右臂11", runnerId: "rD", gates: [], position: { x: 40.63, y: 34.65, z: 0.2584 }, size: { w: 8.6, h: 6.2 }, color: "#93c5fd" },
   { id: "pD12", code: "D12", name: "右臂12", runnerId: "rD", gates: [], position: { x: 40.63, y: 34.63, z: 0.5317 }, size: { w: 8.6, h: 6.2 }, color: "#93c5fd" },
   { id: "pD13", code: "D13", name: "右臂13", runnerId: "rD", gates: [], position: { x: 39.45, y: 50.34, z: 0.4285 }, size: { w: 5.1, h: 1.7 }, color: "#93c5fd" },
   { id: "pD14", code: "D14", name: "右臂14", runnerId: "rD", gates: [], position: { x: 42.94, y: 37.48, z: 0.3961 }, size: { w: 1.1, h: 2.5 }, color: "#93c5fd" },
   { id: "pD15", code: "D15", name: "右臂15", runnerId: "rD", gates: [], position: { x: 34.8, y: 45.17, z: 0.3835 }, size: { w: 1.8, h: 2.6 }, color: "#93c5fd" },
   { id: "pD16", code: "D16", name: "右臂16", runnerId: "rD", gates: [], position: { x: 37.3, y: 32.17, z: 0.3942 }, size: { w: 0.1, h: 0.2 }, color: "#93c5fd" },
   { id: "pD17", code: "D17", name: "右臂17", runnerId: "rD", gates: [], position: { x: 36.69, y: 42.42, z: 0.3859 }, size: { w: 1.4, h: 2.5 }, color: "#93c5fd" },
   { id: "pD18", code: "D18", name: "右臂18", runnerId: "rD", gates: [], position: { x: 37.88, y: 34.03, z: 0.3948 }, size: { w: 0.1, h: 0.2 }, color: "#93c5fd" },
   { id: "pD19", code: "D19", name: "右臂19", runnerId: "rD", gates: [], position: { x: 42.83, y: 33.43, z: 0.3946 }, size: { w: 0.0, h: 0.4 }, color: "#93c5fd" },
   { id: "pD20", code: "D20", name: "右臂20", runnerId: "rD", gates: [], position: { x: 37.86, y: 33.95, z: 0.3948 }, size: { w: 0.2, h: 0.1 }, color: "#93c5fd" },
   { id: "pE01", code: "E01", name: "左腿01", runnerId: "rE", gates: [], position: { x: 56.91, y: 58.64, z: 0.4544 }, size: { w: 8.0, h: 8.9 }, color: "#93c5fd" },
   { id: "pE02", code: "E02", name: "左腿02", runnerId: "rE", gates: [], position: { x: 61.68, y: 74.88, z: 0.3233 }, size: { w: 10.5, h: 12.6 }, color: "#93c5fd" },
   { id: "pE03", code: "E03", name: "左腿03", runnerId: "rE", gates: [], position: { x: 60.8, y: 65.81, z: 0.3635 }, size: { w: 12.3, h: 25.3 }, color: "#93c5fd" },
   { id: "pE04", code: "E04", name: "左腿04", runnerId: "rE", gates: [], position: { x: 58.28, y: 66.71, z: 0.4162 }, size: { w: 14.1, h: 24.5 }, color: "#93c5fd" },
   { id: "pE05", code: "E05", name: "左腿05", runnerId: "rE", gates: [], position: { x: 60.38, y: 70.15, z: 0.275 }, size: { w: 11.5, h: 16.9 }, color: "#93c5fd" },
   { id: "pE06", code: "E06", name: "左腿06", runnerId: "rE", gates: [], position: { x: 55.54, y: 54.4, z: 0.5104 }, size: { w: 12.2, h: 17.3 }, color: "#93c5fd" },
   { id: "pE07", code: "E07", name: "左腿07", runnerId: "rE", gates: [], position: { x: 59.91, y: 64.11, z: 0.6935 }, size: { w: 8.1, h: 14.1 }, color: "#93c5fd" },
   { id: "pE08", code: "E08", name: "左腿08", runnerId: "rE", gates: [], position: { x: 58.74, y: 62.01, z: 0.6332 }, size: { w: 7.2, h: 15.1 }, color: "#93c5fd" },
   { id: "pE09", code: "E09", name: "左腿09", runnerId: "rE", gates: [], position: { x: 54.91, y: 54.15, z: 0.4135 }, size: { w: 12.0, h: 16.5 }, color: "#93c5fd" },
   { id: "pE10", code: "E10", name: "左腿10", runnerId: "rE", gates: [], position: { x: 61.85, y: 78.72, z: 0.3616 }, size: { w: 13.1, h: 8.0 }, color: "#93c5fd" },
   { id: "pE11", code: "E11", name: "左腿11", runnerId: "rE", gates: [], position: { x: 57.98, y: 66.42, z: 0.0943 }, size: { w: 10.1, h: 25.0 }, color: "#93c5fd" },
   { id: "pE12", code: "E12", name: "左腿12", runnerId: "rE", gates: [], position: { x: 61.03, y: 76.47, z: 0.0863 }, size: { w: 12.3, h: 7.6 }, color: "#93c5fd" },
   { id: "pE13", code: "E13", name: "左腿13", runnerId: "rE", gates: [], position: { x: 57.9, y: 58.56, z: 0.7296 }, size: { w: 6.6, h: 7.4 }, color: "#93c5fd" },
   { id: "pE14", code: "E14", name: "左腿14", runnerId: "rE", gates: [], position: { x: 65.09, y: 76.52, z: 0.0922 }, size: { w: 4.2, h: 8.4 }, color: "#93c5fd" },
   { id: "pE15", code: "E15", name: "左腿15", runnerId: "rE", gates: [], position: { x: 57.84, y: 76.52, z: 0.2091 }, size: { w: 2.8, h: 8.4 }, color: "#93c5fd" },
   { id: "pE16", code: "E16", name: "左腿16", runnerId: "rE", gates: [], position: { x: 58.72, y: 70.91, z: 0.3497 }, size: { w: 3.6, h: 5.5 }, color: "#93c5fd" },
   { id: "pE17", code: "E17", name: "左腿17", runnerId: "rE", gates: [], position: { x: 62.49, y: 69.7, z: 0.2857 }, size: { w: 3.6, h: 5.5 }, color: "#93c5fd" },
   { id: "pE18", code: "E18", name: "左腿18", runnerId: "rE", gates: [], position: { x: 62.85, y: 67.96, z: 0.2756 }, size: { w: 2.1, h: 8.2 }, color: "#93c5fd" },
   { id: "pE19", code: "E19", name: "左腿19", runnerId: "rE", gates: [], position: { x: 57.39, y: 69.74, z: 0.3698 }, size: { w: 4.2, h: 7.4 }, color: "#93c5fd" },
   { id: "pE20", code: "E20", name: "左腿20", runnerId: "rE", gates: [], position: { x: 62.97, y: 74.95, z: 0.4999 }, size: { w: 7.8, h: 7.6 }, color: "#93c5fd" },
   { id: "pE21", code: "E21", name: "左腿21", runnerId: "rE", gates: [], position: { x: 53.98, y: 49.63, z: 0.4994 }, size: { w: 9.1, h: 5.5 }, color: "#93c5fd" },
   { id: "pE22", code: "E22", name: "左腿22", runnerId: "rE", gates: [], position: { x: 64.15, y: 71.48, z: 0.3952 }, size: { w: 3.7, h: 7.2 }, color: "#93c5fd" },
   { id: "pE23", code: "E23", name: "左腿23", runnerId: "rE", gates: [], position: { x: 59.27, y: 73.05, z: 0.478 }, size: { w: 3.7, h: 7.2 }, color: "#93c5fd" },
   { id: "pE24", code: "E24", name: "左腿24", runnerId: "rE", gates: [], position: { x: 62.59, y: 70.79, z: 0.1175 }, size: { w: 4.4, h: 8.3 }, color: "#93c5fd" },
   { id: "pE25", code: "E25", name: "左腿25", runnerId: "rE", gates: [], position: { x: 57.7, y: 72.36, z: 0.2005 }, size: { w: 4.4, h: 8.3 }, color: "#93c5fd" },
   { id: "pE26", code: "E26", name: "左腿26", runnerId: "rE", gates: [], position: { x: 62.65, y: 77.37, z: 0.5004 }, size: { w: 7.8, h: 5.5 }, color: "#93c5fd" },
   { id: "pE27", code: "E27", name: "左腿27", runnerId: "rE", gates: [], position: { x: 58.83, y: 58.05, z: 0.4129 }, size: { w: 0.9, h: 2.2 }, color: "#93c5fd" },
   { id: "pE28", code: "E28", name: "左腿28", runnerId: "rE", gates: [], position: { x: 54.9, y: 59.31, z: 0.4796 }, size: { w: 0.9, h: 2.2 }, color: "#93c5fd" },
   { id: "pE29", code: "E29", name: "左腿29", runnerId: "rE", gates: [], position: { x: 60.52, y: 63.62, z: 0.3613 }, size: { w: 6.3, h: 16.1 }, color: "#93c5fd" },
   { id: "pE30", code: "E30", name: "左腿30", runnerId: "rE", gates: [], position: { x: 56.81, y: 64.82, z: 0.4259 }, size: { w: 6.3, h: 16.1 }, color: "#93c5fd" },
   { id: "pE31", code: "E31", name: "左腿31", runnerId: "rE", gates: [], position: { x: 65.0, y: 76.21, z: 0.3508 }, size: { w: 2.9, h: 6.9 }, color: "#93c5fd" },
   { id: "pE32", code: "E32", name: "左腿32", runnerId: "rE", gates: [], position: { x: 59.65, y: 76.21, z: 0.4399 }, size: { w: 2.9, h: 6.9 }, color: "#93c5fd" },
   { id: "pE33", code: "E33", name: "左腿33", runnerId: "rE", gates: [], position: { x: 60.98, y: 66.66, z: 0.7198 }, size: { w: 3.0, h: 2.7 }, color: "#93c5fd" },
   { id: "pE34", code: "E34", name: "左腿34", runnerId: "rE", gates: [], position: { x: 55.1, y: 53.74, z: 0.4824 }, size: { w: 12.4, h: 10.7 }, color: "#93c5fd" },
   { id: "pE35", code: "E35", name: "左腿35", runnerId: "rE", gates: [], position: { x: 60.79, y: 60.42, z: 0.3761 }, size: { w: 1.9, h: 2.5 }, color: "#93c5fd" },
   { id: "pE36", code: "E36", name: "左腿36", runnerId: "rE", gates: [], position: { x: 54.7, y: 62.36, z: 0.4789 }, size: { w: 0.6, h: 3.1 }, color: "#93c5fd" },
   { id: "pE37", code: "E37", name: "左腿37", runnerId: "rE", gates: [], position: { x: 60.54, y: 80.66, z: -0.0171 }, size: { w: 8.2, h: 0.7 }, color: "#93c5fd" },
   { id: "pE38", code: "E38", name: "左腿38", runnerId: "rE", gates: [], position: { x: 62.63, y: 80.83, z: 0.4658 }, size: { w: 5.4, h: 0.2 }, color: "#93c5fd" },
   { id: "pE39", code: "E39", name: "左腿39", runnerId: "rE", gates: [], position: { x: 63.9, y: 79.58, z: 0.759 }, size: { w: 4.4, h: 0.3 }, color: "#93c5fd" },
   { id: "pE40", code: "E40", name: "左腿40", runnerId: "rE", gates: [], position: { x: 63.15, y: 74.15, z: 0.5947 }, size: { w: 3.5, h: 1.8 }, color: "#93c5fd" },
   { id: "pE41", code: "E41", name: "左腿41", runnerId: "rE", gates: [], position: { x: 58.61, y: 59.08, z: 0.791 }, size: { w: 3.1, h: 2.3 }, color: "#93c5fd" },
   { id: "pE42", code: "E42", name: "左腿42", runnerId: "rE", gates: [], position: { x: 60.8, y: 60.41, z: 0.3755 }, size: { w: 1.6, h: 2.1 }, color: "#93c5fd" },
   { id: "pE43", code: "E43", name: "左腿43", runnerId: "rE", gates: [], position: { x: 54.69, y: 62.36, z: 0.4787 }, size: { w: 0.4, h: 2.7 }, color: "#93c5fd" },
   { id: "pE44", code: "E44", name: "左腿44", runnerId: "rE", gates: [], position: { x: 62.69, y: 66.34, z: 0.2999 }, size: { w: 0.3, h: 2.1 }, color: "#93c5fd" },
   { id: "pE45", code: "E45", name: "左腿45", runnerId: "rE", gates: [], position: { x: 56.51, y: 68.33, z: 0.4048 }, size: { w: 1.1, h: 1.8 }, color: "#93c5fd" },
   { id: "pF01", code: "F01", name: "右腿01", runnerId: "rF", gates: [], position: { x: 43.5, y: 58.64, z: 0.4544 }, size: { w: 8.0, h: 8.9 }, color: "#93c5fd" },
   { id: "pF02", code: "F02", name: "右腿02", runnerId: "rF", gates: [], position: { x: 38.81, y: 74.88, z: 0.244 }, size: { w: 10.2, h: 12.6 }, color: "#93c5fd" },
   { id: "pF03", code: "F03", name: "右腿03", runnerId: "rF", gates: [], position: { x: 39.61, y: 65.83, z: 0.3635 }, size: { w: 12.3, h: 25.4 }, color: "#93c5fd" },
   { id: "pF04", code: "F04", name: "右腿04", runnerId: "rF", gates: [], position: { x: 42.19, y: 66.72, z: 0.4162 }, size: { w: 13.9, h: 24.4 }, color: "#93c5fd" },
   { id: "pF05", code: "F05", name: "右腿05", runnerId: "rF", gates: [], position: { x: 40.03, y: 70.15, z: 0.275 }, size: { w: 11.5, h: 16.9 }, color: "#93c5fd" },
   { id: "pF06", code: "F06", name: "右腿06", runnerId: "rF", gates: [], position: { x: 40.49, y: 64.11, z: 0.6935 }, size: { w: 8.1, h: 14.1 }, color: "#93c5fd" },
   { id: "pF07", code: "F07", name: "右腿07", runnerId: "rF", gates: [], position: { x: 44.86, y: 54.4, z: 0.5002 }, size: { w: 12.2, h: 17.3 }, color: "#93c5fd" },
   { id: "pF08", code: "F08", name: "右腿08", runnerId: "rF", gates: [], position: { x: 41.66, y: 62.01, z: 0.6332 }, size: { w: 7.2, h: 15.1 }, color: "#93c5fd" },
   { id: "pF09", code: "F09", name: "右腿09", runnerId: "rF", gates: [], position: { x: 45.48, y: 54.15, z: 0.4156 }, size: { w: 12.1, h: 16.5 }, color: "#93c5fd" },
   { id: "pF10", code: "F10", name: "右腿10", runnerId: "rF", gates: [], position: { x: 38.56, y: 78.72, z: 0.3616 }, size: { w: 13.1, h: 8.0 }, color: "#93c5fd" },
   { id: "pF11", code: "F11", name: "右腿11", runnerId: "rF", gates: [], position: { x: 37.04, y: 76.52, z: 0.0806 }, size: { w: 9.8, h: 8.4 }, color: "#93c5fd" },
   { id: "pF12", code: "F12", name: "右腿12", runnerId: "rF", gates: [], position: { x: 42.43, y: 66.42, z: 0.0943 }, size: { w: 10.1, h: 25.0 }, color: "#93c5fd" },
   { id: "pF13", code: "F13", name: "右腿13", runnerId: "rF", gates: [], position: { x: 41.6, y: 76.52, z: 0.1637 }, size: { w: 5.9, h: 8.4 }, color: "#93c5fd" },
   { id: "pF14", code: "F14", name: "右腿14", runnerId: "rF", gates: [], position: { x: 42.51, y: 58.56, z: 0.7296 }, size: { w: 6.6, h: 7.4 }, color: "#93c5fd" },
   { id: "pF15", code: "F15", name: "右腿15", runnerId: "rF", gates: [], position: { x: 37.55, y: 67.96, z: 0.2756 }, size: { w: 2.1, h: 8.2 }, color: "#93c5fd" },
   { id: "pF16", code: "F16", name: "右腿16", runnerId: "rF", gates: [], position: { x: 43.02, y: 69.74, z: 0.3698 }, size: { w: 4.2, h: 7.4 }, color: "#93c5fd" },
   { id: "pF17", code: "F17", name: "右腿17", runnerId: "rF", gates: [], position: { x: 37.23, y: 74.59, z: 0.5833 }, size: { w: 5.6, h: 5.9 }, color: "#93c5fd" },
   { id: "pF18", code: "F18", name: "右腿18", runnerId: "rF", gates: [], position: { x: 37.43, y: 74.95, z: 0.4999 }, size: { w: 7.8, h: 7.6 }, color: "#93c5fd" },
   { id: "pF19", code: "F19", name: "右腿19", runnerId: "rF", gates: [], position: { x: 46.43, y: 49.63, z: 0.4994 }, size: { w: 9.1, h: 5.5 }, color: "#93c5fd" },
   { id: "pF20", code: "F20", name: "右腿20", runnerId: "rF", gates: [], position: { x: 41.14, y: 73.05, z: 0.478 }, size: { w: 3.7, h: 7.2 }, color: "#93c5fd" },
   { id: "pF21", code: "F21", name: "右腿21", runnerId: "rF", gates: [], position: { x: 36.26, y: 71.48, z: 0.3952 }, size: { w: 3.7, h: 7.2 }, color: "#93c5fd" },
   { id: "pF22", code: "F22", name: "右腿22", runnerId: "rF", gates: [], position: { x: 42.71, y: 72.36, z: 0.2005 }, size: { w: 4.4, h: 8.3 }, color: "#93c5fd" },
   { id: "pF23", code: "F23", name: "右腿23", runnerId: "rF", gates: [], position: { x: 37.82, y: 70.79, z: 0.1175 }, size: { w: 4.4, h: 8.3 }, color: "#93c5fd" },
   { id: "pF24", code: "F24", name: "右腿24", runnerId: "rF", gates: [], position: { x: 37.75, y: 77.37, z: 0.5004 }, size: { w: 7.8, h: 5.5 }, color: "#93c5fd" },
   { id: "pF25", code: "F25", name: "右腿25", runnerId: "rF", gates: [], position: { x: 41.58, y: 58.05, z: 0.4129 }, size: { w: 0.9, h: 2.2 }, color: "#93c5fd" },
   { id: "pF26", code: "F26", name: "右腿26", runnerId: "rF", gates: [], position: { x: 45.51, y: 59.31, z: 0.4796 }, size: { w: 0.9, h: 2.2 }, color: "#93c5fd" },
   { id: "pF27", code: "F27", name: "右腿27", runnerId: "rF", gates: [], position: { x: 43.6, y: 64.82, z: 0.4259 }, size: { w: 6.3, h: 16.1 }, color: "#93c5fd" },
   { id: "pF28", code: "F28", name: "右腿28", runnerId: "rF", gates: [], position: { x: 39.89, y: 63.62, z: 0.3613 }, size: { w: 6.3, h: 16.1 }, color: "#93c5fd" },
   { id: "pF29", code: "F29", name: "右腿29", runnerId: "rF", gates: [], position: { x: 39.43, y: 66.66, z: 0.7198 }, size: { w: 3.0, h: 2.7 }, color: "#93c5fd" },
   { id: "pF30", code: "F30", name: "右腿30", runnerId: "rF", gates: [], position: { x: 35.41, y: 76.21, z: 0.3508 }, size: { w: 2.9, h: 6.9 }, color: "#93c5fd" },
   { id: "pF31", code: "F31", name: "右腿31", runnerId: "rF", gates: [], position: { x: 40.76, y: 76.21, z: 0.4399 }, size: { w: 2.9, h: 6.9 }, color: "#93c5fd" },
   { id: "pF32", code: "F32", name: "右腿32", runnerId: "rF", gates: [], position: { x: 45.31, y: 53.74, z: 0.4824 }, size: { w: 12.4, h: 10.7 }, color: "#93c5fd" },
   { id: "pF33", code: "F33", name: "右腿33", runnerId: "rF", gates: [], position: { x: 39.62, y: 60.42, z: 0.3761 }, size: { w: 1.9, h: 2.5 }, color: "#93c5fd" },
   { id: "pF34", code: "F34", name: "右腿34", runnerId: "rF", gates: [], position: { x: 45.7, y: 62.36, z: 0.4789 }, size: { w: 0.6, h: 3.1 }, color: "#93c5fd" },
   { id: "pF35", code: "F35", name: "右腿35", runnerId: "rF", gates: [], position: { x: 39.87, y: 80.66, z: -0.0171 }, size: { w: 8.2, h: 0.7 }, color: "#93c5fd" },
   { id: "pF36", code: "F36", name: "右腿36", runnerId: "rF", gates: [], position: { x: 37.78, y: 80.83, z: 0.4658 }, size: { w: 5.4, h: 0.2 }, color: "#93c5fd" },
   { id: "pF37", code: "F37", name: "右腿37", runnerId: "rF", gates: [], position: { x: 36.51, y: 79.58, z: 0.759 }, size: { w: 4.4, h: 0.3 }, color: "#93c5fd" },
   { id: "pF38", code: "F38", name: "右腿38", runnerId: "rF", gates: [], position: { x: 41.8, y: 59.08, z: 0.791 }, size: { w: 3.1, h: 2.3 }, color: "#93c5fd" },
   { id: "pF39", code: "F39", name: "右腿39", runnerId: "rF", gates: [], position: { x: 39.6, y: 60.41, z: 0.3755 }, size: { w: 1.6, h: 2.1 }, color: "#93c5fd" },
   { id: "pF40", code: "F40", name: "右腿40", runnerId: "rF", gates: [], position: { x: 45.72, y: 62.36, z: 0.4787 }, size: { w: 0.4, h: 2.7 }, color: "#93c5fd" },
   { id: "pF41", code: "F41", name: "右腿41", runnerId: "rF", gates: [], position: { x: 37.71, y: 66.34, z: 0.2999 }, size: { w: 0.3, h: 2.1 }, color: "#93c5fd" },
   { id: "pF42", code: "F42", name: "右腿42", runnerId: "rF", gates: [], position: { x: 43.9, y: 68.33, z: 0.4048 }, size: { w: 1.1, h: 1.8 }, color: "#93c5fd" },
   { id: "pG01", code: "G01", name: "背包01", runnerId: "rG", gates: [], position: { x: 50.0, y: 41.63, z: -0.2472 }, size: { w: 59.7, h: 65.4 }, color: "#93c5fd" },
   { id: "pG02", code: "G02", name: "背包02", runnerId: "rG", gates: [], position: { x: 50.0, y: 31.2, z: -0.4184 }, size: { w: 73.4, h: 57.6 }, color: "#93c5fd" },
   { id: "pG03", code: "G03", name: "背包03", runnerId: "rG", gates: [], position: { x: 49.99, y: 37.14, z: 0.051 }, size: { w: 20.4, h: 17.4 }, color: "#93c5fd" },
   { id: "pG04", code: "G04", name: "背包04", runnerId: "rG", gates: [], position: { x: 49.99, y: 38.1, z: 0.0575 }, size: { w: 22.0, h: 20.0 }, color: "#93c5fd" },
   { id: "pG05", code: "G05", name: "背包05", runnerId: "rG", gates: [], position: { x: 50.0, y: 42.52, z: -0.3116 }, size: { w: 53.9, h: 58.3 }, color: "#93c5fd" },
   { id: "pG06", code: "G06", name: "背包06", runnerId: "rG", gates: [], position: { x: 50.0, y: 33.08, z: -0.383 }, size: { w: 63.3, h: 53.0 }, color: "#93c5fd" },
   { id: "pG07", code: "G07", name: "背包07", runnerId: "rG", gates: [], position: { x: 50.0, y: 37.9, z: -0.2428 }, size: { w: 45.4, h: 12.9 }, color: "#93c5fd" },
   { id: "pG08", code: "G08", name: "背包08", runnerId: "rG", gates: [], position: { x: 50.0, y: 42.09, z: -0.2203 }, size: { w: 47.9, h: 43.2 }, color: "#93c5fd" },
   { id: "pG09", code: "G09", name: "背包09", runnerId: "rG", gates: [], position: { x: 50.0, y: 33.18, z: -0.2767 }, size: { w: 50.8, h: 50.8 }, color: "#93c5fd" },
   { id: "pG10", code: "G10", name: "背包10", runnerId: "rG", gates: [], position: { x: 50.0, y: 29.33, z: -0.4216 }, size: { w: 73.2, h: 51.2 }, color: "#93c5fd" },
   { id: "pG11", code: "G11", name: "背包11", runnerId: "rG", gates: [], position: { x: 50.0, y: 25.71, z: -0.1295 }, size: { w: 38.2, h: 38.8 }, color: "#93c5fd" },
   { id: "pG12", code: "G12", name: "背包12", runnerId: "rG", gates: [], position: { x: 49.99, y: 37.0, z: 0.0704 }, size: { w: 18.4, h: 15.9 }, color: "#93c5fd" },
   { id: "pG13", code: "G13", name: "背包13", runnerId: "rG", gates: [], position: { x: 49.99, y: 38.7, z: 0.1301 }, size: { w: 19.3, h: 40.1 }, color: "#93c5fd" },
   { id: "pG14", code: "G14", name: "背包14", runnerId: "rG", gates: [], position: { x: 50.0, y: 37.48, z: -0.3039 }, size: { w: 35.5, h: 4.3 }, color: "#93c5fd" },
   { id: "pG15", code: "G15", name: "背包15", runnerId: "rG", gates: [], position: { x: 50.0, y: 37.9, z: -0.2428 }, size: { w: 57.3, h: 32.2 }, color: "#93c5fd" },
   { id: "pG16", code: "G16", name: "背包16", runnerId: "rG", gates: [], position: { x: 51.4, y: 37.38, z: 0.0983 }, size: { w: 4.5, h: 12.3 }, color: "#93c5fd" },
   { id: "pG17", code: "G17", name: "背包17", runnerId: "rG", gates: [], position: { x: 49.99, y: 27.2, z: 0.1197 }, size: { w: 19.3, h: 0.4 }, color: "#93c5fd" },
   { id: "pG18", code: "G18", name: "背包18", runnerId: "rG", gates: [], position: { x: 50.0, y: 39.17, z: -0.3489 }, size: { w: 39.4, h: 18.8 }, color: "#93c5fd" },
   { id: "pG19", code: "G19", name: "背包19", runnerId: "rG", gates: [], position: { x: 50.0, y: 31.31, z: -0.197 }, size: { w: 32.7, h: 4.9 }, color: "#93c5fd" },
   { id: "pG20", code: "G20", name: "背包20", runnerId: "rG", gates: [], position: { x: 49.99, y: 35.02, z: 0.0181 }, size: { w: 0.6, h: 1.7 }, color: "#93c5fd" },
   { id: "pH01", code: "H01", name: "武器01", runnerId: "rH", gates: [], position: { x: 37.58, y: 63.37, z: 0.5731 }, size: { w: 12.0, h: 55.7 }, color: "#93c5fd" },
   { id: "pH02", code: "H02", name: "武器02", runnerId: "rH", gates: [], position: { x: 38.11, y: 59.57, z: 0.5731 }, size: { w: 10.0, h: 42.7 }, color: "#93c5fd" },
   { id: "pH03", code: "H03", name: "武器03", runnerId: "rH", gates: [], position: { x: 38.62, y: 57.55, z: 0.4993 }, size: { w: 7.4, h: 22.9 }, color: "#93c5fd" },
   { id: "pH04", code: "H04", name: "武器04", runnerId: "rH", gates: [], position: { x: 38.07, y: 60.09, z: 0.5436 }, size: { w: 4.9, h: 13.8 }, color: "#93c5fd" },
   { id: "pH05", code: "H05", name: "武器05", runnerId: "rH", gates: [], position: { x: 37.09, y: 65.83, z: 0.5075 }, size: { w: 10.2, h: 47.3 }, color: "#93c5fd" },
   { id: "pH06", code: "H06", name: "武器06", runnerId: "rH", gates: [], position: { x: 38.59, y: 59.26, z: 0.5793 }, size: { w: 8.7, h: 33.5 }, color: "#93c5fd" },
   { id: "pH07", code: "H07", name: "武器07", runnerId: "rH", gates: [], position: { x: 35.5, y: 72.42, z: 0.6116 }, size: { w: 2.3, h: 2.1 }, color: "#93c5fd" },
   { id: "pH08", code: "H08", name: "武器08", runnerId: "rH", gates: [], position: { x: 34.34, y: 79.06, z: 0.5928 }, size: { w: 1.5, h: 1.9 }, color: "#93c5fd" },
   { id: "pH09", code: "H09", name: "武器09", runnerId: "rH", gates: [], position: { x: 35.05, y: 75.16, z: 0.6041 }, size: { w: 0.9, h: 0.2 }, color: "#93c5fd" },
   { id: "pH10", code: "H10", name: "武器10", runnerId: "rH", gates: [], position: { x: 37.19, y: 64.31, z: 0.7496 }, size: { w: 1.3, h: 1.6 }, color: "#93c5fd" },
   { id: "pH11", code: "H11", name: "武器11", runnerId: "rH", gates: [], position: { x: 37.26, y: 74.15, z: 0.5947 }, size: { w: 3.5, h: 1.8 }, color: "#93c5fd" },
   { id: "pH12", code: "H12", name: "武器12", runnerId: "rH", gates: [], position: { x: 37.21, y: 64.26, z: 0.7499 }, size: { w: 1.3, h: 1.4 }, color: "#93c5fd" },
  ],
  steps: [
    { id: "s1", index: 1, title: "B01 躯干01", partIds: ["pB01"], hint: "躯干是整机的基准，先装它，后续模块都以它定位。", isKey: true },
    { id: "s2", index: 2, title: "B02 躯干02", partIds: ["pB02"] },
    { id: "s3", index: 3, title: "B03 躯干03", partIds: ["pB03"] },
    { id: "s4", index: 4, title: "B04 躯干04", partIds: ["pB04"] },
    { id: "s5", index: 5, title: "B05 躯干05", partIds: ["pB05"] },
    { id: "s6", index: 6, title: "B06 躯干06", partIds: ["pB06"] },
    { id: "s7", index: 7, title: "B07 躯干07", partIds: ["pB07"] },
    { id: "s8", index: 8, title: "B08 躯干08", partIds: ["pB08"] },
    { id: "s9", index: 9, title: "B09 躯干09", partIds: ["pB09"] },
    { id: "s10", index: 10, title: "B10 躯干10", partIds: ["pB10"] },
    { id: "s11", index: 11, title: "B11 躯干11", partIds: ["pB11"] },
    { id: "s12", index: 12, title: "B12 躯干12", partIds: ["pB12"] },
    { id: "s13", index: 13, title: "B13 躯干13", partIds: ["pB13"] },
    { id: "s14", index: 14, title: "B14 躯干14", partIds: ["pB14"] },
    { id: "s15", index: 15, title: "B15 躯干15", partIds: ["pB15"] },
    { id: "s16", index: 16, title: "B16 躯干16", partIds: ["pB16"] },
    { id: "s17", index: 17, title: "B17 躯干17", partIds: ["pB17"] },
    { id: "s18", index: 18, title: "B18 躯干18", partIds: ["pB18"] },
    { id: "s19", index: 19, title: "B19 躯干19", partIds: ["pB19"] },
    { id: "s20", index: 20, title: "B20 躯干20", partIds: ["pB20"] },
    { id: "s21", index: 21, title: "B21 躯干21", partIds: ["pB21"] },
    { id: "s22", index: 22, title: "B22 躯干22", partIds: ["pB22"] },
    { id: "s23", index: 23, title: "B23 躯干23", partIds: ["pB23"] },
    { id: "s24", index: 24, title: "B24 躯干24", partIds: ["pB24"] },
    { id: "s25", index: 25, title: "B25 躯干25", partIds: ["pB25"] },
    { id: "s26", index: 26, title: "B26 躯干26", partIds: ["pB26"] },
    { id: "s27", index: 27, title: "B27 躯干27", partIds: ["pB27"] },
    { id: "s28", index: 28, title: "B28 躯干28", partIds: ["pB28"] },
    { id: "s29", index: 29, title: "B29 躯干29", partIds: ["pB29"] },
    { id: "s30", index: 30, title: "B30 躯干30", partIds: ["pB30"] },
    { id: "s31", index: 31, title: "B31 躯干31", partIds: ["pB31"] },
    { id: "s32", index: 32, title: "B32 躯干32", partIds: ["pB32"] },
    { id: "s33", index: 33, title: "B33 躯干33", partIds: ["pB33"] },
    { id: "s34", index: 34, title: "B34 躯干34", partIds: ["pB34"] },
    { id: "s35", index: 35, title: "B35 躯干35", partIds: ["pB35"] },
    { id: "s36", index: 36, title: "B36 躯干36", partIds: ["pB36"] },
    { id: "s37", index: 37, title: "B37 躯干37", partIds: ["pB37"] },
    { id: "s38", index: 38, title: "B38 躯干38", partIds: ["pB38"] },
    { id: "s39", index: 39, title: "B39 躯干39", partIds: ["pB39"] },
    { id: "s40", index: 40, title: "B40 躯干40", partIds: ["pB40"] },
    { id: "s41", index: 41, title: "B41 躯干41", partIds: ["pB41"] },
    { id: "s42", index: 42, title: "B42 躯干42", partIds: ["pB42"] },
    { id: "s43", index: 43, title: "B43 躯干43", partIds: ["pB43"] },
    { id: "s44", index: 44, title: "B44 躯干44", partIds: ["pB44"] },
    { id: "s45", index: 45, title: "B45 躯干45", partIds: ["pB45"] },
    { id: "s46", index: 46, title: "B46 躯干46", partIds: ["pB46"] },
    { id: "s47", index: 47, title: "B47 躯干47", partIds: ["pB47"] },
    { id: "s48", index: 48, title: "B48 躯干48", partIds: ["pB48"] },
    { id: "s49", index: 49, title: "B49 躯干49", partIds: ["pB49"] },
    { id: "s50", index: 50, title: "B50 躯干50", partIds: ["pB50"] },
    { id: "s51", index: 51, title: "B51 躯干51", partIds: ["pB51"] },
    { id: "s52", index: 52, title: "B52 躯干52", partIds: ["pB52"] },
    { id: "s53", index: 53, title: "B53 躯干53", partIds: ["pB53"] },
    { id: "s54", index: 54, title: "B54 躯干54", partIds: ["pB54"] },
    { id: "s55", index: 55, title: "B55 躯干55", partIds: ["pB55"] },
    { id: "s56", index: 56, title: "B56 躯干56", partIds: ["pB56"] },
    { id: "s57", index: 57, title: "B57 躯干57", partIds: ["pB57"] },
    { id: "s58", index: 58, title: "B58 躯干58", partIds: ["pB58"] },
    { id: "s59", index: 59, title: "B59 躯干59", partIds: ["pB59"] },
    { id: "s60", index: 60, title: "E01 左腿01", partIds: ["pE01"], hint: "左右腿为对称件，注意区分左右；裙甲留到最后合拢。", isKey: true },
    { id: "s61", index: 61, title: "E02 左腿02", partIds: ["pE02"] },
    { id: "s62", index: 62, title: "E03 左腿03", partIds: ["pE03"] },
    { id: "s63", index: 63, title: "E04 左腿04", partIds: ["pE04"] },
    { id: "s64", index: 64, title: "E05 左腿05", partIds: ["pE05"] },
    { id: "s65", index: 65, title: "E06 左腿06", partIds: ["pE06"] },
    { id: "s66", index: 66, title: "E07 左腿07", partIds: ["pE07"] },
    { id: "s67", index: 67, title: "E08 左腿08", partIds: ["pE08"] },
    { id: "s68", index: 68, title: "E09 左腿09", partIds: ["pE09"] },
    { id: "s69", index: 69, title: "E10 左腿10", partIds: ["pE10"] },
    { id: "s70", index: 70, title: "E11 左腿11", partIds: ["pE11"] },
    { id: "s71", index: 71, title: "E12 左腿12", partIds: ["pE12"] },
    { id: "s72", index: 72, title: "E13 左腿13", partIds: ["pE13"] },
    { id: "s73", index: 73, title: "E14 左腿14", partIds: ["pE14"] },
    { id: "s74", index: 74, title: "E15 左腿15", partIds: ["pE15"] },
    { id: "s75", index: 75, title: "E16 左腿16", partIds: ["pE16"] },
    { id: "s76", index: 76, title: "E17 左腿17", partIds: ["pE17"] },
    { id: "s77", index: 77, title: "E18 左腿18", partIds: ["pE18"] },
    { id: "s78", index: 78, title: "E19 左腿19", partIds: ["pE19"] },
    { id: "s79", index: 79, title: "E20 左腿20", partIds: ["pE20"] },
    { id: "s80", index: 80, title: "E21 左腿21", partIds: ["pE21"] },
    { id: "s81", index: 81, title: "E22 左腿22", partIds: ["pE22"] },
    { id: "s82", index: 82, title: "E23 左腿23", partIds: ["pE23"] },
    { id: "s83", index: 83, title: "E24 左腿24", partIds: ["pE24"] },
    { id: "s84", index: 84, title: "E25 左腿25", partIds: ["pE25"] },
    { id: "s85", index: 85, title: "E26 左腿26", partIds: ["pE26"] },
    { id: "s86", index: 86, title: "E27 左腿27", partIds: ["pE27"] },
    { id: "s87", index: 87, title: "E28 左腿28", partIds: ["pE28"] },
    { id: "s88", index: 88, title: "E29 左腿29", partIds: ["pE29"] },
    { id: "s89", index: 89, title: "E30 左腿30", partIds: ["pE30"] },
    { id: "s90", index: 90, title: "E31 左腿31", partIds: ["pE31"] },
    { id: "s91", index: 91, title: "E32 左腿32", partIds: ["pE32"] },
    { id: "s92", index: 92, title: "E33 左腿33", partIds: ["pE33"] },
    { id: "s93", index: 93, title: "E34 左腿34", partIds: ["pE34"] },
    { id: "s94", index: 94, title: "E35 左腿35", partIds: ["pE35"] },
    { id: "s95", index: 95, title: "E36 左腿36", partIds: ["pE36"] },
    { id: "s96", index: 96, title: "E37 左腿37", partIds: ["pE37"] },
    { id: "s97", index: 97, title: "E38 左腿38", partIds: ["pE38"] },
    { id: "s98", index: 98, title: "E39 左腿39", partIds: ["pE39"] },
    { id: "s99", index: 99, title: "E40 左腿40", partIds: ["pE40"] },
    { id: "s100", index: 100, title: "E41 左腿41", partIds: ["pE41"] },
    { id: "s101", index: 101, title: "E42 左腿42", partIds: ["pE42"] },
    { id: "s102", index: 102, title: "E43 左腿43", partIds: ["pE43"] },
    { id: "s103", index: 103, title: "E44 左腿44", partIds: ["pE44"] },
    { id: "s104", index: 104, title: "E45 左腿45", partIds: ["pE45"] },
    { id: "s105", index: 105, title: "F01 右腿01", partIds: ["pF01"], hint: "与左腿对称，按编号顺序安装即可。", isKey: true },
    { id: "s106", index: 106, title: "F02 右腿02", partIds: ["pF02"] },
    { id: "s107", index: 107, title: "F03 右腿03", partIds: ["pF03"] },
    { id: "s108", index: 108, title: "F04 右腿04", partIds: ["pF04"] },
    { id: "s109", index: 109, title: "F05 右腿05", partIds: ["pF05"] },
    { id: "s110", index: 110, title: "F06 右腿06", partIds: ["pF06"] },
    { id: "s111", index: 111, title: "F07 右腿07", partIds: ["pF07"] },
    { id: "s112", index: 112, title: "F08 右腿08", partIds: ["pF08"] },
    { id: "s113", index: 113, title: "F09 右腿09", partIds: ["pF09"] },
    { id: "s114", index: 114, title: "F10 右腿10", partIds: ["pF10"] },
    { id: "s115", index: 115, title: "F11 右腿11", partIds: ["pF11"] },
    { id: "s116", index: 116, title: "F12 右腿12", partIds: ["pF12"] },
    { id: "s117", index: 117, title: "F13 右腿13", partIds: ["pF13"] },
    { id: "s118", index: 118, title: "F14 右腿14", partIds: ["pF14"] },
    { id: "s119", index: 119, title: "F15 右腿15", partIds: ["pF15"] },
    { id: "s120", index: 120, title: "F16 右腿16", partIds: ["pF16"] },
    { id: "s121", index: 121, title: "F17 右腿17", partIds: ["pF17"] },
    { id: "s122", index: 122, title: "F18 右腿18", partIds: ["pF18"] },
    { id: "s123", index: 123, title: "F19 右腿19", partIds: ["pF19"] },
    { id: "s124", index: 124, title: "F20 右腿20", partIds: ["pF20"] },
    { id: "s125", index: 125, title: "F21 右腿21", partIds: ["pF21"] },
    { id: "s126", index: 126, title: "F22 右腿22", partIds: ["pF22"] },
    { id: "s127", index: 127, title: "F23 右腿23", partIds: ["pF23"] },
    { id: "s128", index: 128, title: "F24 右腿24", partIds: ["pF24"] },
    { id: "s129", index: 129, title: "F25 右腿25", partIds: ["pF25"] },
    { id: "s130", index: 130, title: "F26 右腿26", partIds: ["pF26"] },
    { id: "s131", index: 131, title: "F27 右腿27", partIds: ["pF27"] },
    { id: "s132", index: 132, title: "F28 右腿28", partIds: ["pF28"] },
    { id: "s133", index: 133, title: "F29 右腿29", partIds: ["pF29"] },
    { id: "s134", index: 134, title: "F30 右腿30", partIds: ["pF30"] },
    { id: "s135", index: 135, title: "F31 右腿31", partIds: ["pF31"] },
    { id: "s136", index: 136, title: "F32 右腿32", partIds: ["pF32"] },
    { id: "s137", index: 137, title: "F33 右腿33", partIds: ["pF33"] },
    { id: "s138", index: 138, title: "F34 右腿34", partIds: ["pF34"] },
    { id: "s139", index: 139, title: "F35 右腿35", partIds: ["pF35"] },
    { id: "s140", index: 140, title: "F36 右腿36", partIds: ["pF36"] },
    { id: "s141", index: 141, title: "F37 右腿37", partIds: ["pF37"] },
    { id: "s142", index: 142, title: "F38 右腿38", partIds: ["pF38"] },
    { id: "s143", index: 143, title: "F39 右腿39", partIds: ["pF39"] },
    { id: "s144", index: 144, title: "F40 右腿40", partIds: ["pF40"] },
    { id: "s145", index: 145, title: "F41 右腿41", partIds: ["pF41"] },
    { id: "s146", index: 146, title: "F42 右腿42", partIds: ["pF42"] },
    { id: "s147", index: 147, title: "C01 左臂01", partIds: ["pC01"], hint: "手臂关节件多且小，建议在光线充足处操作。", isKey: true },
    { id: "s148", index: 148, title: "C02 左臂02", partIds: ["pC02"] },
    { id: "s149", index: 149, title: "C03 左臂03", partIds: ["pC03"] },
    { id: "s150", index: 150, title: "C04 左臂04", partIds: ["pC04"] },
    { id: "s151", index: 151, title: "C05 左臂05", partIds: ["pC05"] },
    { id: "s152", index: 152, title: "C06 左臂06", partIds: ["pC06"] },
    { id: "s153", index: 153, title: "C07 左臂07", partIds: ["pC07"] },
    { id: "s154", index: 154, title: "C08 左臂08", partIds: ["pC08"] },
    { id: "s155", index: 155, title: "C09 左臂09", partIds: ["pC09"] },
    { id: "s156", index: 156, title: "C10 左臂10", partIds: ["pC10"] },
    { id: "s157", index: 157, title: "C11 左臂11", partIds: ["pC11"] },
    { id: "s158", index: 158, title: "C12 左臂12", partIds: ["pC12"] },
    { id: "s159", index: 159, title: "C13 左臂13", partIds: ["pC13"] },
    { id: "s160", index: 160, title: "C14 左臂14", partIds: ["pC14"] },
    { id: "s161", index: 161, title: "C15 左臂15", partIds: ["pC15"] },
    { id: "s162", index: 162, title: "C16 左臂16", partIds: ["pC16"] },
    { id: "s163", index: 163, title: "C17 左臂17", partIds: ["pC17"] },
    { id: "s164", index: 164, title: "C18 左臂18", partIds: ["pC18"] },
    { id: "s165", index: 165, title: "C19 左臂19", partIds: ["pC19"] },
    { id: "s166", index: 166, title: "C20 左臂20", partIds: ["pC20"] },
    { id: "s167", index: 167, title: "C21 左臂21", partIds: ["pC21"] },
    { id: "s168", index: 168, title: "D01 右臂01", partIds: ["pD01"], hint: "与左臂对称件；腕部配件注意别与左臂件混拿。", isKey: true },
    { id: "s169", index: 169, title: "D02 右臂02", partIds: ["pD02"] },
    { id: "s170", index: 170, title: "D03 右臂03", partIds: ["pD03"] },
    { id: "s171", index: 171, title: "D04 右臂04", partIds: ["pD04"] },
    { id: "s172", index: 172, title: "D05 右臂05", partIds: ["pD05"] },
    { id: "s173", index: 173, title: "D06 右臂06", partIds: ["pD06"] },
    { id: "s174", index: 174, title: "D07 右臂07", partIds: ["pD07"] },
    { id: "s175", index: 175, title: "D08 右臂08", partIds: ["pD08"] },
    { id: "s176", index: 176, title: "D09 右臂09", partIds: ["pD09"] },
    { id: "s177", index: 177, title: "D10 右臂10", partIds: ["pD10"] },
    { id: "s178", index: 178, title: "D11 右臂11", partIds: ["pD11"] },
    { id: "s179", index: 179, title: "D12 右臂12", partIds: ["pD12"] },
    { id: "s180", index: 180, title: "D13 右臂13", partIds: ["pD13"] },
    { id: "s181", index: 181, title: "D14 右臂14", partIds: ["pD14"] },
    { id: "s182", index: 182, title: "D15 右臂15", partIds: ["pD15"] },
    { id: "s183", index: 183, title: "D16 右臂16", partIds: ["pD16"] },
    { id: "s184", index: 184, title: "D17 右臂17", partIds: ["pD17"] },
    { id: "s185", index: 185, title: "D18 右臂18", partIds: ["pD18"] },
    { id: "s186", index: 186, title: "D19 右臂19", partIds: ["pD19"] },
    { id: "s187", index: 187, title: "D20 右臂20", partIds: ["pD20"] },
    { id: "s188", index: 188, title: "A01 头01", partIds: ["pA01"], hint: "头部零件最小，天线与面罩分件安装，别一次捏太多。", isKey: true },
    { id: "s189", index: 189, title: "A02 头02", partIds: ["pA02"] },
    { id: "s190", index: 190, title: "A03 头03", partIds: ["pA03"] },
    { id: "s191", index: 191, title: "A04 头04", partIds: ["pA04"] },
    { id: "s192", index: 192, title: "A05 头05", partIds: ["pA05"] },
    { id: "s193", index: 193, title: "A06 头06", partIds: ["pA06"] },
    { id: "s194", index: 194, title: "A07 头07", partIds: ["pA07"] },
    { id: "s195", index: 195, title: "A08 头08", partIds: ["pA08"] },
    { id: "s196", index: 196, title: "A09 头09", partIds: ["pA09"] },
    { id: "s197", index: 197, title: "A10 头10", partIds: ["pA10"] },
    { id: "s198", index: 198, title: "A11 头11", partIds: ["pA11"] },
    { id: "s199", index: 199, title: "A12 头12", partIds: ["pA12"] },
    { id: "s200", index: 200, title: "A13 头13", partIds: ["pA13"] },
    { id: "s201", index: 201, title: "A14 头14", partIds: ["pA14"] },
    { id: "s202", index: 202, title: "A15 头15", partIds: ["pA15"] },
    { id: "s203", index: 203, title: "G01 背包01", partIds: ["pG01"], hint: "背包含翼展大件，装完整机轮廓就出来了；先挂支架再压翼片。", isKey: true },
    { id: "s204", index: 204, title: "G02 背包02", partIds: ["pG02"] },
    { id: "s205", index: 205, title: "G03 背包03", partIds: ["pG03"] },
    { id: "s206", index: 206, title: "G04 背包04", partIds: ["pG04"] },
    { id: "s207", index: 207, title: "G05 背包05", partIds: ["pG05"] },
    { id: "s208", index: 208, title: "G06 背包06", partIds: ["pG06"] },
    { id: "s209", index: 209, title: "G07 背包07", partIds: ["pG07"] },
    { id: "s210", index: 210, title: "G08 背包08", partIds: ["pG08"] },
    { id: "s211", index: 211, title: "G09 背包09", partIds: ["pG09"] },
    { id: "s212", index: 212, title: "G10 背包10", partIds: ["pG10"] },
    { id: "s213", index: 213, title: "G11 背包11", partIds: ["pG11"] },
    { id: "s214", index: 214, title: "G12 背包12", partIds: ["pG12"] },
    { id: "s215", index: 215, title: "G13 背包13", partIds: ["pG13"] },
    { id: "s216", index: 216, title: "G14 背包14", partIds: ["pG14"] },
    { id: "s217", index: 217, title: "G15 背包15", partIds: ["pG15"] },
    { id: "s218", index: 218, title: "G16 背包16", partIds: ["pG16"] },
    { id: "s219", index: 219, title: "G17 背包17", partIds: ["pG17"] },
    { id: "s220", index: 220, title: "G18 背包18", partIds: ["pG18"] },
    { id: "s221", index: 221, title: "G19 背包19", partIds: ["pG19"] },
    { id: "s222", index: 222, title: "G20 背包20", partIds: ["pG20"] },
    { id: "s223", index: 223, title: "H01 武器01", partIds: ["pH01"], hint: "武器为最后加装，可拆下单独展示。", isKey: true },
    { id: "s224", index: 224, title: "H02 武器02", partIds: ["pH02"] },
    { id: "s225", index: 225, title: "H03 武器03", partIds: ["pH03"] },
    { id: "s226", index: 226, title: "H04 武器04", partIds: ["pH04"] },
    { id: "s227", index: 227, title: "H05 武器05", partIds: ["pH05"] },
    { id: "s228", index: 228, title: "H06 武器06", partIds: ["pH06"] },
    { id: "s229", index: 229, title: "H07 武器07", partIds: ["pH07"] },
    { id: "s230", index: 230, title: "H08 武器08", partIds: ["pH08"] },
    { id: "s231", index: 231, title: "H09 武器09", partIds: ["pH09"] },
    { id: "s232", index: 232, title: "H10 武器10", partIds: ["pH10"] },
    { id: "s233", index: 233, title: "H11 武器11", partIds: ["pH11"] },
    { id: "s234", index: 234, title: "H12 武器12", partIds: ["pH12"] },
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

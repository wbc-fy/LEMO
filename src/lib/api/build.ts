/**
 * 3D 预拼装域（数据访问层拆分模块 7/8）—— 型号内容 / 会话存档 / 虚拟收藏发放。
 * 模式详见 ./index.ts 总纲；本域特有：型号几何为 mock/Blender 管线、展示层走
 * build_models CMS（远程覆盖+离线回落）；会话存档本地优先 + 写穿（换设备可恢复最近一次成功同步的进度）；
 * grantVirtualCollectible 写 virtual_collectibles 表是既有的 cabinet 跨域耦合
 * （序列化器在 core，无循环）。
 */
import { isValidStepOrder } from "@lemo/assembly/assemblyPlan";
import { queueBuildSession } from "./core/session";
import { nextVersion, recentSessions, sessionKeys, version } from "@lemo/assembly/sessions";
import { currentOwnerId } from "./core/identity";
import { buildConfig, storageKeys } from "../config";
import { findBuildModel, mockBuildModels } from "../mock/builds";
import { mockAchievements } from "../mock/cabinet";
import { sharedAccount } from "./core/site-routing";
import { pb, sessionUserId, toolOwner, toolPb } from "../pocketbase";
import { buildModelCmsSchema, buildSessionSchema, parseRow } from "../schemas";
import type {
  Achievement,
  BuildModelDetail,
  BuildModelSummary,
  BuildSessionState,
  VirtualCollectible,
} from "../types";
import { consumeCopy, readCopies } from "./core/build-conflicts";
import { storageGet, storageSet } from "../utils";
import { mockClone, q, remoteBoot, rk, serializeVirtual, listRows, derivePhotoUrl } from "./core";
import type { Row } from "./core";

/* ---------- 3D 预拼装（几何=mock/Blender 管线；展示层=build_models CMS） ----------
   本域读函数走 core.mockClone 而不是 mockReturn：型号几何是**打包在 JS 里的静态
   数据**，mockReturn 那 250ms 模拟网络延迟在这里等于让用户每次进预拼装页白等四分之一秒。
   深拷贝保留——消费方一改返回值就会污染全局 mock 源。
   展示层 CMS（迁移 1796400001）：远程 build_models 行覆盖展示字段（封面真图/文字/
   排版开关），离线/读失败回落 mock 展示值（C 端容错教义，管理端才抛真错）。 */

/** 远程展示行 → 覆盖字段（url 由 photo 派生 640x0，不入库教义同 posts） */
function cmsDisplay(raw: Row | undefined, model: BuildModelDetail): Partial<BuildModelDetail> | null {
  if (!raw) return null;
  const p = parseRow(buildModelCmsSchema, raw);
  if (!p) return null;
  const url = derivePhotoUrl(raw, "640x0");
  const out: Partial<BuildModelDetail> = {
    name: p.name,
    series: p.series,
    category: p.category,
    difficulty: p.difficulty,
    integrity: model.integrity === "verified" ? p.integrity : "beta",
    estQuickMinutes: p.estQuickMinutes || undefined,
    partsCount: p.partsCount,
    stepsCount: p.stepsCount,
    cover: { ...p.cover, url: url || undefined },
    layout: p.layout,
  };
  if (p.sourceNote !== undefined && p.integrity === out.integrity) out.sourceNote = p.sourceNote;
  // 旧 CMS 种子可能仍声明整包已验证。以当前资产包为准，展示配置不能补出缺失的标注。
  if (model.parts.length && !model.parts.some(part => part.gates?.length)) {
    out.integrity = "beta";
    out.sourceNote = model.sourceNote;
    out.estQuickMinutes = undefined;
  }
  return out;
}

/** 型号列表（摘要字段，列表页不加载完整 3D 资源 —— 规范 §05.2） */
export async function getBuildModels(): Promise<BuildModelSummary[]> {
  const summaries: BuildModelSummary[] = mockBuildModels.map((m) => ({
    id: m.id,
    name: m.name,
    series: m.series,
    category: m.category,
    difficulty: m.difficulty,
    cover: m.cover,
    integrity: m.integrity,
    estQuickMinutes: m.estQuickMinutes,
    partsCount: m.partsCount,
    stepsCount: m.stepsCount,
  }));
  if (await remoteBoot()) {
    try {
      const rows = await listRows("build_models", "", "");
      const byModel = new Map(rows.map((r) => [String(r.modelId ?? ""), r]));
      for (const [index, s] of summaries.entries()) {
        const d = cmsDisplay(byModel.get(s.id), mockBuildModels[index]);
        if (d) Object.assign(s, d);
      }
    } catch { /* 读失败回落 mock 展示值 */ }
  }
  return mockClone(summaries);
}

/** 型号完整资料包（仅工作台页面按需加载；展示字段同样吃 CMS 覆盖） */
export async function getBuildModelDetail(id: string): Promise<BuildModelDetail | undefined> {
  const base = findBuildModel(id);
  if (!base) return undefined;
  const detail = await mockClone(base);
  if (await remoteBoot()) {
    try {
      const rows = await listRows("build_models", `modelId=${q(id)}`, "");
      const d = cmsDisplay(rows[0], base);
      if (d) return { ...detail, ...d };
    } catch { /* 读失败回落 mock 展示值 */ }
  }
  return detail;
}

/** 成就定义列表 */
export async function getAchievements(): Promise<Achievement[]> {
  return mockClone(mockAchievements);
}

/**
 * 保存拼装会话（退出前自动保存 + 断点恢复，规范 §06.2/§09.2）。
 * 本地优先：同步写 localStorage（读取方是同步的）；
 * 同步：当前账号单独记录待提交型号，启动、联网与回到前台时重试。
 */
export function saveBuildSession(state: BuildSessionState, owner = sessionUserId()): void {
  if (owner !== sessionUserId()) return;
  const keys = sessionKeys(owner, buildConfig);
  const stored = storageSet(keys.file(state.modelId), state);
  if (stored) storageSet(keys.index, recentSessions(loadAllSessions(), state));
  if (owner) queueBuildSession(owner, state, stored);
}

export interface BuildConflict {
  owner: string;
  active: BuildSessionState;
  copy: BuildSessionState;
}

export function readBuildConflicts(owner: string | null, modelId: string, total: number): BuildConflict[] {
  if (!owner || owner !== sessionUserId()) return [];
  const file = sessionKeys(owner, buildConfig).file(modelId);
  const parsed = buildSessionSchema.safeParse(storageGet(file, null));
  const usable = (state: BuildSessionState) => state.modelId === modelId && Number.isFinite(version(state)) &&
    Number.isInteger(state.stepIndex) && state.stepIndex >= 0 && state.stepIndex <= total;
  if (!parsed.success || !usable(parsed.data)) return [];
  return (readCopies(file, modelId) ?? []).filter(usable).map(copy => ({ owner, active: parsed.data, copy }));
}

export function readBuildConflict(owner: string | null, modelId: string, total: number): BuildConflict | null {
  return readBuildConflicts(owner, modelId, total)[0] ?? null;
}

/** 只恢复本人刚核对过的这对存档。活动档与待同步标记均落盘后才清理冲突副本。 */
export function restoreBuildConflict(expected: BuildConflict, steps: { id: string }[]) {
  const { owner, copy: { modelId } } = expected;
  const current = readBuildConflicts(owner, modelId, steps.length).find(row => JSON.stringify(row) === JSON.stringify(expected));
  if (!current)
    throw Error("账号或存档已变化，请重新核对");
  const { active, copy } = current;
  if (copy.layout === "byPart" && !isValidStepOrder(copy.stepOrder, steps))
    throw Error("副本的步骤与当前模型不兼容，已保留副本和当前进度");
  const state = { ...copy, updatedAt: nextVersion(version(active) >= version(copy) ? active : copy) };
  const keys = sessionKeys(owner, buildConfig);
  const file = keys.file(modelId);
  const index = recentSessions(loadAllSessions(), state);
  if (!storageSet(file, state)) throw Error("未能保存进度，请检查设备存储空间");
  if (!queueBuildSession(owner, state, true, true)) {
    storageSet(file, active);
    throw Error("未能保存待同步记录，请检查设备存储空间");
  }
  storageSet(keys.index, index);
  consumeCopy(file, copy);
  window.dispatchEvent(new Event("lemo:build-sessions"));
}

export function loadBuildSession(modelId: string): BuildSessionState | null {
  return storageGet<BuildSessionState | null>(sessionKeys(sessionUserId(), buildConfig).file(modelId), null);
}

export function loadAllSessions(): BuildSessionState[] {
  return storageGet<BuildSessionState[]>(sessionKeys(sessionUserId(), buildConfig).index, []);
}

/**
 * 预拼装完成 → 生成虚拟收藏记录（不伪装成实体库存，规划 §08）。
 * 幂等：同型号+模式已存在（本地或远程）则不重复写入。
 * M2 起为异步：本地写入 + 远程写穿，两路任一成功即返回 true。
 */
export async function grantVirtualCollectible(item: VirtualCollectible): Promise<boolean> {
  const account = sessionUserId();
  if (item.ownerId !== currentOwnerId()) return false;
  const all = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []);
  const dupLocal = all.some((v) => v.ownerId === item.ownerId && v.modelId === item.modelId && v.mode === item.mode);
  const localOk = dupLocal || storageSet(storageKeys.virtualCollectibles, [item, ...all]);
  if (!account) return localOk;
  const remote = await remoteBoot();
  if (sessionUserId() !== account) return false;
  if (remote) {
    try {
      const owner = sharedAccount ? toolOwner(item.ownerId) : item.ownerId;
      const filter =
        `ownerId=${q(owner)} && modelId=${q(item.modelId)} && mode=${q(item.mode)}`;
      const dupe = await (sharedAccount ? toolPb() : pb())
        .collection("virtual_collectibles")
        .getFirstListItem<Row & { id: string }>(filter, { requestKey: rk() })
        .catch(() => null);
      if (sessionUserId() !== account || (sharedAccount && toolOwner(account) !== owner)) return false;
      if (!dupe) await (sharedAccount ? toolPb() : pb()).collection("virtual_collectibles").create(sharedAccount ? { ...serializeVirtual(item), ownerId: owner } : serializeVirtual(item));
      return sessionUserId() === account;
    } catch { /* 远程失败回落本地结果 */ }
  }
  return sessionUserId() === account && localOk;
}

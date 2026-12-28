import { businessApi } from "@/lib/edition/business";
import { applyPhotoEdit, derivePhotoList, listRows, q, remoteBoot, rk, uploadPhotoMulti } from "../core";
import { pb } from "../../pocketbase";
import type { ModDisplayBody, ModelPhoto, ModPart, ModPlacement } from "../../types";
import type { Row } from "../core";
import { modPartRowSchema, parseRow } from "../../schemas";

/* ============================================================
 * M1-e 写路径 —— 设计师自助投稿
 * ============================================================
 * 与读路径刻意不同：**没有 mock 回落**。上传的每一步都要真后端（签发要 PB 会话与桶凭据、
 * 直传要 OSS、建行要写规则），假数据只会让界面演一场"提交成功"的戏。落到离线模式时
 * 一律返回诚实错误（remoteBoot 判据同全仓），由表单把原因显示出来。
 *
 * 先预留额度、POST 到 OSS，再建作品行。登记与入队在作品写入事务内完成。
 * 放弃投稿的上传登记在过期清理后释放。
 *
 * authorId 一律不写：服务端钩子盖（modparts.pb.js 职责一）。客户端传了也会被覆盖，
 * 不传是**默认正确姿势**（红线：规则决定谁能写，钩子决定他声称自己是谁）。
 */
export interface GlbTicket {
  key: string;
  uploadUrl: string;
  fields: Record<string, string>;
  contentType: string;
  expiresAt: number;
}

export interface StepResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

const fail = <T,>(error: string): StepResult<T> => ({ ok: false, error });

/** PocketBase 的拒绝形状有三类（400 create / 404 update·delete / 403 规则），
 *  而 SDK 抛出来的 message 是英文（"Failed to update record."）——原样吐给用户
 *  等于让用户读服务端日志。按 **statusCode** 分档给中文，不按 message 匹配：
 *  PB 会给 BadRequestError 的文案自动补尾点（messages.pb.js:53 实证），字符串比对天生不稳。 */
function pbErrorText(e: unknown, fallback: string): string {
  const err = e as { status?: number; statusCode?: number };
  switch (err?.status ?? err?.statusCode) {
    case 401:
      return "登录状态已失效，请重新登录";
    case 403:
      return "没有权限操作这条改件";
    case 404:
      return "这条改件不存在，或已经不是你名下（可能已被删除）";
    case 400: {
      // 钩子的中文拒绝（rev 冲突/下架复核/键前缀）经 response.message 透传；
      // PB 自带校验文案是英文字段错误，不吐给用户
      const msg = (e as { response?: { message?: string } })?.response?.message;
      if (msg && /[一-龥]/.test(msg)) return msg;
      return "内容没通过校验（标题、授权方式或文件键其中一项不合规）";
    }
    default:
      return fallback;
  }
}

/** ① 索取直传票据（Bearer = 浏览器自己的 PB 会话；uid 由服务端向 PB 验真得出，不经客户端） */
export async function requestGlbTicket(file: File, partId?: string): Promise<StepResult<GlbTicket>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，上传通道不可用");
  const token = pb().authStore.token;
  if (!token) return fail("请先登录后再上传");
  let res: Response;
  try {
    res = await fetch(businessApi("/api/mod-parts/upload-ticket"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fileName: file.name, size: file.size, partId }),
    });
  } catch {
    return fail("签发服务连不上，稍后再试");
  }
  const j = (await res.json().catch(() => null)) as
    | (GlbTicket & { ok?: boolean; error?: string })
    | null;
  if (!res.ok || !j?.uploadUrl || !j.key || !j.fields) {
    return fail(j?.error || `签发失败（${res.status}）`);
  }
  return { ok: true, data: { key: j.key, fields: j.fields, uploadUrl: j.uploadUrl, contentType: j.contentType, expiresAt: j.expiresAt } };
}

/** ② 浏览器直传 OSS（字节不过 VPS；Content-Type 必须与签发时同值，否则签名不匹配） */
export async function putGlbToOss(ticket: GlbTicket, file: File): Promise<StepResult> {
  // 超时从**票据自己的到期时刻**推出来，不另拍一个数字：过期之后 OSS 必然回 403，
  // 再等下去只是让用户对着转圈。+30s 宽限留给"已经在传、正在收尾"的那一段；
  // 票据已过期（msLeft 为负）时下限 30s 兜住，不至于算出负超时。
  const msLeft = ticket.expiresAt * 1000 - Date.now();
  const timeoutMs = Math.max(30_000, msLeft + 30_000);
  try {
    const form = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
    // OSS 会按文件分段的 MIME 验签。系统可能没有为 .glb/.stl 注册类型。
    form.append("file", file.slice(0, file.size, ticket.contentType), file.name);
    const r = await fetch(ticket.uploadUrl, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) {
      const body = (await r.text().catch(() => "")).slice(0, 160);
      const code = (body.match(/<Code>([^<]+)<\/Code>/) || [])[1];
      return fail(`上传被存储端拒绝（${r.status}${code ? " " + code : ""}）`);
    }
    return { ok: true };
  } catch (e) {
    // AbortSignal.timeout 抛的是 name="TimeoutError" 的 DOMException，网络断是 TypeError
    const timedOut = (e as { name?: string })?.name === "TimeoutError";
    return fail(
      timedOut
        ? `上传超过 ${Math.round(timeoutMs / 60000)} 分钟没传完，已中止——换个网络环境或压缩后再试`
        : "上传中断（网络或票据过期），请重试"
    );
  }
}

export interface ModPartDraftInput {
  /** 同一次投稿的记录 ID，用于丢失响应后的幂等恢复。 */
  id: string;
  title: string;
  intro?: string;
  category?: string;
  license: "online" | "display" | "original";
  shopIds?: string[];
  /** 适配机体自填文本（11-16 王睿令：设计师自行填写，替代旧机体库 picker） */
  fitText?: string;
  fitScopes?: string[];
  displayBody?: ModDisplayBody | "";
  /** 单挂商品链接（迁移 1800012000；空=不显示） */
  buyUrl?: string;
  buyLabel?: string;
  /** 首图取景焦点（迁移 1796300000；不传=居中） */
  coverFocus?: [number, number];
}

/** ③ 建改件行（draft）。返回行 id 供后续效果图上传与「我的投稿」编辑 */
export async function createModPartDraft(input: ModPartDraftInput): Promise<StepResult<{ id: string; rev: number }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，上传通道不可用");
  const owner = pb().authStore.record?.id;
  if (!pb().authStore.isValid || !owner) return fail("请先登录后再发布");
  try {
    const row = await pb().collection("mod_parts").create({
      id: input.id,
      title: input.title,
      intro: input.intro ?? "",
      category: input.category ?? "",
      license: input.license,
      shopIds: input.shopIds ?? [],
      status: "draft",
      displayBody: input.displayBody ?? "",
      fitText: input.fitText ?? "",
      fitScopes: input.fitScopes ?? [],
      buyUrl: input.buyUrl ?? "",
      buyLabel: input.buyLabel ?? "",
      ...(input.coverFocus ? { coverFocus: input.coverFocus } : {}),
    });
    if (input.fitScopes?.length && !Array.isArray(row.fitScopes)) return fail("服务端尚未启用产品线关联，请稍后再试");
    return { ok: true, data: { id: row.id, rev: Number(row.rev ?? 0) } };
  } catch (e) {
    // 响应丢失或重试撞同一 ID 时只恢复本人的这条记录。
    const saved = await getMyModPart(input.id).catch(() => null);
    if (saved?.data?.authorId === owner && saved.data.status === "draft") {
      if (input.fitScopes?.some(scope => !saved.data?.fitScopes?.includes(scope))) return fail("产品线未保存，请重新打开草稿");
      return { ok: true, data: { id: saved.data.id, rev: saved.data.rev ?? 0 } };
    }
    return fail(pbErrorText(e, "建草稿失败（后端没给出原因），请稍后再试"));
  }
}

/** ⑤ 效果图（复用现成照片通道：≤6 张、≤5MB、入口统一压缩，见 core.uploadPhotoMulti） */
export async function attachModPartPhotos(partId: string, files: File[]): Promise<StepResult<{ uploaded: number }>> {
  if (!files.length) return { ok: true, data: { uploaded: 0 } };
  try {
    const r = await uploadPhotoMulti("mod_parts", partId, files, "effectPhotos");
    const uploaded = r?.photos?.length ?? 0;
    // 一张都没存下来 = 失败（不能拿"请求了 6 张"当结果，photosRequested 与 uploaded 的
    // 差值是批次13 教义里"界面显示有图、实际全落红"的那条老路）
    if (uploaded === 0) return fail("效果图一张都没存下（超 6 张或单张超 5MB？），改件已存为草稿");
    return { ok: true, data: { uploaded } };
  } catch (e) {
    const err = e as { message?: string };
    return fail(err?.message || "效果图上传失败，改件本身已存为草稿");
  }
}

/** 删除自己的投稿（作者本人；服务端 updateRule/deleteRule 二次把关，非本人 404）。
 *  ⚠ 只删 PB 行，**不删桶里的对象**：删对象要签 DELETE，那条通道归 worker 侧
 *  （transport-oss），且"设计师撤稿后原始件留多久"是运营口径（M1-h 一并定），
 *  不在这里凭猜测先删——留着的后果只是桶里多一个没人引用的对象。 */
export async function deleteModPart(partId: string): Promise<StepResult> {
  if (!(await remoteBoot())) return fail("未连接后端服务，删除没生效");
  try {
    await pb().collection("mod_parts").delete(partId);
    return { ok: true };
  } catch (e) {
    return fail(pbErrorText(e, "删除没生效，请稍后再试"));
  }
}

/** 读取本人投稿。保留请求失败与确实没有投稿的差别。 */
export async function loadMyModParts({ all = false, draftsOnly = false }: {
  all?: boolean;
  draftsOnly?: boolean;
} = {}): Promise<StepResult<(ModPart & { updatedAt?: string })[]>> {
  if (!(await remoteBoot())) return fail("未连接投稿服务，请稍后重试。");
  const me = pb().authStore.record;
  if (!me?.id) return fail("登录状态已失效，请重新登录。");
  try {
    const records = pb().collection("mod_parts");
    const options = {
      filter: `authorId=${q(me.id)}` + (draftsOnly ? ' && status="draft"' : ""),
      sort: draftsOnly ? "-updated,-id" : "-created,-id",
      requestKey: rk(),
    };
    const rows = all ? await records.getFullList<Row>(options) : (await records.getList<Row>(1, 100, options)).items;
    if (pb().authStore.record?.id !== me.id) return fail("登录状态已变化，请重新登录。");
    // **遍历原始行、逐行 parse**（getModPartCatalog 同款）：parseRows 会静默丢不合格行，
    // 拿它的下标去索引 rows[i] 就会把效果图挂到别的改件上（文件列不进 zod 行 schema 的
    // 既有教义 + §四「文件字段回数组」同族坑）。
    // kitIds 这里留空是**有意的**：列表只给"标题/状态/有没有文件"，适配机体在编辑表单里再取。
    const out: (ModPart & { updatedAt?: string })[] = [];
    for (const raw of rows) {
      const p = parseRow(modPartRowSchema, raw);
      if (!p || p.authorId !== me.id || (draftsOnly && p.status !== "draft")) continue;
      const updatedAt = typeof raw.updated === "string" && raw.updated ? raw.updated : p.created;
      out.push({ ...p, updatedAt, rightsReview: String(raw.rightsReview ?? ''), usageGrant: String(raw.usageGrant ?? ''), kitIds: [], effectPhotos: derivePhotoList(raw, "effectPhotos") });
    }
    return { ok: true, data: out };
  } catch (error) {
    return fail(pbErrorText(error, "投稿加载失败，请重试。"));
  }
}

export async function listMyModParts(): Promise<ModPart[]> {
  return (await loadMyModParts()).data ?? [];
}

/** 草稿发布 / 撤回草稿（作者本人；规则=迁移 1793770001） */
export async function setModPartStatus(partId: string, status: "draft" | "published", expectedRev?: number,rightsPayload?:string): Promise<StepResult<{ rev: number; pending?: boolean }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，状态没改成");
  try {
    const updated = await pb().collection("mod_parts").update<Row>(partId, { status, rev: expectedRev,...(rightsPayload?{rightsPayload}:{}) }, { requestKey: rk() });
    return { ok: true, data: { rev: Number(updated.rev ?? 0), pending: updated.status === "pending" } };
  } catch (e) {
    const saved = expectedRev !== undefined ? (await getMyModPart(partId).catch(() => null))?.data : undefined;
    if (saved?.status === status) return { ok: true, data: { rev: saved.rev ?? 0 } };
    return fail(pbErrorText(e, "状态没改成，请稍后再试"));
  }
}

/* ---------- B1 续编契约（ROADMAP 批 1）----------
 * 读本人单件（含 draft）+ 按字段条件更新 + 效果图 keep/remove/add。
 * 并发保存靠 rev：客户端回传读到的 rev，钩子比对 DB 原值不符即 400（别窗口先保存），
 * 相符则钩子自增；不带 rev 的旧路径（状态切换/补图）自然通过，后端先兼容旧前端。 */

/** 本人单件详情（编辑表单入口）。非本人/不存在 → 404 文案；游客 → 登录提示。 */
export async function getMyModPart(partId: string): Promise<StepResult<ModPart>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，读不到投稿详情");
  const owner = pb().authStore.record?.id;
  if (!pb().authStore.isValid || !owner) return fail("请先登录后再查看投稿详情");
  try {
    const raw = await pb().collection("mod_parts").getOne<Row>(partId, { requestKey: rk() });
    const p = parseRow(modPartRowSchema, raw);
    if (!p) return fail("这条投稿数据不完整，进不了编辑");
    if (p.authorId !== owner) return fail("只能编辑自己的改件");
    const links = await listRows("mod_part_kits", `partId=${q(partId)}`);
    const kitIds = links.flatMap((link) => typeof link.kitId === "string" && link.kitId ? [link.kitId] : []);
    return { ok: true, data: { ...p, kitIds, effectPhotos: derivePhotoList(raw, "effectPhotos") } };
  } catch (e) {
    return fail(pbErrorText(e, "读不到这条投稿（可能已被删除）"));
  }
}

export interface ModPartEditInput {
  title?: string;
  intro?: string;
  category?: string;
  shopIds?: string[];
  license?: ModPart["license"];
  fitText?: string;
  fitScopes?: string[];
  displayBody?: ModDisplayBody | "";
  /** 单挂商品链接（空串=清空；服务端改链自动回「待复核」） */
  buyUrl?: string;
  buyLabel?: string;
  /** 首图取景焦点；null=清回居中（json 列清空语义） */
  coverFocus?: [number, number] | null;
}

export async function saveModPartPlacement(
  partId: string,
  placement: ModPlacement,
  displayBody: ModDisplayBody | "",
  rev: number,
): Promise<StepResult<{ placement: ModPlacement; displayBody: ModDisplayBody | ""; rev: number }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，摆位尚未保存。");
  try {
    const raw = await pb().collection("mod_parts").update<Row>(partId, { placement, displayBody, rev }, { requestKey: rk() });
    const part = parseRow(modPartRowSchema, raw);
    if (!part?.placement) return fail("服务端未返回有效摆位，请重新打开作品确认。");
    return { ok: true, data: { placement: part.placement, displayBody: part.displayBody ?? "", rev: part.rev ?? 0 } };
  } catch (error) {
    return fail(pbErrorText(error, "保存失败，当前调整仍保留，可以重试。"));
  }
}

/** 补传模型只绑定已有作品，扣票、绑定文件和加工入队由服务端同事务完成。 */
export async function attachModPartModel(partId: string, key: string, rev: number,rightsPayload?:string, sourceSha?: string): Promise<StepResult<{ rev: number }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，文件未绑定");
  try {
    const row = await pb().collection("mod_parts").update<Row>(partId, { glbKey: key, rev, ...(sourceSha ? { sourceSha } : {}),...(rightsPayload?{rightsPayload}:{}) }, { requestKey: rk() });
    return { ok: true, data: { rev: Number(row.rev ?? 0) } };
  } catch (error) {
    const saved = await getMyModPart(partId).catch(() => null);
    if (saved?.data?.glbKey === key) return { ok: true, data: { rev: saved.data.rev ?? 0 } };
    return fail(pbErrorText(error, "文件已上传，绑定作品失败，可在原作品重试"));
  }
}

/** 按字段更新（不碰 glbKey/效果图/状态）。expectedRev = 进入编辑时读到的 rev。 */
export async function updateModPartFields(
  partId: string,
  input: ModPartEditInput,
  expectedRev: number
): Promise<StepResult<{ rev: number }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，保存没生效");
  try {
    const row = await pb().collection("mod_parts").update<Row>(partId, { ...input, rev: expectedRev }, { requestKey: rk() });
    if (input.fitScopes?.length && !Array.isArray(row.fitScopes)) return fail("服务端尚未启用产品线关联，请稍后再试");
    return { ok: true, data: { rev: Number(row.rev ?? 0) } };
  } catch (e) {
    return fail(pbErrorText(e, "保存没生效，请稍后再试"));
  }
}

/** 效果图编辑意图（keep/remove 用服务端 filename，add 为本地新图）。
 *  复用 core.applyPhotoEdit 的 REPLACE 语义三路径；kept 拉取失败整体放弃 = 旧图不丢。 */
export async function updateModPartPhotos(
  partId: string,
  edit: { keep: string[]; remove: string[]; add: File[] },
  expectedRev: number
): Promise<StepResult<{ photos: ModelPhoto[]; rev: number }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，效果图改动没生效");
  if (!edit.add.length && !edit.remove.length) return fail("没有要改的效果图");
  const row = await applyPhotoEdit("mod_parts", partId, edit, "effectPhotos", undefined, expectedRev);
  if (!row) return fail("作品图片没有保存。请检查网络与图片大小，或确认作品是否已在别处更新。");
  return { ok: true, data: { photos: derivePhotoList(row, "effectPhotos"), rev: Number(row.rev ?? 0) } };
}

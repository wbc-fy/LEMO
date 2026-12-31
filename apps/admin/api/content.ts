import type { BuildModelCms, Kit, KitGrade, ModelPhoto, ModPartLicense } from "@lemo/api-client/domain";
import { compressImageFile } from "../host/media";
import { kitPhotoLimit } from "../host/forms";
import {
  buildModelCmsSchema,
  kitSchema,
  modPartRowSchema,
  parseRow,
  parseRows,
  applyPhotoEdit,
  derivePhotoList,
  derivePhotoUrl,
  isUniqueConflict,
  rk,
  uploadPhoto,
  type PhotoEdit,
  type Row,
  getById,
  listAllRows,
  listRowsByIds,
} from "../host/records";
import { sharedAccount, pb, toolPb, sessionUserId } from "../host/session";
import { requireRemote } from "./shared";

/* ---------- 内容编辑：机体索引 / 改件 / 预拼装型号（「内容」页签） ----------
   写权限服务端兜底：kits=isAdmin（迁移 1796400000）；mod_parts=本人||isAdmin
   （1793770001）；build_models=isAdmin（1796400001）。错误语义同本域总纲：
   远程 only 抛真错，面板 toast 真因；400/404 一并当拒绝（红线10）。 */

/** 翻页或补查期间换号时，不能把前一个账号读取的管理数据交给新会话。 */
function checkDirectoryOwner(owner: string): void {
  if (sessionUserId() !== owner) throw new Error("登录状态已变化，请重新加载");
}

/** 机体列表（名称升序，录入/编辑共用） */
export async function listKitsAdmin(site = false): Promise<(Kit & { siteRetired?:boolean })[]> {
  const owner = await requireRemote();
  if (site && !sharedAccount) throw Error("本站目录不可用");
  const rows = site ? await listAllRows("kits", "siteCatalog=true", "name", true) : await listAllRows("kits", "", "name");
  checkDirectoryOwner(owner);
  const parsed = parseRows(kitSchema, rows.map(row => ({ ...row, photos:derivePhotoList(row) })));
  if (!site) return parsed;
  const retired = new Set(rows.filter(row => row.siteRetired).map(row => row.id));
  return parsed.map(kit => ({...kit,siteRetired:retired.has(kit.id)}));
}

export interface KitInput extends Omit<Kit, "id" | "grade" | "imageUrl" | "photos"> {
  photoFiles?: (File | string)[];
  name: string;
  brand?: string;
  /** null=清空等级（select 空值语义） */
  grade?: KitGrade | null;
  scale?: string;
  intro?: string;
}

/** 机体新增/编辑（id=null 新增）；同名 UNIQUE 撞车转可读错误 */
export async function saveKit(id: string | null, input: KitInput, site = false): Promise<Kit> {
  const owner = await requireRemote();
  if (site && !sharedAccount) throw Error("本站目录不可用");
  const client = sharedAccount && !site ? toolPb() : pb();
  const name = input.name.trim();
  if (!name) throw new Error("机体名称不能为空");
  const body: Row = {
    name,
    ...(input.machineCode !== undefined ? { machineCode: input.machineCode.trim() } : {}),
    ...(input.productNo !== undefined ? { productNo: input.productNo.trim() } : {}),
    ...(input.version !== undefined ? { version: input.version.trim() } : {}),
    ...(input.englishName !== undefined ? { englishName: input.englishName.trim() } : {}),
    ...(input.aliases !== undefined ? { aliases: input.aliases.trim() } : {}),
    ...(input.jan !== undefined ? { jan: input.jan.trim() } : {}),
    ...(input.releaseDate !== undefined ? { releaseDate: input.releaseDate.trim() } : {}),
    ...(input.priceJpy !== undefined ? { priceJpy: input.priceJpy.trim() } : {}),
    ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl.trim() } : {}),
    ...(input.manualUrl !== undefined ? { manualUrl: input.manualUrl.trim() } : {}),
    ...(input.productType !== undefined ? { productType: input.productType.trim() } : {}),
    ...(input.extraBarcodes !== undefined ? { extraBarcodes: input.extraBarcodes.trim() } : {}),
    ...(input.pddGoodsId !== undefined ? { pddGoodsId: input.pddGoodsId.trim() } : {}),
    ...(input.photoCredit !== undefined ? { photoCredit: input.photoCredit.trim() } : {}),
    ...(input.photoSourceUrl !== undefined ? { photoSourceUrl: input.photoSourceUrl.trim() } : {}),
    ...(input.janUrl !== undefined ? { janUrl: input.janUrl.trim() } : {}),
    brand: (input.brand ?? "").trim(),
    scale: (input.scale ?? "").trim(),
    intro: (input.intro ?? "").trim(),
  };
  if (input.grade !== undefined) body.grade = input.grade;
  // 原图和新增图片按界面顺序同请求保存，任一文件读取失败都不提交署名或替换旧图。
  if (input.photoFiles) {
    if (input.photoFiles.length > kitPhotoLimit) throw new Error("产品图数量超限");
    if (input.photoFiles.length && !input.photoCredit?.trim()) throw new Error("请填写图片署名");
    const old = id && input.photoFiles.some(f => typeof f === "string")
      ? derivePhotoList(site ? await client.collection("kits").getOne(id, { requestKey:rk(), query:{siteCatalog:"1"} })
        : await getById("kits", id)) : [];
    const files: File[] = [];
    for (const item of input.photoFiles) {
      if (typeof item !== "string") {
        files.push(await compressImageFile(item));
        continue;
      }
      const previous = old.find(p => p.filename === item);
      if (!previous) throw new Error("图库已变更，请刷新再编辑");
      checkDirectoryOwner(owner);
      const blob = site
        ? await (await import("../host/media")).privatePictureBlob(previous.urlFull, AbortSignal.timeout(15000))
        : await fetch(previous.urlFull).then(res => {
          if (!res.ok) throw new Error("原图读取失败，请重试");
          return res.blob();
        });
      files.push(new File([blob], item, {type:blob.type}));
    }
    body.photo = files.length ? files : "";
  }
  try {
    checkDirectoryOwner(owner);
    if (site) body.siteCatalog = true;
    // multipart 会合并同名查询参数和布尔字段，端点标记不可与记录字段同名。
    const options = {requestKey:rk(), ...(site ? {query:{siteDirectory:"1"}} : {})};
    const rec = id
      ? await client.collection("kits").update(id, body, options)
      : await client.collection("kits").create(body, options);
    checkDirectoryOwner(owner);
    return parseRow(kitSchema, { ...rec, photos:derivePhotoList(rec) }) ?? { id: String(rec.id), name };
  } catch (err) {
    if (isUniqueConflict(err)) throw new Error("名称、同厂商品番或 JAN 条码已存在，请核对资料");
    throw err;
  }
}

export async function setSiteRetired(id:string, siteRetired:boolean) {
  if (!sharedAccount) throw Error("本站目录不可用");
  const owner = await requireRemote();
  await pb().collection("kits").update(id,{siteRetired},{requestKey:rk(),query:{siteCatalog:"1"}});
  checkDirectoryOwner(owner);
}

/** 改件管理列表行（全状态可见——listRule isAdmin 豁免；效果图三档原始行派生） */
export interface AdminModPartRow {
  id: string;
  title: string;
  authorId: string;
  authorName?: string;
  status: "draft" | "published" | "hidden" | "pending";
  license: ModPartLicense;
  category?: string;
  intro?: string;
  fitText?: string;
  coverFocus?: [number, number];
  effectPhotos: ModelPhoto[];
  created?: string;
}

export async function listModPartsAdmin(): Promise<AdminModPartRow[]> {
  const owner = await requireRemote();
  const rows = await listAllRows("mod_parts", "", "-created");
  checkDirectoryOwner(owner);
  const parsed = [];
  for (const raw of rows) {
    const p = parseRow(modPartRowSchema, raw);
    if (p) parsed.push({ raw, p });
  }
  const authors = await listRowsByIds("users", parsed.map(({ p }) => p.authorId), "id,name");
  checkDirectoryOwner(owner);
  const nameById = new Map(authors.map((a) => [String(a.id), String(a.name ?? "")]));
  return parsed.map(({ raw, p }) => ({
    id: String(raw.id),
    title: p.title,
    authorId: p.authorId,
    authorName: nameById.get(p.authorId) || undefined,
    status: p.status,
    license: p.license,
    category: p.category,
    intro: p.intro,
    fitText: p.fitText,
    coverFocus: p.coverFocus,
    effectPhotos: derivePhotoList(raw, "effectPhotos"),
    created: p.created,
  }));
}

export interface ModPartAdminPatch {
  title?: string;
  intro?: string;
  fitText?: string;
  /** 空串=清空门类（select 空值=null） */
  category?: string;
  license?: ModPartLicense;
  /** null=清除取景回落居中 */
  coverFocus?: [number, number] | null;
}

/** 改件文字/授权/取景编辑（管理员代设计师改内容；authorId 不动——钩子回滚改走者） */
export async function adminUpdateModPart(id: string, patch: ModPartAdminPatch): Promise<void> {
  await requireRemote();
  const body: Row = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t) throw new Error("改件标题不能为空");
    body.title = t;
  }
  if (patch.intro !== undefined) body.intro = patch.intro.trim();
  if (patch.fitText !== undefined) body.fitText = patch.fitText.trim();
  if (patch.category !== undefined) body.category = patch.category.trim() || null;
  if (patch.license !== undefined) body.license = patch.license;
  if (patch.coverFocus !== undefined) body.coverFocus = patch.coverFocus;
  if (!Object.keys(body).length) return;
  await pb().collection("mod_parts").update(id, body, { requestKey: rk() });
}

/** 改件效果图增删（applyPhotoEdit 三路径；失败抛错——管理端不静默假成功） */
export async function adminEditModPartPhotos(id: string, edit: PhotoEdit): Promise<ModelPhoto[]> {
  await requireRemote();
  const row = await applyPhotoEdit("mod_parts", id, edit, "effectPhotos");
  if (!row) throw new Error("效果图保存失败，请重试（既有图片未丢失）");
  return derivePhotoList(row, "effectPhotos");
}

/** 预拼装型号管理行（展示层 CMS + 封面真图派生；coverFilename 供「移除封面」） */
export interface AdminBuildModelRow extends BuildModelCms {
  id: string;
  coverFilename?: string;
}

export async function listBuildModelsAdmin(): Promise<AdminBuildModelRow[]> {
  const owner = await requireRemote();
  const rows = await listAllRows("build_models", "", "modelId");
  checkDirectoryOwner(owner);
  const out: AdminBuildModelRow[] = [];
  for (const raw of rows) {
    const p = parseRow(buildModelCmsSchema, raw);
    if (!p) continue;
    const url = derivePhotoUrl(raw, "640x0");
    out.push({
      ...p,
      id: String(raw.id),
      estQuickMinutes: p.estQuickMinutes || undefined,
      cover: { ...p.cover, url: url || undefined },
      coverFilename: derivePhotoList(raw)[0]?.filename,
    });
  }
  return out;
}

export interface BuildModelAdminPatch {
  name?: string;
  series?: string;
  category?: string;
  difficulty?: number;
  integrity?: "verified" | "beta";
  estQuickMinutes?: number;
  partsCount?: number;
  stepsCount?: number;
  sourceNote?: string;
  /** 只存 gradient/emoji/focus——url 是读取端派生，不入库（posts 同款教义） */
  cover?: { gradient: [string, string]; emoji?: string; focus?: [number, number] };
  layout?: { showSeriesRow?: boolean; showScaleRow?: boolean };
}

export async function adminUpdateBuildModel(id: string, patch: BuildModelAdminPatch): Promise<void> {
  await requireRemote();
  const body: Row = {};
  if (patch.name !== undefined) {
    const t = patch.name.trim();
    if (!t) throw new Error("型号名称不能为空");
    body.name = t;
  }
  if (patch.series !== undefined) body.series = patch.series.trim();
  if (patch.category !== undefined) body.category = patch.category.trim();
  if (patch.difficulty !== undefined) {
    if (!Number.isInteger(patch.difficulty) || patch.difficulty < 1 || patch.difficulty > 5) {
      throw new Error("难度须为 1-5 整数");
    }
    body.difficulty = patch.difficulty;
  }
  if (patch.integrity !== undefined) body.integrity = patch.integrity;
  if (patch.estQuickMinutes !== undefined) {
    if (!Number.isInteger(patch.estQuickMinutes) || patch.estQuickMinutes < 0) {
      throw new Error("预计时长须为非负整数（0=不显示）");
    }
    body.estQuickMinutes = patch.estQuickMinutes;
  }
  for (const key of ["partsCount", "stepsCount"] as const) {
    const v = patch[key];
    if (v !== undefined) {
      if (!Number.isInteger(v) || v < 0) throw new Error("零件/步骤数须为非负整数");
      body[key] = v;
    }
  }
  if (patch.sourceNote !== undefined) body.sourceNote = patch.sourceNote.trim();
  if (patch.cover !== undefined) body.cover = patch.cover;
  if (patch.layout !== undefined) body.layout = patch.layout;
  if (!Object.keys(body).length) return;
  await (sharedAccount ? toolPb() : pb()).collection("build_models").update(id, body, { requestKey: rk() });
}

/** 预拼装封面上传（单图替换即覆盖；uploadPhoto 静默 null 转真错——管理端教义）。
 *  回读一行取 filename——编辑器「移除封面」需要服务端文件名 */
export async function adminUploadBuildModelCover(
  id: string,
  file: File
): Promise<{ url: string; filename?: string }> {
  await requireRemote();
  const res = await uploadPhoto("build_models", id, file, "photo");
  if (!res) throw new Error("封面上传失败，请重试");
  const row = await getById("build_models", id);
  return { url: res.url, filename: derivePhotoList(row)[0]?.filename };
}

/** 移除封面真图 → 回落渐变+线描占位（纯删除走 photo- 文本值路径） */
export async function adminClearBuildModelCover(id: string, filename: string): Promise<void> {
  await requireRemote();
  const row = await applyPhotoEdit("build_models", id, { keep: [], remove: [filename], add: [] }, "photo");
  if (!row) throw new Error("移除封面失败，请重试");
}

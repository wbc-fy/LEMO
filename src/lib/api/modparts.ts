/**
 * 改件索引域（M0-a，PLAN v2 §5）—— kits / mod_parts / mod_part_kits / shops
 * 四集合的读路径（迁移 1793600000）。orgs.ts 同款模式：远程优先、mock 离线回落
 * （demoLocal 门控，生产查询失败给空目录诚实展示）。
 * **M1-e 起本域有写路径**（文件末尾「设计师自助投稿」段）：mod_parts 与 mod_part_kits
 * 的写规则已由迁移 1793770001/1793770003 放开到登录本人，kits/shops 仍仅超管；
 * 写路径**不做 mock 回落**（上传的每一步都要真后端，假成功比拒绝更坏）。
 *
 * 为什么一次拉全目录（getModPartCatalog）而不是按筛选条件打服务端 filter：
 *   M0 量级 = 几十改件 × 几十机体，全量读端 join 一次搞定；引入 filter `in` 语法
 *   面要为「批量 OR 存在性查询单独验语法」付闸门成本（LESSONS §四），不划算。
 * 为什么 mod_parts 不做 withId（legacyId→id 映射）：
 *   mod_part_kits 以 **PB id** 为连接键——改写 id 会断 join。M0 数据是真实灌入行、
 *   无 mock 历史债，教义豁免（头注留痕，mock 的 mp1/k1 与 PB id 天然不撞）。
 * hidden 位由服务端 list 规则拦（游客拿不到），读路径不再二次过滤。
 */
import { apiConfig } from "../config";
import { mockKits, mockModParts, mockShops } from "../mock";
import { pb, persistedToken } from "../pocketbase";
import { kitSchema, modPartRowSchema, parseRow, parseRows, shopSchema } from "../schemas";
import type { DesignerShop, Kit, ModDisplayBody, ModPart, ModelPhoto } from "../types";
import { demoLocal, deriveAvatarCover, derivePhotoList, listRows, mockReturn, q, remoteBoot, result, rk, uploadPhotoMulti, applyPhotoEdit } from "./core";
import type { Row } from "./core";

export interface ModPartCatalog {
  kits: Kit[];
  parts: ModPart[];
  shops: DesignerShop[];
}

const EMPTY_CATALOG: ModPartCatalog = { kits: [], parts: [], shops: [] };

export async function getModPartCatalog(): Promise<ModPartCatalog> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const [kitRows, partRows, linkRows, shopRows, userRows] = await Promise.all([
        listRows("kits", "", "created"),
        // 显式只要已发布行：M1-b 起 mod_parts 多了 draft（设计师本人草稿）与
        // 放宽后的 listRule（authorId = @request.auth.id 分支）。RSC 侧 pb() 是匿名
        // 客户端、规则本就会拦，但读路径写死口径 = 不依赖"谁在问"，浏览器端带会话
        // 的调用也不会把草稿混进预拼装改件库。
        listRows("mod_parts", 'status="published"', "-created"),
        listRows("mod_part_kits", "", "created"),
        listRows("shops", "", "created"),
        // 作者富化（name/handle/official）：users 公开面游客可读（§八.27 探针口径）
        listRows("users", "", "created"),
      ]);
      const kits = parseRows(kitSchema, kitRows);
      const shops = parseRows(shopSchema, shopRows);

      const kitIdsByPart = new Map<string, string[]>();
      for (const r of linkRows) {
        const partId = typeof r.partId === "string" ? r.partId : "";
        const kitId = typeof r.kitId === "string" ? r.kitId : "";
        if (!partId || !kitId) continue;
        const arr = kitIdsByPart.get(partId);
        if (arr) arr.push(kitId);
        else kitIdsByPart.set(partId, [kitId]);
      }
      const authorById = new Map<string, Row>();
      for (const u of userRows) authorById.set(String(u.id), u);

      const parts: ModPart[] = [];
      for (const raw of partRows) {
        const p = parseRow(modPartRowSchema, raw);
        if (!p) continue;
        const author = authorById.get(p.authorId);
        parts.push({
          id: String(raw.id),
          authorId: p.authorId,
          title: p.title,
          intro: p.intro,
          category: p.category,
          license: p.license,
          status: p.status,
          glbKey: p.glbKey,
          processedKey: p.processedKey,
          pieceCount: p.pieceCount,
          placement: p.placement,
          displayBody: p.displayBody,
          created: p.created,
          kitIds: kitIdsByPart.get(String(raw.id)) ?? [],
          fitText: p.fitText,
          // 效果图三档从原始行派生（getURL 要 collectionId/id，zod 后拿不到）；
          // 列表卡吃 url、详情大图 urlLg、灯箱 urlFull（三档口径同 posts）
          effectPhotos: derivePhotoList(raw, "effectPhotos"),
          authorName: author ? String(author.name ?? "") : undefined,
          authorHandle: author ? String(author.handle ?? "") : undefined,
          authorOfficial: author ? Boolean(author.official) : undefined,
          authorAvatar: author ? deriveAvatarCover(author) : undefined,
        });
      }
      return result({ kits, parts, shops }, remote);
    } catch {
      // 批次8 教义：生产查询失败 → 空目录（诚实）；本地演示落到 mock 回落
      if (!demoLocal()) return EMPTY_CATALOG;
    }
  }
  return mockReturn({ kits: mockKits, parts: mockModParts, shops: mockShops });
}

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
  const err = e as { statusCode?: number };
  switch (err?.statusCode) {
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
export async function requestGlbTicket(file: File): Promise<StepResult<GlbTicket>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，上传通道不可用");
  const token = pb().authStore.token;
  if (!token) return fail("请先登录后再上传");
  let res: Response;
  try {
    res = await fetch("/api/mod-parts/upload-ticket", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fileName: file.name, size: file.size }),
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
  title: string;
  intro?: string;
  category?: string;
  license: "online" | "display" | "original";
  glbKey: string;
  /** 适配机体自填文本（11-16 王睿令：设计师自行填写，替代旧机体库 picker） */
  fitText?: string;
  displayBody?: ModDisplayBody | "";
}

/** ③ 建改件行（draft）。返回行 id 供后续效果图上传与「我的投稿」编辑 */
export async function createModPartDraft(input: ModPartDraftInput): Promise<StepResult<{ id: string }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，上传通道不可用");
  if (!pb().authStore.isValid || !pb().authStore.record) return fail("请先登录后再上传");
  try {
    const row = await pb().collection("mod_parts").create({
      title: input.title,
      intro: input.intro ?? "",
      category: input.category ?? "",
      license: input.license,
      glbKey: input.glbKey,
      status: "draft",
      displayBody: input.displayBody ?? "",
      fitText: input.fitText ?? "",
    });
    return { ok: true, data: { id: row.id } };
  } catch (e) {
    // 创建响应丢失时，服务端可能已经绑定了该上传键。只恢复本人同一文件的草稿。
    const owner = pb().authStore.record?.id;
    if (owner) {
      const filter = pb().filter("authorId = {:owner} && glbKey = {:key} && status = 'draft'", { owner, key: input.glbKey });
      const saved = await pb().collection("mod_parts").getFirstListItem(filter, { fields: "id" }).catch(() => null);
      if (saved) return { ok: true, data: { id: saved.id } };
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

/** 「我的投稿」：本人的 draft + published（服务端 list 规则只放本人看自己的 draft） */
export async function listMyModParts(): Promise<ModPart[]> {
  if (!(await remoteBoot())) return [];
  const me = pb().authStore.record;
  if (!me?.id) return [];
  try {
    const res = await pb()
      .collection("mod_parts")
      .getList<Row>(1, 100, { filter: `authorId=${q(me.id)}`, sort: "-created", requestKey: rk() });
    const rows = res.items ?? [];
    // **遍历原始行、逐行 parse**（getModPartCatalog 同款）：parseRows 会静默丢不合格行，
    // 拿它的下标去索引 rows[i] 就会把效果图挂到别的改件上（文件列不进 zod 行 schema 的
    // 既有教义 + §四「文件字段回数组」同族坑）。
    // kitIds 这里留空是**有意的**：列表只给"标题/状态/有没有文件"，适配机体在编辑表单里再取。
    const out: ModPart[] = [];
    for (const raw of rows) {
      const p = parseRow(modPartRowSchema, raw);
      if (!p) continue;
      out.push({ ...p, kitIds: [], effectPhotos: derivePhotoList(raw, "effectPhotos") });
    }
    return out;
  } catch {
    return [];
  }
}

/** 草稿发布 / 撤回草稿（作者本人；规则=迁移 1793770001） */
export async function setModPartStatus(partId: string, status: "draft" | "published"): Promise<StepResult> {
  if (!(await remoteBoot())) return fail("未连接后端服务，状态没改成");
  try {
    await pb().collection("mod_parts").update(partId, { status });
    return { ok: true };
  } catch (e) {
    return fail(pbErrorText(e, "状态没改成，请稍后再试"));
  }
}

/* ---------- M1-f 播放地址（详情页预览器消费） ----------
 * 走自家 Next 路由而不是浏览器直连 PB 拼 URL：签名字节（OSS AK / CDN 鉴权 KEY）
 * 只在服务端进程内（modDelivery.ts 头注），浏览器拿到的永远是成品限时 URL。
 * Bearer 有就带（作者看自己的 draft），没有就是游客口径——可见性由 PB 规则判。 */
export interface ModPlayLink {
  url: string;
  via: "cdn_auth" | "presigned";
  expiresAt: number;
  /** processed=加工件（DRACO），original=原始件；播放端按它决定要不要兜底重试 */
  kind: "processed" | "original";
}

export async function fetchModPlayUrl(
  partId: string,
  prefer: "processed" | "original"
): Promise<{ ok: true; link: ModPlayLink } | { ok: false; error: string }> {
  // 首挂载 effect 里 store 可能未水合（AsyncAuthStore 异步）→ 落盘 token 兜底
  const token = pb().authStore.token || persistedToken();
  const qs = `?partId=${encodeURIComponent(partId)}&prefer=${prefer}`;
  try {
    const res = await fetch(`/api/mod-parts/play-url${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const body = (await res.json().catch(() => null)) as
      | ({ ok: true } & ModPlayLink)
      | { ok: false; error?: string }
      | null;
    if (body && body.ok === true) {
      const { ok, ...link } = body;
      void ok;
      return { ok: true, link };
    }
    return { ok: false, error: body?.error || "预览通道暂不可用" };
  } catch {
    return { ok: false, error: "预览通道暂不可用" };
  }
}

/* ---------- M1-h 事件信标与量级（D2/D3） ----------
   信标 fire-and-forget：计数丢了可接受（D2 不反刷、不承诺完整），但绝不能阻塞主操作、
   不能向调用方抛错；keepalive 保证跳转/下载导航后信标仍发出。 */
export function reportModEvent(
  partId: string,
  kind: "jump" | "download" | "experience_open" | "experience",
  link?: string
): void {
  try {
    fetch(`${apiConfig.pbUrl}/api/lemo/mod-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId, kind, link: link || "" }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* 信标是装饰，失败静默 */ }
}

/* D3 量级：玩家侧冷启动期藏数字、达阈值只显量级；失败=藏（本就该藏） */
export async function fetchModMagnitudes(partId: string): Promise<{ jump: string; download: string }> {
  try {
    const res = await fetch(`${apiConfig.pbUrl}/api/lemo/mod-magnitude?partId=${encodeURIComponent(partId)}`);
    const body = await res.json().catch(() => null);
    if (body && body.ok && body.magnitudes) {
      return { jump: String(body.magnitudes.jump || ""), download: String(body.magnitudes.download || "") };
    }
  } catch { /* 同上 */ }
  return { jump: "", download: "" };
}

/* ---------- M1-h 看板读取（规则即权限隔离：listRule 本人||超管，读端不再二次过滤） ---------- */
export interface ModEventDay {
  partId: string;
  kind: string;
  dayKey: string;
  persons: number;
  total: number;
}

export async function listMyEventDays(): Promise<ModEventDay[]> {
  if (!(await remoteBoot())) return [];
  try {
    const res = await pb().collection("mod_event_days").getList<Row>(1, 500, { sort: "-dayKey", requestKey: rk() });
    return (res.items ?? []).map((r) => ({
      partId: String(r.partId ?? ""),
      kind: String(r.kind ?? ""),
      dayKey: String(r.dayKey ?? ""),
      persons: Number(r.persons ?? 0),
      total: Number(r.total ?? 0),
    }));
  } catch {
    return [];
  }
}

export interface ModJobBrief {
  partId: string;
  status: string;
  originalBytes: number;
}

export async function listMyUploadJobs(): Promise<ModJobBrief[]> {
  if (!(await remoteBoot())) return [];
  try {
    const res = await pb().collection("upload_jobs").getList<Row>(1, 500, { sort: "-created", requestKey: rk() });
    return (res.items ?? []).map((r) => ({
      partId: String(r.partId ?? ""),
      status: String(r.status ?? ""),
      originalBytes: Number(r.originalBytes ?? 0),
    }));
  } catch {
    return [];
  }
}

/* ---------- B1 续编契约（ROADMAP 批 1）----------
 * 读本人单件（含 draft）+ 按字段条件更新 + 效果图 keep/remove/add。
 * 并发保存靠 rev：客户端回传读到的 rev，钩子比对 DB 原值不符即 400（别窗口先保存），
 * 相符则钩子自增；不带 rev 的旧路径（状态切换/补图）自然通过，后端先兼容旧前端。 */

/** 本人单件详情（编辑表单入口）。非本人/不存在 → 404 文案；游客 → 登录提示。 */
export async function getMyModPart(partId: string): Promise<StepResult<ModPart>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，读不到投稿详情");
  if (!pb().authStore.isValid) return fail("请先登录后再查看投稿详情");
  try {
    const raw = await pb().collection("mod_parts").getOne<Row>(partId, { requestKey: rk() });
    const p = parseRow(modPartRowSchema, raw);
    if (!p) return fail("这条投稿数据不完整，进不了编辑");
    return { ok: true, data: { ...p, kitIds: [], effectPhotos: derivePhotoList(raw, "effectPhotos") } };
  } catch (e) {
    return fail(pbErrorText(e, "读不到这条投稿（可能已被删除）"));
  }
}

export interface ModPartEditInput {
  title?: string;
  intro?: string;
  category?: string;
  license?: ModPart["license"];
  fitText?: string;
  displayBody?: ModDisplayBody | "";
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
    return { ok: true, data: { rev: Number(row.rev ?? 0) } };
  } catch (e) {
    return fail(pbErrorText(e, "保存没生效，请稍后再试"));
  }
}

/** 效果图编辑意图（keep/remove 用服务端 filename，add 为本地新图）。
 *  复用 core.applyPhotoEdit 的 REPLACE 语义三路径；kept 拉取失败整体放弃 = 旧图不丢。 */
export async function updateModPartPhotos(
  partId: string,
  edit: { keep: string[]; remove: string[]; add: File[] }
): Promise<StepResult<{ photos: ModelPhoto[]; rev: number }>> {
  if (!(await remoteBoot())) return fail("未连接后端服务，效果图改动没生效");
  if (!edit.add.length && !edit.remove.length) return fail("没有要改的效果图");
  const row = await applyPhotoEdit("mod_parts", partId, edit, "effectPhotos");
  if (!row) return fail("效果图改动没生效（保留图拉取失败或超 6 张/单张 5MB），草稿与旧图仍在，可重试");
  return { ok: true, data: { photos: derivePhotoList(row, "effectPhotos"), rev: Number(row.rev ?? 0) } };
}

/* ---------- B2 加工状态摘要与运营重试（ROADMAP 批 1）----------
 * error 原文与对象键留服务端：映射器只产出可读阶段/失败类别/允许的下一步。
 * 分类按 error 文本特征（worker fail 写的是内部 msg），未知一律 internal 不装懂。 */

export interface ModJobSummary {
  jobId: string;
  partId: string;
  status: string;
  stageLabel: string;
  failKind: "" | "missing_object" | "oversize" | "bad_file" | "transient" | "internal";
  nextStep: string;
  attempts: number;
  updated?: string;
}

const STAGE_LABEL: Record<string, string> = {
  download: "取文件中",
  optimize: "加工中",
  upload: "回传产物中",
  verify: "校验中",
  skipped: "STL 直播原件",
  swept: "对象已清理",
};

export function mapJobSummary(r: Record<string, unknown>): ModJobSummary {
  const status = String(r.status ?? "");
  const stage = String(r.stage ?? "");
  const err = String(r.error ?? "");
  let failKind: ModJobSummary["failKind"] = "";
  if (status === "failed") {
    if (/404|NoSuchKey|HEAD/i.test(err)) failKind = "missing_object";
    else if (/EntityTooLarge|size|超限/i.test(err)) failKind = "oversize";
    else if (/timeout|ETIMEDOUT|ECONN|socket/i.test(err)) failKind = "transient";
    else if (/gltf|glb|draco|mesh|parse|JSON|accessor/i.test(err)) failKind = "bad_file";
    else failKind = "internal";
  }
  let nextStep: string;
  if (status === "pending" || status === "running") nextStep = "加工排队/进行中，请稍候";
  else if (status === "succeeded") nextStep = stage === "skipped" ? "STL 不加工，直播原始件" : "加工完成，可预览与发布";
  else if (status === "swept") nextStep = "对象已清理，需重新上传模型";
  else if (failKind === "missing_object") nextStep = "对象缺失或已清理，请重新上传模型";
  else if (failKind === "oversize") nextStep = "超过体积上限，请压缩后重新上传";
  else if (failKind === "bad_file") nextStep = "文件无法加工，请换文件重新上传";
  else nextStep = "联系运营重试（管理员队列面板）";
  return {
    jobId: String(r.id ?? ""),
    partId: String(r.partId ?? ""),
    status,
    stageLabel: STAGE_LABEL[stage] ?? stage,
    failKind,
    nextStep,
    attempts: Number(r.attempts ?? 0),
    updated: typeof r.updated === "string" ? r.updated : undefined,
  };
}

/** 本人（或管理员全量）加工摘要：服务端映射，浏览器拿不到 error 原文与对象键。 */
export async function fetchJobSummaries(partId?: string): Promise<ModJobSummary[]> {
  const token = pb().authStore.token || persistedToken();
  if (!token) return [];
  try {
    const qs = partId ? `?partId=${encodeURIComponent(partId)}` : "";
    const res = await fetch(`/api/mod-parts/job-status${qs}`, { headers: { Authorization: `Bearer ${token}` } });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; summaries?: ModJobSummary[] } | null;
    return body?.ok && Array.isArray(body.summaries) ? body.summaries : [];
  } catch {
    return [];
  }
}

/** 运营显式重试（管理员/超管；hook 去重闸保证重复点只一次有效加工）。失败抛错供面板 toast。 */
export async function retryModJob(jobId: string): Promise<void> {
  const token = pb().authStore.token;
  if (!token) throw new Error("登录状态已失效，请重新登录");
  const res = await fetch(`${apiConfig.pbUrl}/api/lemo/job-retry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jobId }),
  });
  const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !j?.ok) throw new Error(j?.error || `重试没生效（${res.status}）`);
}

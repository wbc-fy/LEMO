export interface GlbTicket {
  key: string;
  uploadUrl: string;
  method?: "PUT";
  verifyUrl?: string;
  fields: Record<string, string>;
  contentType: string;
  expiresAt: number;
}

export interface StepResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

type UploadPort = {
  strict(): boolean;
  sessionUserId(): string | null | undefined;
  tokenNow(): string;
  remoteBoot(): Promise<boolean>;
  businessApi(path: string): string;
  modModelExt(file: string): string | null;
  modModelContentType(file: string): string | null;
  prefixOf(): string;
  fetch: typeof globalThis.fetch;
};

export function createModelUpload({ strict, sessionUserId, tokenNow, remoteBoot, businessApi,
  modModelExt, modModelContentType, prefixOf, fetch }: UploadPort) {
  const fail = <T,>(error: string): StepResult<T> => ({ ok: false, error });

  // 国际站仍使用现有签发和直传链路。票据只在当前页面内与原文件和换票会话配对。
  const issued = new WeakMap<GlbTicket, { file: File; partId?: string; current: () => boolean; uploaded: boolean }>();
  function canAttachModel(ticket: GlbTicket | null | undefined, key: string, partId: string) {
    if (!strict()) return true;
    const grant = ticket && issued.get(ticket);
    return !!(grant?.uploaded && grant.current() && grant.partId === partId && ticket?.key === key);
  }

  const expired = "上传授权已变化，请重新选择文件";
  function validTicket(ticket: GlbTicket, file: File, owner: string) {
    const ext = modModelExt(file.name);
    const prefix = prefixOf() + "/" + owner + "/ticket-";
    const fields = ticket.fields;
    if (ticket.method === "PUT") {
      try {
        const url = new URL(ticket.uploadUrl);
        const check = new URL(ticket.verifyUrl ?? "");
        if (check.origin !== url.origin || check.pathname !== url.pathname || check.username || check.password ||
            check.searchParams.get("X-Amz-SignedHeaders") !== "host" ||
            !/^[a-f0-9]{64}$/.test(check.searchParams.get("X-Amz-Signature") ?? "")) return false;
        return !!ext && ticket.key.startsWith(prefix) && ticket.key.endsWith(ext) &&
          /^[a-zA-Z0-9]+$/.test(ticket.key.slice(prefix.length, -ext.length)) &&
          ticket.contentType === modModelContentType(file.name) &&
          Number.isSafeInteger(ticket.expiresAt) && ticket.expiresAt * 1000 > Date.now() &&
          /^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.origin) &&
          !url.username && !url.password && url.pathname === "/lemo-intl-mods/" + ticket.key &&
          url.searchParams.get("X-Amz-SignedHeaders") === "content-length;content-type;host;if-none-match" &&
          /^[a-f0-9]{64}$/.test(url.searchParams.get("X-Amz-Signature") ?? "");
      } catch { return false; }
    }
    return ext && typeof ticket.key === "string" && ticket.key.startsWith(prefix) &&
      ticket.key.endsWith(ext) && /^[a-zA-Z0-9]+$/.test(ticket.key.slice(prefix.length, -ext.length)) &&
      ticket.contentType === modModelContentType(file.name) && fields.key === ticket.key &&
      fields["Content-Type"] === ticket.contentType && fields["x-oss-forbid-overwrite"] === "true" &&
      [fields.Signature, fields.policy, fields.OSSAccessKeyId].every(value => typeof value === "string" && value) &&
      Number.isSafeInteger(ticket.expiresAt) && ticket.expiresAt * 1000 > Date.now() &&
      typeof ticket.uploadUrl === "string" && /^https:\/\/[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com\/$/i.test(ticket.uploadUrl);
  }

  /** ① 索取直传票据（Bearer = 浏览器自己的 PB 会话；uid 由服务端向 PB 验真得出，不经客户端） */
  async function requestGlbTicket(file: File, partId?: string): Promise<StepResult<GlbTicket>> {
    const owner = strict() ? sessionUserId() : null;
    const original = strict() ? tokenNow() : "";
    const current = () => !!owner && sessionUserId() === owner && tokenNow() === original;
    if (!(await remoteBoot())) return fail("未连接后端服务，上传通道不可用");
    const token = tokenNow();
    if (!token) return fail("请先登录后再上传");
    if (strict() && !current()) return fail(expired);
    let res: Response;
    try {
      res = await fetch(businessApi("/api/mod-parts/upload-ticket"), {
        method: "POST",
        ...(strict() ? { redirect: "error" as const, credentials: "omit" as const } : {}),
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
    if (j.method && (!strict() || j.method !== "PUT")) return fail(expired);
    const ticket = { ...(j.method ? { method: j.method, verifyUrl: j.verifyUrl } : {}), key: j.key, fields: j.fields, uploadUrl: j.uploadUrl, contentType: j.contentType, expiresAt: j.expiresAt };
    if (strict()) {
      if (!owner || !current() || j.ok !== true || !validTicket(ticket, file, owner)) return fail(expired);
      Object.freeze(ticket.fields);
      issued.set(Object.freeze(ticket), { file, partId, current, uploaded: false });
    }
    return { ok: true, data: ticket };
  }

  /** ② 浏览器直传 OSS（字节不过 VPS；Content-Type 必须与签发时同值，否则签名不匹配） */
  async function putGlbToOss(ticket: GlbTicket, file: File): Promise<StepResult> {
    // 超时从**票据自己的到期时刻**推出来，不另拍一个数字：过期之后 OSS 必然回 403，
    // 再等下去只是让用户对着转圈。+30s 宽限留给"已经在传、正在收尾"的那一段；
    // 票据已过期（msLeft 为负）时下限 30s 兜住，不至于算出负超时。
    const grant = issued.get(ticket);
    if (strict() && (!grant?.current() || grant.file !== file || ticket.expiresAt * 1000 <= Date.now()))
      return fail(expired);
    if (grant?.uploaded && ticket.method === "PUT") return { ok: true };
    const msLeft = ticket.expiresAt * 1000 - Date.now();
    const timeoutMs = Math.max(30_000, msLeft + 30_000);
    try {
      const blob = file.slice(0, file.size, ticket.contentType);
      const form = new FormData();
      for (const [name, value] of Object.entries(ticket.fields)) form.append(name, value);
      // OSS 会按文件分段的 MIME 验签。系统可能没有为 .glb/.stl 注册类型。
      form.append("file", blob, file.name);
      const r = await fetch(ticket.uploadUrl, {
        ...(ticket.method === "PUT" ? {
          method: "PUT", body: blob, headers: { "Content-Type": ticket.contentType, "If-None-Match": "*" },
        } : { method: "POST", body: form }),
        ...(strict() ? { redirect: "error" as const, credentials: "omit" as const } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (strict() && !grant?.current()) return fail(expired);
      if (r.status === 412 && grant && ticket.method === "PUT" && ticket.verifyUrl) {
        // PUT 回执丢失时只读本次凭据的同一对象。禁止覆盖，不能凭 412 或文件大小推断上传成功。
        const stored = await fetch(ticket.verifyUrl, {
          method: "GET", credentials: "omit", redirect: "error", cache: "no-store",
          signal: AbortSignal.timeout(timeoutMs),
        });
        const mismatch = "已存模型与原文件不一致，请重新选择文件";
        if (stored.status !== 200 || Number(stored.headers.get("Content-Length")) !== file.size ||
            stored.headers.get("Content-Type") !== ticket.contentType || stored.headers.has("Content-Encoding")) {
          await stored.body?.cancel();
          return fail(mismatch);
        }
        const [a, b] = await Promise.all([blob.arrayBuffer(), stored.arrayBuffer()]);
        if (!grant.current() || ticket.expiresAt * 1000 <= Date.now()) return fail(expired);
        const bytes = new Uint8Array(b);
        if (a.byteLength !== bytes.length || !new Uint8Array(a).every((v, i) => v === bytes[i])) return fail(mismatch);
        grant.uploaded = true;
        return { ok: true };
      }
      if (!r.ok) {
        const body = (await r.text().catch(() => "")).slice(0, 160);
        const code = (body.match(/<Code>([^<]+)<\/Code>/) || [])[1];
        return fail(`上传被存储端拒绝（${r.status}${code ? " " + code : ""}）`);
      }
      if (grant) grant.uploaded = true;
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

  return { requestGlbTicket, putGlbToOss, canAttachModel };
}

export function createModelBinding({ canAttachModel, remoteBoot, update, getMyModPart, pbErrorText }: {
  canAttachModel(ticket: GlbTicket | null | undefined, key:string, partId:string):boolean;
  remoteBoot(): Promise<boolean>;
  update(id:string, patch: Record<string, unknown>): Promise<{ rev?:unknown }>;
  getMyModPart(id:string):Promise<StepResult<{glbKey?:string;rev?:number}>>;
  pbErrorText(error:unknown, fallback:string):string;
}) {
  const fail = (error:string) => ({ok:false,error});
  /** 补传模型只绑定已有作品，扣票、绑定文件和加工入队由服务端同事务完成。 */
  async function attachModPartModel(
    partId: string, key: string, rev: number, rightsPayload?: string, sourceSha?: string, ticket?: GlbTicket | null,
  ): Promise<StepResult<{ rev: number }>> {
    const invalid = "上传授权已变化，请重新选择文件";
    if (!canAttachModel(ticket, key, partId)) return fail(invalid);
    if (!(await remoteBoot())) return fail("未连接后端服务，文件未绑定");
    if (!canAttachModel(ticket, key, partId)) return fail(invalid);
    try {
      const row = await update(partId, { glbKey: key, rev, ...(sourceSha ? { sourceSha } : {}),...(rightsPayload?{rightsPayload}:{}) });
      if (!canAttachModel(ticket, key, partId)) return fail(invalid);
      return { ok: true, data: { rev: Number(row.rev ?? 0) } };
    } catch (error) {
      if (!canAttachModel(ticket, key, partId)) return fail(invalid);
      const saved = await getMyModPart(partId).catch(() => null);
      if (!canAttachModel(ticket, key, partId)) return fail(invalid);
      if (saved?.data?.glbKey === key) return { ok: true, data: { rev: saved.data.rev ?? 0 } };
      return fail(pbErrorText(error, "文件已上传，绑定作品失败，可在原作品重试"));
    }
  }
  return attachModPartModel;
}

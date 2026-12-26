/**
 * https 外链的输入归一化（店铺外链 / 作品商品链接共用）。
 *
 * **权威在服务端**：`shopsguard.pb.js`（店铺）与 `modparts.pb.js`（作品商品链接）
 * 各有一份自包含的 https + authority 白名单，直连 API 可以绕过任何前端校验。
 * 这里实现同一口径的体验层：尽早给中文提示、把「忘了写 https://」补全。
 *
 * 服务端 JSVM 没有 WHATWG `URL`（LESSONS §八 58），两边都按字符串规则解析 authority，
 * 本文件只是把它提前到输入时执行，规则改动必须与服务端同步。
 */

export type HttpsUrlCheck = { ok: true; url: string } | { ok: false; error: string };

export interface HttpsUrlOptions {
  /** 最大长度（默认 500，与服务端 TextField max 同步） */
  max?: number;
  /** 空输入提示（不同入口文案不同） */
  emptyText?: string;
  /** 非 https 协议提示 */
  schemeText?: string;
}

/** authority 白名单：非空、无 userinfo、无空白/反斜杠、端口纯数字（与钩子同款）。 */
function authorityOk(url: string): boolean {
  const rest = url.slice("https://".length);
  const cut = rest.search(/[\/?#]/);
  const authority = cut === -1 ? rest : rest.slice(0, cut);
  if (!authority || /[\/?#@\\\s]/.test(authority)) return false;
  const colon = authority.lastIndexOf(":");
  if (colon === -1) return true;
  const host = authority.slice(0, colon);
  const port = authority.slice(colon + 1);
  return host.length > 0 && /^[0-9]{1,5}$/.test(port) && authority.indexOf(":") === colon;
}

export function normalizeHttpsUrl(input: string, options: HttpsUrlOptions = {}): HttpsUrlCheck {
  const max = options.max ?? 500;
  const emptyText = options.emptyText ?? "请填写链接";
  const schemeText = options.schemeText ?? "只支持 https:// 开头的链接";
  let url = (input ?? "").trim();
  if (!url) return { ok: false, error: emptyText };
  if (url.length > max) return { ok: false, error: `链接最长 ${max} 个字符` };
  if (/^http:\/\//i.test(url)) return { ok: false, error: "链接必须是 https://（http 明文不支持）" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https:\/\//i.test(url)) {
    return { ok: false, error: schemeText };
  }
  if (!/^https:\/\//i.test(url)) url = "https://" + url;
  if (!authorityOk(url)) return { ok: false, error: "链接格式不对：需要 https:// 加一个完整域名" };
  return { ok: true, url };
}

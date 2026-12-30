type Account = { id: string; collectionName?: string };
export type SiteReply<T extends Account> = { record: T; subject: string; token: string; webCode?: string };
export const codePattern = /^[A-Za-z0-9]{48}$/;
export const invalid = () => Error("登录授权无效或已变化，请从原站重新进入");

// 读公开声明仅用于阻止令牌被送错端。身份、有效期及撤权仍由两个服务端独立检查。
export function checked<T extends Account>(data: SiteReply<T>, domestic: boolean) {
  if (typeof data?.subject !== "string" || !/^[A-Za-z0-9]{32}$/.test(data.subject) ||
      typeof data.record?.id !== "string" || !/^[a-z0-9]{15}$/.test(data.record.id) ||
      (data.record.collectionName !== undefined && data.record.collectionName !== "users") ||
      typeof data.token !== "string" || !/^lweb_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.token)) throw invalid();
  const payload = data.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const claims = JSON.parse(atob(payload));
  const sid = domestic ? claims.sid : claims.toolSid;
  if (!Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000 ||
      typeof sid !== "string" || !/^[a-f0-9]{64}$/.test(sid) ||
      (domestic ? claims.aud !== "lemo-web" : claims.aud !== "lemo-full" || claims.subject !== data.subject)) throw invalid();
  return { expires: claims.exp * 1000, sid, record: data.record, token: data.token, subject: data.subject };
}

export type SitePair<T extends Account> = {
  site: ReturnType<typeof checked<T>>;
  tools: ReturnType<typeof checked<T>>;
};

export function checkPair<T extends Account>({ site, tools }: SitePair<T>) {
  const now = Date.now();
  if (site.expires <= now || tools.expires <= now) throw invalid();
  if (site.subject !== tools.subject || site.sid !== tools.sid || site.record.id === tools.record.id) throw invalid();
}

import type { RecordModel } from "pocketbase";
import type { SiteRoutes } from "./site-routing";
import { createSiteSession, invalid, type SitePair as Pair } from "@lemo/auth/site-session";

export type SitePair = Pair<RecordModel>;
export const { redeemSiteAccount, restorePair } = createSiteSession<RecordModel>((url, options) => fetch(url, options));

export async function loadPair(routes: SiteRoutes, saved: string | null, signal: AbortSignal) {
  // 交接证明只属于提交表单的标签页。读后立即移除，失败也不能回落到先前保存的账号。
  const key = "lemo.shared.entry.v1";
  const proof = typeof window === "undefined" ? null : sessionStorage.getItem(key);
  if (proof !== null) {
    sessionStorage.removeItem(key);
    if (!/^[a-f0-9]{64}$/.test(proof)) throw invalid();
  }
  const reply = await fetch("/api/lemo/shared-entry", {
    method: "POST", credentials: proof ? "same-origin" : "omit", mode: "same-origin", redirect: "error", cache: "no-store",
    body: proof ?? undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  signal.throwIfAborted();
  if (reply.status === 204) {
    if (proof) throw invalid();
    return saved ? restorePair(routes, saved, signal) : null;
  }
  if (!reply.ok) throw invalid();
  return redeemSiteAccount(routes, (await reply.json())?.code, signal);
}

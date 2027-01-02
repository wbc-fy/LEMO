import { useMemo, useSyncExternalStore } from "react";
function subscribe(cb) {
  window.addEventListener("popstate",cb);
  return () => window.removeEventListener("popstate",cb);
}
function navigate(href,replace,options) {
  const url = new URL(href,location.href);
  if (url.pathname==="/") url.pathname="/cabinet";
  if (url.origin !== location.origin || !/^\/(cabinet|kits(\/[\w-]+)?|search)$/.test(url.pathname)) {
    window.dispatchEvent(new Event("pocket-unavailable"));
    return;
  }
  history[replace ? "replaceState" : "pushState"](null,"",url);
  window.dispatchEvent(new PopStateEvent("popstate"));
  if (options?.scroll !== false) scrollTo(0,0);
}
const router = {
  push:(href,options)=>navigate(href,false,options),
  replace:(href,options)=>navigate(href,true,options),
  back:()=>history.back(),forward:()=>history.forward(),
  refresh:()=>location.reload(),prefetch:()=>{}
};
export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe,()=>location.pathname);
export function useSearchParams() {
  const query=useSyncExternalStore(subscribe,()=>location.search);
  return useMemo(()=>new URLSearchParams(query),[query]);
}

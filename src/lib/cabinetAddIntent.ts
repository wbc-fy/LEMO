/**
 * 展柜「添加藏品」同页请求缓冲（2026-12-01 评审 P2）
 *
 * 问题：底部导航「+ → 添加藏品」在**已经在展柜页**时走同页事件（同路径 push 只改 hash，
 * App Router 不保证派发 hashchange）。但展柜页正文（CabinetView）要等 CabinetLoader
 * 取完三路数据才挂载 —— 加载期点击时监听器还不存在，事件被丢掉，用户得再点一次。
 *
 * 对策：事件照发（正文已挂载时立即响应），同时把「请求过」记一笔，正文挂载时
 * `consumeCabinetAddRequest()` 补一次。
 *
 * ⚠️ 缓冲存 window 上而不是模块级变量：本模块会被 layout（BottomNav）与 page
 * （CabinetView）两个 chunk 各打包一份时，模块级变量是**两份互不相通**的副本，
 * 生产构建实测会出现「写入一份、读另一份」→ 缓冲永远读不到（本文件第一版即此坑）。
 * window 单例跨 chunk 天然共享。
 *
 * TTL：登录引导页/切走再回来这类场景不该隔很久突然弹抽屉，故 60s 内有效。
 */
import { CABINET_ADD_EVENT } from "./config";

/** 缓冲有效期（毫秒）：超过视为过期请求 */
const ADD_INTENT_TTL_MS = 60000;

/** window 上的键（挂在 window 而非模块作用域，见文件头「chunk 双份」说明） */
const GLOBAL_KEY = "__lemoCabinetAddAt";

interface IntentWindow extends Window {
  [GLOBAL_KEY]?: number;
}

function store(): IntentWindow | null {
  if (typeof window === "undefined") return null;
  return window as IntentWindow;
}

/** 请求打开「添加藏品」：先记缓冲，再广播同页事件（正文未挂载时由挂载侧消费缓冲） */
export function requestCabinetAdd(): void {
  const w = store();
  if (!w) return;
  w[GLOBAL_KEY] = Date.now();
  window.dispatchEvent(new Event(CABINET_ADD_EVENT));
}

/** 取走并清除未消费的请求；无请求或已过期返回 false */
export function consumeCabinetAddRequest(): boolean {
  const w = store();
  if (!w) return false;
  const at = w[GLOBAL_KEY] ?? 0;
  w[GLOBAL_KEY] = 0;
  return at > 0 && Date.now() - at <= ADD_INTENT_TTL_MS;
}

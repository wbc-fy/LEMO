"use client";

import { useLayoutEffect, useRef } from "react";

type Layer = { id: number; path: string; back: () => void };
const layers: Layer[] = [];
// 同一条历史记录可能在 StrictMode 重挂或切换步骤时被多个实例依次使用。
// 只允许最后一次卸载清理它，避免两个微任务在 popstate 到达前连续返回。
const pendingCleanup = new Map<number, Layer>();
let sequence = 0;

// WebView 系统返回走 history。只在顶层消耗一次，保留 Next 路由树和列表位置。
function pop() {
  const layer = layers.at(-1);
  if (!layer || layer.path !== location.pathname || history.state?.lemoLayer === layer.id) return;
  layers.pop();
  layer.back();
}

// 抽屉中直接跳往新页面时，用新页面替换抽屉记录。
function replaceLayer() {
  const layer = layers.at(-1);
  if (!layer || history.state?.lemoLayer !== layer.id) return false;
  layers.pop();
  return true;
}

// 在关闭弹层之前接管记录，避免清理时的 history.back() 取消尚未完成的跳转。
export function navigateFromLayer(href: string, router?: { push(url: string): void; replace(url: string): void }) {
  const replace = replaceLayer();
  if (router) {
    if (replace) router.replace(href);
    else router.push(href);
  } else if (replace) window.location.replace(href);
  else window.location.assign(href);
}

// 同一抽屉内换步时复用当前记录，系统返回消费后再为上一步登记。
export function useBackLayer(open: boolean, onBack: () => void, step = false) {
  const callback = useRef(onBack);
  useLayoutEffect(() => { callback.current = onBack; }, [onBack]);
  useLayoutEffect(() => {
    // 资料编辑页已为未保存修改设置返回确认，不能再多退一层。
    if (!open || history.state?.lemoProfileEditPending) return;
    const path = location.pathname;
    const previous = history.state?.lemoLayer;
    // 同一轮替换抽屉或 StrictMode 重挂时复用空出的层级。
    const reuse = previous && !layers.some(layer => layer.id === previous);
    const id = reuse ? previous : ++sequence;
    if (!reuse) {
      try {
        history.pushState({ ...history.state, lemoLayer: id }, "");
      } catch {
        return; // 受限浏览器仍可用原有按钮关闭
      }
    }
    const layer = { id, path, back: () => callback.current() };
    pendingCleanup.delete(id);
    layers.push(layer);
    window.addEventListener("popstate", pop);
    return () => {
      if (!layers.includes(layer)) {
        if (!layers.length) window.removeEventListener("popstate", pop);
        return;
      }
      layers.splice(layers.indexOf(layer), 1);
      if (!layers.length) window.removeEventListener("popstate", pop);
      // 主动关闭、完成操作、下拉和 Esc 收起时清除本层。系统返回已经消费的记录不再回退。
      pendingCleanup.set(id, layer);
      queueMicrotask(() => {
        if (pendingCleanup.get(id) !== layer) return;
        pendingCleanup.delete(id);
        if (path === location.pathname && history.state?.lemoLayer === id &&
            !layers.some(active => active.id === id)) history.back();
      });
    };
  }, [open, step]);
}

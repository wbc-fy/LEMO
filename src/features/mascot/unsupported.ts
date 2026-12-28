import { useMascotStore } from "./mascotStore";

export const unsupportedMessage = "此功能目前还不被支持";

// 只触发本地小乐气泡，不发起对话、登录或业务请求。
export function showUnsupported() {
  useMascotStore.getState().setBubble(unsupportedMessage);
  window.dispatchEvent(new Event("lemo:mascot-hint"));
}

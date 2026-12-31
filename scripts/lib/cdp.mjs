/**
 * 仅提供 CDP 的命令配对和事件转发。不会自行启动或查找浏览器。
 * @param {string} wsUrl
 * @returns {Promise<{
 *   send(method: string, params?: object): Promise<unknown>,
 *   on(listener: (event: unknown) => void): void
 * }>}
 */
export function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const listeners = [];
    let id = 0;
    let closed = false;
    ws.onopen = () => resolve({ send, on: (fn) => listeners.push(fn) });
    ws.onerror = () => reject(new Error("ws error"));
    ws.onclose = () => {
      closed = true;
      const error = new Error("CDP 连接已关闭");
      reject(error);
      for (const call of pending.values()) call.reject(error);
      pending.clear();
    };
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        if (closed) throw new Error("CDP 连接已关闭");
        const mid = ++id;
        ws.send(JSON.stringify({ id: mid, method, params }));
        pending.set(mid, { resolve, reject });
      });
    }
    ws.onmessage = (ev) => {
      const message = JSON.parse(ev.data);
      const call = pending.get(message.id);
      if (!call) {
        listeners.forEach((fn) => fn(message));
        return;
      }
      pending.delete(message.id);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    };
  });
}

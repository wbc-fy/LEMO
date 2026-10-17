/**
 * CDP 定点探查：elementFromPoint(x,y) 看该坐标命中什么元素，
 * 并列出所有 position:fixed 元素（排查右侧粉色悬浮物归属）。
 * 用法：node evalpoint.mjs <width> <height> <url> <x> <y>
 */
const BASE = "http://127.0.0.1:9222";
const [W, H, url, X, Y] = process.argv.slice(2);

const expr = `(() => {
  const el = document.elementFromPoint(${X}, ${Y});
  const fixed = [...document.querySelectorAll('*')]
    .filter(e => getComputedStyle(e).position === 'fixed')
    .map(e => ({
      cls: String(e.className.baseVal ?? e.className).slice(0, 50),
      tag: e.tagName,
      r: (({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) }))(e.getBoundingClientRect()),
    }));
  return JSON.stringify({
    hit: el ? { tag: el.tagName, cls: String(el.className.baseVal ?? el.className).slice(0, 60), html: el.outerHTML.slice(0, 220) } : null,
    fixed,
  });
})()`;

const res = await fetch(BASE + "/json/new?about:blank", { method: "PUT" });
const target = await res.json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((res2) => {
    const mid = ++id;
    pending.set(mid, res2);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result);
    pending.delete(msg.id);
  }
};
ws.onopen = async () => {
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: Number(W),
    height: Number(H),
    deviceScaleFactor: 1,
    mobile: Number(W) < 700,
  });
  await send("Page.navigate", { url });
  await new Promise((r) => setTimeout(r, 6000));
  const out = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  console.log(out.result?.value ?? JSON.stringify(out));
  await fetch(BASE + "/json/close/" + target.id, { method: "PUT" }).catch(() => {});
  process.exit(0);
};

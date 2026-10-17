/**
 * CDP 真机尺寸截图：用 Emulation.setDeviceMetricsOverride 设定真实布局视口，
 * 替代旧版 --headless --screenshot（其布局视口会被钳制到 ~504px，bitmap 却按
 * window-size 裁切，造成"右侧裁切"假象）。
 * 用法：node shot.mjs <width> <height> <url> <outfile> [<url> <outfile> ...]
 * 依赖：Edge 以 --remote-debugging-port=9222 启动（无头，后台常驻）。
 */
import { writeFileSync } from "node:fs";

const BASE = "http://127.0.0.1:9222";
const [width, height, ...pairs] = process.argv.slice(2);
const W = Number(width);
const H = Number(height);

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let id = 0;
    ws.onopen = () => resolve({ ws, send });
    ws.onerror = () => reject(new Error("ws error"));
    function send(method, params = {}) {
      return new Promise((res, rej) => {
        const mid = ++id;
        pending.set(mid, { res, rej });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
    }
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    };
  });
}

for (let i = 0; i < pairs.length; i += 2) {
  const url = pairs[i];
  const out = pairs[i + 1];
  const res = await fetch(BASE + "/json/new?about:blank", { method: "PUT" });
  const target = await res.json();
  const { ws, send } = await connect(target.webSocketDebuggerUrl);

  await send("Page.enable");
  /* 真正的移动视口：布局 + bitmap 都是 W×H */
  await send("Emulation.setDeviceMetricsOverride", {
    width: W,
    height: H,
    deviceScaleFactor: 1,
    mobile: W < 700,
  });
  const loaded = new Promise((r) => {
    const t = setTimeout(r, 15000);
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === "Page.loadEventFired") {
        clearTimeout(t);
        r();
      }
    });
  });
  await send("Page.navigate", { url });
  await loaded;
  await new Promise((r) => setTimeout(r, 3500)); // 水合 / 字体 / 图片

  const shot = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
  });
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log("saved " + out);

  await fetch(BASE + "/json/close/" + target.id, { method: "PUT" }).catch(() => {});
  ws.close();
}
process.exit(0);

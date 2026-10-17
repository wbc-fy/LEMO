/**
 * CDP 布局探针：在 390px 视口下找出导致横向溢出的元素。
 * 用法：node probe.mjs http://localhost:3000/ http://localhost:3000/me
 * 依赖：Edge 以 --remote-debugging-port=9222 启动（无头）。
 */
const BASE = "http://127.0.0.1:9222";
const urls = process.argv.slice(2);

const expr = `(() => {
  const vw = document.documentElement.clientWidth;
  const bad = [];
  document.querySelectorAll('body *').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width > vw + 1) {
      let depth = 0, p = el;
      while (p.parentElement) { depth++; p = p.parentElement; }
      const cs = getComputedStyle(el);
      bad.push({
        tag: el.tagName,
        cls: String(el.className.baseVal ?? el.className).slice(0, 70),
        w: Math.round(r.width),
        right: Math.round(r.right),
        depth,
        pos: cs.position,
        ws: cs.whiteSpace,
        minw: cs.minWidth,
      });
    }
  });
  bad.sort((a, b) => b.depth - a.depth); // 最深的（叶子）排前面 = 嫌疑根因
  return JSON.stringify({
    vw,
    scrollW: document.documentElement.scrollWidth,
    bodyW: Math.round(document.body.getBoundingClientRect().width),
    count: bad.length,
    bad: bad.slice(0, 14),
  });
})()`;

function cdpEval(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("timeout"));
    }, 20000);
    ws.onopen = () => {
      ws.send(JSON.stringify({ id: ++id, method: "Runtime.enable" }));
      ws.send(
        JSON.stringify({
          id: ++id,
          method: "Runtime.evaluate",
          params: { expression, returnByValue: true },
        })
      );
      pending.set(id, resolve);
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const cb = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(timer);
        cb(msg.result?.result?.value ?? JSON.stringify(msg.result));
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("ws error"));
    };
  });
}

for (const url of urls) {
  const res = await fetch(BASE + "/json/new?" + encodeURIComponent(url), {
    method: "PUT",
  });
  const target = await res.json();
  await new Promise((r) => setTimeout(r, 6000)); // 等 dev 编译 + 水合
  try {
    const out = await cdpEval(target.webSocketDebuggerUrl, expr);
    console.log("==== " + url);
    console.log(out);
  } catch (e) {
    console.log("==== " + url + " FAILED: " + e.message);
  }
  await fetch(BASE + "/json/close/" + target.id, { method: "PUT" }).catch(() => {});
}
process.exit(0);

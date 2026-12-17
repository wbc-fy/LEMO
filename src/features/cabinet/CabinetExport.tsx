"use client";
import { useState } from "react";
import { IconArchive, IconGallery } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import type { OwnedModel } from "@/lib/types";
import type { Ctx } from "./Journal";
import { cabinetName, intro } from "./ExhibitTools";
import { catalog, buildGuides, image } from "./catalogBooks";
import { coverSource } from "./featured";

type Card = { name: string; src?: string };
function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function load(url: string) {
  const u = new URL(url, location.href);
  if (!["http:", "https:", "data:", "blob:"].includes(u.protocol)) throw Error();
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = u.href;
  await img.decode();
  return img;
}
function paint(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale,
    sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}
export function Poster({
  title,
  cards,
  by,
  label = "保存分享海报",
  single = false,
}: {
  title: string;
  cards: Card[];
  by: string;
  label?: string;
  single?: boolean;
}) {
  const { show } = useToast(),
    [busy, wait] = useState(false);
  async function create() {
    wait(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1440;
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#11141b";
      g.fillRect(0, 0, 1080, 1440);
      const rows = cards.slice(0, single ? 1 : 9);
      for (const [i, m] of rows.entries()) {
        const x = 54 + (i % 3) * 330,
          y = 60 + Math.floor(i / 3) * 330,
          d = single ? 972 : 312;
        g.fillStyle = "#2b303c";
        g.fillRect(x, y, d, d);
        if (m.src) paint(g, await load(m.src), x, y, d, d);
        else {
          g.fillStyle = "#dcdde2";
          g.font = "26px sans-serif";
          g.fillText(m.name, x + 18, y + d / 2, d - 36);
        }
      }
      g.fillStyle = "#ff5166";
      g.fillRect(54, 1090, 48, 6);
      g.fillStyle = "#ffffff";
      g.font = "bold 58px sans-serif";
      g.fillText(title, 54, 1190, 960);
      g.font = "32px sans-serif";
      g.fillStyle = "#dadce0";
      g.fillText(by, 54, 1308, 930);
      g.font = "bold 32px sans-serif";
      g.fillText("LEMO", 54, 1380);
      canvas.toBlob((b) => (b ? download(b, title + ".png") : show("海报未生成", "error")));
    } catch {
      show("图片无法读取，请稍后重试", "error");
    } finally {
      wait(false);
    }
  }
  return (
    <button disabled={busy || !cards.length} onClick={create}>
      <IconGallery size={17} />
      {busy ? "生成中…" : label}
    </button>
  );
}

// 逐字段构建静态文件，禁止序列化整份展柜、表单或浏览器状态。
async function exportCabinet(c: Ctx, stage: OwnedModel[]) {
  const doc = document.implementation.createHTMLDocument(cabinetName(c));
  doc.documentElement.lang = "zh-CN";
  const meta = doc.createElement("meta");
  meta.name = "viewport";
  meta.content = "width=device-width,initial-scale=1";
  doc.head.append(meta);
  const style = doc.createElement("style");
  style.textContent =
    "body{font:15px/1.7 system-ui;margin:auto;padding:20px;max-width:960px;color:#191c23}h1,h2,p{overflow-wrap:anywhere;white-space:pre-wrap}h2{border-top:1px solid #ddd;padding-top:18px;margin-top:32px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:14px}img{width:100%;max-height:85vh;object-fit:contain;display:block;margin:8px auto}summary{cursor:pointer;font-weight:600}details[open]{grid-column:1/-1}summary img{height:190px;object-fit:cover;border-radius:4px}small{color:#666}h1{border-left:4px solid #ff3048;padding-left:12px}";
  style.textContent +=
    "nav{display:flex;overflow:auto;position:sticky;top:0;padding:12px 0;gap:20px;background:#fff;border-bottom:1px solid #ddd;z-index:1}nav a{flex:none;text-decoration:none;color:#282a32;font-weight:600}nav a:hover{color:#dc173c}h2{scroll-margin-top:56px}summary{list-style:none}summary::-webkit-details-marker{display:none}details[open]>summary img{display:none}body>section:first-of-type{display:flex;overflow-x:auto;scroll-snap-type:x mandatory}body>section:first-of-type>details{flex:none;width:100%;scroll-snap-align:start}body>section:first-of-type img{height:auto;max-height:75vh;background:#101116}section>details{min-width:0;overflow-wrap:anywhere}";
  doc.head.append(style);
  const charset = doc.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  doc.head.prepend(charset);
  function node(tag: string, text = "", parent: HTMLElement = doc.body) {
    const el = doc.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  const cache = new Map<string, string>();
  async function photo(parent: HTMLElement, url?: string) {
    if (!url) return;
    if (!cache.has(url)) {
      const image = await load(url);
      const canvas = document.createElement("canvas");
      const ratio = Math.min(1, 1600 / Math.max(image.naturalHeight, image.naturalWidth));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      cache.set(url, canvas.toDataURL("image/jpeg", 0.89));
    }
    const img = doc.createElement("img");
    img.src = cache.get(url)!;
    img.alt = "";
    parent.append(img);
  }
  node("small", "LEMO　/　公开展柜");
  node("h1", cabinetName(c));
  node("p", intro(c));
  const nav = node("nav");
  const all = [...c.data.models, ...c.data.virtual];
  async function section(name: string, ids: string[], hero = false) {
    const items = ids.flatMap((id) => all.find((m) => m.id === id) ?? []);
    if (!items.length) return;
    node("h2", name);
    const grid = node("section");
    for (const m of items) {
      const detail = node("details", "", grid);
      const summary = node("summary", "", detail);
      const url = (hero && c.stage.includes(m.id) && c.state.art[m.id]?.banner) || m.cover.url;
      await photo(summary, url);
      summary.append(m.modelName);
      if (c.state.tags[m.id]?.length) node("small", c.state.tags[m.id].map((t) => "#" + t).join(" "), detail);
      if ("brand" in m && m.brand) node("small", m.brand, detail);
      if ("craftNote" in m && m.craftNote) node("p", m.craftNote, detail);
      await photo(detail, url);
      if (!hero) for (const img of m.photos || []) if (img.url !== url) await photo(detail, img.url);
      const story = c.state.stories[m.id];
      if (story?.public) {
        node("p", story.text, detail);
        for (const img of story.images) await photo(detail, img);
      }
      for (const box of c.state.boxes[m.id] || [])
        for (const e of box.logs)
          if (e.public) {
            node("small", e.date + " · " + e.type, detail);
            node("p", e.text, detail);
            await photo(detail, e.image);
          }
    }
  }
  await section(
    "展台精选",
    stage.slice(0, 5).map((m) => m.id),
    true,
  );
  await section("镇柜之宝", c.state.favorites);
  await section(
    "实体收藏",
    c.data.models.map((m) => m.id),
  );
  await section(
    "虚拟收藏",
    c.data.virtual.map((m) => m.id),
  );
  if (c.state.virtual.length || c.state.following.length) {
    const { kits, guides } = buildGuides(await catalog());
    const virtual = kits.filter((k) => c.state.virtual.includes(k.id));
    if (virtual.length) {
      node("h2", "虚拟收藏 · 资料库型号");
      const grid = node("section");
      for (const k of virtual) {
        const entry = node("div", k.name, grid);
        await photo(entry, image(k));
      }
    }
    const owned = new Set(c.data.models.filter((m) => m.status !== "reserved").map((m) => m.kitId));
    for (const name of c.state.following) {
      const guide = guides.get(name);
      if (!guide) continue;
      const group = node("details");
      node(
        "summary",
        name + " · 已拥有 " + guide.items.filter((k) => owned.has(k.id)).length + " / " + guide.items.length,
        group,
      );
      for (const k of guide.items) node("p", (owned.has(k.id) ? "✓ " : "＋ ") + k.name, group);
    }
  }
  for (const a of c.state.albums.filter((a) => a.published)) {
    await section(a.title, a.ids);
    node("p", a.intro);
  }
  for (const set of c.data.sets.filter((x) => x.isPublic)) {
    node("h2", set.title);
    node("p", set.subtitle);
    for (const b of set.blocks) {
      if (b.kind === "models") await section("藏品", b.modelIds || []);
      else if (b.kind === "banner") await photo(doc.body, b.cover?.url);
      else if (b.kind === "paragraph" || b.kind === "title") node(b.kind === "title" ? "h3" : "p", b.text);
    }
  }
  doc.querySelectorAll("h2").forEach((heading, i) => {
    heading.id = "s" + i;
    if (heading.textContent === "藏品") return;
    const link = node("a", heading.textContent || "", nav);
    link.setAttribute("href", "#" + heading.id);
  });
  download(
    new Blob(["<!doctype html>", doc.documentElement.outerHTML], {
      type: "text/html;charset=utf-8",
    }),
    cabinetName(c) + ".html",
  );
}
export function ShareExtras({ c, current, photos }: { c: Ctx; current?: OwnedModel; photos: OwnedModel[] }) {
  const [busy, wait] = useState(false);
  const { show } = useToast();
  return (
    <>
      {current && (
        <Poster
          title={current.modelName}
          by={cabinetName(c)}
          single
          label="保存当前作品海报"
          cards={[{ name: current.modelName, src: (c.stage.includes(current.id) && c.state.art[current.id]?.banner) || coverSource(current) }]}
        />
      )}
      <button
        disabled={busy || !c.ready}
        onClick={async () => {
          wait(true);
          try {
            await exportCabinet(c, photos);
          } catch {
            show("有图片无法读取，未导出，请检查图片后重试", "error");
          } finally {
            wait(false);
          }
        }}
      >
        <IconArchive size={18} />
        {busy ? "整理公开照片…" : "导出只读展柜"}
      </button>
    </>
  );
}

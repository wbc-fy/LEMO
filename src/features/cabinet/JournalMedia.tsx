"use client";

import { useState } from "react";
import { compressImageFile } from "@/lib/image";
import { IconGallery } from "@/components/ui/Icons";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { useToast } from "@/components/ui/Toast";
import type { Entry } from "./journalTypes";
import s from "./journal.module.css";

function uploadImage(file: File): Promise<string> {
  return compressImageFile(file).then(
    (f) =>
      new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = no;
        r.readAsDataURL(f);
      }),
  );
}
export function Photo({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  const { show } = useToast();
  return (
    <div className={s.row}>
      {value && <img className={s.thumb} src={value} alt="配图" />}
      <label className={s.action}>
        <IconGallery size={17} />
        {value ? "换图" : "添加配图"}
        <input
          hidden
          type="file"
          accept="image/jpeg,image/webp,image/png"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              if (!["image/jpeg", "image/webp", "image/png"].includes(f.type) || f.size > 20000000)
                throw Error();
              onChange(await uploadImage(f));
            } catch {
              show("请选择 20 MB 内的 JPG、PNG 或 WebP 图片", "error");
            }
          }}
        />
      </label>
      {value && <button onClick={() => onChange("")}>移除</button>}
    </div>
  );
}

export function Compare({ logs, name }: { logs: Entry[]; name: string }) {
  const images = logs.filter((l) => l.image).reverse(),
    [a, setA] = useState("0"),
    [b, setB] = useState(String(images.length - 1));
  const { show } = useToast();
  const opts = images.map((l, i) => ({ value: String(i), label: l.date + " " + l.type }));
  async function generate() {
    if (+a >= +b) return show("请选择两张按时间先后排列的照片", "info");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1510;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#15161a";
      ctx.fillRect(0, 0, 1080, 1510);
      ctx.fillStyle = "#ff5067";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText("LEMO    /    制作记录", 54, 66);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText(name, 54, 142, 970);
      for (const [i, log] of [images[+a], images[+b]].entries()) {
        const image = new Image();
        image.src = log.image!;
        await image.decode();
        const k = Math.min(970 / image.width, 530 / image.height);
        ctx.drawImage(
          image,
          540 - (image.width * k) / 2,
          455 + i * 645 - (image.height * k) / 2,
          image.width * k,
          image.height * k,
        );
        ctx.font = "32px sans-serif";
        ctx.fillText((i ? "成品" : "开盒") + "   /   " + log.date, 54, 775 + i * 645);
      }
      const link = document.createElement("a");
      link.download = name + "-制作对比.png";
      link.href = canvas.toDataURL();
      link.click();
    } catch {
      show("海报生成失败，请更换图片后重试", "error");
    }
  }
  return (
    <details>
      <summary>开盒与成品对比海报</summary>
      {images.length < 2 ? (
        <p>给两条制作日志配图后即可导出。</p>
      ) : (
        <div className={s.body}>
          <ChoiceMenu label="开盒" value={a} options={opts} onChange={setA} />
          <ChoiceMenu label="成品" value={b} options={opts} onChange={setB} />
          <button onClick={generate}>保存两张配图的对比海报</button>
        </div>
      )}
    </details>
  );
}

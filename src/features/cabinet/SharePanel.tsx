"use client";

import { pocketBuild } from "@/lib/pocketBuild";
import { useEffect, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { IconShare } from "@/components/ui/Icons";
import { publicUrl } from "@/lib/config";
import { isLocalBackend } from "@/lib/pocketbase";
import { copyText } from "@/lib/utils";
import { download } from "./posterCanvas";
import s from "./share.module.css";

interface Props {
  title: string;
  path: string;
  image?: string;
  item?: boolean;
}

export function SharePanel({ title, path, image, item = false }: Props) {
  const local = isLocalBackend();
  const url = pocketBuild ? publicUrl("/") : path && (local ? new URL(path, location.origin).href : publicUrl(path));
  const [message, setMessage] = useState("");
  const [card, setCard] = useState<{ file: File; src: string }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setCard(undefined);
    setFailed(false);
    setMessage("");
    if (!url) return;
    let active = true, src = "";
    import("./shareCard").then(m => m.shareCard(title, url, item, image)).then(file => {
      if (!active) return;
      src = URL.createObjectURL(file);
      setCard({ file, src });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (src) URL.revokeObjectURL(src); };
  }, [url, title, item, image]);

  async function send(file?: File) {
    try {
      const data = file ? { files: [file] } : { title, url };
      if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
        await navigator.share(data);
        return;
      }
    } catch (error) {
      if ((error as Error)?.name === "AbortError") return;
    }
    setMessage(file ? "请长按或保存图片，再发到微信或 QQ" : "系统分享不可用，请复制下方链接");
  }

  return <div className={s.panel}>
    {url && <>
      <div className={s.preview}>
        {card ? <img src={card.src} alt={title + " · 扫码查看" + (item ? "展品" : "展柜")} /> :
          failed ? "图片生成失败，仍可分享链接" : "正在生成分享图…"}
      </div>
      <div className={s.row}>
        <button type="button" disabled={!card} onClick={() => card && send(card.file)}>分享图片</button>
        <button type="button" disabled={!card} onClick={() => card && download(card.file, card.file.name)}>保存图片</button>
      </div>
      <small>{pocketBuild ? "仅分享图片，二维码指向乐模首页" : local ? "本地调试链接和二维码仅限当前环境" : "可长按保存图片，发到微信或 QQ"}</small>
      <small role="status">{message}</small>
      {!pocketBuild && <input className="lm-input" aria-label={item ? "藏品分享链接" : "展柜分享链接"} readOnly value={url}
        onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()} />}
    </>}
    {!pocketBuild && <div className={s.row}>
      <button type="button" disabled={!url} onClick={async () => setMessage(await copyText(url) ? "链接已复制" : "请长按链接手动复制")}>
        {item ? "复制链接" : "复制展柜链接"}
      </button>
      {url && <a href={url} target="_blank" rel="noopener noreferrer">预览</a>}
      {typeof navigator.share === "function" && <button type="button" disabled={!url} onClick={() => send()}>系统分享</button>}
    </div>}
  </div>;
}

export function PublicItemShare(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="lm-icon-btn" aria-label="分享这件展品" onClick={() => setOpen(true)}>
      <IconShare size={22} aria-hidden />
    </button>
    {open && <Sheet open title="分享这件藏品" onClose={() => setOpen(false)}><SharePanel {...props} item /></Sheet>}
  </>;
}

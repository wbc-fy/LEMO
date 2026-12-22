"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { useBackLayer } from "@/components/ui/useBackLayer";
import { isLocalBackend, pb } from "@/lib/pocketbase";
import { isOwnedModelOnServer } from "@/lib/api";
import { copyText } from "@/lib/utils";
import type { OwnedModel } from "@/lib/types";
import s from "./album.module.css";

export default function ItemShare({ model, close }: { model: OwnedModel; close: () => void }) {
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("正在确认公开链接…");
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useBackLayer(true, close);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setMessage("正在确认公开链接…");
    async function resolve() {
      if (!navigator.onLine) throw Error("请联网后再分享");
      if (!await isOwnedModelOnServer(model.ownerId, model.id)) throw Error("暂时查不到这件藏品，请等同步完成后重试");
      const { handle } = await pb().collection("users").getOne(model.ownerId, { fields: "handle", requestKey: null });
      if (!handle) throw Error("暂时无法获取柜主信息");
      if (!active) return;
      const path = "/u/" + encodeURIComponent(handle) + "/collectibles/" + encodeURIComponent(model.id);
      setUrl(new URL(path, isLocalBackend() ? location.origin : "https://lemo67.com").href);
      setMessage(isLocalBackend() ? "本地预览链接，仅供当前调试环境打开" : "访客可查看展示图及公开的相册照片");
    }
    resolve().catch(error => {
      if (!active) return;
      setFailed(true);
      setMessage(error instanceof Error && error.name === "Error" ? error.message : "链接生成失败，请检查网络后重试");
    });
    return () => { active = false; };
  }, [model.ownerId, model.id, retry]);
  async function send() {
    try { await navigator.share({ title: model.modelName + " · 乐模", url }); }
    catch (e) { if ((e as Error).name !== "AbortError") setMessage("系统分享不可用，请复制链接"); }
  }
  return <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={s.shade} />
      <Dialog.Content className={s.share} onOpenAutoFocus={e => e.preventDefault()}>
        <header><Dialog.Title>分享这件藏品</Dialog.Title><Dialog.Close aria-label="关闭分享">关闭</Dialog.Close></header>
        <strong>{model.modelName}</strong>
        <Dialog.Description role="status">{message}</Dialog.Description>
        {url && <>
          <input aria-label="藏品分享链接" readOnly value={url} onFocus={e => e.currentTarget.select()} onClick={e=>e.currentTarget.select()} />
          <div className={s.buttons}>
            <a href={url} target="_blank" rel="noopener noreferrer">预览</a>
            {typeof navigator.share === "function" && <button onClick={send}>系统分享</button>}
            <button className={s.primary} onClick={async () => setMessage(await copyText(url) ? "已复制藏品链接" : "请长按上面的链接复制")}>复制链接</button>
          </div>
        </>}
        {failed && <button onClick={() => setRetry(n => n + 1)}>重试</button>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

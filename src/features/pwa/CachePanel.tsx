"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { clearPhotos, storageInfo } from "./storage";
import styles from "./web.module.css";

export default function Storage() {
  const { user, loggedOut } = useAuth();
  const owner = loggedOut ? undefined : user?.id;
  const [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>>>();
  const [unavailable, setUnavailable] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const { show } = useToast();

  useEffect(() => {
    let active = true;
    setConfirm(false);
    setInfo(undefined);
    void storageInfo(owner).then(data => { if (active) setInfo(data); })
      .catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [owner]);

  async function clear() {
    if (!owner) return;
    if (!confirm) return setConfirm(true);
    setBusy(true);
    try {
      await clearPhotos(owner);
      setInfo(await storageInfo(owner));
      show("已清理展柜图片缓存", "success");
    } catch { show("清理失败，请稍后再试", "error"); }
    finally { setBusy(false); setConfirm(false); }
  }

  return <section>
    <div className={styles.row}>
      <div>
        <h3>展柜图片缓存</h3>
        <p role="status">{unavailable ? "此浏览器暂不支持离线缓存" : !info ? "正在读取…" :
          !owner ? "登录后可管理本机图片" : info.photos + " 张 · " + (info.prepared ? "已缓存展柜页面" : "请联网打开一次展柜")}</p>
      </div>
      <Button size="sm" variant="secondary" disabled={!owner || !info?.photos} loading={busy} onClick={clear}>
        {confirm ? "确认清理" : "清理图片"}
      </Button>
    </div>
    <p>{confirm ? "清理后需联网重新加载图片。草稿和待上传照片会保留。" : "仅清理本账号的图片副本，保留草稿和待上传内容。"}</p>
  </section>;
}

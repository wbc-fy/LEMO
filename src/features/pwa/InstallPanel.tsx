"use client";

import BrandMark from "@/components/ui/BrandMark";
import Button from "@/components/ui/Button";
import Storage from "./CachePanel";
import { guide } from "./platform";
import styles from "./web.module.css";

type Props = {
  installed: boolean;
  update: boolean;
  busy: boolean;
  install?: () => void;
  check: () => void;
  apply: () => void;
};

export default function InstallPanel({ installed, update, busy, install, check, apply }: Props) {
  const info = guide(navigator.userAgent, navigator.maxTouchPoints);
  return <div className={styles.panel} data-lemo-app>
    <div className={styles.identity}>
      <BrandMark size={56} />
      <div><strong>乐模 LEMO</strong><p>{installed ? "已添加到桌面" : "从桌面打开，随时记录你的收藏"}</p></div>
    </div>
    {!installed && (install ? <Button block onClick={install}>添加到桌面</Button> :
      <section><h3>{info.title}</h3><ol>{info.steps.map(step => <li key={step}>{step}</li>)}</ol></section>)}
    <Storage />
    <div className={styles.row}>
      <div><h3>网页版</h3><p>{update ? "新版本已可用" : "更新不会自动刷新当前页面"}</p></div>
      <Button size="sm" variant="soft" loading={busy} onClick={update ? apply : check}>{update ? "立即更新" : "检查更新"}</Button>
    </div>
  </div>;
}

import Link from "next/link";
import styles from "./Honors.module.css";

export default function PartChannels({ certified = false, discovery = "/mod-parts", expanded, toggle }: {
  certified?: boolean;
  discovery?: string;
  expanded?: boolean;
  toggle?: () => void;
}) {
  const target = discovery + (discovery.includes("?") ? "&" : "?") + "channel=certified";
  return <nav className={styles.channels} aria-label="改件分区">
    <Link replace prefetch={false} href={target} aria-current={certified ? "page" : undefined}>认证</Link>
    {toggle ? (
      <button type="button" onClick={toggle} aria-current="page" aria-expanded={expanded} aria-controls="part-tools">发现</button>
    ) : (
      <Link replace prefetch={false} href={discovery} aria-current={!certified ? "page" : undefined}>发现</Link>
    )}
  </nav>;
}

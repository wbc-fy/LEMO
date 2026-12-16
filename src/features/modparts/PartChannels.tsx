import Link from "next/link";
import styles from "./Honors.module.css";

export default function PartChannels({ certified = false, discovery = "/mod-parts" }) {
  const target = discovery + (discovery.includes("?") ? "&" : "?") + "channel=certified";
  return <nav className={styles.channels} aria-label="改件分区">
    <Link replace prefetch={false} href={target} aria-current={certified ? "page" : undefined}>认证设计师</Link>
    <Link replace prefetch={false} href={discovery} aria-current={!certified ? "page" : undefined}>发现</Link>
  </nav>;
}

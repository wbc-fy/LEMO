"use client";

import Link from "next/link";
import { usePullBar } from "@/components/ui/Tabs";
import styles from "./Honors.module.css";

export default function PartChannels({ certified = false, discovery = "/mod-parts" }) {
  const target = discovery + (discovery.includes("?") ? "&" : "?") + "channel=certified";
  // 从发现切到认证后保留返回入口，即使认证列表为空也能直接切回。
  const { barShown, setBarShown } = usePullBar(certified);
  return (
    <nav className="lm-discovery__channels" aria-label="改件分区" data-open={barShown}
      tabIndex={barShown ? -1 : 0} onFocus={() => setBarShown(true)}>
      <div className={styles.channels} inert={!barShown}>
        <Link replace prefetch={false} href={target} aria-current={certified ? "page" : undefined}>认证</Link>
        <Link replace prefetch={false} href={discovery} aria-current={!certified ? "page" : undefined}>发现</Link>
      </div>
    </nav>
  );
}

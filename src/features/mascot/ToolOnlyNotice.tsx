"use client";

import Link from "next/link";
import { useEffect } from "react";
import { showUnsupported, unsupportedMessage } from "./unsupported";

export default function ToolOnlyNotice() {
  useEffect(() => { showUnsupported(); }, []);
  return (
    <div className="lm-home-constrain">
      <p role="status">{unsupportedMessage}</p>
      <Link href="/tools">打开工具箱</Link>
    </div>
  );
}

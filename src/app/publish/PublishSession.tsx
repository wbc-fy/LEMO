"use client";

import { ensureSession, sessionUserId } from "@/lib/pocketbase";
import { sessionAccess } from "@/lib/edition/access";
import { useEffect, useState, type ReactNode } from "react";

export default function PublishSession({ children }: { children: ReactNode }) {
  // 草稿归属在表单首次挂载时锁定。共享账号刷新进入时，等两端验票完成再挂载。
  const [owner, setOwner] = useState<string | null>();
  useEffect(() => {
    if (!sessionAccess.waitForDraftOwner) return;
    let live = true;
    void ensureSession().catch(() => null).then(id => {
      if (live) setOwner(id);
    });
    return () => { live = false; };
  }, []);
  if (sessionAccess.waitForDraftOwner) {
    if (owner === undefined) return <p role="status">正在确认登录状态…</p>;
    if (!owner || owner !== sessionUserId()) return <p role="alert">请从原站重新登录后再发布。</p>;
  }
  return children;
}

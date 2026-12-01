"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { markNotifsSeen } from "@/lib/api";

export default function MarkNotificationsReadButton() {
  const { ready, isRemote, isLoggedIn } = useAuth();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  if (!ready || !isRemote || !isLoggedIn) return null;

  async function mark() {
    setSaving(true);
    try {
      await markNotifsSeen();
      toast.show("已标记全部通知为已读", "success");
    } catch {
      toast.show("已读状态更新失败，请重试", "error");
    } finally {
      setSaving(false);
    }
  }

  return <Button variant="soft" size="sm" className="lm-v31-notification-mark" loading={saving} onClick={() => void mark()}>全部已读</Button>;
}

"use client";

import { IconMore } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import BlockButton from "@/features/messages/BlockButton";
import { featureFlags } from "@/lib/config";

export default function ProfileMore({ ownerId, name }: { ownerId: string; name: string }) {
  const { user, ready } = useAuth();
  if (!featureFlags.privateMessages || !ready || user?.id === ownerId) return null;
  return (
    <details className="lm-v31-menu">
      <summary className="lm-icon-btn" aria-label="更多操作"><IconMore size={21} /></summary>
      <div className="lm-v31-menu__panel"><BlockButton profileUserId={ownerId} displayName={name} /></div>
    </details>
  );
}

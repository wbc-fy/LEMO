"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { showUnsupported } from "@/features/mascot/unsupported";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { isModPartFavorite, isModPartLiked, setModPartFavorite, setModPartLiked } from "@/lib/api/modparts";

import { readModPartLikeCount, subscribeModPartLikes } from "@/lib/api/modparts/likes";

const reactions = {
  like: { label: "点赞", read: isModPartLiked, write: setModPartLiked },
  favorite: { label: "收藏", read: isModPartFavorite, write: setModPartFavorite },
};

type ReactionState =
  | { status: "loading" | "error" }
  | { status: "ready"; active: boolean; baseline: boolean; serverCount?: number };

const loading: ReactionState = { status: "loading" };

export function usePartReaction(
  kind: keyof typeof reactions,
  partId: string,
  initialCount: number,
  onChange?: (active: boolean) => void
) {
  const router = useRouter();
  const toast = useToast();
  const { user, ready, isLoggedIn, isRemote } = useAuth();
  const { label, read, write } = reactions[kind];
  const ownerId = ready && isLoggedIn && isRemote ? user?.id : undefined;
  const scope = ownerId ? JSON.stringify([kind, partId, ownerId, initialCount]) : null;
  const [snapshot, setSnapshot] = useState<{ scope: string; state: ReactionState } | null>(null);
  const [retry, setRetry] = useState(0);
  const writing = useRef(new Set<string>());
  const [busyScope, setBusyScope] = useState<string | null>(null);
  const scopeVersion = useRef(0);
  useEffect(() => () => { scopeVersion.current += 1; }, [scope]);
  const state = scope && snapshot?.scope === scope ? snapshot.state : loading;
  const busy = scope !== null && busyScope === scope;

  useEffect(() => {
    if (!scope || !ownerId) return;
    let active = true;
    setSnapshot({ scope, state: loading });
    const count = kind === "like" && retry > 0 ? readModPartLikeCount(partId).catch(() => undefined) : undefined;
    void Promise.all([read(partId, ownerId), count]).then(
      ([value, serverCount]) => {
        if (active) setSnapshot({ scope, state: { status: "ready", active: value, baseline: value, serverCount } });
      },
      () => {
        if (active) setSnapshot({ scope, state: { status: "error" } });
      }
    );
    return () => { active = false; };
  }, [kind, ownerId, partId, read, retry, scope]);

  useEffect(() => {
    if (kind !== "like" || !ownerId || !scope) return;
    return subscribeModPartLikes(ownerId, (changedId) => {
      if (changedId === partId && !writing.current.has(scope)) setRetry((attempt) => attempt + 1);
    });
  }, [kind, ownerId, partId, scope]);

  async function toggle() {
    if (!capabilities.reactions && kind === "like" && !(state.status === "ready" && state.active)) return showUnsupported();
    if (!isLoggedIn) {
      router.push(`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (!isRemote) {
      toast.show(`当前离线，暂时无法${label}`, "info");
      return;
    }
    if (!scope || !ownerId || writing.current.has(scope)) return;
    if (state.status === "error") {
      setSnapshot({ scope, state: loading });
      setRetry((attempt) => attempt + 1);
      return;
    }
    if (state.status !== "ready") return;
    const active = !state.active;
    const version = scopeVersion.current;
    writing.current.add(scope);
    setBusyScope(scope);
    setSnapshot({ scope, state: { ...state, active } });
    try {
      await write(partId, active, ownerId);
    } catch {
      if (scopeVersion.current === version) {
        setSnapshot({ scope, state });
        toast.show(`${label}未生效，请重试`, "error");
      }
      return;
    } finally {
      writing.current.delete(scope);
      setBusyScope((current) => current === scope ? null : current);
    }
    if (scopeVersion.current === version) onChange?.(active);
  }

  return {
    toggle,
    active: state.status === "ready" && state.active,
    count: state.status === "ready"
      ? Math.max(0, (state.serverCount ?? initialCount) + Number(state.active) - Number(state.baseline))
      : initialCount,
    failed: state.status === "error",
    disabled: !ready || busy || (isLoggedIn && isRemote && state.status === "loading"),
  };
}

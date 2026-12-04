"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getPostsByIds } from "@/lib/api/posts/queries";
import type { Post } from "@/lib/types";

type Collection<T> = { ids: string[]; items: T[] };

export async function loadInteractedNotes(ids: string[]): Promise<Collection<Post>> {
  const ordered = [...new Set(ids)].reverse();
  const items: Post[] = [];
  for (let offset = 0; offset < ordered.length; offset += 25) {
    items.push(...await getPostsByIds(ordered.slice(offset, offset + 25), { reportFailure: true }));
  }
  return { ids: ordered, items };
}

export function useInteractionCollection<T>(load: () => Promise<Collection<T>>, key: string) {
  const [state, setState] = useState<{ data?: Collection<T>; resolvedKey?: string; resolvedAttempt?: number; error: boolean }>({ error: false });
  const [attempt, setAttempt] = useState(0);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  useEffect(() => {
    let active = true;
    void latestLoad.current().then((data) => {
      if (active) setState({ data, resolvedKey: key, resolvedAttempt: attempt, error: false });
    }).catch(() => {
      if (active) setState((previous) => ({ ...previous, resolvedKey: key, resolvedAttempt: attempt, error: true }));
    });
    return () => { active = false; };
  }, [key, attempt]);

  function remove(id: string) {
    setState((previous) => previous.data ? {
      ...previous, data: { ...previous.data, ids: previous.data.ids.filter((itemId) => itemId !== id) },
    } : previous);
  }

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const pending = state.resolvedKey !== key || state.resolvedAttempt !== attempt;
  return { data: state.data, pending, error: !pending && state.error, remove, retry };
}

export function interactionItemsById<T extends { id: string }>(collection?: Collection<T>) {
  return new Map(collection?.items.map((item) => [item.id, item]));
}


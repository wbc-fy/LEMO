"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { getCommentsPage, subscribeComments, type CommentTarget } from "@/lib/api/posts/comments";
import type { PostComment } from "@/lib/types";

type Thread = {
  comments: PostComment[];
  removedRows: Set<string>;
  removedIds: Set<string>;
};
type Change =
  | { type: "page"; items: PostComment[] }
  | { type: "append"; item: PostComment }
  | { type: "delete"; rowId?: string; id?: string };

function initialThread(comments: PostComment[]): Thread {
  return { comments, removedRows: new Set(), removedIds: new Set() };
}

// 先后顺序不固定。删除广播用行号，作者删除和回复关系用业务编号，两者都要挡住慢页。
function updateThread(state: Thread, change: Change): Thread {
  if (change.type === "delete") {
    const { rowId } = change;
    const id = change.id ?? state.comments.find(c => rowId && c.rowId === rowId)?.id;
    const removedRows = new Set(state.removedRows);
    const removedIds = new Set(state.removedIds);
    if (rowId) removedRows.add(rowId);
    if (id) removedIds.add(id);
    const comments = state.comments.filter(c => {
      if (!id || (c.id !== id && c.parentId !== id)) return true;
      if (c.rowId) removedRows.add(c.rowId);
      removedIds.add(c.id);
      return false;
    });
    return { comments, removedRows, removedIds };
  }

  const incoming = change.type === "page" ? change.items : [change.item];
  // 删除事件可能先于首屏返回，拿到行号和业务编号的对应关系后再排除其回复。
  let removedIds = state.removedIds;
  for (const c of incoming) {
    if (c.rowId && state.removedRows.has(c.rowId) && !removedIds.has(c.id)) {
      if (removedIds === state.removedIds) removedIds = new Set(removedIds);
      removedIds.add(c.id);
    }
  }
  const merged = new Map(state.comments.map(c => [c.id, c]));
  for (const c of incoming) {
    if (change.type === "append" && merged.has(c.id)) continue;
    merged.set(c.id, c);
  }
  const comments = [...merged.values()].filter(c => !removedIds.has(c.id) && !(c.parentId && removedIds.has(c.parentId)));
  return { ...state, comments, removedIds };
}

/** 讨论区按帖子或型号编号挂载。分页、实时事件和本人提交共用一份列表。 */
export function useCommentPages(postId: string, target: CommentTarget, initialComments: PostComment[]) {
  const [{ comments }, dispatch] = useReducer(updateThread, initialComments, initialThread);
  const loadedRows = useRef<string[]>([]);
  useEffect(() => {
    loadedRows.current = comments.flatMap(c => c.rowId ? [c.rowId] : []);
  }, [comments]);
  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const count = loadedPage < pages ? Math.max(total, comments.length) : comments.length;
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);

  // 合并首屏、分页和实时消息，慢请求不能覆盖刚提交的回复或复活已删除的评论。
  useEffect(() => {
    let active = true;
    setLoadState("loading");
    getCommentsPage(postId, target, page, 200).then(result => {
      if (!active) return;
      dispatch({ type: "page", items: result.items });
      setLoadedPage(page);
      setPages(result.totalPages);
      setTotal(result.totalItems);
      setLoadState("ready");
    }).catch(() => { if (active) setLoadState("error"); });
    return () => { active = false; };
  }, [postId, target, page, retry]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void subscribeComments(
      postId,
      item => { if (active) dispatch({ type: "append", item }); },
      rowId => { if (active) dispatch({ type: "delete", rowId }); },
      target,
      () => loadedRows.current,
    ).then(stop => {
      if (active) unsubscribe = stop;
      else stop();
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [postId, target]);

  const loadNext = useCallback(() => {
    if (loadState === "ready" && page < pages) setPage(page + 1);
  }, [loadState, page, pages]);

  return {
    comments, count, page, loadedPage, pages, loadState, loadNext,
    retryPage: () => setRetry(n => n + 1),
    appendComment: (item: PostComment) => dispatch({ type: "append", item }),
    removeComment: (id: string) => dispatch({ type: "delete", id }),
  };
}

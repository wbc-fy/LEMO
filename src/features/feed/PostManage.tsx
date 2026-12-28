"use client";

/**
 * 帖子管理入口（批次3：本人帖子的编辑/删除）。
 * 门控：远程模式 && 已登录 && post.authorId === 会话用户 && 非广告帖，
 * 其余情况渲染 null（他人帖子/离线 mock 内容只见互动条，不见管理入口）。
 * 为什么离线 mock 内容不开放改删：见 @/lib/api/posts.ts 批次3 注释
 * （RSC 读不到 localStorage，墓碑过滤在服务端渲染面失效）。
 * 编辑跳转 /publish?edit=<id>（发布页复用为编辑页）；删除经确认后调 api，
 * 成功回首页，失败 toast 服务端原因（非本人 404 / 弱网）。
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { deletePost } from "@/lib/api";
import { isArchivedForumPost } from "@/lib/edition";
import type { Post } from "@/lib/types";

export default function PostManage({ post }: { post: Post }) {
  const { user, isRemote } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  // hooks 已全部调用完毕再做条件渲染（提前 return 不违反 hooks 规则）
  if (!isRemote || !user || post.authorId !== user.id || post.isAd) return null;

  /* 删除前二次确认（不可逆，规范 §04.2 破坏性操作双保险） */
  const onDelete = async () => {
    if (busy) return;
    if (!await confirmAction("删除笔记", `删除「${post.title}」？此操作不可撤销。`)) return;
    setBusy(true);
    try {
      await deletePost(post.id);
      toast.show("帖子已删除", "success");
      router.push("/");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "删除失败，请重试", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lm-row" style={{ gap: 10 }}>
      {!isArchivedForumPost(post) && <Button
        variant="secondary"
        size="sm"
        style={{ flex: 1 }}
        onClick={() => router.push(`/publish?edit=${post.id}`)}
      >
        编辑
      </Button>}
      <Button variant="danger" size="sm" style={{ flex: 1 }} loading={busy} onClick={() => void onDelete()}>
        删除
      </Button>
    </div>
  );
}

"use client";

/**
 * 黑名单管理（路由 /me/blocks，批次12）—— me/reports 同款整页 client 模式：
 * useAuth 身份门控 + ready 后 getMyBlocks 拉取（我发起的拉黑行 + 被拉黑者资料
 * in-filter 批查富化；list 规则仅本人可见，被拉黑方 200-空=反枚举）。
 * 每行：头像 + 名字 + 拉黑时间 + 「解除拉黑」（window.confirm 双保险 + 乐观移除
 * 失败回滚补回）。零 mock：离线/未登录/查询失败一律空列表诚实空态。
 * flag=false 直访空态不崩（Q4 验收；me 菜单入口同步随开关消失）。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import Cover from "@/components/ui/Cover";
import Button from "@/components/ui/Button";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { IconBan } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getMyBlocks, unblockUser } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import type { BlockEntry } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function MyBlocksPage() {
  const { user, loggedOut, ready } = useAuth();
  const toast = useToast();
  const myId = user?.id ?? null;
  const [blocks, setBlocks] = useState<BlockEntry[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  /* 身份就绪后拉取；登录/登出 → myId 变化自动重取（me/reports 同款约定） */
  useEffect(() => {
    if (!myId) {
      setBlocks(null);
      return;
    }
    let alive = true;
    getMyBlocks().then((list) => {
      if (alive) setBlocks(list); // getMyBlocks 内部兜底 []，不抛
    });
    return () => {
      alive = false;
    };
  }, [myId]);

  const onUnblock = async (b: BlockEntry) => {
    if (
      !window.confirm(
        `将「${b.user?.name ?? "该用户"}」移出黑名单？解除后双方可以重新互发私信。`
      )
    ) {
      return;
    }
    setBusyId(b.id);
    try {
      await unblockUser(b.blockedId);
      setBlocks((prev) => prev?.filter((x) => x.id !== b.id) ?? prev);
      toast.show("已解除拉黑", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <TopBar title="黑名单" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
        {!featureFlags.privateMessages ? (
          <EmptyState icon={<IconBan size={40} strokeWidth={1.5} />} text="黑名单功能暂未开放" />
        ) : (
          <>
            <p className="lm-meta">
              黑名单中的用户无法与你互发私信（历史消息不受影响）。随时可解除，解除后立即恢复。
            </p>

            {loggedOut ? (
              <LoginPrompt title="登录后查看「黑名单」" />
            ) : !ready || !blocks ? (
              <SkeletonRows count={3} />
            ) : blocks.length === 0 ? (
              <EmptyState
                icon={<IconBan size={40} strokeWidth={1.5} />}
                text="还没有拉黑任何用户"
              />
            ) : (
              <section className="lm-panel">
                {blocks.map((b, i) => {
                  const name = b.user?.name ?? `用户 ${b.blockedId.slice(0, 6)}`;
                  return (
                    <div key={b.id}>
                      {i > 0 ? <div className="lm-panel__divider" /> : null}
                      <div className="lm-list-item" style={{ gap: 12 }}>
                        <span
                          style={{ width: 40, height: 40, borderRadius: "50%", overflow: "hidden", flex: "none" }}
                          aria-hidden
                        >
                          <Cover cover={b.user?.avatar} height={40} emojiSize={18} />
                        </span>
                        <span className="lm-list-item__main" style={{ minWidth: 0 }}>
                          {b.user?.handle ? (
                            <Link href={`/u/${b.user.handle}`} className="lm-ellipsis-1" style={{ fontSize: 14.5, fontWeight: 600 }}>
                              {name}
                            </Link>
                          ) : (
                            <b className="lm-ellipsis-1" style={{ fontSize: 14.5 }}>{name}</b>
                          )}
                          <span className="lm-meta" style={{ display: "block", fontSize: 12 }}>
                            {b.created ? `${timeAgo(b.created)}拉黑` : "已拉黑"}
                          </span>
                        </span>
                        <Button
                          size="sm"
                          variant="soft"
                          loading={busyId === b.id}
                          disabled={busyId !== null && busyId !== b.id}
                          onClick={() => void onUnblock(b)}
                          style={{ flex: "none" }}
                        >
                          解除拉黑
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}

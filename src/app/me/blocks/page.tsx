"use client";

/**
 * 黑名单管理（路由 /me/blocks，批次12）—— me/reports 同款整页 client 模式：
 * useAuth 身份门控 + ready 后 getMyBlocks 拉取（我发起的拉黑行 + 被拉黑者资料
 * in-filter 批查富化；list 规则仅本人可见，被拉黑方 200-空=反枚举）。
 * 每行：头像 + 名字 + 拉黑时间 + 「解除拉黑」（window.confirm 双保险 + 乐观移除
 * 失败回滚补回）。零 mock：离线/未登录/查询失败一律空列表诚实空态。
 * flag=false 直访空态不崩（Q4 验收；me 菜单入口同步随开关消失）。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { IconBan } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getMyBlocks, unblockUser } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import type { BlockEntry } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

export default function MyBlocksPage() {
  const { user, loggedOut, ready, isLoggedIn, isRemote, refresh } = useAuth();
  const viewer = isLoggedIn && isRemote ? user?.id : undefined;
  return (
    <>
      <TopBar title="黑名单" showBack backHref="/me" />
      <section className="lm-page lm-task lm-col lm-v31-blocks">
        {!featureFlags.privateMessages ? (
          <EmptyState icon={<IconBan size={40} strokeWidth={1.5} />} text="黑名单功能暂未开放" />
        ) : !ready ? (
          <SkeletonRows count={3} />
        ) : loggedOut ? (
          <LoginPrompt title="登录后查看黑名单" />
        ) : !viewer ? (
          <ErrorBox title="暂时无法连接黑名单服务" onRetry={() => void refresh()} />
        ) : <BlocksList key={viewer} />}
      </section>
    </>
  );
}

function BlocksList() {
  const toast = useToast();
  const [blocks, setBlocks] = useState<BlockEntry[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    void getMyBlocks({ strict: true }).then(
      (list) => { if (alive) setBlocks(list); },
      () => { if (alive) setError(true); },
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const onUnblock = async (b: BlockEntry) => {
    if (
      busy.current || !window.confirm(
        `将「${b.user?.name ?? "该用户"}」移出黑名单？解除后双方可以重新互发私信。`
      )
    ) {
      return;
    }
    busy.current = true;
    setBusyId(b.id);
    try {
      await unblockUser(b.blockedId);
      setBlocks((prev) => prev?.filter((x) => x.id !== b.id) ?? prev);
      toast.show("已解除拉黑", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      busy.current = false;
      setBusyId(null);
    }
  };

  return (
    <>
            <p className="lm-meta lm-v31-task-hint">
              黑名单中的用户无法与你互发私信。解除后可重新发起私信。
            </p>

            {error ? (
              <ErrorBox title="黑名单加载失败" onRetry={() => {
                setError(false);
                setAttempt((n) => n + 1);
              }} />
            ) : !blocks ? (
              <SkeletonRows count={3} />
            ) : blocks.length === 0 ? (
              <EmptyState
                icon={<IconBan size={40} strokeWidth={1.5} />}
                text="还没有拉黑任何用户"
              />
            ) : (
              <ul className="lm-v31-blocks__list">
                {blocks.map((b) => {
                  const name = b.user?.name ?? `用户 ${b.blockedId.slice(0, 6)}`;
                  return (
                    <li key={b.id} className="lm-list-item lm-v31-blocks__row">
                        {/* 头像与下面的名字同一个入口（AvatarLink：有 handle 才成链，
                            查无此人退回不可点占位并自带 aria-hidden） */}
                        <AvatarLink handle={b.user?.handle} name={name} cover={b.user?.avatar} size={40} artSize={18} />
                        <span className="lm-list-item__main">
                          {b.user?.handle ? (
                            <Link href={`/u/${b.user.handle}`} className="lm-ellipsis-1 lm-v31-blocks__name">
                              {name}
                            </Link>
                          ) : (
                            <b className="lm-ellipsis-1 lm-v31-blocks__name">{name}</b>
                          )}
                          <span className="lm-meta lm-v31-blocks__time">
                            {b.created ? `${timeAgo(b.created)}拉黑` : "已拉黑"}
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          className="lm-v31-blocks__remove"
                          loading={busyId === b.id}
                          disabled={busyId !== null && busyId !== b.id}
                          onClick={() => void onUnblock(b)}
                        >
                          解除
                        </Button>
                    </li>
                  );
                })}
              </ul>
            )}
    </>
  );
}

"use client";

/**
 * 我的投稿（路由 /me/parts，M1-e 第二段）—— 设计师看自己改件行、并把 draft 发出去的地方。
 *
 * 为什么这一页必须存在：上传表单提交落的是 draft（服务端 list 规则只有本人看得见），
 * 没有这页，设计师就"传得上、发不出"——PLAN §6 的「上传→发布转化率」也就没有分子。
 *
 * 三件事：
 * 1. **状态说人话**：draft=还没发布、published=已上架、hidden=平台已下架（后者是运营处置，
 *    不是我自己改的，措辞不能含糊成"失败了"）。
 * 2. **发布/撤回就地做**，走 setModPartStatus；服务端 updateRule 二次把关（非本人 404）。
 *    删除是**不可逆**的，一律 window.confirm 二次确认（全仓 7 处既有惯例，/me/drafts 同款文案）。
 * 3. **续编复用原行 ID**（B1，2026-11-23）：draft/published/hidden 都可进
 *    /publish/mod-part?draftId= 按字段续编 + 效果图 keep/remove/add；加工状态分行
 *    显示服务端摘要（阶段/失败类别/下一步），不再提示「撤回重传整份」。
 *
 * 未登录：列表为空 + 明确提示去登录（不演"你还没有投稿"，那是把鉴权失败说成空数据）。
 * featureFlags.modPartsUpload=false：列表与发布/撤回照旧（开关只管"能不能传新文件"），
 * 只有两个"去上传"入口消失——否则开关的承诺（config.ts："上传表单不再出现"）只兑了一半。
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { deleteModPart, fetchJobSummaries, listMyModParts, setModPartStatus, type ModJobSummary } from "@/lib/api/modparts";
import { persistedUserId } from "@/lib/pocketbase";
import { featureFlags, modPartLicenseMeta } from "@/lib/config";
import type { ModPart } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

const STATUS_LABEL: Record<string, string> = {
  draft: "还没发布",
  published: "已上架",
  hidden: "平台已下架",
};

/** 开关只管"能不能传新文件"，不管"能不能看旧的"（config.ts 的分层口径）：
 *  关掉时列表照旧可读、发布/撤回照旧可用，只有两个"去上传"的入口消失。 */
const uploadOpen = featureFlags.modPartsUpload;

export default function MyPartsPage() {
  const router = useRouter();
  const { show: toast } = useToast();
  const [rows, setRows] = useState<ModPart[] | null>(null);
  const [jobs, setJobs] = useState<Record<string, ModJobSummary>>({});
  /** null = 还没判过（SSR 与首帧都是它）；true/false 只在客户端 effect 里落定。
   *  ⚠ 不能在渲染期同步读 pb().authStore：AsyncAuthStore 是水合后异步灌入的，
   *  而本页是静态预渲染（○ /me/parts），SSR 会把"未登录"直接烘进 HTML ——
   *  实测症状＝已登录仍显示「请先登录」。用 persistedUserId()（直读 localStorage，
   *  首挂载就有值，pocketbase.ts:237 注释正是这条差别）。 */
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  /** 值形如 "act:<id>" / "del:<id>"——同一行上「发布」与「删除」是两个动作，
   *  只用 id 当忙碌键会让点删除时发布按钮也一起转圈。 */
  const [busyKey, setBusyKey] = useState("");

  useEffect(() => {
    setLoggedIn(Boolean(persistedUserId()));
  }, []);

  /* 只有这一处拉列表。⚠ 别在挂载 effect 里再拉一次：setLoggedIn(true) 必然触发
     本 effect，两处都拉 = 每次进页两遍请求，且两次响应无顺序保证（后到的覆盖先到的）。 */
  useEffect(() => {
    if (loggedIn) {
      listMyModParts().then(setRows);
      fetchJobSummaries().then((list) => {
        const map: Record<string, ModJobSummary> = {};
        for (const s of list) map[s.partId] = s;
        setJobs(map);
      });
    }
  }, [loggedIn]);

  const act = async (id: string, next: "draft" | "published", label: string) => {
    setBusyKey("act:" + id);
    const r = await setModPartStatus(id, next);
    setBusyKey("");
    if (!r.ok) return toast(r.error || `${label}没生效`);
    setRows((prev) => (prev ?? []).map((p) => (p.id === id ? { ...p, status: next } : p)));
    toast(next === "published" ? "已上架，现在所有人都能看到了" : "已撤回为草稿");
  };

  const remove = async (id: string, title: string) => {
    // 不可逆操作一律二次确认，文案与 /me/drafts 删除稿件同款（全仓 7 处既有惯例）
    if (!window.confirm(`确定删除「${title}」吗？删除后不可恢复。`)) return;
    setBusyKey("del:" + id);
    const r = await deleteModPart(id);
    setBusyKey("");
    if (!r.ok) return toast(r.error || "没删掉");
    setRows((prev) => (prev ?? []).filter((p) => p.id !== id));
    toast("已删除");
  };

  return (
    <div className="lm-page lm-col">
      <TopBar title="我的投稿" showBack backHref="/me">
        {uploadOpen ? (
          <Button size="sm" onClick={() => router.push("/publish/mod-part")}>
            上传新改件
          </Button>
        ) : null}
      </TopBar>

      {loggedIn === null || (loggedIn && rows === null) ? (
        <p className="lm-meta">正在读取…</p>
      ) : !loggedIn ? (
        <EmptyState
          text="登录后才能看到自己的投稿。"
          action={<Button size="sm" variant="primary" onClick={() => router.push("/login")}>去登录</Button>}
        />
      ) : !rows?.length ? (
        <EmptyState
          text={
            uploadOpen
              ? "还没有投稿。上传一个 .glb 就会出现在这里；提交后先存为草稿，你确认过再上架。"
              : "还没有投稿，且上传通道当前没有开放。"
          }
          action={uploadOpen ? <Button size="sm" onClick={() => router.push("/publish/mod-part")}>上传改件</Button> : undefined}
        />
      ) : (
        <div className="lm-col">
          {(rows ?? []).map((p) => {
            const status = p.status ?? "draft";
            const job = jobs[p.id];
            return (
              <div key={p.id} className="lm-card lm-card--pad">
                <p className="lm-card__title">{p.title}</p>
                <p className="lm-card__sub">
                  {STATUS_LABEL[status] ?? status} · {modPartLicenseMeta[p.license]?.label ?? p.license} ·
                  {p.glbKey ? " 已有模型文件" : " 图文作品"} · {p.effectPhotos?.length ?? 0} 张效果图 ·{" "}
                  {timeAgo(p.created ?? "")}
                </p>
                {job && (
                  <p className="lm-card__sub">
                    加工：{job.stageLabel || job.status} · {job.nextStep}
                    {job.status === "failed" && job.attempts > 0 ? `（已试 ${job.attempts} 次）` : ""}
                  </p>
                )}
                {status === "hidden" && (
                  <p className="lm-card__sub">下架后需运营复核才能重新上架。</p>
                )}
                <div className="lm-row">
                  {status === "hidden" && (
                    <Button size="sm" variant="soft" onClick={() => router.push(`/publish/mod-part?draftId=${p.id}`)}>
                      继续编辑
                    </Button>
                  )}
                  {status === "draft" ? (
                    <Button size="sm" variant="primary" onClick={() => router.push(`/publish/mod-part?draftId=${p.id}`)}>
                      继续编辑
                    </Button>
                  ) : status === "published" ? (
                    <Button size="sm" variant="primary" onClick={() => router.push(`/mod-parts/${p.id}`)}>
                      查看作品
                    </Button>
                  ) : null}
                  {status === "published" && (
                    <Button size="sm" variant="soft" onClick={() => router.push(`/publish/mod-part?draftId=${p.id}`)}>
                      {p.glbKey ? "编辑" : "编辑 / 补传 3D"}
                    </Button>
                  )}
                  {status === "draft" && (
                    <Button size="sm" variant="soft" loading={busyKey === "act:" + p.id} onClick={() => act(p.id, "published", "上架")}>
                      发布上架
                    </Button>
                  )}
                  {status === "published" && (
                    <Button size="sm" variant="soft" loading={busyKey === "act:" + p.id} onClick={() => act(p.id, "draft", "撤回")}>
                      撤回为草稿
                    </Button>
                  )}
                  {status === "draft" && (
                    <Button size="sm" variant="soft" onClick={() => router.push(`/mod-parts/${p.id}`)}>
                      看条目页
                    </Button>
                  )}
                  {p.glbKey ? (
                    <Button size="sm" variant="soft" onClick={() => router.push(`/me/parts/${p.id}/place`)}>
                      摆位
                    </Button>
                  ) : null}
                  <Button size="sm" variant="secondary" loading={busyKey === "del:" + p.id} onClick={() => remove(p.id, p.title)}>
                    删除
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

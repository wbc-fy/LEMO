/* ---------- B2 加工状态摘要与运营重试（ROADMAP 批 1）----------
 * error 原文与对象键留服务端：映射器只产出可读阶段/失败类别/允许的下一步。
 * PB 摘要路由将原始错误转换为类别，前端只处理类别与提示文案。 */
export interface ModJobSummary {
  jobId: string;
  partId: string;
  status: string;
  stageLabel: string;
  failKind: "" | "missing_object" | "oversize" | "bad_file" | "transient" | "internal";
  nextStep: string;
  attempts: number;
  updated?: string;
}

const STAGE_LABEL: Record<string, string> = {
  download: "取文件中",
  optimize: "加工中",
  upload: "回传产物中",
  verify: "校验中",
  skipped: "STL 直播原件",
  swept: "对象已清理",
};

export function mapJobSummary(r: Record<string, unknown>): ModJobSummary {
  const status = String(r.status ?? "");
  const stage = String(r.stage ?? "");
  const category = r.failKind;
  const failKind: ModJobSummary["failKind"] = status !== "failed"
    ? ""
    : category === "missing_object" || category === "oversize" || category === "bad_file" || category === "transient"
      ? category
      : "internal";
  let nextStep: string;
  if (status === "pending" || status === "running") nextStep = "加工排队/进行中，请稍候";
  else if (status === "succeeded") nextStep = stage === "skipped" ? "STL 不加工，直播原始件" : "加工完成，可预览与发布";
  else if (status === "swept") nextStep = "对象已清理，需重新上传模型";
  else if (failKind === "missing_object") nextStep = "对象缺失或已清理，请重新上传模型";
  else if (failKind === "oversize") nextStep = "超过体积上限，请压缩后重新上传";
  else if (failKind === "bad_file") nextStep = "文件无法加工，请换文件重新上传";
  else nextStep = "联系运营重试（管理员队列面板）";
  return {
    jobId: String(r.id ?? ""),
    partId: String(r.partId ?? ""),
    status,
    // succeeded 收敛到终态文案：stage 停在 verify 会让完成行仍显示「校验中」（批 1 残留润色）
    stageLabel:
      status === "succeeded"
        ? stage === "skipped"
          ? "STL 直播原件"
          : "加工完成"
        : Object.hasOwn(STAGE_LABEL, stage) ? STAGE_LABEL[stage] : stage,
    failKind,
    nextStep,
    attempts: Number(r.attempts ?? 0),
    updated: typeof r.updated === "string" ? r.updated : undefined,
  };
}

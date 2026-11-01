/**
 * 各类徽章/标识（规范 §04 全局交互约束：勿用纯颜色表达状态，均带文字）
 * - AdBadge        广告/赞助标识（广场商业内容强制展示，§08.2）
 * - VerifyBadge    官方认证（身份核验而非质量担保，§05.3）
 * - StatusBadge    藏品状态（收藏展示/预定中/堆积中/已完成）
 * - IntegrityBadge 数据精度（已验证/测试版 —— 未核实不标精确，§06.4）
 * - VirtualBadge   虚拟收藏标识（与实体严格区分，§07.1）
 * - ModeBadge      预拼装完成方式（快速体验/自由完成）
 */
import { IconBolt, IconCheck, IconSpark, IconWrench } from "@/components/ui/Icons";
import { cabinetStatusMeta, modPartLicenseMeta, orgKindMeta } from "@/lib/config";
import type { CabinetStatus, DataIntegrity, ModPartLicense, OrgKind } from "@/lib/types";
import { cn } from "@/lib/utils";

/** 广告/赞助标识：醒目警示样式 */
export function AdBadge({ label = "广告", className }: { label?: string; className?: string }) {
  return <span className={cn("lm-badge lm-badge--ad", className)}>◆ {label}</span>;
}

/** 官方认证徽章；kind 传入时同时展示身份类型（厂商/店铺/工作室/活动） */
export function VerifyBadge({ kind, className }: { kind?: OrgKind; className?: string }) {
  const meta = kind ? orgKindMeta[kind] : undefined;
  return (
    <span className={cn("lm-badge lm-badge--verify", className)}>
      <IconCheck size={11} strokeWidth={2.6} />
      {meta ? meta.label : "官方认证"}
    </span>
  );
}

/** 未认证标识（官方分区审核中状态，§09.2 状态矩阵） */
export function UnverifiedBadge({ className }: { className?: string }) {
  return <span className={cn("lm-badge lm-badge--neutral", className)}>认证审核中</span>;
}

/** 藏品状态徽章 */
export function StatusBadge({ status, className }: { status: CabinetStatus; className?: string }) {
  const meta = cabinetStatusMeta[status] ?? { label: status, tone: "neutral" as const };
  const toneClass =
    meta.tone === "success"
      ? "lm-badge--success"
      : meta.tone === "warning"
        ? "lm-badge--warning"
        : "lm-badge--neutral";
  return <span className={cn("lm-badge", toneClass, className)}>{meta.label}</span>;
}

/** 改件授权档徽章（M0；三档文案与 tone 单一来源 config.modPartLicenseMeta） */
export function LicenseBadge({ license, className }: { license: ModPartLicense; className?: string }) {
  const meta = modPartLicenseMeta[license];
  return (
    <span className={cn("lm-badge", meta.tone === "success" ? "lm-badge--success" : "lm-badge--neutral", className)}>
      {meta.label}
    </span>
  );
}

/** 数据精度徽章：verified 已验证 / beta 测试版 */
export function IntegrityBadge({
  integrity,
  className,
}: {
  integrity: DataIntegrity;
  className?: string;
}) {
  return integrity === "verified" ? (
    <span className={cn("lm-badge lm-badge--success", className)}>
      <IconCheck size={11} strokeWidth={2.6} />
      已验证数据
    </span>
  ) : (
    <span className={cn("lm-badge lm-badge--warning", className)}>β 测试版数据</span>
  );
}

/** 虚拟收藏徽章 */
export function VirtualBadge({ className }: { className?: string }) {
  return (
    <span className={cn("lm-badge lm-badge--virtual", className)}>
      <IconSpark size={11} strokeWidth={2} />
      虚拟
    </span>
  );
}

/** 预拼装完成方式徽章 */
export function ModeBadge({ mode, className }: { mode: "quick" | "free"; className?: string }) {
  return (
    <span className={cn("lm-badge lm-badge--neutral", className)}>
      {mode === "quick" ? (
        <>
          <IconBolt size={11} strokeWidth={2} />
          快速体验
        </>
      ) : (
        <>
          <IconWrench size={11} strokeWidth={2} />
          自由完成
        </>
      )}
    </span>
  );
}

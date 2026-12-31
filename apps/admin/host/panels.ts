// 仅列出管理端实际消费的宿主能力，保持原实现和权限检查。
export { default as LoginPrompt } from "@/features/auth/LoginPrompt";
export { useAuth } from "@/features/auth/useAuth";
export { default as MultiPhotoPicker } from "@/features/cabinet/MultiPhotoPicker";
export { usePhotoEditState } from "@/features/cabinet/usePhotoEditState";
export { default as CaseBadge } from "@/features/copyright/CaseBadge";
export { default as TagDesk } from "@/features/kitTags/TagDesk";
export { KitFields, LibraryOperations } from "@/features/kits/KitAdmin";
export { default as SyncPanel } from "@/features/kits/SyncPanel";
export { Insignia, honors, titles, type Honor } from "@/features/modparts/DesignerBadges";
export { default as honorsStyles } from "@/features/modparts/Honors.module.css";
export { default as PrivacyRequests } from "@/features/reports/PrivacyRequests";
export { SafetyReview } from "@/features/reports/SafetyTickets";
export { GuardianReview } from "@/features/youth/Youth";

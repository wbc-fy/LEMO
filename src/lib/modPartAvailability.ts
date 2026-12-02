/**
 * 改件「能不能在线预览」的唯一判据（2026-12-03，改件详情页 1:1 复刻指南 05 时抽出）。
 *
 * 有 glbKey 只是「上传过」；加工票据路径（键里带 `/ticket-`）的成品要等
 * worker 回写完 processedKey 或 pieces>0 才算真能预览——否则详情页会挂一个
 * 打不开的 3D 入口。列表筛选与详情页共用这一份口径，避免两处各判一次。
 */
export const previewableModPartFilter =
  '(glbKey!="" && (glbKey!~"/ticket-" || pieceCount>0 || processedKey!=""))';

export function canPreviewModPart(part: {
  glbKey?: string;
  processedKey?: string;
  pieceCount?: number;
}): boolean {
  return Boolean(
    part.glbKey &&
      (!part.glbKey.includes("/ticket-") || part.processedKey || (part.pieceCount ?? 0) > 0)
  );
}

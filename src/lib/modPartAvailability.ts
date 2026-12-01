export const previewableModPartFilter =
  '(glbKey!="" && (glbKey!~"/ticket-" || pieceCount>0 || processedKey!=""))';

export function canPreviewModPart(part: {
  glbKey?: string;
  processedKey?: string;
  pieceCount?: number;
}): boolean {
  return Boolean(part.glbKey && (
    !part.glbKey.includes("/ticket-") || part.processedKey || (part.pieceCount ?? 0) > 0
  ));
}

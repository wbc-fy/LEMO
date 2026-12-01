const BASE = "https://lemo.invalid";

/** 接受站内路径，防止 URL 斜线归一化、连续编码或控制字符绕过。 */
export function safeAuthReturn(value: string | null): string | null {
  if (!value?.startsWith("/") || value.startsWith("//")) return null;
  try {
    const destination = new URL(value, BASE);
    const decoded = decodeURIComponent(destination.pathname);
    if (
      destination.origin !== BASE ||
      /[\\\p{Cc}]/u.test(value) ||
      /[\\\p{Cc}]/u.test(decoded) ||
      decoded.startsWith("//") ||
      /%[\da-f]{2}/i.test(decoded) ||
      /^\/(login|verify)(?:\/|$)/i.test(decoded)
    ) return null;
    return destination.pathname + destination.search + destination.hash;
  } catch {
    return null;
  }
}

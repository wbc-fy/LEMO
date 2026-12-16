export function installedApp(ua: string) {
  const match = /\bLemoAndroid\/([1-9]\d*)\/([\w.+-]+)/.exec(ua);
  return match ? { code: Number(match[1]), name: match[2] } : null;
}

export function parseRelease(data: unknown) {
  if (!data || typeof data !== "object") throw new Error("缺少版本信息");
  const { latestVersionCode: code, latestVersionName: name, updateUrl, feedbackUrl } = data as Record<string, unknown>;
  if (typeof code !== "number" || !Number.isSafeInteger(code) || code < 1 ||
      typeof name !== "string" || !/^[\w.+-]{1,64}$/.test(name)) throw new Error("版本信息无效");
  const { minSupportedVersionCode: minimum = 1, highlights } = data as Record<string, unknown>;
  if (typeof minimum !== "number" || !Number.isSafeInteger(minimum) || minimum < 1 || minimum > code)
    throw new Error("最低支持版本无效");
  const changes = Array.isArray(highlights)
    ? highlights.filter((line): line is string => typeof line === "string" && !!line.trim() && line.length <= 100).slice(0, 5)
    : [];
  let url = "";
  if (typeof updateUrl === "string" && updateUrl !== feedbackUrl && updateUrl.startsWith("https://lemo67.com/")) {
    const target = new URL(updateUrl);
    if (target.origin === "https://lemo67.com" && target.pathname !== "/help") url = target.href;
  }
  return { code, name, url, minimum, changes };
}

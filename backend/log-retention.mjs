// 200 天覆盖最长六个自然月及轮转边界。生产旧配置（含 180）自动提升。
export function retentionDays(raw, strict) {
  const value = String(raw ?? "").trim();
  if (!value && !strict) return 0;
  if (value && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) {
    throw new Error("LOGS_MAX_DAYS 必须为非负整数");
  }
  return strict ? Math.max(200, Number(value)) : Number(value);
}

export function logSettings(current, days) {
  if (!Number.isSafeInteger(current?.maxDays) || !Number.isInteger(current.minLevel)) {
    throw new Error("无法读取现有日志设置，拒绝覆盖");
  }
  return {
    ...current,
    maxDays: Math.max(current.maxDays, days),
    minLevel: Math.min(current.minLevel, 0),
    logIP: true,
    logAuthId: true,
  };
}

export function verifyLogs(saved, days) {
  if (!Number.isSafeInteger(saved?.maxDays) || saved.maxDays < days ||
      !Number.isInteger(saved.minLevel) || saved.minLevel > 0 ||
      saved.logIP !== true || saved.logAuthId !== true) {
    throw new Error("日志留存或请求审计设置回读不符合要求");
  }
}

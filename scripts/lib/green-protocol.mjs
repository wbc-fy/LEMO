// 国内任务和国际独立进程共用的判定与单稿流程，不加载供应商 SDK 或访问网络。
export function verdict(response) {
  const body = response?.body,
    d = body?.data;
  if (response?.statusCode !== 200 || body?.code !== 200 || typeof body.requestId !== "string" || !body.requestId.trim() || !d?.riskLevel)
    throw Error("invalid response");
  if (d.riskLevel !== "none" || d.manualTaskId) return "manual";
  if (
    !Array.isArray(d.result) ||
    !d.result.length ||
    d.result.some((x) => !x || x.label !== "nonLabel" || (x.riskLevel !== undefined && x.riskLevel !== "none"))
  )
    return "manual";
  return "none";
}
export function failureKind(error) {
  if (["size", "unsupported", "alpha", "expired", "upload", "endpoint", "config"].includes(error?.message))
    return error.message;
  if (error?.name === "TimeoutError" || ["ETIMEDOUT", "ReadTimeout"].includes(error?.code)) return "timeout";
  if (error?.cause?.code === "ECONNREFUSED") return "offline";
  if (error?.statusCode === 429) return "limited";
  return "unknown";
}
export async function once(call, ai, report = () => {}) {
  const job = await call({ action: "claim" });
  if (!job) return "idle";
  const { ticket, nonce, images, text, expires } = job;
  const check = () => {
    if (!Number.isFinite(expires) || Date.now() + 10000 >= expires) throw Error("expired");
  };
  const results = [];
  let error = false;
  let stage = "text";
  try {
    check();
    if (text) results.push(await ai.text(text));
    for (let index = 0; index < images && results.every((x) => x === "none"); index++) {
      check();
      stage = "download";
      const bytes = await call({ action: "image", ticket, nonce, index });
      check();
      stage = "image";
      results.push(await ai.image(bytes, check));
    }
  } catch (cause) {
    error = true;
    report(stage, failureKind(cause));
  }
  return (await call({ action: "finish", ticket, nonce, results, error })).state;
}

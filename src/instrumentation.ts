// 生产服务开始接收请求前构建一次公开模型索引。后端不可用时不阻断其余页面。
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" ||
      !process.env.LEMO_PB_SERVER_URL || process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock") return;
  try {
    const { kitIndex } = await import("./lib/kitIndex.server");
    // 空闲后也保持索引可用。读取器会合并并发刷新，进程退出无需等待定时器。
    setInterval(() => { void kitIndex().catch(() => {}); }, 65_000).unref();
    await kitIndex();
  } catch {
    console.warn("模型索引预热失败，查询时将重试");
  }
}

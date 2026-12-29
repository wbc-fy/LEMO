import "server-only";

export type DeliveryJob = { id: string; endpoint: string };
export type DeliveryStatus = "sent" | "retry" | "gone";
type Send = (endpoint: string) => Promise<DeliveryStatus>;

type Channels = {
  nativeEndpoint: (endpoint: string) => boolean;
  android: Send;
  web: Send | null;
};

// 设备凭证留在适配器。原生端点不回退到 Web，缺少 Web 配置时留待下次投递。
// 保持输入顺序汇总，重复设备编号沿用最后一项的结果。
export async function deliverJobs(jobs: readonly DeliveryJob[], channels: Channels) {
  const results = await Promise.all(jobs.map(async ({ id, endpoint }) => {
    const send = channels.nativeEndpoint(endpoint) ? channels.android : channels.web;
    return [id, send ? await send(endpoint) : "retry"] as const;
  }));
  return Object.fromEntries(results);
}

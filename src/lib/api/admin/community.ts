import { pb } from "../../pocketbase";

type CommunityData = {
  day: string;
  groups?: {category:string;accounts:number;posts:number;contributors:number;paused:number}[];
  daily: { day: string; posts: number; authors: number }[];
  health: { blocked: number; reports: number; subscriptions: number; failures: number; queued: number };
};

export async function getCommunityData() {
  const result = await pb().send<CommunityData>("/api/lemo/admin/community", { method: "GET", requestKey: null });
  const last = Date.parse(result.day + "T00:00:00Z");
  const trend = Array.from({ length: 14 }, (_, index) => {
    const day = new Date(last - (13 - index) * 86400000).toISOString().slice(0, 10);
    const row = result.daily.find(item => item.day === day);
    return { day: day.slice(5).replace("-", "/"), count: row?.posts ?? 0, authors: row?.authors ?? 0 };
  });
  const week = (start: number) => trend.slice(start, start + 7).reduce((n, item) => n + item.count, 0);
  return { groups:result.groups, trend, latest: week(7), previous: week(0), ...result.health };
}

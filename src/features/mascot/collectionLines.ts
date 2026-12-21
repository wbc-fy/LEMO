import type { CabinetStatus } from "@/lib/types";

// 只接收展示所需字段，不把藏品对象交给桌宠或对话服务。
function shortName(name: string) {
  const chars = Array.from(name.trim());
  return chars.length > 16 ? chars.slice(0, 15).join("") + "…" : chars.join("");
}

export function welcomeLine(name: string) {
  return `小乐：欢迎「${shortName(name)}」入柜！`;
}

const tips: Record<CabinetStatus, string> = {
  reserved: "等到货后，给它拍张开箱照吧！",
  stash: "还在堆积中，要不要今天开盒？",
  done: "已经完成啦，拍个特写留念吧！",
  display: "正在展示，试试给它配个同色背景？",
};

export function collectionLine(status: CabinetStatus, boxes: number) {
  return (boxes > 1 ? `这款有 ${boxes} 盒。` : "") + tips[status];
}

export function kitLine(name: string, scale?: string, grade?: string) {
  const spec = [grade !== "other" && grade, scale].filter(Boolean).join(" · ");
  return `「${shortName(name)}」` + (spec ? `是 ${spec}，想和哪款放一起？` : "你最喜欢它哪个细节？");
}

// 只接收展示所需字段，不把藏品对象交给桌宠或对话服务。
function shortName(name: string) {
  const chars = Array.from(name.trim());
  return chars.length > 16 ? chars.slice(0, 15).join("") + "…" : chars.join("");
}

export function welcomeLine(name: string) {
  return `欢迎「${shortName(name)}」入柜！`;
}

export function kitLine(name: string, scale?: string, grade?: string) {
  const spec = [grade !== "other" && grade, scale].filter(Boolean).join(" · ");
  return `「${shortName(name)}」` + (spec ? `是 ${spec}，想和哪款放一起？` : "你最喜欢它哪个细节？");
}

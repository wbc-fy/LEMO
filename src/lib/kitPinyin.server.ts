import "server-only";
import { pinyin } from "pinyin-pro";
import { kitNameAliases, displayKitTitle } from "./kitText";
import type { Kit } from "./types";

// 按快照复用相同词的读音。只处理标题、品牌和别名，不把简介或图片标签展开成拼音。
export function phoneticIndex() {
  const words = new Map<string, string>();
  return (kit: Kit) => {
    const text = [displayKitTitle(kit), kit.brand, kit.aliases, ...kitNameAliases(kit)].join(" ");
    const entries = new Set<string>();
    for (const word of text.match(/[一-龥]{2,}/g) ?? []) {
      let value = words.get(word);
      if (!value) {
        const syllables = pinyin(word, { toneType: "none", type: "array" });
        const initials = syllables.map(s => s[0]).join("");
        value = syllables.join("") + (initials.length >= 3 ? " " + initials : "");
        words.set(word, value);
      }
      entries.add(value);
    }
    return [...entries].join(" ");
  };
}

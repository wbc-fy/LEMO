import type { Kit } from "./public-index";
const girl =
  /机娘|機娘|机甲少女|美少女|30MS|30 minutes sisters|メガミデバイス|frame arms girl|megami device|mecha girl|armored girl|girl model kit|girl kit|bishoujo/i;
const robot =
  /机甲|機甲|机器人|機器人|高达|ガンダム|モビルスーツ|メカ|\b(?:mecha|mech|mechs|robot|robots|humanoid mecha|gundam|mobile suit|armored core|frame arms|hexa gear|muv-luv|zoids|combat machine|mechanical beast)\b/i;
export const accessory =
  /^(?:M\.S\.G|MSG |WEAPON UNIT|MODELING SUPPORT)|(?:配件包|扩展包|专用支架|DECAL SET|PARTS SET|OPTION PARTS|WEAPON SET|BASE ONLY)/i;
export function category(k: Kit, desc: string) {
  const head = k.name + " " + (k.zh ?? "") + " " + desc.slice(0, 500);
  if (girl.test(head) || (girl.test(desc) && !robot.test(head))) return "机娘";
  if (
    robot.test(head) ||
    robot.test(desc) ||
    /^(HG|MG|MGEX|PG|RG|EG)$/i.test(k.grade)
  )
    return "机甲";
  return "其他";
}

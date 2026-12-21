import { spawn } from "node:child_process";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function flag(args, name) {
  const matches = args.flatMap((arg, i) => arg === name ? [args[i + 1]]
    : arg.startsWith(name + "=") ? [arg.slice(name.length + 1)] : []);
  if (matches.length !== 1 || !matches[0]) throw Error("缺少或重复的测试参数 " + name);
  return matches[0];
}

// PB 0.40.5 在没有普通超管时会主动调用系统浏览器。隐藏控制台无法阻止安装页。
// 每次启动（含恢复、回退和重试）都从实际启动参数定位临时库，只查测试身份是否存在。
export function spawnTestPocketBase(binary, identity, args, options) {
  const dir = flag(args, "--dir");
  if (!isAbsolute(dir) || !/^127\.0\.0\.1:\d+$/.test(flag(args, "--http")) ||
      !/@(?:[\w.-]+\.)?(?:invalid|test)$/.test(identity)) throw Error("仅允许本机隔离测试库");
  const db = new DatabaseSync(join(dir, "data.db"), { readOnly: true });
  try {
    if (!db.prepare("SELECT 1 FROM _superusers WHERE email = ? LIMIT 1").get(identity))
      throw Error("临时库未完成测试超管初始化，已阻止启动安装页");
  } finally { db.close(); }
  return spawn(binary, ["serve", ...args], { ...options, shell: false, windowsHide: true });
}

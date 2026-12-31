import { androidConfig } from "../../apps/android-cn/index.ts";

// 沿用正式壳的主域校验。两种安装包共享签名和包名，版本号沿用同一个工作流序列。
export function androidArtifact(target, code, name, readCurrent) {
  if (!target) throw new Error("缺少 Android 构建目标");
  const { server } = androidConfig("production", undefined, target);
  if (!Number.isSafeInteger(code) || code < 1 || code > 2100000000 ||
      typeof name !== "string" || !/^[\w.+-]{1,64}$/.test(name))
    throw new Error("Android 版本无效");
  const global = target === "global";
  const file = global ? "app-version-global.json" : "app-version.json";
  const previous = readCurrent(file);
  const minimum = previous.minSupportedVersionCode ?? 1;
  if (!Number.isSafeInteger(minimum) || minimum < 1 || minimum > code ||
      (previous.available !== false && (!Number.isSafeInteger(previous.latestVersionCode) ||
       previous.latestVersionCode >= code))) throw new Error("请核对已发布的构建号与最低支持版本");
  const apk = "downloads/lemo-" + (global ? "global-" : "") + name + ".apk";
  return {
    file,
    apk,
    manifest: {
      target,
      latestVersionCode: code,
      latestVersionName: name,
      minSupportedVersionCode: minimum,
      updateUrl: server.url + apk,
      feedbackUrl: server.url + "help",
      highlights: ["Android 客户端已更新至 " + name + "。"],
    },
  };
}

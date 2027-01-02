// 构建变量必须逐项读取，Next 才能给客户端内联同一份配置。
// 仅决定通道是否存在，内容可见性、票据和管理员身份仍由服务端核验。
export function pairingRequested() {
  return process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1";
}

export function publishedThumbnailEnabled() {
  return process.env.NEXT_PUBLIC_LEMO_MEDIA === "1" &&
    pairingRequested() &&
    process.env.NEXT_PUBLIC_LEMO_EDITION === "legacy";
}

export function allowsSyncOrigin(origin: string | null) {
  return process.env.NEXT_PUBLIC_LEMO_EDITION === "cn" &&
    process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN === "https://lemo67.net" &&
    origin === "https://lemo67.net";
}

/** 仅随身离线包启用，站点和普通预览保持原行为。 */
export const pocketBuild = process.env.NEXT_PUBLIC_LEMO_POCKET === "1" && process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock";

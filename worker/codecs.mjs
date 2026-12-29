// 编解码依赖只从 worker 的独立安装目录解析，沿用原锁文件。
export { NodeIO } from "@gltf-transform/core";
export { ALL_EXTENSIONS } from "@gltf-transform/extensions";
export { weld, dedup, prune, resample, draco } from "@gltf-transform/functions";
export { default as draco3d } from "draco3dgltf";

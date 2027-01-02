/**
 * LEMO 数据访问的稳定入口，供页面和组件使用。
 * 子模块直接依赖它所需的实现，避免反向导入此入口。边界见 docs/MODULES.md。
 */
export { remoteBoot } from "./core";
export type { PhotoEdit } from "./core";

/* 十二个域（公开面 = 各域 export 的并集；follows 批次4 关注域、reports 批次6 举报域、admin 批次7 运营后台域、messages 批次12 私信与拉黑域、modparts M0 改件索引域） */
export * from "./users";
export * from "./posts";
export * from "./orgs";
export * from "./cabinet";
export * from "./build";
export * from "./interactions";
export * from "./notifications";
export * from "./follows";
export * from "./reports";
export * from "../../../apps/admin/api/index";
export * from "./messages";
export * from "./modparts";

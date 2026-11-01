/**
 * Mock 数据统一出口。
 * 页面与组件只应从 "@/lib/api" 取数；api 内部再引用本目录。
 * 这样后端接入时只需要改 api.ts，一处切换、全站生效。
 */
export * from "./users";
export * from "./orgs";
export * from "./posts";
export * from "./cabinet";
export * from "./builds";
export * from "./notifications";
export * from "./modparts";

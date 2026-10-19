/**
 * Next.js 全局配置
 * 文档依据：《LEMO UI/UX 前端设计规范 V1.0》§10 前端工程落地约定
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  // 严格模式：开发期自动检测副作用与不安全生命周期，提升鲁棒性
  reactStrictMode: true,
  // three 生态包含 ESM/CJS 混合产物，交由 Next 统一转译（M2：R3F 3D 视口）
  transpilePackages: ["three", "@react-three/fiber", "@react-three/drei", "three-stdlib"],
  // 批次5⑦：产出 .next/standalone 自包含运行包（仅含用到的 node_modules 子集），
  // Docker 运行层直接 COPY 即跑（node server.js），镜像体积大幅下降；
  // 本地 next dev / next start 行为不变
  output: "standalone",
};

export default nextConfig;

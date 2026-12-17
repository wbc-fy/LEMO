export const metadata = { title: "模型资料库" };

// 子页自行提供需要的封面。共享布局不得向客户端序列化全库。
export default function KitLayout({ children }: { children: React.ReactNode }) {
  return children;
}

import { notFound } from "next/navigation";
import { mockPosts } from "@/lib/mock/posts";
import { mockKits } from "@/lib/mock/kits";
import DiscoveryLab from "./DiscoveryLab";
import "./lab.css";

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  const posts = mockPosts.filter(p => !p.isAd && (!p.status || p.status === "published"))
    .sort((a,b) => b.time.localeCompare(a.time)).slice(0,20);
  return <DiscoveryLab samples={posts} kits={mockKits.slice(0, 100)} />;
}

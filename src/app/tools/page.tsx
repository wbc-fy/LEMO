import Link from "next/link";
import { IconBuild, IconChevronRight } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";

export const metadata = { title: "工具箱" };

export default function ToolsPage() {
  return (
    <>
      <TopBar />
      <div className="lm-page lm-browse">
        <h1 className="lm-title">模型工具</h1>
        <Link href="/build" className="lm-list-item">
          <span className="lm-list-item__icon" aria-hidden><IconBuild size={22} /></span>
          <span className="lm-list-item__main lm-col">
            <strong>预拼装</strong>
            <span className="lm-muted">查看机体、分件和装配步骤</span>
          </span>
          <IconChevronRight size={18} aria-hidden />
        </Link>
      </div>
    </>
  );
}

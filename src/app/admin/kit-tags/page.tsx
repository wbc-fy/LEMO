import TopBar from "@/components/ui/TopBar";
import TagDesk from "@/features/kitTags/TagDesk";
export const metadata = { title: "模型标签管理" };
export default function Page() {
  return (
    <>
      <TopBar title="模型标签管理" showBack backHref="/admin" />
      <main className="lm-page">
        <TagDesk />
      </main>
    </>
  );
}

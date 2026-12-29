import TopBar from "@/components/ui/TopBar";
import TagDesk from "@/features/kitTags/TagDesk";

export default function KitTagsPage() {
  return (
    <>
      <TopBar title="模型标签管理" showBack backHref="/admin" />
      <main className="lm-page">
        <TagDesk />
      </main>
    </>
  );
}

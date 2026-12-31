import { TopBar } from "./host/controls";
import { TagDesk } from "./host/panels";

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

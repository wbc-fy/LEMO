import TopBar from "@/components/ui/TopBar";
import ModelList from "@/features/build/ModelList";
import { getBuildModels } from "@/lib/api";

export const revalidate = 60;
export const metadata = { title: "3D 预拼装" };

export default async function BuildPage() {
  const models = await getBuildModels();
  return (
    <>
      <TopBar title="预拼装" showBack backHref="/tools" />
      <div className="lm-page lm-v31-build">
        <ModelList models={models} />
      </div>
    </>
  );
}

import TopBar from "@/components/ui/TopBar";
import FollowLists from "@/features/profile/FollowLists";

export const metadata = { title: "关注与粉丝" };

export default async function MyFollowsPage({ searchParams }: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const initialTab = tab === "followers" ? "followers" : "following";
  return (
    <>
      <TopBar title="关注与粉丝" showBack backHref="/me" />
      <main className="lm-page lm-task lm-v31-account-list">
        <FollowLists key={initialTab} initialTab={initialTab} />
      </main>
    </>
  );
}

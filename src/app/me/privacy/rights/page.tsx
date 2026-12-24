import TopBar from "@/components/ui/TopBar";
import PrivacyRequests from "@/features/reports/PrivacyRequests";

export default function RightsPage() {
  return (
    <>
      <TopBar title="个人信息管理" showBack backHref="/me/privacy" />
      <div className="lm-page lm-settings">
        <PrivacyRequests />
      </div>
    </>
  );
}

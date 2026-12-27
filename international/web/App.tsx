import { ActionBody, useDialogStep } from "@/components/ui/ActionDialog";
import Button from "@/components/ui/Button";
import { IconCabinet, IconGlobe, IconSwap } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import { ToastProvider } from "@/components/ui/Toast";
import { useTouchPress } from "@/components/ui/useTouchPress";
import { useKeyboardInset } from "@/lib/useKeyboardInset";
import CommunityBoard from "./CommunityBoard";
import { domesticUrl } from "./session";
import { useCommunitySession } from "./useCommunitySession";

function DialogHost() {
  const step = useDialogStep(true);
  if (!step) return null;
  return (
    <Sheet open title={step.title} onClose={() => step.finish(null)}>
      <ActionBody step={step} />
    </Sheet>
  );
}

export default function App() {
  useTouchPress();
  useKeyboardInset();
  const { view, verify, request } = useCommunitySession();
  const { phase, session } = view;
  return (
    <div className="lm-community">
      <header className="lm-community__header">
        <div className="lm-community__frame lm-community__bar lm-row--between">
          <h1 className="lm-row lm-community__name">
            <span className="lm-community__logo" aria-hidden />乐模国际版
          </h1>
          {session && <nav className="lm-row" aria-label="国内版">
            <a className="lm-btn lm-btn--soft" href={domesticUrl("/cabinet")}>
              <IconCabinet size={18} />展柜
            </a>
            <a className="lm-btn lm-btn--secondary" href={domesticUrl("/me")}>
              <IconSwap size={18} />切回国内版
            </a>
          </nav>}
        </div>
      </header>
      <main className="lm-community__frame lm-community__main">
        {session ? (
          <ToastProvider key={session.subject + ":" + session.admin}>
            <DialogHost />
            <CommunityBoard session={session} request={request} />
          </ToastProvider>
        ) : (
          <section className="lm-community__welcome lm-card lm-col lm-col--loose">
            <div className="lm-community__globe"><IconGlobe size={32} /></div>
            {phase === "checking" ? <p role="status">正在确认社区账号…</p> :
              phase === "offline" ? <>
                <h2 className="lm-title">暂时无法连接国际社区</h2>
                <p className="lm-board__caption" role="alert">请检查网络连接后重试。</p>
                <Button block onClick={verify}>重试</Button>
              </> : <>
                <h2 className="lm-title">{phase === "failed" ? "切换国际版失败" : "进入国际社区"}</h2>
                <p className="lm-board__caption" role="status">
                  {phase === "failed" ? "请返回国内版确认账号后重试。" : "沿用你的乐模账号，无需重新注册。"}
                </p>
                <a className="lm-btn lm-btn--primary lm-btn--block" href={domesticUrl("/community")}>
                  使用乐模账号进入
                </a>
              </>}
          </section>
        )}
      </main>
      <p role="status" className="lm-community__checking">正在确认社区账号…</p>
    </div>
  );
}

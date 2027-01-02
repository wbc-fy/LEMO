import "./compat";
import "./exports";
import { ErrorBox } from "@/components/ui/States";
import React from "react";
import { createRoot } from "react-dom/client";
import { usePathname } from "next/navigation";
import Link from "next/link";
import CabinetPage from "@/app/cabinet/page";
import { Library } from "@/features/kits/Library";
import { KitDetail } from "@/features/kits/KitDetail";
import NewKitsPage from "@/app/kits/new/page";
import WatchList from "@/features/kits/WatchList";
import SearchView from "@/features/search/SearchView";
import TopBar from "@/components/ui/TopBar";
import BottomNav from "@/components/ui/BottomNav";
import MascotPet from "@/features/mascot/MascotPet";
import ActionDialogHost from "@/components/ui/ActionDialogHost";
import { useToast, ToastProvider } from "@/components/ui/Toast";
import { mockKits } from "@/lib/mock/kits";
import specs from "pocket:specs";
import notes from "@/lib/kitCatalogNotes.json";
import "@/styles/globals.css";
import "@/styles/components.css";

const records = new Map(mockKits.filter(k=>k.id.length===15).map(k=>[k.id,k]));
for (const [id,{name,brand,url}] of Object.entries(notes)) {
  if (records.has(id)) continue;
  const spec = specs[id]?.brand === brand ? specs[id] : undefined;
  records.set(id,{id,name,brand,sourceUrl:url,productType:spec?.productType,
    grade:spec?.grade || name.match(/\b(MGEX|MG|PG|HG|RG|SD)\b/i)?.[1].toUpperCase() || "other",
    scale:spec?.scale || name.match(/\b1\/\d+\b/)?.[0]});
}
mockKits.splice(0,mockKits.length,...records.values());
if(location.pathname==="/") history.replaceState(null,"","/cabinet");
function Page(){
  const path=usePathname();
  const toast=useToast();
  React.useEffect(()=>{
    const hint=()=>toast.show("该内容需要在乐模网站查看","info");
    const external=event=>{
      const link=event.target.closest?.("a[href]");
      if (!event.defaultPrevented && link && link.origin!==location.origin && !link.download) {
        event.preventDefault();
        hint();
      }
    };
    window.addEventListener("pocket-unavailable",hint);
    document.addEventListener("click",external);
    return ()=>{
      window.removeEventListener("pocket-unavailable",hint);
      document.removeEventListener("click",external);
    };
  },[toast]);
  if(path==="/kits") return <Library/>;
  if(path==="/kits/new") return <NewKitsPage/>;
  if(path==="/kits/watch") return <><TopBar title="想买清单" showBack backHref="/kits"/><WatchList/></>;
  if(path==="/search") return <SearchView models={[]} initialTab="models"/>;
  const id=path.split("/")[2];
  if(records.has(id)) return <>
    <TopBar title="模型档案" showBack backHref="/kits"><Link className="lm-product-link" href="/kits">全部模型</Link></TopBar>
    <KitDetail key={id} id={id} initial={records.get(id)} entry={notes[id]}/>
  </>;
  return <CabinetPage/>;
}
// 单页异常只重置当前页面，底栏、小乐和其他页面仍能使用。
class PageBoundary extends React.Component {
  state = { failed:false };
  static getDerivedStateFromError() { return { failed:true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="lm-page">
      <ErrorBox title="页面未能打开" desc="请重试，或从底栏切换页面。无需清除本机数据。"
        onRetry={() => this.setState({ failed:false })}/>
    </div>;
  }
}

function Content() {
  return <PageBoundary key={usePathname()}><Page/></PageBoundary>;
}

createRoot(document.getElementById("root")).render(<ToastProvider>
  <ActionDialogHost/><main className="lm-main"><Content/></main><BottomNav/><MascotPet/>
</ToastProvider>);

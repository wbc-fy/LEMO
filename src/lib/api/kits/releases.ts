import { timeoutSignal } from "@/lib/timeoutSignal";
import { businessApi } from "@/lib/edition/business";
import { releaseList, type Release } from "@/lib/kitReleases";

let task: Promise<Release[]> | undefined;
export function releaseFeed() {
  return task ??= fetch(businessApi("/api/kit-releases"),{cache:"no-store",signal:timeoutSignal(8000)})
    .then(async response=>{
      if(!response.ok) throw Error("新品日历暂不可用");
      return releaseList.parse(await response.json());
    }).finally(()=>{task=undefined;});
}

import React from "react";
import { useRouter } from "./navigation";
export const useLinkStatus = () => ({pending:false});
export default function Link({href,replace,prefetch,scroll,onClick,...props}) {
  const router=useRouter();
  return <a {...props} href={href} onClick={event=>{
    onClick?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    router[replace?"replace":"push"](href,{scroll});
  }}/>;
}

import React from "react";
export default function dynamic(load,{loading:Loading}={}) {
  const Component=React.lazy(async()=>{const mod=await load();return {default:mod.default||mod}});
  return function Lazy(props) {
    return <React.Suspense fallback={Loading?<Loading/>:null}><Component {...props}/></React.Suspense>;
  };
}

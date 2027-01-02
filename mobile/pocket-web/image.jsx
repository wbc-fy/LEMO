import React from "react";
export default function Image({src,fill,priority,unoptimized,style,...props}) {
  return <img {...props} src={src?.src||src} style={fill?{position:"absolute",inset:0,width:"100%",height:"100%",...style}:style}/>;
}

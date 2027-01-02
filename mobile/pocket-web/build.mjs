import { build } from "vite";
import { cpSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const outDir = resolve(root, "../android/pocketWeb/build/generated/site");
const env = { NODE_ENV:"production", NEXT_PUBLIC_LEMO_BACKEND:"mock",
  NEXT_PUBLIC_CABINET_PREVIEW:"1", NEXT_PUBLIC_LEMO_POCKET:"1", NEXT_PUBLIC_LEMO_EDITION:"cn" };
// 只按现存编号和厂商补齐规格。快照里已下架的条目、历史链接和图片都不导出。
const snapshot = readFileSync(resolve(root,"../../backend/pb_migrations/1799500000_verified_kit_catalog.js"),"utf8");
const rows = snapshot.split("const products = [")[1].split("  ];")[0].trim().replace(/,$/,"");
const specs = Object.fromEntries(JSON.parse("["+rows+"]").map(({id,brand,grade,scale,productType}) =>
  [id,{brand,grade,scale,productType}]));
await build({
  oxc:{jsx:{runtime:"automatic"}}, root, configFile:false, publicDir:false, envDir:false,
  define: { "process.env":JSON.stringify(env), ...Object.fromEntries(Object.entries(env).map(([k,v]) => ["process.env."+k,JSON.stringify(v)])) },
  resolve:{ alias:{ "@":resolve(root,"../../src"), ...Object.fromEntries(
    ["navigation","link","dynamic","image"].map(k => ["next/"+k,resolve(root,k+".jsx")])) } },
  plugins:[{
    name:"device-data", enforce:"pre",
    resolveId(id) { if (id === "pocket:specs") return "\0pocket:specs"; },
    load(id) {
      if (id === "\0pocket:specs") return "export default " + JSON.stringify(specs);
      if (/\/src\/lib\/mock\/(users|cabinet)\.ts$/.test(id)) return 'export * from "' + resolve(root,"device.js").replaceAll("\\","/") + '"';
    }
  }],
  build:{ outDir, emptyOutDir:true, target:"chrome95", cssCodeSplit:false, reportCompressedSize:false }
});
for (const name of ["brand","cabinet","mascot","toolbox","album-photo-worker.js","apple-touch-icon.png","favicon.ico"]) {
  cpSync(resolve(root,"../../public",name),resolve(outDir,name),{recursive:true});
}

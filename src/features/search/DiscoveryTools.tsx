import dynamic from "next/dynamic";

const CabinetPicks = dynamic(() => import("./CabinetPicks"));
const VisualSearch = dynamic(() => import("./VisualSearch"));
const modes = [["image", "以图搜模型"], ["text", "语义检索"], ["cabinet", "展柜适配"]] as const;
export type DiscoveryMode = "" | typeof modes[number][0];

type Props = {
  mode: DiscoveryMode;
  onChange: (mode: DiscoveryMode) => void;
  keyword: string;
  onPick: (word: string) => void;
};

export default function DiscoveryTools({ mode, onChange, keyword, onPick }: Props) {
  return <div className="lm-search-discovery">
    <div className="lm-kit-query-tools" role="group" aria-label="更多搜索方式">
      {modes.map(([id, label]) => <button key={id} type="button"
        className={"lm-chip" + (mode === id ? " lm-chip--active" : "")}
        aria-pressed={mode === id} onClick={() => onChange(mode === id ? "" : id)}>{label}</button>)}
      {mode && <button className="lm-product-link" type="button" onClick={() => onChange("")}>返回普通搜索</button>}
    </div>
    {mode === "cabinet" && <CabinetPicks />}
    {mode === "image" && <VisualSearch />}
    {mode === "text" && <>
      <p>在上方输入外观、装备或型号。按档案描述和相似特征查找，部分特征匹配也会列出。</p>
      {keyword ? <VisualSearch key={keyword} keyword={keyword} /> :
        <div className="lm-kit-query-tools">
          {["白毛猫耳机娘", "带翅膀的机甲"].map(word =>
            <button key={word} className="lm-chip" type="button" onClick={() => onPick(word)}>{word}</button>)}
        </div>}
    </>}
  </div>;
}

import { useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { copyrightRequest } from "@/lib/api/copyright";

type Review = {
  id: string;
  title: string;
  license: string;
  rightsReview: string;
  updated: string;
  authorId: string;
  rightsStamp: string;
  fingerprint: string;
};
export function FileReview() {
  const [files, setFiles] = useState<Review[]>([]);
  const [start, setStart] = useState(0);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(offset: number, file?: Review, note?: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (file)
        await copyrightRequest({
          action: file.rightsReview ? "clear" : "flag",
          id: file.id,
          updated: file.updated,
          note,
        });
      const r = await copyrightRequest<{ files: Review[] }>({ action: "files", offset });
      setStart(offset);
      setFiles(r.files);
      setMsg(r.files.length ? "已刷新" : "当前没有待核验文件");
    } catch {
      setMsg("操作失败，请刷新并检查关联投诉。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>文件指纹复核与历史补签</summary>
      <p className="lm-meta">
        命中仅提示复核，不自动认定侵权。解除文件限制不会替作者补签，也不会自动通过内容审核。
      </p>
      <Button type="button" variant="soft" disabled={busy} onClick={() => void load(0)}>
        读取待核验文件
      </Button>
      <p role="status">{msg}</p>
      {files.slice(0, 30).map((f) => (
        <form
          className="lm-auth__field"
          key={f.id + f.updated}
          onSubmit={(e) => {
            e.preventDefault();
            void load(start, f, String(new FormData(e.currentTarget).get("note") || ""));
          }}
        >
          <Link href={"/mod-parts/" + f.id}>{f.title}</Link>
          <p>
            {f.rightsReview === "match"
              ? "指纹重复或缺失，需人工复核"
              : f.rightsReview
                ? "历史文件停发中"
                : "历史下载未补签"}{" "}
            · {f.id} · {f.authorId}
          </p>
          <details>
            <summary>查看指纹和授权记录</summary>
            <p>{f.fingerprint || "无已验证文件标识"}</p>
            <p>{f.rightsStamp || "尚未补签"}</p>
          </details>
          <label>
            核验依据
            <textarea name="note" className="lm-textarea" minLength={5} maxLength={500} required />
          </label>
          <Button
            type="submit"
            disabled={busy || (f.rightsReview === "legacy" && !f.rightsStamp)}
            variant={f.rightsReview ? "soft" : "danger"}
          >
            {f.rightsReview ? "解除文件限制" : "仅暂停文件，提醒作者补签"}
          </Button>
        </form>
      ))}
      {start > 0 && (
        <Button disabled={busy} onClick={() => void load(start - 30)}>
          上一页文件
        </Button>
      )}
      {files.length > 30 && (
        <Button disabled={busy} onClick={() => void load(start + 30)}>
          下一页文件
        </Button>
      )}
    </details>
  );
}
export function ReviewDecision({ busy, upheld }: { busy: boolean; upheld: boolean }) {
  const [penalty, setPenalty] = useState("auto");
  return (
    <details>
      <summary>核实侵权后维持限制并结案</summary>
      <p className="lm-meta">
        同一作者的相同指纹或同一作品事件去重。自动按首次警告、第二次限改件 7 天、第三次起限广场与改件 30
        天处理。调整从原认定时间算起。
      </p>
      <ChoiceMenu
        label="投稿限制"
        value={penalty}
        onChange={setPenalty}
        options={[
          { value: "auto", label: "按核实次数" },
          { value: "0", label: "仅警告" },
          { value: "7", label: "改件 7 天" },
          { value: "30", label: "广场和改件 30 天" },
          { value: "180", label: "严重违规，广场和改件 180 天" },
        ]}
      />
      <input name="penalty" type="hidden" value={penalty} />
      <label>
        <input type="checkbox" name="confirm" /> 我已核实权属、文件版本和争议事实，确认违规及限制范围。
      </label>
      <Button type="submit" disabled={busy} variant="danger" value={upheld ? "adjust" : "uphold"}>
        {upheld ? "调整处罚并结案" : "维持限制并结案"}
      </Button>
    </details>
  );
}
export function ExportEvidence({ id }: { id: string }) {
  const [msg, setMsg] = useState("");
  return (
    <>
      <Button
        variant="soft"
        type="button"
        onClick={async () => {
          try {
            const data = await copyrightRequest({ action: "export", id });
            const a = document.createElement("a");
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
            );
            a.href = url;
            a.download = "版权案件-" + id + ".json";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            setMsg("案件材料含个人信息，仅限核验并妥善保管。");
          } catch {
            setMsg("导出失败，请刷新权限。");
          }
        }}
      >
        导出案件材料（含联系方式）
      </Button>
      <span role="status">{msg}</span>
    </>
  );
}

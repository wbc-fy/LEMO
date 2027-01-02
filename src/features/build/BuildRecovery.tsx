"use client";

import { useEffect, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { readBuildConflict, readBuildConflicts, restoreBuildConflict, type BuildConflict } from "@/lib/api/build";
import { useBuildOwner } from "./favorites";
import styles from "./workbench.module.css";

type Props = { modelId: string; steps: { id:string }[]; onPause: () => void; children: ReactNode };

export default function BuildRecovery({ modelId, steps, onPause, children }: Props) {
  const total = steps.length;
  const owner = useBuildOwner();
  const toast = useToast();
  const [available, setAvailable] = useState(false);
  const [copies, setCopies] = useState<BuildConflict[]>([]);
  const [selected, select] = useState(0);
  const prompt = copies[selected];
  const close = () => setCopies([]);

  useEffect(() => {
    setCopies([]);
    const refresh = () => setAvailable(!!readBuildConflict(owner, modelId, total));
    refresh();
    window.addEventListener("lemo:build-sessions", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("lemo:build-sessions", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [owner, modelId, total]);

  function open() {
    const current = readBuildConflicts(owner, modelId, total);
    if (!current.length) return setAvailable(false);
    onPause();
    select(0);
    setCopies(current);
  }

  if (!owner || !available) return children;
  return (
    <>
      <Button className={styles.recover} variant="soft" size="sm" type="button" onClick={open}>恢复副本</Button>
      {prompt && prompt.owner === owner && prompt.copy.modelId === modelId && (
        <Sheet open title="恢复本机拼装进度？" onClose={close}>
          {copies.length > 1 && <div className="lm-confirm-actions">
            <Button type="button" variant="secondary" disabled={!selected} onClick={() => select(selected - 1)}>上一份</Button>
            <Button type="button" variant="secondary" disabled={selected + 1 === copies.length} onClick={() => select(selected + 1)}>下一份</Button>
          </div>}
          <p className="lm-confirm-copy" aria-live="polite">
            {copies.length > 1 && <>第 {selected + 1} 份，共 {copies.length} 份。</>}
            当前已完成 {prompt.active.stepIndex} 步。副本保存于 {new Date(prompt.copy.updatedAt).toLocaleString("zh-CN")}，
            已完成 {prompt.copy.stepIndex} 步，{prompt.copy.layout === "byPart" ? "按部位拼装" : "顺序拼装"}。
            恢复后将替换当前进度，并作为新版本同步到其他设备。其余副本仍保存在本机。
          </p>
          <div className="lm-confirm-actions">
            <Button type="button" variant="secondary" onClick={close}>取消</Button>
            <Button type="button" variant="danger" onClick={() => {
              close();
              try {
                restoreBuildConflict(prompt, steps);
              } catch (error) {
                toast.show(error instanceof Error ? error.message : "未能恢复进度", "error");
              }
            }}>确认恢复</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}

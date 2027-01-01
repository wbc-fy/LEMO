"use client";

import { useEffect, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import ConfirmActionSheet from "@/components/ui/ConfirmActionSheet";
import { useToast } from "@/components/ui/Toast";
import { readBuildConflict, restoreBuildConflict, type BuildConflict } from "@/lib/api/build";
import { useBuildOwner } from "./favorites";
import styles from "./workbench.module.css";

type Props = { modelId: string; steps: { id:string }[]; onPause: () => void; children: ReactNode };

export default function BuildRecovery({ modelId, steps, onPause, children }: Props) {
  const total = steps.length;
  const owner = useBuildOwner();
  const toast = useToast();
  const [available, setAvailable] = useState(false);
  const [prompt, setPrompt] = useState<BuildConflict | null>(null);

  useEffect(() => {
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
    const current = readBuildConflict(owner, modelId, total);
    if (!current) return setAvailable(false);
    onPause();
    setPrompt(current);
  }

  if (!owner || !available) return children;
  return (
    <>
      <Button className={styles.recover} variant="soft" size="sm" type="button" onClick={open}>恢复副本</Button>
      {prompt && prompt.owner === owner && prompt.copy.modelId === modelId && (
        <ConfirmActionSheet
          open title="恢复本机拼装进度？" action="确认恢复"
          message={`当前已完成 ${prompt.active.stepIndex} 步。本机副本保存于 ${new Date(prompt.copy.updatedAt).toLocaleString("zh-CN")}，已完成 ${prompt.copy.stepIndex} 步。恢复后将替换当前进度，并作为新版本同步到其他设备。`}
          onClose={() => setPrompt(null)}
          onConfirm={() => {
            setPrompt(null);
            try {
              restoreBuildConflict(prompt, steps);
            } catch (error) {
              toast.show(error instanceof Error ? error.message : "未能恢复进度", "error");
            }
          }}
        />
      )}
    </>
  );
}

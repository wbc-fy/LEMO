"use client";

import { usePathname } from "next/navigation";
import { ActionBody, useDialogStep } from "./ActionDialog";
import Sheet from "./Sheet";

export default function ActionDialogHost() {
  const step = useDialogStep(true, usePathname());
  if (!step) return null;
  return (
    <Sheet open title={step.title} onClose={() => step.finish(null)}>
      <ActionBody step={step} />
    </Sheet>
  );
}

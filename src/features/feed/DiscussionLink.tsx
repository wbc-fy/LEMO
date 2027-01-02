"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { showUnsupported } from "@/features/mascot/unsupported";

export default function DiscussionLink({ children, className, label }: {
  children: React.ReactNode; className: string; label?: string;
}) {
  return !capabilities.discussion
    ? <button type="button" className={className} aria-label={label} onClick={showUnsupported}>{children}</button>
    : <a href="#lm-comments" className={className} aria-label={label}>{children}</a>;
}

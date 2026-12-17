import Link from "next/link";

interface NoteBodyProps {
  text?: string;
  tags?: string[];
  preview?: boolean;
  siteTags?: React.ReactNode;
}

/** 编辑器把话题逐行追加在末尾，展示时只将这些独立行合并到话题区。 */
export default function NoteBody({ text, tags = [], preview, siteTags }: NoteBodyProps) {
  const lines = text?.trimEnd().split(/\r?\n/) ?? [];
  while (lines.length && tags.some(tag => lines.at(-1)?.trim() === "#" + tag)) lines.pop();
  const body = lines.join("\n").trimEnd();
  return (
    <>
      {body && <p className="lm-note-view__text">{body}</p>}
      {(tags.length > 0 || siteTags) && (
        <div className="lm-note-view__tags">
          {tags.map(tag => preview ? (
            <span key={tag} className="lm-note-view__tag">#{tag}</span>
          ) : (
            <Link key={tag} href={`/?q=${encodeURIComponent(tag)}`} className="lm-note-view__tag">#{tag}</Link>
          ))}
          {siteTags}
        </div>
      )}
    </>
  );
}

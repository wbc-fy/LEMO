"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Button from "./Button";
import SearchInput from "./SearchInput";
import BackButton from "./BackButton";

const HISTORY_KEY = "lemo.search-history.v1";

export default function BrowseSearch({
  action, query, placeholder, filters, history = false, inlineBack = false,
}: {
  action: string;
  query: string;
  placeholder: string;
  filters?: Record<string, string>;
  history?: boolean;
  inlineBack?: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(query);
  const [recent, setRecent] = useState<string[]>([]);
  const filterQuery = new URLSearchParams(filters).toString();

  useEffect(() => {
    if (!history) return;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
      if (!Array.isArray(saved)) return;
      const words = saved.filter((item): item is string => typeof item === "string" && item.length <= 80);
      const next = (query ? [query, ...words.filter((word) => word !== query)] : words).slice(0, 6);
      if (query) localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      setRecent(next);
    } catch {
      // 本机存储不可用时仍可搜索。
    }
  }, [history, query]);

  function href(term: string) {
    const params = new URLSearchParams(filterQuery);
    if (term) params.set("q", term);
    return params.size ? `${action}?${params}` : action;
  }

  return (
    <>
      <form className={`lm-browse__search${inlineBack ? " lm-browse__search--full" : ""}`} role="search" onSubmit={(event) => {
        event.preventDefault();
        router.push(href(value.trim()));
      }}>
        {inlineBack ? <BackButton compact /> : null}
        <SearchInput
          value={value}
          onChange={setValue}
          placeholder={placeholder}
          onClear={() => { if (query) router.push(href("")); }}
          maxLength={80}
        />
        <button type="submit" className="lm-browse__submit">搜索</button>
      </form>
      {history && !query && recent.length > 0 ? (
        <section className="lm-col">
          <div className="lm-row--between">
            <h2 className="lm-section-title">最近搜索</h2>
            <Button variant="secondary" size="sm" onClick={() => {
              try { localStorage.removeItem(HISTORY_KEY); } catch { /* 搜索不依赖存储 */ }
              setRecent([]);
            }}>清除记录</Button>
          </div>
          <div className="lm-browse__categories">
            {recent.map((word) => <Link key={word} href={href(word)} className="lm-chip">{word}</Link>)}
          </div>
        </section>
      ) : null}
    </>
  );
}

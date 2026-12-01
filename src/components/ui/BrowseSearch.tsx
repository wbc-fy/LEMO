"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Button from "./Button";
import SearchInput from "./SearchInput";
import BackButton from "./BackButton";

const HISTORY_KEY = "lemo.search-history.v1";

export default function BrowseSearch({
  action, query, placeholder, filters, history = false, inlineBack = false, live = false,
}: {
  action: string;
  query: string;
  placeholder: string;
  filters?: Record<string, string>;
  history?: boolean;
  inlineBack?: boolean;
  live?: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(query);
  const [recent, setRecent] = useState<string[]>([]);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const authored = useRef<string | undefined>(undefined);
  const [pending, startTransition] = useTransition();
  const filterQuery = new URLSearchParams(filters).toString();
  const lastFilters = useRef(filterQuery);

  useEffect(() => () => clearTimeout(debounce.current), []);
  useEffect(() => {
    if (lastFilters.current !== filterQuery) {
      clearTimeout(debounce.current);
      authored.current = undefined;
      lastFilters.current = filterQuery;
    }
    if (authored.current === undefined || authored.current === query) {
      setValue(query);
      authored.current = undefined;
    }
  }, [filterQuery, query]);
  useEffect(() => {
    function restore() {
      authored.current = undefined;
      clearTimeout(debounce.current);
      setValue(new URLSearchParams(window.location.search).get("q") ?? "");
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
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

  function navigate(term: string, explicit: boolean) {
    clearTimeout(debounce.current);
    if (term === query && !pending) {
      authored.current = undefined;
      return;
    }
    authored.current = term;
    startTransition(() => {
      if (explicit) router.push(href(term), { scroll: false });
      else router.replace(href(term), { scroll: false });
    });
  }

  return (
    <>
      <form className={`lm-browse__search${inlineBack ? " lm-browse__search--full" : ""}`} role="search" aria-busy={pending || undefined} onSubmit={(event) => {
        event.preventDefault();
        navigate(value.trim(), true);
      }}>
        {inlineBack ? <BackButton compact /> : null}
        <SearchInput
          value={value}
          onChange={(term) => {
            setValue(term);
            if (live) {
              clearTimeout(debounce.current);
              authored.current = term.trim();
              debounce.current = setTimeout(() => navigate(term.trim(), false), 300);
            }
          }}
          placeholder={placeholder}
          onClear={() => navigate("", true)}
          maxLength={80}
        />
        <Button type="submit" variant="soft" className="lm-browse__submit">搜索</Button>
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
            {recent.map((word) => (
              <Link key={word} href={href(word)} className="lm-chip" onClick={() => {
                clearTimeout(debounce.current);
                authored.current = undefined;
              }}>{word}</Link>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

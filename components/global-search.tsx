"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { globalSearchAction } from "@/app/actions";
import { useI18n } from "@/components/language-provider";

type SearchResult = { label: string; detail: string; href: string; kind: string };

export function GlobalSearch() {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (query.trim().length < 2) {
        setResults([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        setResults(await globalSearchAction(query));
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  return (
    <div className="search-wrap" ref={wrapRef}>
      <label className="top-search"><Search size={16}/><input aria-label={t("Global search")} value={query} onChange={(event) => { setQuery(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder={t("Search customers, products, invoices...")}/></label>
      {open && query.trim().length >= 2 && <div className="search-results" role="listbox">
        {loading && <div className="search-empty">{t("Searching authorized records…")}</div>}
        {!loading && results.map((item, index) => <button key={`${item.kind}-${item.label}-${index}`} className="search-result" onClick={() => { setOpen(false); setQuery(""); router.push(item.href); }}>
          <span className="search-result-kind">{item.kind}</span><strong>{item.label}</strong><small>{item.detail}</small>
        </button>)}
        {!loading && results.length === 0 && <div className="search-empty">{t("No matching records available to your account.")}</div>}
      </div>}
    </div>
  );
}

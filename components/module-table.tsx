"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { useI18n } from "@/components/language-provider";

export function ModuleTable({ columns, rows, emptyMessage }: { columns: string[]; rows: string[][]; emptyMessage: string }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? rows.filter((row) => row.some((value) => value.toLocaleLowerCase().includes(needle))) : rows;
  }, [query, rows]);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visibleRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  function exportCsv() {
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const csv = [columns, ...filtered].map((row) => row.map(escape).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "loqman-records.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="table-tools">
        <label className="table-search"><Search size={15}/><input aria-label={t("Filter records")} value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder={t("Filter this list...")}/></label>
        <button className="secondary-button action-button" onClick={exportCsv} disabled={filtered.length === 0}><Download size={14}/>{t("Export CSV")}</button>
        <span className="record-count">{filtered.length} {t(filtered.length === 1 ? "record" : "records")}</span>
      </div>
      {filtered.length ? <div className="table-wrap"><table className="data-table"><thead><tr>{columns.map((column) => <th key={column}>{t(column)}</th>)}</tr></thead><tbody>
        {visibleRows.map((row, i) => <tr key={`${i}-${row[0]}`}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}
      </tbody></table></div> : <div className="empty-state">{query ? t("No records match this filter.") : t(emptyMessage)}</div>}
      {filtered.length > pageSize && <div className="table-pagination"><span>{t("Showing")} {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} {t("of")} {filtered.length}</span><div><button className="icon-button" aria-label={t("Previous page")} disabled={safePage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><ChevronLeft size={15}/></button><span>{t("Page")} {safePage} / {pageCount}</span><button className="icon-button" aria-label={t("Next page")} disabled={safePage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}><ChevronRight size={15}/></button></div></div>}
    </>
  );
}

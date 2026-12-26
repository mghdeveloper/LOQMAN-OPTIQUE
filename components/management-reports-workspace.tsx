"use client";

import { useMemo, useState } from "react";
import { Download, FileSpreadsheet, Search } from "lucide-react";

type ReportRecord = { id: string; group: string; title: string; detail: string; amount: number; status: string; date: string; isEstimate?: boolean };
type Report = { id: string; title: string; description: string; records: ReportRecord[]; unit?: "currency" | "hours" | "count"; currencyCode?: string };
const currency = (amount: number, code = "MAD") => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${code}`;

export function ManagementReportsWorkspace({ reports }: { reports: Report[] }) {
  const [reportId, setReportId] = useState(reports[0]?.id ?? "");
  const [selectedGroup, setSelectedGroup] = useState("");
  const [query, setQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const report = reports.find((item) => item.id === reportId) ?? reports[0];
  const dateFilteredRecords = useMemo(() => report?.records.filter((record) => {
    if (!record.date) return !dateFrom && !dateTo;
    const date = record.date.slice(0, 10);
    return (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);
  }) ?? [], [dateFrom, dateTo, report]);
  const groups = useMemo(() => {
    if (!report) return [];
    const grouped = new Map<string, { total: number; count: number }>();
    dateFilteredRecords.forEach((record) => {
      const current = grouped.get(record.group) ?? { total: 0, count: 0 };
      grouped.set(record.group, { total: current.total + record.amount, count: current.count + 1 });
    });
    return [...grouped.entries()].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.total - a.total);
  }, [dateFilteredRecords, report]);
  const focusedGroup = groups.find((group) => group.name === selectedGroup) ?? groups[0];
  const rows = dateFilteredRecords.filter((record) => (!focusedGroup || record.group === focusedGroup.name) && `${record.title} ${record.detail} ${record.status} ${record.group}`.toLowerCase().includes(query.toLowerCase()));
  const maxAmount = Math.max(...groups.map((group) => Math.abs(group.total)), 1);
  const total = dateFilteredRecords.filter((record) => !record.isEstimate).reduce((sum, record) => sum + record.amount, 0);
  const estimateTotal = dateFilteredRecords.filter((record) => record.isEstimate).reduce((sum, record) => sum + record.amount, 0);
  const formatAmount = (amount: number) => report?.unit === "hours" ? `${amount.toFixed(2)} h` : report?.unit === "count" ? `${amount} records` : currency(amount, report?.currencyCode);

  function exportCsv() {
    const columns = ["Group", "Record", "Details", `Amount (${report?.unit === "hours" ? "hours" : report?.currencyCode ?? "MAD"})`, "Status", "Date"];
    const data = rows.map((row) => [row.group, row.title, row.detail, row.amount.toFixed(2), row.status, row.date]);
    const csv = [columns, ...data].map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${report?.id ?? "management-report"}-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (!report) return <div className="empty-inline">No report data available for your access.</div>;
  return <div className="management-reports-workspace">
    <div className="reports-controls"><div className="reports-report-picker">{reports.map((item) => <button key={item.id} className={reportId === item.id ? "active" : ""} onClick={() => { setReportId(item.id); setSelectedGroup(""); setQuery(""); }}>{item.title}</button>)}</div><div className="reports-filter-actions"><label>From<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)}/></label><label>To<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)}/></label><button className="secondary-button action-button" onClick={exportCsv}><Download size={15}/>Export filtered CSV</button></div></div>
    <div className="reports-heading"><div><span className="eyebrow">MANAGEMENT ANALYTICS</span><h2>{report.title}</h2><p>{report.description}</p></div><div className="reports-total"><span>{report.unit === "hours" ? "Recorded labor hours" : reportId === "customers" ? "Customer records" : reportId === "laboratory" ? "Tracked lab costs" : "Actual report total"}</span><strong>{reportId === "customers" ? dateFilteredRecords.length : formatAmount(total)}</strong>{estimateTotal > 0 && <small>Estimates, separate from actuals: {formatAmount(estimateTotal)}</small>}<small>{rows.length} matching detail records</small></div></div>
    <div className="report-group-grid">{groups.map((group) => <button key={group.name} className={`report-group-card ${focusedGroup?.name === group.name ? "selected" : ""}`} onClick={() => setSelectedGroup(group.name)}><span className="report-group-heading"><strong>{group.name}</strong><small>{group.count} records · {reportId === "customers" ? `${group.total} customers` : formatAmount(group.total)}</small></span><span className="report-bar-track"><span style={{ width: `${Math.max(Math.abs(group.total) / maxAmount * 100, group.count ? 4 : 0)}%` }}/></span><span className="report-group-hint">View underlying records →</span></button>)}</div>
    <section className="management-table-panel reports-detail-panel"><div className="management-section-heading"><div><span className="eyebrow">DRILL-DOWN</span><h2>{focusedGroup?.name ?? "Records"} · Source details</h2></div><label className="report-search"><Search size={15}/><input aria-label="Search report records" placeholder="Search invoice, branch, status..." value={query} onChange={(event) => setQuery(event.target.value)}/></label></div>
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Record</th><th>Group</th><th>Details</th><th>Date</th><th>Status</th><th>{report.unit === "hours" ? "Hours" : reportId === "customers" ? "Count" : "Amount"}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td><strong>{row.title}</strong></td><td>{row.group}</td><td>{row.detail}</td><td>{row.date ? new Date(row.date).toLocaleDateString() : "—"}</td><td><span className={`period-status ${row.status.toLowerCase()}`}>{row.status}</span></td><td>{reportId === "customers" ? "1 customer" : formatAmount(row.amount)}</td></tr>)}</tbody></table></div>
      {!rows.length && <div className="empty-inline"><FileSpreadsheet size={16}/>No matching records for this report.</div>}
    </section>
  </div>;
}

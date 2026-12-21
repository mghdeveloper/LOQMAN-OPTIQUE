"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpRight, FileSpreadsheet, Search } from "lucide-react";
import { useI18n } from "@/components/language-provider";
import { getInvoicePaymentStatus } from "@/lib/invoice-status";

export type InvoiceListRecord = {
  id: string;
  number: string;
  customer: string;
  phone: string;
  branchId: string;
  branch: string;
  employee: string;
  date: string;
  dueAt: string;
  itemCount: number;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  paid: string;
  balance: string;
  currencyCode: string;
  status: string;
  fulfillmentStatus: string;
  methods: string[];
  searchText: string;
};

function paymentStatus(invoice: InvoiceListRecord) {
  return getInvoicePaymentStatus({ ...invoice });
}

export function InvoiceManagement({ invoices, branches }: { invoices: InvoiceListRecord[]; branches: { id: string; name: string }[] }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [invoiceStatus, setInvoiceStatus] = useState("ALL");
  const [fulfillmentStatus, setFulfillmentStatus] = useState("ALL");
  const [paymentMethod, setPaymentMethod] = useState("ALL");
  const [employee, setEmployee] = useState("ALL");
  const [branchId, setBranchId] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortBy, setSortBy] = useState<"number" | "customer" | "date" | "total" | "balance">("date");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => invoices.filter((invoice) => {
    const needle = query.trim().toLocaleLowerCase();
    const matchesQuery = !needle || `${invoice.number} ${invoice.customer} ${invoice.phone} ${invoice.searchText}`.toLocaleLowerCase().includes(needle);
    const matchesStatus = status === "ALL" || paymentStatus(invoice) === status;
    const matchesInvoiceStatus = invoiceStatus === "ALL" || invoice.status === invoiceStatus;
    const matchesFulfillment = fulfillmentStatus === "ALL" || invoice.fulfillmentStatus === fulfillmentStatus;
    const matchesMethod = paymentMethod === "ALL" || invoice.methods.includes(paymentMethod);
    const matchesEmployee = employee === "ALL" || invoice.employee === employee;
    const matchesBranch = branchId === "ALL" || invoice.branchId === branchId;
    const date = invoice.date.slice(0, 10);
    return matchesQuery && matchesStatus && matchesInvoiceStatus && matchesFulfillment && matchesMethod && matchesEmployee && matchesBranch && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
  }), [branchId, employee, fromDate, fulfillmentStatus, invoiceStatus, invoices, paymentMethod, query, status, toDate]);
  const sorted = useMemo(() => [...filtered].sort((a, b) => {
    const left = a[sortBy];
    const right = b[sortBy];
    const difference = sortBy === "total" || sortBy === "balance"
      ? Number(left) - Number(right)
      : String(left).localeCompare(String(right), locale);
    return sortDirection === "asc" ? difference : -difference;
  }), [filtered, locale, sortBy, sortDirection]);
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visibleInvoices = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);
  const employees = [...new Set(invoices.map((invoice) => invoice.employee).filter((name) => name !== "—"))].sort((a, b) => a.localeCompare(b, locale));
  const methods = [...new Set(invoices.flatMap((invoice) => invoice.methods))].sort();
  const invoiceStatuses = [...new Set(invoices.map((invoice) => invoice.status))].sort();
  const fulfillmentStatuses = [...new Set(invoices.map((invoice) => invoice.fulfillmentStatus))].sort();

  function chooseSort(column: typeof sortBy) {
    if (sortBy === column) setSortDirection((current) => current === "asc" ? "desc" : "asc");
    else { setSortBy(column); setSortDirection("desc"); }
  }

  function exportCsv() {
    const columns = ["Invoice", "Customer", "Phone", "Branch", "Sales employee", "Date", "Due date", "Items", "Subtotal", "Discount", "Tax", "Total", "Paid", "Balance", "Payment method", "Payment status", "Fulfillment status", "Invoice status"];
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const rows = filtered.map((invoice) => [
      invoice.number, invoice.customer, invoice.phone, invoice.branch, invoice.employee, invoice.date, invoice.dueAt,
      String(invoice.itemCount), invoice.subtotal, invoice.discount, invoice.tax, invoice.total, invoice.paid,
      invoice.balance, invoice.methods.map((method) => t(method)).join(", ") || "—", paymentStatus(invoice), invoice.fulfillmentStatus, invoice.status,
    ]);
    const csv = [columns, ...rows].map((row) => row.map(escape).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "loqman-invoices.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const currency = (amount: string, currencyCode: string) => new Intl.NumberFormat(locale, { style: "currency", currency: currencyCode }).format(Number(amount));
  const dateLabel = (date: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));

  return (
    <div className="invoice-list">
      <div className="invoice-filter-bar">
        <label className="table-search"><Search size={15}/><input aria-label={t("Search invoices")} placeholder={t("Search invoice, customer, phone or SKU")} value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }}/></label>
        <select aria-label={t("Payment status")} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          {["ALL", "UNPAID", "PARTIALLY_PAID", "OVERDUE", "PAID", "PARTIALLY_REFUNDED", "REFUNDED"].map((item) => <option key={item} value={item}>{t(item === "ALL" ? "All payment statuses" : item)}</option>)}
        </select>
        <select aria-label={t("Invoice status")} value={invoiceStatus} onChange={(event) => { setInvoiceStatus(event.target.value); setPage(1); }}>
          <option value="ALL">{t("All invoice statuses")}</option>{invoiceStatuses.map((item) => <option key={item} value={item}>{t(item)}</option>)}
        </select>
        <select aria-label={t("Fulfillment status")} value={fulfillmentStatus} onChange={(event) => { setFulfillmentStatus(event.target.value); setPage(1); }}>
          <option value="ALL">{t("All fulfillment statuses")}</option>{fulfillmentStatuses.map((item) => <option key={item} value={item}>{t(item)}</option>)}
        </select>
        <select aria-label={t("Payment method")} value={paymentMethod} onChange={(event) => { setPaymentMethod(event.target.value); setPage(1); }}>
          <option value="ALL">{t("All payment methods")}</option>{methods.map((item) => <option key={item} value={item}>{t(item)}</option>)}
        </select>
        <select aria-label={t("Sales employee")} value={employee} onChange={(event) => { setEmployee(event.target.value); setPage(1); }}>
          <option value="ALL">{t("All employees")}</option>{employees.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select aria-label={t("Branch")} value={branchId} onChange={(event) => { setBranchId(event.target.value); setPage(1); }}>
          <option value="ALL">{t("All accessible branches")}</option>
          {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
        </select>
        <label className="invoice-date-filter"><span>{t("From")}</span><input aria-label={t("From date")} type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(1); }}/></label>
        <label className="invoice-date-filter"><span>{t("To")}</span><input aria-label={t("To date")} type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(1); }}/></label>
        <button className="secondary-button action-button" type="button" onClick={exportCsv} disabled={!filtered.length}><FileSpreadsheet size={15}/>{t("Export CSV")}</button>
      </div>
      <div className="invoice-results-count">{filtered.length} {t(filtered.length === 1 ? "invoice" : "invoices")}</div>
      {filtered.length ? <div className="table-wrap">
        <table className="data-table invoice-table">
          <thead><tr>{["Invoice", "Customer", "Branch", "Sales employee", "Date", "Due date", "Items", "Subtotal", "Discount", "Tax", "Total", "Paid", "Balance", "Payment method", "Payment status", "Fulfillment status", "Invoice status", ""].map((column) => {
            const sortColumn = column === "Invoice" ? "number" : column === "Customer" ? "customer" : column === "Date" ? "date" : column === "Total" ? "total" : column === "Balance" ? "balance" : null;
            return <th key={column}>{sortColumn ? <button type="button" className="invoice-sort-button" onClick={() => chooseSort(sortColumn)}>{t(column)}{sortBy === sortColumn ? sortDirection === "asc" ? " ↑" : " ↓" : ""}</button> : t(column)}</th>;
          })}</tr></thead>
          <tbody>{visibleInvoices.map((invoice) => {
            const payStatus = paymentStatus(invoice);
            return <tr key={invoice.id}>
              <td><Link className="invoice-number-link" href={`/invoices/${invoice.id}`}>{invoice.number}<ArrowUpRight size={13}/></Link></td>
              <td>{invoice.customer}<small className="invoice-cell-detail">{invoice.phone}</small></td>
              <td>{invoice.branch}</td><td>{invoice.employee}</td><td>{dateLabel(invoice.date)}</td><td>{invoice.dueAt || "—"}</td><td>{invoice.itemCount}</td>
              <td>{currency(invoice.subtotal, invoice.currencyCode)}</td><td>{currency(invoice.discount, invoice.currencyCode)}</td><td>{currency(invoice.tax, invoice.currencyCode)}</td>
              <td><strong>{currency(invoice.total, invoice.currencyCode)}</strong></td><td>{currency(invoice.paid, invoice.currencyCode)}</td>
              <td className={Number(invoice.balance) > 0 ? "invoice-balance-open" : ""}>{currency(invoice.balance, invoice.currencyCode)}</td><td>{invoice.methods.map((method) => t(method)).join(", ") || "—"}</td>
              <td><span className={`invoice-status-badge ${payStatus.toLowerCase()}`}>{t(payStatus)}</span></td>
              <td><span className="invoice-status-badge fulfillment">{t(invoice.fulfillmentStatus)}</span></td>
              <td><span className="invoice-status-badge issued">{t(invoice.status)}</span></td>
              <td><Link className="secondary-button invoice-open-link" href={`/invoices/${invoice.id}`}>{t("Open")}</Link></td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <div className="empty-state">{t("No invoices match these filters.")}</div>}
      {sorted.length > pageSize && <div className="table-pagination"><span>{t("Showing")} {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, sorted.length)} {t("of")} {sorted.length}</span><div>
        <button type="button" className="icon-button" aria-label={t("Previous page")} disabled={safePage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>‹</button>
        <span>{t("Page")} {safePage} / {pageCount}</span>
        <button type="button" className="icon-button" aria-label={t("Next page")} disabled={safePage >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>›</button>
      </div></div>}
      <p className="invoice-list-note">{t("Payment status is calculated from recorded transactions and the current outstanding balance.")}</p>
    </div>
  );
}

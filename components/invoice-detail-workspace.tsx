"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Printer, ReceiptText, RotateCcw, Trash2, X } from "lucide-react";
import { allocateCustomerCreditAction, recordCustomerAdvanceAction, recordInvoicePaymentAction, reverseInvoicePaymentAction, updateInvoiceDueDateAction } from "@/app/invoice-actions";
import { clearManualInvoiceCostTotalAction, linkPendingSaleItemProductAction, recordManualInvoiceCostTotalAction, resolvePendingSaleItemDetailsAction, updateSaleAttributionAction } from "@/app/erp-fixes-actions";
import { useI18n } from "@/components/language-provider";

type PaymentLine = { method: string; amount: string; reference: string; bankAccountId: string };
type InvoiceItem = {
  id: string;
  name: string;
  sku: string;
  productType: string;
  variantSku: string | null;
  quantity: number;
  unitPrice: string;
  discount: string;
  tax: string;
  total: string;
  cost: string | null;
  isCustomPending: boolean;
  pendingSupplierId: string | null;
  pendingCategory: string | null;
  productId: string | null;
  pendingProductType: string | null;
  manufacturer: string | null;
  specifications: { key: string; value: string }[];
};
type InvoicePayment = {
  id: string;
  method: string;
  amount: string;
  reference: string | null;
  notes: string | null;
  paidAt: string;
  recordedBy: string;
  reversed: boolean;
  reversalReason: string | null;
  creditAllocation: { creditId: string; amount: string } | null;
};
type BankAccount = { id: string; name: string; bankName: string | null; accountLastFour: string | null; currencyCode: string };
type CustomerCredit = { id: string; amount: string; balance: string; method: string; reference: string | null; receivedAt: string };

function amountToMinorUnits(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return 0n;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function minorUnitsToAmount(value: bigint) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

export function InvoiceDetailWorkspace({ invoice, canRecordPayment, canReversePayment, canManageCredit, paymentMethods, bankAccounts, credits, canViewCosts, canResolvePendingCosts, canRecordInvoiceCost, canLinkPendingProducts, canReassignAttribution = false, attributionEmployees = [], suppliers, catalogProducts }: {
  invoice: {
    id: string;
    number: string;
    date: string;
    dueAt: string;
    currencyCode: string;
    status: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    branch: { name: string; address: string | null; phone: string | null };
    employee: string;
    customer: { name: string; id: string | null; phone: string | null; email: string | null; address: string | null; city: string | null } | null;
    subtotal: string;
    discount: string;
    tax: string;
    total: string;
    recordedCost: string;
    manualCostTotal: string | null;
    grossProfitEstimate: string | null;
    paid: string;
    balance: string;
    items: InvoiceItem[];
    payments: InvoicePayment[];
    returns: { number: string; creditNoteNumber: string | null; status: string; amount: string; createdAt: string; reason: string }[];
    opticalOrder: { id: string; number: string; status: string; expectedAt: string | null } | null;
  };
  canRecordPayment: boolean;
  canReversePayment: boolean;
  canManageCredit: boolean;
  paymentMethods: string[];
  bankAccounts: BankAccount[];
  credits: CustomerCredit[];
  canViewCosts: boolean;
  canResolvePendingCosts: boolean;
  canRecordInvoiceCost: boolean;
  canLinkPendingProducts: boolean;
  canReassignAttribution?: boolean;
  attributionEmployees?: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  catalogProducts: { id: string; name: string; sku: string; productType: string }[];
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<PaymentLine[]>([{ method: paymentMethods[0] ?? "CASH", amount: "", reference: "", bankAccountId: "" }]);
  const [dueAt, setDueAt] = useState(invoice.dueAt);
  const [dueDateBusy, setDueDateBusy] = useState(false);
  const [costEntryMode, setCostEntryMode] = useState<"ITEMS" | "TOTAL">(invoice.manualCostTotal === null ? "ITEMS" : "TOTAL");
  const [manualCostTotal, setManualCostTotal] = useState(invoice.manualCostTotal ?? "");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advanceMethod, setAdvanceMethod] = useState(paymentMethods[0] ?? "CASH");
  const [advanceBankAccountId, setAdvanceBankAccountId] = useState("");
  const [advanceReference, setAdvanceReference] = useState("");
  const [advanceNotes, setAdvanceNotes] = useState("");
  const [advanceBusy, setAdvanceBusy] = useState(false);
  const [advanceIdempotencyKey, setAdvanceIdempotencyKey] = useState(() => crypto.randomUUID());
  const [allocationAmounts, setAllocationAmounts] = useState<Record<string, string>>({});
  const [allocationKeys, setAllocationKeys] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);
  const [busy, setBusy] = useState(false);
  const formatMoney = (value: string) => new Intl.NumberFormat(locale, { style: "currency", currency: invoice.currencyCode }).format(Number(value));
  const formatDate = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

  function openPaymentForm() {
    setLines([{ method: paymentMethods[0] ?? "CASH", amount: "", reference: "", bankAccountId: "" }]);
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setNotes("");
    setIdempotencyKey(crypto.randomUUID());
    setMessage("");
    setPaymentOpen(true);
  }

  async function submitPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await recordInvoicePaymentAction({
        saleId: invoice.id,
        paymentDate,
        notes,
        idempotencyKey,
        payments: lines,
      });
      if (result.error) {
        setMessageError(true);
        setMessage(t(result.error));
      } else {
        setMessageError(false);
        setMessage(t(result.success ?? "Payment recorded."));
        setPaymentOpen(false);
        router.refresh();
      }
    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : t("The payment could not be recorded."));
    } finally {
      setBusy(false);
    }
  }

  const updateLine = (index: number, patch: Partial<PaymentLine>) => setLines((current) => current.map((line, row) => row === index ? { ...line, ...patch } : line));
  const addLine = () => setLines((current) => current.length >= 4 ? current : [...current, { method: paymentMethods.find((method) => !current.some((line) => line.method === method)) ?? paymentMethods[0] ?? "CASH", amount: "", reference: "", bankAccountId: "" }]);
  const amountEntered = lines.reduce((sum, line) => sum + amountToMinorUnits(line.amount), 0n);
  const outstandingMinorUnits = amountToMinorUnits(invoice.balance);
  const showCostColumn = canViewCosts || canResolvePendingCosts || (canLinkPendingProducts && invoice.items.some((item) => item.isCustomPending));

  async function saveDueDate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDueDateBusy(true);
    setMessage("");
    try {
      const result = await updateInvoiceDueDateAction({ saleId: invoice.id, dueAt });
      setMessageError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Due date saved."));
      if (!result.error) router.refresh();
    } finally {
      setDueDateBusy(false);
    }
  }

  async function recordAdvance(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdvanceBusy(true);
    setMessage("");
    try {
      const result = await recordCustomerAdvanceAction({
        saleId: invoice.id,
        amount: advanceAmount,
        method: advanceMethod,
        bankAccountId: advanceBankAccountId,
        receivedAt: new Date().toISOString().slice(0, 10),
        reference: advanceReference,
        notes: advanceNotes,
        idempotencyKey: advanceIdempotencyKey,
      });
      setMessageError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Advance recorded."));
      if (!result.error) {
        setAdvanceAmount("");
        setAdvanceReference("");
        setAdvanceNotes("");
        setAdvanceIdempotencyKey(crypto.randomUUID());
        router.refresh();
      }
    } finally {
      setAdvanceBusy(false);
    }
  }

  async function allocateCredit(creditId: string) {
    const amount = allocationAmounts[creditId] ?? "";
    const key = allocationKeys[creditId] ?? crypto.randomUUID();
    setAllocationKeys((current) => ({ ...current, [creditId]: key }));
    const result = await allocateCustomerCreditAction({ saleId: invoice.id, creditId, amount, idempotencyKey: key });
    setMessageError(Boolean(result.error));
    setMessage(t(result.error ?? result.success ?? "Credit allocated."));
    if (!result.error) {
      setAllocationAmounts((current) => ({ ...current, [creditId]: "" }));
      setAllocationKeys((current) => ({ ...current, [creditId]: crypto.randomUUID() }));
      router.refresh();
    }
  }

  async function reversePayment(paymentId: string) {
    const reason = window.prompt(t("Enter the reason for reversing this payment"));
    if (!reason?.trim()) return;
    const result = await reverseInvoicePaymentAction({ paymentId, reason });
    setMessageError(Boolean(result.error));
    setMessage(t(result.error ?? result.success ?? "Payment reversed."));
    if (!result.error) router.refresh();
  }

  async function resolvePendingCost(event: React.FormEvent<HTMLFormElement>, item: InvoiceItem) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const result = await resolvePendingSaleItemDetailsAction({
        saleItemId: item.id,
        description: item.name,
        unitCost: String(form.get("unitCost") ?? ""),
        supplierId: String(form.get("supplierId") ?? ""),
        category: item.pendingCategory ?? item.productType,
      });
      setMessageError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Supplier cost recorded."));
      if (!result.error) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function saveManualCostTotal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await recordManualInvoiceCostTotalAction({ saleId: invoice.id, costTotal: manualCostTotal });
      setMessageError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Invoice total cost saved."));
      if (!result.error) {
        setCostEntryMode("TOTAL");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function switchToItemCosts() {
    if (invoice.manualCostTotal === null) {
      setCostEntryMode("ITEMS");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await clearManualInvoiceCostTotalAction({ saleId: invoice.id });
      setMessageError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Invoice total cost cleared."));
      if (!result.error) {
        setCostEntryMode("ITEMS");
        setManualCostTotal("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function linkPendingProduct(event: React.FormEvent<HTMLFormElement>, item: InvoiceItem) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const result = await linkPendingSaleItemProductAction({
        saleItemId: item.id,
        productId: String(form.get("productId") ?? ""),
      });
      setMessageError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Catalog product linked."));
      if (!result.error) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="workspace invoice-detail-workspace">
      <div className="page-heading invoice-detail-heading">
        <div>
          <div className="invoice-print-brand">LOQMAN OPTIQUE<small>{t("Sales invoice")}</small></div>
          <Link className="invoice-back-link" href="/invoices"><ArrowLeft size={15}/>{t("Back to invoices")}</Link>
          <div className="heading-title"><div className="heading-icon"><ReceiptText size={20}/></div><div><h1>{invoice.number}</h1><p>{t("Invoice details and payment history")}</p></div></div>
        </div>
        <div className="invoice-detail-actions">
          <button type="button" className="secondary-button action-button" onClick={() => window.print()}><Printer size={15}/>{t("Print / Save PDF")}</button>
          {canRecordPayment && Number(invoice.balance) > 0 && <button type="button" className="primary-button action-button" onClick={openPaymentForm}><Plus size={15}/>{t("Record payment")}</button>}
        </div>
      </div>

      {message && <div className={messageError ? "invoice-feedback error" : "invoice-feedback success"} role={messageError ? "alert" : "status"}>{message}</div>}

      <section className="invoice-detail-summary">
        <article className="panel invoice-info-panel">
          <h2>{t("Invoice information")}</h2>
          <div className="invoice-status-row">
            <span className="invoice-status-badge issued">{t(invoice.status)}</span>
            <span className={`invoice-status-badge ${invoice.paymentStatus.toLowerCase()}`}>{t(invoice.paymentStatus)}</span>
            <span className="invoice-status-badge fulfillment">{t(invoice.fulfillmentStatus)}</span>
          </div>
          <dl className="invoice-meta-grid">
            <div><dt>{t("Invoice date")}</dt><dd>{formatDate(invoice.date)}</dd></div>
            <div><dt>{t("Due date")}</dt><dd>{invoice.dueAt || t("Not set")}</dd></div>
            <div><dt>{t("Branch")}</dt><dd>{invoice.branch.name}</dd></div>
            <div><dt>{t("Sales employee")}</dt><dd>{invoice.employee}
              {canReassignAttribution && attributionEmployees.length > 0 && <details style={{ marginTop: 4 }}>
                <summary className="text-button">{t("Change attribution")}</summary>
                <form style={{ display: "grid", gap: 6, marginTop: 6, maxWidth: 260 }} onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const employeeId = String(form.get("employeeId") ?? "");
                  const reason = String(form.get("reason") ?? "");
                  if (!employeeId || reason.trim().length < 4) return;
                  void updateSaleAttributionAction({ saleId: invoice.id, employeeId, reason }).then((res) => {
                    setMessageError(Boolean(res.error));
                    setMessage(res.error ?? res.success ?? "");
                    if (!res.error) router.refresh();
                  });
                }}>
                  <select name="employeeId" required defaultValue="">
                    <option value="">{t("Select employee")}</option>
                    {attributionEmployees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                  </select>
                  <input name="reason" required minLength={4} maxLength={300} placeholder={t("Reason (logged in audit)")} />
                  <button type="submit" className="secondary-button">{t("Update attribution")}</button>
                </form>
              </details>}
            </dd></div>
            <div><dt>{t("Customer")}</dt><dd>{invoice.customer?.name ?? t("Walk-in customer")}</dd></div>
            {invoice.customer?.phone && <div><dt>{t("Phone")}</dt><dd>{invoice.customer.phone}</dd></div>}
            {invoice.customer?.email && <div><dt>{t("Email")}</dt><dd>{invoice.customer.email}</dd></div>}
            {(invoice.customer?.address || invoice.customer?.city) && <div><dt>{t("Address")}</dt><dd>{[invoice.customer.address, invoice.customer.city].filter(Boolean).join(", ")}</dd></div>}
            {invoice.branch.address && <div><dt>{t("Branch address")}</dt><dd>{invoice.branch.address}</dd></div>}
          </dl>
        </article>
        <article className="panel invoice-totals-panel">
          <h2>{t("Financial summary")}</h2>
          <div><span>{t("Subtotal")}</span><strong>{formatMoney(invoice.subtotal)}</strong></div>
          <div><span>{t("Discount")}</span><strong>−{formatMoney(invoice.discount)}</strong></div>
          <div><span>{t("Tax")}</span><strong>{formatMoney(invoice.tax)}</strong></div>
          <div className="invoice-total-line"><span>{t("Invoice total")}</span><strong>{formatMoney(invoice.total)}</strong></div>
          <div><span>{t("Total payments received")}</span><strong>{formatMoney(invoice.paid)}</strong></div>
          <div className="invoice-balance-line"><span>{t("Outstanding balance")}</span><strong>{formatMoney(invoice.balance)}</strong></div>
          {(canViewCosts || canRecordInvoiceCost) && <div className="invoice-cost-summary">
            {canViewCosts && <>
              <div><span>{t("Recorded invoice cost (before tax)")}</span><strong>{formatMoney(invoice.manualCostTotal ?? invoice.recordedCost)}</strong></div>
              <div><span>{t("Gross profit estimate")}</span><strong>{invoice.grossProfitEstimate === null ? t("Pending cost") : formatMoney(invoice.grossProfitEstimate)}</strong></div>
              {invoice.manualCostTotal !== null && <small>{t("This is an invoice-level total and is not allocated across individual products.")}</small>}
            </>}
            {canRecordInvoiceCost && <div className="invoice-cost-entry">
              <div className="invoice-cost-mode">
                <button type="button" className={costEntryMode === "ITEMS" ? "secondary-button active" : "secondary-button"} disabled={busy} onClick={() => void switchToItemCosts()}>{t("Enter costs per product")}</button>
                <button type="button" className={costEntryMode === "TOTAL" ? "secondary-button active" : "secondary-button"} disabled={busy} onClick={() => setCostEntryMode("TOTAL")}>{t("Enter one total invoice cost")}</button>
              </div>
              {costEntryMode === "TOTAL" && <form className="invoice-advance-form" onSubmit={(event) => void saveManualCostTotal(event)}>
                <label>{t("Invoice cost before tax")} ({invoice.currencyCode})<input required type="number" min="0" max="999999999999.99" step="0.01" value={manualCostTotal} onChange={(event) => setManualCostTotal(event.target.value)}/></label>
                <small>{t("The entered total is used for invoice earnings and is not split into estimated product costs.")}</small>
                <button className="secondary-button action-button" type="submit" disabled={busy || manualCostTotal === ""}>{busy ? t("Saving...") : t("Save invoice cost total")}</button>
              </form>}
              {costEntryMode === "ITEMS" && <p className="invoice-cell-detail">{t("Record each pending product cost in its invoice line below.")}</p>}
            </div>}
          </div>}
        </article>
      </section>

      {invoice.opticalOrder && <section className="panel invoice-order-card">
        <div><h2>{t("Linked optical order")}</h2><p>{invoice.opticalOrder.number} · {t(invoice.opticalOrder.status)}{invoice.opticalOrder.expectedAt ? ` · ${t("Expected")} ${formatDate(invoice.opticalOrder.expectedAt)}` : ""}</p></div>
        <Link className="secondary-button" href="/orders">{t("Open customer orders")}</Link>
      </section>}

      <section className="panel invoice-items-panel">
        <div className="panel-head"><h2>{t("Invoice items")}</h2><span>{invoice.items.length} {t(invoice.items.length === 1 ? "item" : "items")}</span></div>
        <div className="table-wrap"><table className="data-table">
          <thead><tr>{["Product", "SKU", "Product type", "Quantity", "Unit price", "Discount", "Tax", "Line total", ...(showCostColumn ? ["Cost snapshot"] : [])].map((column) => <th key={column}>{t(column)}</th>)}</tr></thead>
          <tbody>{invoice.items.map((item) => <tr key={item.id}>
            <td>{item.name}{item.variantSku && <small className="invoice-cell-detail">{item.variantSku}</small>}
              {item.pendingCategory === "UNREGISTERED_LENS" && <>
                {item.manufacturer && <small className="invoice-cell-detail">{t("Manufacturer")}: {item.manufacturer}</small>}
                {item.specifications.length > 0 && <small className="invoice-cell-detail">{t("Lens specifications")}: {item.specifications.map(({ key, value }) => `${key}: ${value}`).join(" · ")}</small>}
              </>}
              {item.isCustomPending && <small className="invoice-cell-detail">{t("Supplier cost pending")}</small>}
              {item.pendingCategory === "UNREGISTERED_PRODUCT" && !item.productId && canLinkPendingProducts && <details>
                <summary>{t("Link catalog product")}</summary>
                <form className="invoice-advance-form" onSubmit={(event) => void linkPendingProduct(event, item)}>
                  <label>{t("Catalog product")}<select name="productId" required defaultValue="">
                    <option value="">{t("Select product")}</option>
                    {catalogProducts.filter((product) => product.productType === item.pendingProductType).map((product) => <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>)}
                  </select></label>
                  {!catalogProducts.some((product) => product.productType === item.pendingProductType) && <Link className="text-button" href="/products">{t("No active matching product. Add it to the catalog first.")}</Link>}
                  <button className="secondary-button action-button" type="submit" disabled={busy || !catalogProducts.some((product) => product.productType === item.pendingProductType)}>{t("Link product")}</button>
                </form>
              </details>}
            </td><td>{item.sku}</td><td>{t(item.productType)}</td><td>{item.quantity}</td>
            <td>{formatMoney(item.unitPrice)}</td><td>{formatMoney(item.discount)}</td><td>{formatMoney(item.tax)}</td><td><strong>{formatMoney(item.total)}</strong></td>
            {showCostColumn && <td>{invoice.manualCostTotal !== null
              ? <div><strong>{t("Included in invoice total")}</strong><small className="invoice-cell-detail">{t("This total is not allocated to individual products.")}</small></div>
              : <div>
                {item.isCustomPending
                  ? <><strong>{t("Supplier cost pending")}</strong><small className="invoice-cell-detail">{t("Profit is not final until the supplier cost is recorded.")}</small></>
                  : canViewCosts && item.cost !== null ? <strong>{formatMoney(item.cost)}</strong> : "—"}
                {canResolvePendingCosts && costEntryMode === "ITEMS" && <details>
                  <summary>{t(item.isCustomPending ? "Record supplier cost" : "Edit item cost")}</summary>
                  <form className="invoice-advance-form" onSubmit={(event) => void resolvePendingCost(event, item)}>
                    <label>{t("Supplier")}<select name="supplierId" defaultValue={item.pendingSupplierId ?? ""}>
                      <option value="">{t("Select supplier")}</option>
                      {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                    </select></label>
                    <label>{t("Unit cost")} ({invoice.currencyCode})<input name="unitCost" required type="number" min="0" step="0.01" defaultValue={item.cost ?? ""}/></label>
                    <button className="secondary-button action-button" type="submit" disabled={busy}>{t("Save item cost")}</button>
                  </form>
                </details>}
              </div>}</td>}
          </tr>)}</tbody>
        </table></div>
      </section>

      <section className="panel invoice-payments-panel">
        <div className="panel-head"><div><h2>{t("Payment history")}</h2><p>{t("Payment records are retained and cannot be edited or deleted from this screen.")}</p></div>
          {canRecordPayment && Number(invoice.balance) > 0 && <button type="button" className="primary-button action-button" onClick={openPaymentForm}><Plus size={14}/>{t("Record payment")}</button>}
        </div>
        {invoice.payments.length ? <div className="table-wrap"><table className="data-table">
          <thead><tr>{["Payment date", "Amount", "Payment method", "Reference", "Recorded by", "Notes", "Actions"].map((column) => <th key={column}>{t(column)}</th>)}</tr></thead>
          <tbody>{invoice.payments.map((payment) => <tr key={payment.id}>
            <td>{formatDate(payment.paidAt)}</td><td className={Number(payment.amount) < 0 ? "invoice-refund-amount" : ""}>{formatMoney(payment.amount)}</td>
            <td>{t(payment.method)}{payment.creditAllocation && <small className="invoice-cell-detail">{t("Allocated customer credit")}</small>}</td><td>{payment.reference ?? "—"}</td><td>{payment.recordedBy}</td><td>{payment.reversalReason ?? payment.notes ?? "—"}</td>
            <td>{canReversePayment && Number(payment.amount) > 0 && !payment.reversed && !payment.creditAllocation && <button type="button" className="secondary-button action-button" onClick={() => void reversePayment(payment.id)}><RotateCcw size={14}/>{t("Reverse")}</button>}{payment.reversed && <span className="invoice-status-badge refunded">{t("Reversed")}</span>}</td>
          </tr>)}</tbody>
        </table></div> : <div className="empty-state">{t("No payment transactions have been recorded.")}</div>}
      </section>

      {canManageCredit && invoice.customer && <section className="panel invoice-credit-panel">
        <div className="panel-head"><div><h2>{t("Customer advances and allocations")}</h2><p>{t("Record an advance now, or explicitly apply an existing advance to this invoice.")}</p></div></div>
        <form className="invoice-advance-form" onSubmit={recordAdvance}>
          <div className="field"><label htmlFor="advance-amount">{t("Advance amount")}</label><input id="advance-amount" required type="number" min="0.01" step="0.01" value={advanceAmount} onChange={(event) => setAdvanceAmount(event.target.value)} placeholder="0.00"/></div>
          <div className="field"><label htmlFor="advance-method">{t("Payment method")}</label><select id="advance-method" value={advanceMethod} onChange={(event) => { setAdvanceMethod(event.target.value); setAdvanceBankAccountId(""); }}>{paymentMethods.map((method) => <option key={method} value={method}>{t(method)}</option>)}</select></div>
          {advanceMethod !== "CASH" && <div className="field"><label htmlFor="advance-bank-account">{t("Receiving bank account")}</label><select id="advance-bank-account" required value={advanceBankAccountId} onChange={(event) => setAdvanceBankAccountId(event.target.value)}><option value="">{t("Select bank account")}</option>{bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.accountLastFour ? ` · •••• ${account.accountLastFour}` : ""}</option>)}</select></div>}
          <div className="field"><label htmlFor="advance-reference">{t("Reference")}</label><input id="advance-reference" maxLength={100} value={advanceReference} onChange={(event) => setAdvanceReference(event.target.value)}/></div>
          <div className="field"><label htmlFor="advance-notes">{t("Notes")}</label><input id="advance-notes" maxLength={500} value={advanceNotes} onChange={(event) => setAdvanceNotes(event.target.value)}/></div>
          <button type="submit" className="primary-button action-button" disabled={advanceBusy || !advanceAmount || (advanceMethod !== "CASH" && !advanceBankAccountId)}>{advanceBusy ? t("Saving...") : t("Record customer advance")}</button>
        </form>
        {credits.length ? <div className="table-wrap"><table className="data-table"><thead><tr>{["Date", "Method", "Reference", "Original amount", "Available credit", "Apply amount", ""].map((column) => <th key={column}>{t(column)}</th>)}</tr></thead><tbody>
          {credits.map((credit) => <tr key={credit.id}><td>{formatDate(credit.receivedAt)}</td><td>{t(credit.method)}</td><td>{credit.reference ?? "—"}</td><td>{formatMoney(credit.amount)}</td><td>{formatMoney(credit.balance)}</td><td><input aria-label={t("Allocation amount")} type="number" min="0.01" max={Math.min(Number(credit.balance), Number(invoice.balance))} step="0.01" value={allocationAmounts[credit.id] ?? ""} onChange={(event) => setAllocationAmounts((current) => ({ ...current, [credit.id]: event.target.value }))}/></td><td><button type="button" className="secondary-button action-button" disabled={!allocationAmounts[credit.id]} onClick={() => void allocateCredit(credit.id)}>{t("Apply credit")}</button></td></tr>)}
        </tbody></table></div> : <div className="empty-state">{t("No unapplied customer advances are available for this invoice.")}</div>}
      </section>}

      {canRecordPayment && Number(invoice.balance) > 0 && <form className="panel invoice-due-date-form" onSubmit={saveDueDate}>
        <div><h2>{t("Payment due date")}</h2><p>{t("Overdue status is calculated automatically when the due date passes and a balance remains.")}</p></div>
        <label><span>{t("Due date")}</span><input type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)}/></label>
        <button type="submit" className="secondary-button action-button" disabled={dueDateBusy}>{dueDateBusy ? t("Saving...") : t("Save due date")}</button>
      </form>}

      {invoice.returns.length > 0 && <section className="panel invoice-returns-panel">
        <div className="panel-head"><h2>{t("Returns and refunds")}</h2><Link className="secondary-button" href="/returns">{t("Open returns")}</Link></div>
        <div className="table-wrap"><table className="data-table"><thead><tr>{["Return", "Credit note", "Date", "Status", "Reason", "Refund amount"].map((column) => <th key={column}>{t(column)}</th>)}</tr></thead>
          <tbody>{invoice.returns.map((item) => <tr key={item.number}><td>{item.number}</td><td>{item.creditNoteNumber ?? "—"}</td><td>{formatDate(item.createdAt)}</td><td>{t(item.status)}</td><td>{item.reason}</td><td>{formatMoney(item.amount)}</td></tr>)}</tbody></table></div>
      </section>}

      {paymentOpen && <div className="invoice-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setPaymentOpen(false); }}>
        <section className="invoice-payment-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-payment-title">
          <div className="invoice-modal-heading"><div><h2 id="invoice-payment-title">{t("Record invoice payment")}</h2><p>{invoice.number} · {invoice.customer?.name ?? t("Walk-in customer")}</p></div>
            <button type="button" className="icon-button" aria-label={t("Close")} onClick={() => setPaymentOpen(false)} disabled={busy}><X size={16}/></button>
          </div>
          <div className="invoice-payment-balance"><span>{t("Current outstanding balance")}</span><strong>{formatMoney(invoice.balance)}</strong></div>
          {paymentOpen && message && <p className={messageError ? "form-error" : "form-success"} role={messageError ? "alert" : "status"}>{message}</p>}
          {!paymentMethods.length && <p className="form-error">{t("Configure at least one payment method for this branch before collecting payment.")}</p>}
          <form onSubmit={submitPayment}>
            <div className="field"><label htmlFor="invoice-payment-date">{t("Payment date")}</label><input id="invoice-payment-date" required type="date" value={paymentDate} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setPaymentDate(event.target.value)}/></div>
            <div className="invoice-payment-lines">
              {lines.map((line, index) => <div className="invoice-payment-line" key={index}>
                <label><span>{t("Payment method")}</span><select value={line.method} onChange={(event) => updateLine(index, { method: event.target.value })}>{paymentMethods.map((method) => <option value={method} key={method}>{t(method)}</option>)}</select></label>
                <label><span>{t("Amount")}</span><input required type="number" min="0.01" step="0.01" max={invoice.balance} value={line.amount} onChange={(event) => updateLine(index, { amount: event.target.value })} placeholder="0.00"/></label>
                <label><span>{t("Payment reference")}</span><input value={line.reference} maxLength={100} onChange={(event) => updateLine(index, { reference: event.target.value })} placeholder={t("Optional")}/></label>
                {line.method !== "CASH" && <label><span>{t("Bank account")}</span><select value={line.bankAccountId} onChange={(event) => updateLine(index, { bankAccountId: event.target.value })}><option value="">{t("Not linked")}</option>{bankAccounts.map((account) => <option value={account.id} key={account.id}>{account.name}{account.accountLastFour ? ` · •••• ${account.accountLastFour}` : ""}</option>)}</select></label>}
                <button type="button" className="remove-line" aria-label={t("Remove payment")} disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((_, row) => row !== index))}><Trash2 size={14}/></button>
              </div>)}
            </div>
            <button type="button" className="text-button" disabled={lines.length >= 4 || lines.length >= paymentMethods.length} onClick={addLine}><Plus size={14}/>{t("Add split payment")}</button>
            <div className="invoice-payment-total"><span>{t("Payment total")}</span><strong>{formatMoney(minorUnitsToAmount(amountEntered))}</strong></div>
            <div className="field"><label htmlFor="invoice-payment-notes">{t("Notes")}</label><textarea id="invoice-payment-notes" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("Optional payment notes")}/></div>
            <div className="invoice-modal-actions"><button type="button" className="secondary-button" onClick={() => setPaymentOpen(false)} disabled={busy}>{t("Cancel")}</button>
              <button type="submit" className="primary-button" disabled={busy || !paymentMethods.length || amountEntered <= 0n || amountEntered > outstandingMinorUnits}>{busy ? t("Saving payment...") : t("Save payment")}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}

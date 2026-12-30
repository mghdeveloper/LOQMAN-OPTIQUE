"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, PackageCheck, Plus, RotateCcw } from "lucide-react";
import { getPrescriptionSourceLabel } from "@/lib/prescription-source";
import { requestCustomerReturnAction, transitionCustomerReturnAction } from "@/app/optical-sales-actions";
import { SearchableSelect } from "@/components/searchable-select";

type Sale = {
  id: string;
  number: string;
  customer: string;
  customerId: string;
  opticalOrderId: string | null;
  opticalOrderNumber: string | null;
  branch: string;
  createdAt: string;
  items: { id: string; sku: string; name: string; quantity: number; unitPrice: string; taxAmount: string }[];
};
type ReturnRecord = {
  id: string;
  number: string;
  type: string;
  reason: string;
  status: string;
  refundAmount: string;
  createdAt: string;
  customer: string;
  branch: string;
  saleNumber: string;
  opticalOrderNumber: string | null;
  prescriptionSource?: string | null;
  creditNoteNumber: string | null;
  resolution: string | null;
  items: { id: string; quantity: number; sku: string; name: string; restock: boolean; itemCondition: string }[];
};
type ReturnBankAccount = { id: string; name: string; bankName: string | null; accountLastFour: string | null; currencyCode: string };
type SelectedItem = { saleItemId: string; quantity: number };

const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} MAD`;

export function ReturnsWorkspace({ sales, returns, canManage, canIssueRefunds, bankAccounts }: { sales: Sale[]; returns: ReturnRecord[]; canManage: boolean; canIssueRefunds: boolean; bankAccounts: ReturnBankAccount[] }) {
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restock, setRestock] = useState<Record<string, string[]>>({});
  const [refundMethods, setRefundMethods] = useState<Record<string, string>>({});
  const [refundBankAccounts, setRefundBankAccounts] = useState<Record<string, string>>({});
  const router = useRouter();

  async function run<T extends object>(action: (input: T) => Promise<{ error?: string; success?: string }>, input: T) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action(input);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) router.refresh();
    } finally { setBusy(false); }
  }

  return <div className="returns-workspace">
    <div className="workspace-toolbar"><p>Returned goods are never put back into stock automatically. Staff must inspect each line and explicitly mark sellable items before completing a return.</p>{canManage && <button className="primary-button action-button" onClick={() => setCreating(!creating)}><Plus size={16}/>Request return / warranty</button>}</div>
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
    {creating && <ReturnRequestForm sales={sales} busy={busy} onCancel={() => setCreating(false)} onSave={(payload) => run(requestCustomerReturnAction, payload)}/>}
    <div className="return-list">
      {returns.map((record) => <article className="return-card" key={record.id}>
        <div className="return-card-head"><div className="return-icon"><RotateCcw size={17}/></div><div className="return-title"><span className="eyebrow">{record.number} · {record.saleNumber}{record.opticalOrderNumber ? ` · ${record.opticalOrderNumber}` : ""} · {record.branch}</span><h2>{record.customer}</h2><p>{record.type} · {new Date(record.createdAt).toLocaleDateString()}{record.creditNoteNumber ? ` · Credit note ${record.creditNoteNumber}` : ""}</p></div><span className={`status-pill status-${record.status.toLowerCase()}`}>{record.status}</span></div>
        <div className="return-reason"><strong>Reason</strong><p>{record.reason}</p>{record.prescriptionSource && <p><small>Prescription source: <strong>{getPrescriptionSourceLabel(record.prescriptionSource)}</strong></small></p>}</div>
        <div className="return-items">{record.items.map((item) => <div key={item.id}><span>{item.sku} · {item.name} × {item.quantity}</span><span>{record.status === "COMPLETED" ? item.itemCondition.replaceAll("_", " ") : "Inspection pending"}</span></div>)}</div>
        {Number(record.refundAmount) > 0 && <div className="return-refund">Requested refund: <strong>{money(record.refundAmount)}</strong></div>}
        {record.resolution && <p className="return-resolution">Resolution: {record.resolution}</p>}
        {canManage && record.status === "REQUESTED" && <div className="return-actions"><button className="secondary-button action-button" disabled={busy} onClick={() => void run(transitionCustomerReturnAction, { returnId: record.id, status: "APPROVED", restockItemIds: [], note: "Return approved for inspection." })}><CheckCircle2 size={15}/>Approve for inspection</button><button className="text-button text-danger" disabled={busy} onClick={() => void run(transitionCustomerReturnAction, { returnId: record.id, status: "REJECTED", restockItemIds: [], note: "Return request rejected." })}>Reject</button></div>}
        {canManage && record.status === "APPROVED" && <div className="return-completion">
          <strong><PackageCheck size={15}/>Inspection: select only sellable items to restock</strong>
          {record.items.map((item) => <label key={item.id}><input type="checkbox" checked={(restock[record.id] ?? []).includes(item.id)} onChange={(event) => setRestock((current) => ({ ...current, [record.id]: event.target.checked ? [...(current[record.id] ?? []), item.id] : (current[record.id] ?? []).filter((id) => id !== item.id) }))}/>{item.sku} · {item.name} · qty {item.quantity}</label>)}
          {Number(record.refundAmount) > 0 && <div className="return-refund-options">
            <label>Refund disposition<select value={refundMethods[record.id] ?? "CASH"} onChange={(event) => { setRefundMethods((current) => ({ ...current, [record.id]: event.target.value })); setRefundBankAccounts((current) => ({ ...current, [record.id]: "" })); }}><option value="CASH">Cash refund</option><option value="BANK_TRANSFER">Bank transfer refund</option><option value="CUSTOMER_CREDIT">Customer store credit</option></select></label>
            {(refundMethods[record.id] ?? "CASH") === "BANK_TRANSFER" && <label>Refund bank account<select required value={refundBankAccounts[record.id] ?? ""} onChange={(event) => setRefundBankAccounts((current) => ({ ...current, [record.id]: event.target.value }))}><option value="">Select account</option>{bankAccounts.map((account) => <option value={account.id} key={account.id}>{account.name}{account.accountLastFour ? ` · •••• ${account.accountLastFour}` : ""} · {account.currencyCode}</option>)}</select></label>}
          </div>}
          {canIssueRefunds && <button className="primary-button action-button" disabled={busy || ((refundMethods[record.id] ?? "CASH") === "BANK_TRANSFER" && Number(record.refundAmount) > 0 && !refundBankAccounts[record.id])} onClick={() => void run(transitionCustomerReturnAction, { returnId: record.id, status: "COMPLETED", restockItemIds: restock[record.id] ?? [], note: "Inspection completed. Restock selected sellable items only.", refundMethod: refundMethods[record.id] ?? "CASH", bankAccountId: refundBankAccounts[record.id] ?? "" })}>Complete inspection & issue credit note</button>}
          {!canIssueRefunds && <p className="form-error">Customer refund permission is required to complete the return and issue its credit note.</p>}
        </div>}
      </article>)}
      {!returns.length && <div className="empty-inline"><AlertTriangle size={18}/>No return or warranty requests are recorded.</div>}
    </div>
  </div>;
}

function ReturnRequestForm({ sales, busy, onCancel, onSave }: {
  sales: Sale[];
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: Parameters<typeof requestCustomerReturnAction>[0]) => void;
}) {
  const [saleId, setSaleId] = useState("");
  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
  const selectedSale = sales.find((sale) => sale.id === saleId);
  function updateItem(saleItemId: string, quantity: number, checked: boolean) {
    setSelectedItems((current) => {
      const other = current.filter((item) => item.saleItemId !== saleItemId);
      return checked && quantity > 0 ? [...other, { saleItemId, quantity }] : other;
    });
  }
  return <form className="return-request-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      saleId,
      orderId: selectedSale?.opticalOrderId ?? undefined,
      type: String(form.get("type") ?? "RETURN"),
      reason: String(form.get("reason") ?? ""),
      refundAmount: String(form.get("refundAmount") ?? "0"),
      items: selectedItems,
    });
  }}>
    <div className="prescription-form-head"><div><span className="eyebrow">CUSTOMER SERVICE</span><h3>Register an after-sales request</h3></div><button type="button" className="text-button" onClick={onCancel}>Close</button></div>
    <div className="prescription-form-grid">
      <label className="span-two">Original sale / optical order<SearchableSelect ariaLabel="Original sale or optical order" searchPlaceholder="Search invoice or customer" required placeholder="Select invoice" value={saleId} options={sales.map((sale) => ({ value: sale.id, label: `${sale.number}${sale.opticalOrderNumber ? ` · ${sale.opticalOrderNumber}` : ""} · ${sale.customer} · ${new Date(sale.createdAt).toLocaleDateString()}` }))} onChange={(value) => { setSaleId(value); setSelectedItems([]); }}/></label>
      <label>Request type<SearchableSelect ariaLabel="Request type" name="type" defaultValue="RETURN" options={[{ value: "RETURN", label: "Product return" }, { value: "WARRANTY", label: "Warranty claim" }, { value: "REPAIR", label: "Repair" }, { value: "COMPLAINT", label: "Complaint" }]}/></label>
      <label>Refund amount (MAD)<input name="refundAmount" type="number" min="0" step="0.01" defaultValue="0"/></label>
      <label className="span-two">Reason<textarea name="reason" required minLength={4} rows={2}/></label>
    </div>
    {selectedSale && <fieldset className="return-item-picker"><legend>Products from {selectedSale.number}</legend>{selectedSale.items.map((item) => {
      const selected = selectedItems.find((candidate) => candidate.saleItemId === item.id);
      return <div className="return-item-option" key={item.id}><label><input type="checkbox" checked={Boolean(selected)} onChange={(event) => updateItem(item.id, 1, event.target.checked)}/><span>{item.sku} · {item.name} · sold {item.quantity}</span></label>{selected && <input aria-label="Return quantity" type="number" min="1" max={item.quantity} value={selected.quantity} onChange={(event) => updateItem(item.id, Math.min(item.quantity, Math.max(1, Number(event.target.value) || 1)), true)}/>}</div>;
    })}</fieldset>}
    <div className="prescription-form-actions"><button type="button" className="secondary-button" onClick={onCancel}>Cancel</button><button className="primary-button action-button" disabled={busy || !selectedSale || !selectedItems.length}>Record request</button></div>
  </form>;
}

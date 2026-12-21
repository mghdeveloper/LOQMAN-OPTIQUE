"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, FlaskConical, Plus, Save } from "lucide-react";
import { SearchableSelect } from "@/components/searchable-select";
import {
  createLabJobAction,
  createOpticalOrderAction,
  recordOpticalOrderPaymentAction,
  transitionOpticalOrderAction,
  updateLabJobAction,
} from "@/app/optical-sales-actions";

type Branch = { id: string; label: string };
type Customer = { id: string; label: string };
type Employee = { id: string; label: string; branchId: string };
type CatalogItem = { id: string; sku: string; name: string; price: string; variants: { id: string; sku: string; color: string | null; size: string | null; price: string | null }[] };
type PrescriptionOption = { id: string; customerId: string; label: string };
type LabQualityCheck = { prescriptionVerified: boolean; rightLeftVerified: boolean; markingsVerified: boolean; edgingAndFitVerified: boolean; opticalQualityPassed: boolean; physicalQualityPassed: boolean; notes: string };
type LabJob = { id: string; number: string; status: string; cost: string; dueDate: string | null; trackingNumber: string | null; lensSpecifications: string; qualityCheck: LabQualityCheck | null; events: { id: string; status: string; note: string | null; createdAt: string }[] };
type Order = {
  id: string;
  number: string;
  status: string;
  total: string;
  deposit: string;
  paidAmount: string;
  expectedAt: string | null;
  createdAt: string;
  branch: string;
  customer: string;
  customerId: string;
  prescriptionId: string | null;
  notes: string | null;
  items: { id: string; description: string; quantity: number; unitPrice: string }[];
  events: { id: string; status: string; description: string | null; createdAt: string }[];
  payments: { id: string; amount: string; method: string; createdAt: string }[];
  labJob: LabJob | null;
};
type Line = { key: number; productId: string; variantId: string; description: string; quantity: number; unitPrice: string };

const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} MAD`;
const orderNext: Record<string, string[]> = {
  NEW: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["WAITING_FOR_LENSES", "IN_LABORATORY", "CANCELLED"],
  WAITING_FOR_LENSES: ["IN_LABORATORY", "CANCELLED"], IN_LABORATORY: ["QUALITY_CONTROL", "CANCELLED"],
  QUALITY_CONTROL: ["READY", "IN_LABORATORY", "CANCELLED"], READY: ["CUSTOMER_NOTIFIED", "DELIVERED"],
  CUSTOMER_NOTIFIED: ["DELIVERED"], DELIVERED: [], CANCELLED: [],
};
const labNext: Record<string, string[]> = {
  NEW: ["PREPARING", "SENT", "CANCELLED"],
  PREPARING: ["SENT", "CANCELLED"],
  SENT: ["ACCEPTED", "IN_PRODUCTION", "CANCELLED"],
  ACCEPTED: ["IN_PRODUCTION", "CANCELLED"],
  IN_PRODUCTION: ["SHIPPED", "REMAKE", "CANCELLED"],
  SHIPPED: ["RECEIVED", "REMAKE"],
  RECEIVED: ["QUALITY_CONTROL", "REMAKE"],
  QUALITY_CONTROL: ["READY", "REMAKE"],
  REMAKE: ["SENT", "IN_PRODUCTION", "CANCELLED"],
  READY: [],
  CANCELLED: [],
};

export function OpticalOrderWorkspace({
  orders,
  branches,
  customers,
  employees,
  products,
  prescriptions,
  canCreate,
  view,
}: {
  orders: Order[];
  branches: Branch[];
  customers: Customer[];
  employees: Employee[];
  products: CatalogItem[];
  prescriptions: PrescriptionOption[];
  canCreate: boolean;
  view: "orders" | "laboratory";
}) {
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paymentOrder, setPaymentOrder] = useState("");
  const [labOrder, setLabOrder] = useState("");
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

  return <div className="optical-orders-workspace">
    {view === "orders" && <div className="workspace-toolbar"><p>Prescription values are snapshotted when an order is created, so later clinical edits do not change the order.</p>{canCreate && <button className="primary-button action-button" onClick={() => setCreating(!creating)}><Plus size={16}/>New optical order</button>}</div>}
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
    {creating && <OrderForm branches={branches} customers={customers} employees={employees} products={products} prescriptions={prescriptions} busy={busy} onCancel={() => setCreating(false)} onSave={(payload) => run(createOpticalOrderAction, payload)} />}
    <div className="optical-order-list">
      {orders.filter((order) => view === "orders" || Boolean(order.labJob)).map((order) => <article className="optical-order-card" key={order.id}>
        <div className="optical-order-head"><div className="order-number-icon"><ClipboardList size={18}/></div><div className="order-title"><span className="eyebrow">{order.number} · {order.branch}</span><h2>{order.customer}</h2><p>{new Date(order.createdAt).toLocaleDateString()} · expected {order.expectedAt ? new Date(order.expectedAt).toLocaleDateString() : "not set"}</p></div><span className={`status-pill status-${order.status.toLowerCase()}`}>{order.status.replaceAll("_", " ")}</span></div>
        <div className="order-item-list">{order.items.map((item) => <div key={item.id}><span>{item.description} × {item.quantity}</span><strong>{money(Number(item.unitPrice) * item.quantity)}</strong></div>)}</div>
        <div className="order-total-row"><span>Total · paid · balance</span><strong>{money(order.total)} · {money(order.paidAmount)} · {money(Math.max(0, Number(order.total) - Number(order.paidAmount)))}</strong></div>
        {order.notes && <p className="order-note">{order.notes}</p>}
        <div className="order-actions">
          {canCreate && orderNext[order.status]?.length > 0 && <form onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void run(transitionOpticalOrderAction, { orderId: order.id, status: String(form.get("status")) as Parameters<typeof transitionOpticalOrderAction>[0]["status"], note: String(form.get("note") ?? "") });
          }}><SearchableSelect ariaLabel="Order status" name="status" defaultValue={orderNext[order.status][0]} options={orderNext[order.status].map((status) => ({ value: status, label: status.replaceAll("_", " ") }))}/><input name="note" placeholder="Update note (optional)"/><button className="secondary-button action-button" disabled={busy}>Update status</button></form>}
          {canCreate && !["DELIVERED", "CANCELLED"].includes(order.status) && Number(order.total) > Number(order.paidAmount) && <button className="text-button" onClick={() => setPaymentOrder(paymentOrder === order.id ? "" : order.id)}>Record payment</button>}
          {canCreate && ["CONFIRMED", "WAITING_FOR_LENSES", "IN_LABORATORY"].includes(order.status) && !order.labJob && <button className="text-button" onClick={() => setLabOrder(labOrder === order.id ? "" : order.id)}><FlaskConical size={14}/>Send to laboratory</button>}
        </div>
        {paymentOrder === order.id && <form className="inline-edit-form" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(recordOpticalOrderPaymentAction, { orderId: order.id, amount: String(form.get("amount")), method: String(form.get("method")), reference: String(form.get("reference") ?? "") });
          setPaymentOrder("");
        }}><input name="amount" required type="number" min="0.01" step="0.01" max={(Number(order.total) - Number(order.paidAmount)).toFixed(2)} placeholder="Amount"/><SearchableSelect ariaLabel="Payment method" name="method" defaultValue="CASH" options={[{ value: "CASH", label: "Cash" }, { value: "CARD", label: "Card" }, { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "DIGITAL", label: "Digital payment" }]}/><input name="reference" placeholder="Reference"/><button className="primary-button action-button" disabled={busy}>Save payment</button></form>}
        {labOrder === order.id && <LabJobForm orderId={order.id} busy={busy} onCancel={() => setLabOrder("")} onSave={(payload) => run(createLabJobAction, payload)}/>}
        {order.labJob && <LabJobCard job={order.labJob} busy={busy} canEdit={canCreate} onSave={(payload) => run(updateLabJobAction, payload)}/>}
        <details className="order-history"><summary>Order timeline · {order.events.length}</summary>{order.events.map((event) => <p key={event.id}><strong>{event.status.replaceAll("_", " ")}</strong> · {new Date(event.createdAt).toLocaleString()}{event.description ? ` · ${event.description}` : ""}</p>)}</details>
        {order.payments.length > 0 && <div className="order-payment-list"><strong>Payments</strong>{order.payments.map((payment) => <span key={payment.id}>{money(payment.amount)} · {payment.method} · {new Date(payment.createdAt).toLocaleDateString()}</span>)}</div>}
      </article>)}
    </div>
    {!orders.some((order) => view === "orders" || Boolean(order.labJob)) && <div className="empty-inline">{view === "laboratory" ? "No laboratory jobs are linked to active optical orders." : "No optical orders have been created yet."}</div>}
  </div>;
}

function OrderForm({
  branches, customers, employees, products, prescriptions, busy, onCancel, onSave,
}: {
  branches: Branch[]; customers: Customer[]; employees: Employee[]; products: CatalogItem[]; prescriptions: PrescriptionOption[];
  busy: boolean; onCancel: () => void;
  onSave: (payload: Parameters<typeof createOpticalOrderAction>[0]) => void;
}) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [prescriptionId, setPrescriptionId] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, productId: "", variantId: "", description: "", quantity: 1, unitPrice: "" }]);
  const nextKey = lines.length + 1;
  const total = lines.reduce((sum, line) => {
    const product = products.find((entry) => entry.id === line.productId);
    const variant = product?.variants.find((entry) => entry.id === line.variantId);
    return sum + (Number(variant?.price ?? product?.price ?? line.unitPrice) || 0) * line.quantity;
  }, 0);
  function updateLine(key: number, patch: Partial<Line>) { setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line)); }
  return <form className="optical-order-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      customerId, branchId, assignedEmployeeId: String(form.get("employeeId") ?? ""), prescriptionId,
      expectedAt: String(form.get("expectedAt") ?? ""), notes: String(form.get("notes") ?? ""),
      deposit: String(form.get("deposit") ?? "0"), depositMethod: String(form.get("depositMethod") ?? "CASH"),
      items: lines.map((line) => ({
        productId: line.productId || undefined,
        variantId: line.variantId || undefined,
        description: line.description || products.find((product) => product.id === line.productId)?.name || "Optical item",
        quantity: line.quantity,
        unitPrice: line.unitPrice || undefined,
      })),
    });
  }}>
    <div className="prescription-form-head"><div><span className="eyebrow">CUSTOMER OPTICAL ORDER</span><h3>Configure the order</h3></div><button type="button" className="text-button" onClick={onCancel}>Close</button></div>
    <div className="prescription-form-grid">
      <label>Branch<SearchableSelect ariaLabel="Branch" required value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))} onChange={setBranchId}/></label>
      <label>Customer<SearchableSelect ariaLabel="Customer" searchPlaceholder="Search customers" required value={customerId} options={customers.map((customer) => ({ value: customer.id, label: customer.label }))} onChange={(value) => { setCustomerId(value); setPrescriptionId(""); }}/></label>
      <label>Assigned employee<SearchableSelect ariaLabel="Assigned employee" name="employeeId" placeholder="Unassigned" value={employeeId} options={[{ value: "", label: "Unassigned" }, ...employees.filter((employee) => employee.branchId === branchId).map((employee) => ({ value: employee.id, label: employee.label }))]} onChange={setEmployeeId}/></label>
      <label>Prescription snapshot<SearchableSelect ariaLabel="Prescription snapshot" placeholder="None selected" value={prescriptionId} options={[{ value: "", label: "None selected" }, ...prescriptions.filter((prescription) => prescription.customerId === customerId).map((prescription) => ({ value: prescription.id, label: prescription.label }))]} onChange={setPrescriptionId}/></label>
      <label>Expected delivery<input type="date" name="expectedAt"/></label>
      <label>Deposit amount<input name="deposit" type="number" min="0" max={total.toFixed(2)} step="0.01" defaultValue="0"/></label>
      <label>Deposit method<SearchableSelect ariaLabel="Deposit method" name="depositMethod" defaultValue="CASH" options={[{ value: "CASH", label: "Cash" }, { value: "CARD", label: "Card" }, { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "DIGITAL", label: "Digital" }]}/></label>
      <label className="span-two">Order notes<textarea name="notes" rows={2}/></label>
    </div>
    <div className="order-lines-editor">{lines.map((line) => {
      const product = products.find((entry) => entry.id === line.productId);
      return <div className="order-line-editor" key={line.key}>
        <SearchableSelect ariaLabel="Product or service" placeholder="Custom / service" value={line.productId} options={[{ value: "", label: "Custom / service" }, ...products.map((entry) => ({ value: entry.id, label: `${entry.sku} · ${entry.name}` }))]} onChange={(value) => { const selected = products.find((entry) => entry.id === value); updateLine(line.key, { productId: selected?.id ?? "", variantId: "", description: selected?.name ?? "" }); }}/>
        {product && <SearchableSelect ariaLabel="Product variant" placeholder="Base product" value={line.variantId} options={[{ value: "", label: "Base product" }, ...product.variants.map((variant) => ({ value: variant.id, label: `${variant.sku} · ${[variant.color, variant.size].filter(Boolean).join(" ")}` }))]} onChange={(value) => updateLine(line.key, { variantId: value })}/>}
        {!product && <input value={line.description} onChange={(event) => updateLine(line.key, { description: event.target.value })} placeholder="Service / custom item"/>}
        <input aria-label="Quantity" type="number" min="1" max="100" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: Number(event.target.value) || 1 })}/>
        {!product && <input aria-label="Unit price" type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })} placeholder="Unit price"/>}
        <strong>{money((Number(product?.variants.find((variant) => variant.id === line.variantId)?.price ?? product?.price ?? line.unitPrice) || 0) * line.quantity)}</strong>
        <button type="button" className="icon-button" disabled={lines.length === 1} aria-label="Remove item" onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}>×</button>
      </div>;
    })}<button type="button" className="text-button" onClick={() => setLines((current) => [...current, { key: nextKey, productId: "", variantId: "", description: "", quantity: 1, unitPrice: "" }])}><Plus size={14}/>Add item or service</button></div>
    <div className="order-form-total"><span>Order value</span><strong>{money(total)}</strong></div>
    <div className="prescription-form-actions"><button type="button" className="secondary-button" onClick={onCancel}>Cancel</button><button className="primary-button action-button" disabled={busy || !branchId || !customerId || total === 0}><Save size={15}/>{busy ? "Saving..." : "Create order"}</button></div>
  </form>;
}

function LabJobForm({ orderId, busy, onCancel, onSave }: {
  orderId: string; busy: boolean; onCancel: () => void; onSave: (payload: Parameters<typeof createLabJobAction>[0]) => void;
}) {
  return <form className="inline-edit-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({ orderId, cost: String(form.get("cost") ?? "0"), dueDate: String(form.get("dueDate") ?? ""), lensSpecifications: String(form.get("lensSpecifications") ?? "") });
  }}><input type="hidden" name="orderId" value={orderId}/><input name="cost" type="number" min="0" step="0.01" required placeholder="Lab cost"/><input name="dueDate" type="date"/><input name="lensSpecifications" placeholder="Lens specifications"/><button className="primary-button action-button" disabled={busy}>Create lab job</button><button type="button" className="text-button" onClick={onCancel}>Cancel</button></form>;
}

function LabJobCard({ job, busy, canEdit, onSave }: { job: LabJob; busy: boolean; canEdit: boolean; onSave: (payload: Parameters<typeof updateLabJobAction>[0]) => void }) {
  const nextStatuses = labNext[job.status] ?? [];
  const [statusChoice, setStatusChoice] = useState("");
  const status = nextStatuses.includes(statusChoice) ? statusChoice : nextStatuses[0] ?? "";
  const [qualityCheck, setQualityCheck] = useState<LabQualityCheck>(job.qualityCheck ?? {
    prescriptionVerified: false,
    rightLeftVerified: false,
    markingsVerified: false,
    edgingAndFitVerified: false,
    opticalQualityPassed: false,
    physicalQualityPassed: false,
    notes: "",
  });
  const checkItems: { key: keyof Omit<LabQualityCheck, "notes">; label: string }[] = [
    { key: "prescriptionVerified", label: "Prescription verified against the order" },
    { key: "rightLeftVerified", label: "Right/left lens identity confirmed" },
    { key: "markingsVerified", label: "Lens markings and orientation checked" },
    { key: "edgingAndFitVerified", label: "Edging and frame fit checked" },
    { key: "opticalQualityPassed", label: "Optical quality passed" },
    { key: "physicalQualityPassed", label: "Physical quality passed" },
  ];
  return <section className="lab-job-card">
    <div className="lab-job-heading"><FlaskConical size={16}/><div><strong>{job.number}</strong><span>{job.status.replaceAll("_", " ")} · due {job.dueDate ? new Date(job.dueDate).toLocaleDateString() : "not set"}</span></div></div>
    {canEdit && !["READY", "CANCELLED"].includes(job.status) && <form className="inline-edit-form lab-progress-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      onSave({
        jobId: job.id,
        status,
        trackingNumber: String(form.get("trackingNumber") ?? ""),
        note: String(form.get("note") ?? ""),
        qualityCheck,
      });
    }}>
      <SearchableSelect ariaLabel="Laboratory status" name="status" value={status} options={nextStatuses.map((nextStatus) => ({ value: nextStatus, label: nextStatus.replaceAll("_", " ") }))} onChange={setStatusChoice}/>
      <input name="trackingNumber" defaultValue={job.trackingNumber ?? ""} placeholder="Tracking number"/>
      <input name="note" placeholder="Progress note"/>
      {["QUALITY_CONTROL", "READY"].includes(status) && <fieldset className="lab-quality-checks">
        <legend>Document laboratory quality checks</legend>
        {checkItems.map((item) => <label key={item.key}><input type="checkbox" checked={qualityCheck[item.key]} onChange={(event) => setQualityCheck((current) => ({ ...current, [item.key]: event.target.checked }))}/>{item.label}</label>)}
        <textarea value={qualityCheck.notes} onChange={(event) => setQualityCheck((current) => ({ ...current, notes: event.target.value }))} maxLength={500} placeholder="Quality notes or rework details"/>
      </fieldset>}
      <button className="secondary-button action-button" disabled={busy || (status === "READY" && checkItems.some((item) => !qualityCheck[item.key]))}>Save progress</button>
    </form>}
    {job.qualityCheck && <p className="lab-qc-summary">QC recorded: {checkItems.filter((item) => job.qualityCheck?.[item.key]).length}/{checkItems.length} checks passed{job.qualityCheck.notes ? ` · ${job.qualityCheck.notes}` : ""}</p>}
    <details><summary>Lab timeline · {job.events.length}</summary>{job.events.map((event) => <p key={event.id}><strong>{event.status}</strong> · {new Date(event.createdAt).toLocaleString()}{event.note ? ` · ${event.note}` : ""}</p>)}</details>
  </section>;
}

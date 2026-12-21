"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, ArrowLeftRight, Check, Plus, Send, X } from "lucide-react";
import { createStockTransferAction, transitionStockTransferAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";

type Branch = { id: string; name: string; city: string };
type Product = { id: string; variantId?: string; sku: string; name: string };
type TransferItemProduct = { id: string; sku: string; name: string };
type TransferRow = {
  id: string;
  number: string;
  status: string;
  reason: string;
  requestedAt: string;
  expectedAt: string | null;
  sourceBranch: Branch;
  destinationBranch: Branch;
  requestedByName: string;
  items: { id: string; product: TransferItemProduct; variant: { sku: string } | null; quantityRequested: number; quantityDispatched: number; quantityReceived: number }[];
};
type DraftLine = { productId: string; variantId?: string; quantity: number };
const productKey = (item: { id: string; variantId?: string }) => `${item.id}:${item.variantId ?? "base"}`;

export function StockTransferWorkspace({ branches, products, transfers, canApprove }: { branches: Branch[]; products: Product[]; transfers: TransferRow[]; canApprove: boolean }) {
  const [open, setOpen] = useState(false);
  const [sourceBranchId, setSourceBranchId] = useState(branches[0]?.id ?? "");
  const [destinationBranchId, setDestinationBranchId] = useState(branches[1]?.id ?? "");
  const [selectedProductKey, setSelectedProductKey] = useState(products[0] ? productKey(products[0]) : "");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [expectedAt, setExpectedAt] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const router = useRouter();

  async function createTransfer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("create");
    setMessage("");
    try {
      const result = await createStockTransferAction({ sourceBranchId, destinationBranchId, reason, expectedAt, items: lines });
      if (result.error) { setError(true); setMessage(result.error); }
      else {
        setError(false); setMessage(result.success ?? "Transfer created.");
        setOpen(false); setLines([]); setReason(""); setExpectedAt(""); router.refresh();
      }
    } finally { setBusy(""); }
  }

  async function transition(transferId: string, value: "approve" | "reject" | "dispatch" | "receive") {
    setBusy(transferId);
    setMessage("");
    try {
      const result = await transitionStockTransferAction({ transferId, transition: value });
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  if (branches.length < 2) return <div className="empty-state">Two active branches and branch access are required to create stock transfers.</div>;
  return (
    <div className="operations-workspace">
      <div className="operations-toolbar"><div><strong>Inter-branch movement</strong><span>Requests, approvals, dispatch and receipt are tracked through an auditable stock ledger.</span></div><button className="primary-button action-button" onClick={() => setOpen(true)}><Plus size={15}/>New transfer</button></div>
      {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
      {!transfers.length && <div className="empty-state">No stock transfers yet. Create a request to begin the approval and dispatch workflow.</div>}
      <div className="transfer-list">{transfers.map((transfer) => <article className="transfer-card" key={transfer.id}>
        <div className="transfer-card-head"><div className="transfer-identity"><span className="transfer-icon"><ArrowLeftRight size={17}/></span><div><strong>{transfer.number}</strong><span>{new Date(transfer.requestedAt).toLocaleString()} · {transfer.requestedByName}</span></div></div><span className={`status ${transfer.status === "RECEIVED" ? "active" : ["REJECTED","CANCELLED"].includes(transfer.status) ? "alert" : transfer.status === "PENDING_APPROVAL" ? "pending" : "neutral"}`}>{transfer.status.replaceAll("_"," ")}</span></div>
        <div className="transfer-route"><div><span>FROM</span><strong>{transfer.sourceBranch.name}</strong><small>{transfer.sourceBranch.city}</small></div><ArrowLeftRight size={17}/><div><span>TO</span><strong>{transfer.destinationBranch.name}</strong><small>{transfer.destinationBranch.city}</small></div></div>
        <div className="transfer-items">{transfer.items.map((item) => <div key={item.id}><strong>{item.variant?.sku ?? item.product.sku}</strong><span>{item.product.name}{item.variant ? ` · ${item.variant.sku}` : ""}</span><b>{item.quantityRequested} requested · {item.quantityDispatched-item.quantityReceived} in transit · {item.quantityReceived} received</b></div>)}</div>
        <div className="transfer-bottom"><div><span>{transfer.reason}</span>{transfer.expectedAt && <small>Expected {new Date(transfer.expectedAt).toLocaleDateString()}</small>}</div><div className="transfer-actions">
          {transfer.status === "PENDING_APPROVAL" && canApprove && <><button className="secondary-button action-button reject-button" disabled={busy === transfer.id} onClick={() => transition(transfer.id,"reject")}><X size={14}/>Reject</button><button className="primary-button action-button" disabled={busy === transfer.id} onClick={() => transition(transfer.id,"approve")}><Check size={14}/>Approve</button></>}
          {transfer.status === "APPROVED" && <button className="primary-button action-button" disabled={busy === transfer.id} onClick={() => transition(transfer.id,"dispatch")}><Send size={14}/>Confirm dispatch</button>}
          {["DISPATCHED","PARTIALLY_RECEIVED"].includes(transfer.status) && <button className="primary-button action-button" disabled={busy === transfer.id} onClick={() => transition(transfer.id,"receive")}><ArrowDownToLine size={14}/>Receive dispatched stock</button>}
        </div></div>
      </article>)}</div>
      {open && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
        <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="transfer-modal-title">
          <div className="modal-head"><div><h2 id="transfer-modal-title">Request stock transfer</h2><p>Stock leaves the source only after dispatch is confirmed.</p></div><button className="icon-button" aria-label="Close dialog" onClick={() => setOpen(false)}><X size={17}/></button></div>
          <form onSubmit={createTransfer}>
            <div className="modal-fields">
              <div className="field"><label htmlFor="transfer-source">Sending branch</label><SearchableSelect ariaLabel="Sending branch" value={sourceBranchId} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} · ${branch.city}` }))} onChange={setSourceBranchId}/></div>
              <div className="field"><label htmlFor="transfer-destination">Receiving branch</label><SearchableSelect ariaLabel="Receiving branch" value={destinationBranchId} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} · ${branch.city}` }))} onChange={setDestinationBranchId}/></div>
              <div className="field"><label htmlFor="transfer-expected">Expected arrival</label><input id="transfer-expected" type="date" value={expectedAt} onChange={(event) => setExpectedAt(event.target.value)}/></div>
              <div className="field"><label htmlFor="transfer-reason">Reason</label><input id="transfer-reason" required minLength={4} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Replenishment, branch request..."/></div>
            </div>
            <div className="transfer-line-adder"><SearchableSelect ariaLabel="Transfer product or variant" searchPlaceholder="Search products by SKU or name" value={selectedProductKey} options={products.map((product) => ({ value: productKey(product), label: `${product.sku} · ${product.name}` }))} onChange={setSelectedProductKey}/><input aria-label="Transfer quantity" type="number" min="1" value={quantity} onChange={(event) => setQuantity(event.target.value)}/><button type="button" className="secondary-button" onClick={() => {
              const quantityValue = Number(quantity);
              const product = products.find((item) => productKey(item) === selectedProductKey);
              if (!product || !Number.isInteger(quantityValue) || quantityValue < 1) return;
              const draft = { productId: product.id, ...(product.variantId ? { variantId: product.variantId } : {}) };
              setLines((current) => current.some((line) => productKey({ id: line.productId, variantId: line.variantId }) === productKey(product))
                ? current.map((line) => productKey({ id: line.productId, variantId: line.variantId }) === productKey(product) ? { ...line, quantity: line.quantity + quantityValue } : line)
                : [...current, { ...draft, quantity: quantityValue }]);
            }}><Plus size={14}/>Add item</button></div>
            {!!lines.length && <div className="draft-items">{lines.map((line) => {
              const product = products.find((item) => item.id === line.productId && item.variantId === line.variantId);
              const key = productKey({ id: line.productId, variantId: line.variantId });
              return <div key={key}><span>{product?.sku} · {product?.name}</span><b>{line.quantity}</b><button type="button" aria-label="Remove item" onClick={() => setLines((current) => current.filter((entry) => productKey({ id: entry.productId, variantId: entry.variantId }) !== key))}><X size={14}/></button></div>;
            })}</div>}
            {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={busy === "create" || !lines.length}>{busy === "create" ? "Submitting..." : "Submit for approval"}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FilePlus2, PackageCheck, Plus, ShoppingCart, X } from "lucide-react";
import { createPurchaseOrderAction, receivePurchaseOrderAction, reviewPurchaseOrderAction } from "@/app/actions";
import { createSupplierInvoiceAction } from "@/app/advanced-operations-actions";
import { SearchableSelect } from "@/components/searchable-select";

type Branch = { id: string; name: string; city: string };
type Supplier = { id: string; name: string; currencyCode: string };
type Product = { id: string; sku: string; name: string; purchaseCost: string; taxRate: string };
type PurchaseItem = { id: string; product: Product; quantityOrdered: number; quantityReceived: number; quantityInvoiced: number; unitCost: string; taxRate: string };
type PurchaseRow = {
  id: string;
  number: string;
  status: string;
  total: string;
  expectedAt: string | null;
  createdAt: string;
  supplier: Supplier;
  branch: Branch;
  items: PurchaseItem[];
  isLensProcurement: boolean;
};
type DraftLine = { productId: string; quantity: number };

const money = (value: string | number) => `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} MAD`;

export function PurchaseOrderWorkspace({ branches, suppliers, products, orders, canApprove }: { branches: Branch[]; suppliers: Supplier[]; products: Product[]; orders: PurchaseRow[]; canApprove: boolean }) {
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [expectedAt, setExpectedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [quantity, setQuantity] = useState("1");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, string>>({});
  const [receiptLots, setReceiptLots] = useState<Record<string, { lotNumber: string; expiryDate: string }>>({});
  const [receiptRejected, setReceiptRejected] = useState<Record<string, string>>({});
  const [receiptDamaged, setReceiptDamaged] = useState<Record<string, string>>({});
  const [invoiceOrderId, setInvoiceOrderId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceIssuedAt, setInvoiceIssuedAt] = useState(new Date().toISOString().slice(0, 10));
  const [invoiceDueAt, setInvoiceDueAt] = useState("");
  const [invoiceQuantities, setInvoiceQuantities] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const router = useRouter();

  async function createOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("create"); setMessage("");
    try {
      const result = await createPurchaseOrderAction({ supplierId, branchId, expectedAt, notes, items: lines });
      if (result.error) { setError(true); setMessage(result.error); }
      else { setError(false); setMessage(result.success ?? "Purchase order created."); setOpen(false); setLines([]); setNotes(""); router.refresh(); }
    } finally { setBusy(""); }
  }

  async function review(orderId: string, decision: "approve" | "reject") {
    setBusy(orderId); setMessage("");
    try {
      const result = await reviewPurchaseOrderAction(orderId, decision);
      setError(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function receive(order: PurchaseRow) {
    setBusy(order.id); setMessage("");
    const items = order.items.map((item) => ({
      itemId: item.id,
      quantity: Number(receiptQuantities[item.id] ?? (item.quantityOrdered - item.quantityReceived)),
      rejectedQuantity: Number(receiptRejected[item.id] ?? 0),
      damagedQuantity: Number(receiptDamaged[item.id] ?? 0),
      lotNumber: receiptLots[item.id]?.lotNumber ?? "",
      expiryDate: receiptLots[item.id]?.expiryDate ?? "",
    }));
    try {
      const result = await receivePurchaseOrderAction({ orderId: order.id, items });
      setError(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) { setReceiptQuantities({}); setReceiptLots({}); setReceiptRejected({}); setReceiptDamaged({}); router.refresh(); }
    } finally { setBusy(""); }
  }

  async function recordInvoice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const order = orders.find((candidate) => candidate.id === invoiceOrderId);
    if (!order) return;
    setBusy("invoice"); setMessage("");
    try {
      const result = await createSupplierInvoiceAction({
        purchaseOrderId: order.id,
        supplierInvoiceNumber: invoiceNumber,
        issuedAt: invoiceIssuedAt,
        dueAt: invoiceDueAt,
        items: order.items.map((item) => ({ purchaseOrderItemId: item.id, quantity: Number(invoiceQuantities[item.id] ?? 0) })).filter((item) => item.quantity > 0),
      });
      setError(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) { setInvoiceOrderId(""); setInvoiceNumber(""); setInvoiceQuantities({}); router.refresh(); }
    } finally { setBusy(""); }
  }

  if (!branches.length || !suppliers.length || !products.length) return <div className="empty-state">Add an active branch, supplier and product before creating a purchase order.</div>;
  return (
    <div className="operations-workspace">
      <div className="operations-toolbar"><div><strong>Procurement & receiving</strong><span>Draft purchase orders, approve commitments and receive stock into a branch warehouse.</span></div><button className="primary-button action-button" onClick={() => setOpen(true)}><Plus size={15}/>New purchase order</button></div>
      {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
      {!orders.length && <div className="empty-state">No purchase orders yet. Create a request to begin the procurement workflow.</div>}
      <div className="purchase-list">{orders.map((order) => {
        const remaining = order.items.reduce((sum, item) => sum + item.quantityOrdered - item.quantityReceived, 0);
        const received = order.items.reduce((sum, item) => sum + item.quantityReceived, 0);
        return <article className="purchase-card" id={`purchase-order-${order.id}`} key={order.id}>
          <div className="purchase-card-head"><div className="purchase-identity"><span className="purchase-icon"><ShoppingCart size={17}/></span><div><strong>{order.number}</strong><span>{order.supplier.name} · {order.branch.name}</span></div></div><span className={`status ${order.status === "RECEIVED" ? "active" : ["CANCELLED"].includes(order.status) ? "alert" : order.status === "PENDING_APPROVAL" ? "pending" : "neutral"}`}>{order.status.replaceAll("_"," ")}</span></div>
          <div className="purchase-summary"><div><span>ORDER TOTAL</span><strong>{money(order.total)}</strong></div><div><span>LINES</span><strong>{order.items.length} products</strong></div><div><span>UNITS RECEIVED</span><strong>{received} / {order.items.reduce((sum, item) => sum + item.quantityOrdered, 0)}</strong></div><div><span>EXPECTED</span><strong>{order.expectedAt ? new Date(order.expectedAt).toLocaleDateString() : "Not set"}</strong></div></div>
          <div className="purchase-items">{order.items.map((item) => {
            const outstanding = item.quantityOrdered - item.quantityReceived;
            return <div className="purchase-item-row" key={item.id}>
              <span><b>{item.product.sku}</b>{item.product.name}</span><span>{item.quantityReceived} / {item.quantityOrdered} received · {item.quantityInvoiced} invoiced</span><span>{money(item.unitCost)} each</span>
              {["APPROVED","PARTIALLY_RECEIVED"].includes(order.status) && <div className="purchase-receipt-fields">
                <input aria-label={`Receive quantity for ${item.product.name}`} type="number" min="0" max={outstanding} value={receiptQuantities[item.id] ?? String(outstanding)} onChange={(event) => setReceiptQuantities((current) => ({...current,[item.id]:event.target.value}))}/>
                <input aria-label={`Rejected quantity for ${item.product.name}`} type="number" min="0" max={outstanding} value={receiptRejected[item.id] ?? "0"} onChange={(event) => setReceiptRejected((current) => ({...current,[item.id]:event.target.value}))} placeholder="Rejected"/>
                <input aria-label={`Damaged quantity for ${item.product.name}`} type="number" min="0" max={outstanding} value={receiptDamaged[item.id] ?? "0"} onChange={(event) => setReceiptDamaged((current) => ({...current,[item.id]:event.target.value}))} placeholder="Damaged"/>
                <input aria-label={`Lot number for ${item.product.name}`} value={receiptLots[item.id]?.lotNumber ?? ""} onChange={(event) => setReceiptLots((current) => ({...current,[item.id]:{lotNumber:event.target.value,expiryDate:current[item.id]?.expiryDate ?? ""}}))} placeholder="Lot (optional)"/>
                <input aria-label={`Expiry date for ${item.product.name}`} type="date" value={receiptLots[item.id]?.expiryDate ?? ""} onChange={(event) => setReceiptLots((current) => ({...current,[item.id]:{lotNumber:current[item.id]?.lotNumber ?? "",expiryDate:event.target.value}}))}/>
              </div>}
            </div>;
          })}</div>
          {order.status === "PENDING_APPROVAL" && canApprove && <div className="purchase-actions"><button className="secondary-button reject-button action-button" disabled={busy === order.id} onClick={() => review(order.id,"reject")}><X size={14}/>Reject</button><button className="primary-button action-button" disabled={busy === order.id} onClick={() => review(order.id,"approve")}><Check size={14}/>Approve order</button></div>}
          {["APPROVED","PARTIALLY_RECEIVED"].includes(order.status) && order.isLensProcurement && <p className="muted-copy">Custom lenses must be received from the custom lens panel after per-eye specification verification. They will go directly to the laboratory, not general inventory.</p>}
          {["APPROVED","PARTIALLY_RECEIVED"].includes(order.status) && !order.isLensProcurement && <div className="purchase-actions"><button className="primary-button action-button" disabled={busy === order.id || remaining === 0} onClick={() => receive(order)}><PackageCheck size={14}/>{busy === order.id ? "Recording receipt..." : "Record stock receipt"}</button></div>}
          {["PARTIALLY_RECEIVED","RECEIVED"].includes(order.status) && order.items.some((item) => item.quantityReceived > item.quantityInvoiced) && <div className="purchase-actions"><button className="secondary-button action-button" onClick={() => { setInvoiceOrderId(order.id); setInvoiceQuantities(Object.fromEntries(order.items.map((item) => [item.id, "0"]))); }}><FilePlus2 size={14}/>Record supplier invoice</button></div>}
        </article>;
      })}</div>
      {invoiceOrderId && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInvoiceOrderId(""); }}>
        <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="invoice-modal-title">
          <div className="modal-head"><div><h2 id="invoice-modal-title">Record supplier invoice</h2><p>Invoices can only include goods already received and not previously invoiced.</p></div><button className="icon-button" aria-label="Close dialog" onClick={() => setInvoiceOrderId("")}><X size={17}/></button></div>
          <form onSubmit={recordInvoice}>
            <div className="modal-fields">
              <div className="field"><label htmlFor="supplier-invoice-number">Supplier invoice number</label><input id="supplier-invoice-number" value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} required maxLength={80}/></div>
              <div className="field"><label htmlFor="supplier-invoice-issued">Issue date</label><input id="supplier-invoice-issued" type="date" value={invoiceIssuedAt} onChange={(event) => setInvoiceIssuedAt(event.target.value)} required/></div>
              <div className="field"><label htmlFor="supplier-invoice-due">Due date</label><input id="supplier-invoice-due" type="date" value={invoiceDueAt} onChange={(event) => setInvoiceDueAt(event.target.value)}/></div>
            </div>
            <div className="draft-items">{orders.find((order) => order.id === invoiceOrderId)?.items.filter((item) => item.quantityReceived > item.quantityInvoiced).map((item) => <label key={item.id} className="purchase-item-row"><span><b>{item.product.sku}</b>{item.product.name}</span><span>{item.quantityReceived - item.quantityInvoiced} uninvoiced units</span><input aria-label={`Invoice quantity for ${item.product.name}`} type="number" min="0" max={item.quantityReceived - item.quantityInvoiced} value={invoiceQuantities[item.id] ?? "0"} onChange={(event) => setInvoiceQuantities((current) => ({...current,[item.id]:event.target.value}))}/></label>)}</div>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setInvoiceOrderId("")}>Cancel</button><button type="submit" className="primary-button" disabled={busy === "invoice"}>{busy === "invoice" ? "Saving invoice..." : "Record invoice"}</button></div>
          </form>
        </section>
      </div>}
      {open && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
        <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="purchase-modal-title">
          <div className="modal-head"><div><h2 id="purchase-modal-title">Create purchase order</h2><p>Costs and taxes are taken from the current product catalog.</p></div><button className="icon-button" aria-label="Close dialog" onClick={() => setOpen(false)}><X size={17}/></button></div>
          <form onSubmit={createOrder}>
            <div className="modal-fields">
              <div className="field"><label htmlFor="purchase-supplier">Supplier</label><SearchableSelect ariaLabel="Supplier" searchPlaceholder="Search suppliers" value={supplierId} options={suppliers.map((supplier) => ({ value: supplier.id, label: `${supplier.name} · ${supplier.currencyCode}` }))} onChange={setSupplierId}/></div>
              <div className="field"><label htmlFor="purchase-branch">Receiving branch</label><SearchableSelect ariaLabel="Receiving branch" searchPlaceholder="Search branches" value={branchId} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name}, ${branch.city}` }))} onChange={setBranchId}/></div>
              <div className="field"><label htmlFor="purchase-expected">Expected delivery</label><input id="purchase-expected" type="date" value={expectedAt} onChange={(event) => setExpectedAt(event.target.value)}/></div>
              <div className="field"><label htmlFor="purchase-notes">Notes</label><input id="purchase-notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder="Optional order notes"/></div>
            </div>
            <div className="transfer-line-adder"><SearchableSelect ariaLabel="Purchase product" searchPlaceholder="Search products by SKU or name" value={productId} options={products.map((product) => ({ value: product.id, label: `${product.sku} · ${product.name} · ${money(product.purchaseCost)}`, keywords: product.sku }))} onChange={setProductId}/><input aria-label="Order quantity" type="number" min="1" value={quantity} onChange={(event) => setQuantity(event.target.value)}/><button type="button" className="secondary-button" onClick={() => {
              const quantityValue = Number(quantity);
              if (!productId || !Number.isInteger(quantityValue) || quantityValue < 1) return;
              setLines((current) => current.some((line) => line.productId === productId)
                ? current.map((line) => line.productId === productId ? { ...line, quantity: line.quantity + quantityValue } : line)
                : [...current, { productId, quantity: quantityValue }]);
            }}><Plus size={14}/>Add item</button></div>
            {!!lines.length && <div className="draft-items">{lines.map((line) => {
              const product = products.find((item) => item.id === line.productId);
              return <div key={line.productId}><span>{product?.sku} · {product?.name}</span><b>{line.quantity} × {money(product?.purchaseCost ?? 0)}</b><button type="button" aria-label="Remove item" onClick={() => setLines((current) => current.filter((entry) => entry.productId !== line.productId))}><X size={14}/></button></div>;
            })}</div>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={busy === "create" || !lines.length}>{busy === "create" ? "Submitting..." : "Submit for approval"}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}

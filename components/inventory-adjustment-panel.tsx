"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardPlus } from "lucide-react";
import type { InventoryAdjustmentReason } from "@prisma/client";
import { adjustInventoryAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";
import { INVENTORY_ADJUSTMENT_REASONS } from "@/lib/reference-data";

type Choice = { id: string; label: string };
type ProductChoice = Choice & { variants: Choice[] };
type BranchChoice = Choice & { warehouses: Choice[] };

export function InventoryAdjustmentPanel({
  branches,
  products,
  suppliers = [],
  purchaseOrders = [],
}: {
  branches: BranchChoice[];
  products: ProductChoice[];
  suppliers?: Choice[];
  purchaseOrders?: Choice[];
}) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(branches[0]?.warehouses[0]?.id ?? "");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reasonCode, setReasonCode] = useState<InventoryAdjustmentReason>("OPENING_STOCK");
  const [sourceSupplierId, setSourceSupplierId] = useState("");
  const [sourcePurchaseOrderId, setSourcePurchaseOrderId] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const selectedReasonLabel = INVENTORY_ADJUSTMENT_REASONS.find((r) => r.code === reasonCode)?.label ?? reasonCode;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const effectiveReason = reason.trim().length >= 4 ? reason.trim() : selectedReasonLabel;
    try {
      const result = await adjustInventoryAction({
        branchId,
        warehouseId,
        productId,
        ...(variantId ? { variantId } : {}),
        quantity: Number(quantity),
        reason: effectiveReason,
        reasonCode,
        ...(reasonCode === "FROM_SUPPLIER" && sourceSupplierId ? { sourceSupplierId } : {}),
        ...(reasonCode === "LINKED_PURCHASE_ORDER" && sourcePurchaseOrderId ? { sourcePurchaseOrderId } : {}),
      });
      if (result.error) {
        setFailed(true);
        setMessage(result.error);
      } else {
        setFailed(false);
        setMessage(result.success ?? "Stock updated.");
        setQuantity("");
        setReason("");
        setSourcePurchaseOrderId("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!branches.length || !products.length) return <div className="notice">Add a branch and product before recording opening stock.</div>;
  return (
    <section className="adjustment-panel">
      <div className="panel-head"><div className="panel-title">Stock adjustment</div><span className="panel-caption">Every change is recorded in the movement ledger</span></div>
      <form className="adjustment-form" onSubmit={submit}>
        <div className="field"><label htmlFor="adjust-branch">Branch</label><SearchableSelect ariaLabel="Branch" value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))} onChange={(value) => { const next = branches.find((branch) => branch.id === value); setBranchId(value); setWarehouseId(next?.warehouses[0]?.id ?? ""); }}/></div>
        <div className="field"><label htmlFor="adjust-warehouse">Warehouse</label><SearchableSelect ariaLabel="Warehouse" value={warehouseId} options={(branches.find((branch) => branch.id === branchId)?.warehouses ?? []).map((warehouse) => ({ value: warehouse.id, label: warehouse.label }))} onChange={setWarehouseId}/></div>
        <div className="field"><label htmlFor="adjust-product">Product</label><SearchableSelect ariaLabel="Product" searchPlaceholder="Search products by SKU or name" value={productId} options={products.map((product) => ({ value: product.id, label: product.label }))} onChange={(value) => { setProductId(value); setVariantId(""); }}/></div>
        <div className="field"><label htmlFor="adjust-variant">Variant</label><SearchableSelect ariaLabel="Variant" placeholder="Base product" value={variantId} options={[{ value: "", label: "Base product" }, ...(products.find((product) => product.id === productId)?.variants ?? []).map((variant) => ({ value: variant.id, label: variant.label }))]} onChange={setVariantId}/></div>
        <div className="field"><label htmlFor="adjust-quantity">Quantity change</label><input id="adjust-quantity" type="number" step="1" min="-100000" max="100000" value={quantity} onChange={(event) => setQuantity(event.target.value)} required placeholder="+ received / - removed"/></div>
        <div className="field">
          <label htmlFor="adjust-reason-code">Stock-in / adjustment reason</label>
          <SearchableSelect
            ariaLabel="Stock-in reason"
            value={reasonCode}
            options={INVENTORY_ADJUSTMENT_REASONS.map((entry) => ({ value: entry.code, label: entry.label }))}
            onChange={(value) => {
              setReasonCode(value as InventoryAdjustmentReason);
              setSourceSupplierId("");
              setSourcePurchaseOrderId("");
            }}
          />
        </div>
        {reasonCode === "FROM_SUPPLIER" && (
          <div className="field">
            <label htmlFor="adjust-supplier">Supplier (optional)</label>
            <SearchableSelect
              ariaLabel="Supplier"
              placeholder="Select supplier"
              value={sourceSupplierId}
              options={[{ value: "", label: "Unspecified supplier" }, ...suppliers.map((s) => ({ value: s.id, label: s.label }))]}
              onChange={setSourceSupplierId}
            />
          </div>
        )}
        {reasonCode === "LINKED_PURCHASE_ORDER" && (
          <div className="field">
            <label htmlFor="adjust-po">Completed purchase order</label>
            <SearchableSelect
              ariaLabel="Completed purchase order"
              placeholder="Select purchase order"
              value={sourcePurchaseOrderId}
              options={purchaseOrders.map((po) => ({ value: po.id, label: po.label }))}
              onChange={setSourcePurchaseOrderId}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="adjust-reason">Details / note {reasonCode === "OTHER" ? "(required)" : "(optional)"}</label>
          <input
            id="adjust-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            minLength={reasonCode === "OTHER" ? 4 : 0}
            maxLength={300}
            required={reasonCode === "OTHER"}
            placeholder={selectedReasonLabel}
          />
        </div>
        <button className="primary-button action-button" type="submit" disabled={busy || (reasonCode === "LINKED_PURCHASE_ORDER" && !sourcePurchaseOrderId)}><ClipboardPlus size={15}/>{busy ? "Saving..." : "Record movement"}</button>
      </form>
      {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    </section>
  );
}

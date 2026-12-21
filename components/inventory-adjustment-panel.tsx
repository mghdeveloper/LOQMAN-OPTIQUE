"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardPlus } from "lucide-react";
import { adjustInventoryAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";

type Choice = { id: string; label: string };
type ProductChoice = Choice & { variants: Choice[] };
type BranchChoice = Choice & { warehouses: Choice[] };

export function InventoryAdjustmentPanel({ branches, products }: { branches: BranchChoice[]; products: ProductChoice[] }) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(branches[0]?.warehouses[0]?.id ?? "");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await adjustInventoryAction({ branchId, warehouseId, productId, ...(variantId ? { variantId } : {}), quantity: Number(quantity), reason });
      if (result.error) {
        setFailed(true);
        setMessage(result.error);
      } else {
        setFailed(false);
        setMessage(result.success ?? "Stock updated.");
        setQuantity("");
        setReason("");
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
        <div className="field"><label htmlFor="adjust-reason">Reason</label><input id="adjust-reason" value={reason} onChange={(event) => setReason(event.target.value)} minLength={4} maxLength={300} required placeholder="Opening stock, count correction..."/></div>
        <button className="primary-button action-button" type="submit" disabled={busy}><ClipboardPlus size={15}/>{busy ? "Saving..." : "Record movement"}</button>
      </form>
      {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    </section>
  );
}

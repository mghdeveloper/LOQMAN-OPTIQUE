"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, RotateCcw, TimerReset } from "lucide-react";
import { completeInventoryCountAction, saveInventoryCountAction, startInventoryCountAction, writeOffExpiredBatchAction } from "@/app/advanced-operations-actions";
import { useI18n } from "@/components/language-provider";
import { SearchableSelect } from "@/components/searchable-select";

type Branch = { id: string; label: string; warehouses: { id: string; label: string }[] };
type CountItem = { id: string; expectedQuantity: number; countedQuantity: number | null; sku: string; name: string };
type Count = { id: string; number: string; startedAt: string; branchName: string; warehouseName: string; items: CountItem[] };
type ExpiringBatch = { id: string; lotNumber: string; expiryDate: string; quantityRemaining: number; branchName: string; warehouseName: string; sku: string; productName: string };

export function InventoryLifecycleWorkspace({ branches, counts, batches }: { branches: Branch[]; counts: Count[]; batches: ExpiringBatch[] }) {
  const { t } = useI18n();
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(branches[0]?.warehouses[0]?.id ?? "");
  const [countValues, setCountValues] = useState<Record<string, string>>({});
  const [writeoffValues, setWriteoffValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  const countedValue = (item: CountItem) => {
    const value = countValues[item.id] ?? (item.countedQuantity === null ? "" : String(item.countedQuantity));
    return value.trim() === "" ? -1 : Number(value);
  };

  async function startCount() {
    setBusy("start"); setMessage("");
    try {
      const result = await startInventoryCountAction({ branchId, warehouseId });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function saveCount(count: Count) {
    setBusy(`save-${count.id}`); setMessage("");
    try {
      const result = await saveInventoryCountAction({
        countId: count.id,
        items: count.items.map((item) => ({ itemId: item.id, countedQuantity: countedValue(item) })),
      });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function completeCount(count: Count) {
    setBusy(`complete-${count.id}`); setMessage("");
    try {
      const saved = await saveInventoryCountAction({
        countId: count.id,
        items: count.items.map((item) => ({ itemId: item.id, countedQuantity: countedValue(item) })),
      });
      if (saved.error) {
        setFailed(true); setMessage(saved.error);
        return;
      }
      const result = await completeInventoryCountAction(count.id);
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function writeOff(batch: ExpiringBatch) {
    setBusy(batch.id); setMessage("");
    try {
      const result = await writeOffExpiredBatchAction({ batchId: batch.id, quantity: Number(writeoffValues[batch.id] ?? batch.quantityRemaining) });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  return <div className="inventory-lifecycle">
    {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    <section className="panel inventory-count-panel">
      <div className="panel-head"><div className="panel-title"><ClipboardCheck size={16}/> Physical inventory counts</div><span className="panel-caption">Count snapshots are reconciled only if stock has not moved since the count began.</span></div>
      {branches.length ? <div className="adjustment-form">
        <div className="field"><label htmlFor="count-branch">Branch</label><SearchableSelect ariaLabel="Branch" value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.label }))} onChange={(value) => { const next = branches.find((branch) => branch.id === value); setBranchId(value); setWarehouseId(next?.warehouses[0]?.id ?? ""); }}/></div>
        <div className="field"><label htmlFor="count-warehouse">Warehouse</label><SearchableSelect ariaLabel="Warehouse" value={warehouseId} options={(branches.find((branch) => branch.id === branchId)?.warehouses ?? []).map((warehouse) => ({ value: warehouse.id, label: warehouse.label }))} onChange={setWarehouseId}/></div>
        <button type="button" className="primary-button action-button" disabled={!warehouseId || busy === "start"} onClick={startCount}><ClipboardCheck size={15}/>{busy === "start" ? "Starting..." : "Start count"}</button>
      </div> : <div className="empty-state">{t("Physical counts are available after branch activation. To enter initial stock, use Stock adjustment above.")}</div>}
      {!counts.length ? <div className="empty-state">No draft counts. Start a count to capture a stock snapshot for one warehouse.</div> : <div className="count-list">{counts.map((count) => <article className="purchase-card" key={count.id}>
        <div className="purchase-card-head"><div className="purchase-identity"><span className="purchase-icon"><ClipboardCheck size={17}/></span><div><strong>{count.number}</strong><span>{count.branchName} · {count.warehouseName} · {count.items.length} lines</span></div></div><span className="status pending">DRAFT</span></div>
        <div className="count-lines">{count.items.map((item) => <label className="purchase-item-row" key={item.id}><span><b>{item.sku}</b>{item.name}</span><span>Expected {item.expectedQuantity}</span><input aria-label={`Counted quantity for ${item.sku}`} type="number" min="0" max="100000" value={countValues[item.id] ?? String(item.countedQuantity ?? "")} placeholder="Counted" onChange={(event) => setCountValues((current) => ({ ...current, [item.id]: event.target.value }))}/></label>)}</div>
        <div className="purchase-actions"><button type="button" className="secondary-button action-button" disabled={busy === `save-${count.id}`} onClick={() => saveCount(count)}><RotateCcw size={14}/>{busy === `save-${count.id}` ? "Saving..." : "Save quantities"}</button><button type="button" className="primary-button action-button" disabled={busy === `complete-${count.id}`} onClick={() => completeCount(count)}><ClipboardCheck size={14}/>{busy === `complete-${count.id}` ? "Reconciling..." : "Complete & post differences"}</button></div>
      </article>)}</div>}
    </section>
    <section className="panel expiry-panel">
      <div className="panel-head"><div className="panel-title"><TimerReset size={16}/> Expiry & lot tracking</div><span className="panel-caption">Record lot and expiry details during purchase receiving. Expired stock cannot be sold.</span></div>
      {!batches.length ? <div className="empty-state">No tracked lots approaching expiry or awaiting write-off.</div> : <div className="purchase-list">{batches.map((batch) => {
        const expired = new Date(batch.expiryDate) <= new Date(new Date().toISOString().slice(0, 10));
        return <article className="purchase-card" key={batch.id}>
          <div className="purchase-card-head"><div className="purchase-identity"><span className="purchase-icon"><TimerReset size={17}/></span><div><strong>{batch.sku} · {batch.productName}</strong><span>Lot {batch.lotNumber} · {batch.branchName} · {batch.warehouseName}</span></div></div><span className={`status ${expired ? "alert" : "pending"}`}>{expired ? "EXPIRED" : `EXPIRES ${new Date(batch.expiryDate).toLocaleDateString()}`}</span></div>
          <div className="purchase-actions"><span>{batch.quantityRemaining} units remaining</span>{expired && <><input aria-label={`Write-off quantity for lot ${batch.lotNumber}`} type="number" min="1" max={batch.quantityRemaining} value={writeoffValues[batch.id] ?? String(batch.quantityRemaining)} onChange={(event) => setWriteoffValues((current) => ({ ...current, [batch.id]: event.target.value }))}/><button type="button" className="secondary-button reject-button action-button" disabled={busy === batch.id} onClick={() => writeOff(batch)}><RotateCcw size={14}/>{busy === batch.id ? "Writing off..." : "Write off expired stock"}</button></>}</div>
        </article>;
      })}</div>}
    </section>
  </div>;
}

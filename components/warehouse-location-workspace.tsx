"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, MapPin, Plus } from "lucide-react";
import { createWarehouseLocationAction, moveInventoryLocationStockAction, updateWarehouseLocationAction } from "@/app/operations-actions";
import { useI18n } from "@/components/language-provider";
import { SearchableSelect } from "@/components/searchable-select";

type Branch = { id: string; name: string };
type Warehouse = { id: string; branchId: string; name: string };
type Location = { id: string; branchId: string; warehouseId: string; warehouse: string; code: string; name: string; kind: string; capacityUnits: number | null; usedUnits: number; isActive: boolean };
type Stock = { id: string; branchId: string; warehouseId: string; label: string; sku: string; onHand: number; allocated: number };
type LocationStock = { locationId: string; inventoryBalanceId: string; quantity: number };
type LocationMovement = { id: string; type: string; sku: string; quantity: number; from: string; to: string; actor: string; reason: string; createdAt: string };

export function WarehouseLocationWorkspace({
  branches, warehouses, locations, stocks, locationStocks, movements, canManage,
}: {
  branches: Branch[];
  warehouses: Warehouse[];
  locations: Location[];
  stocks: Stock[];
  locationStocks: LocationStock[];
  movements: LocationMovement[];
  canManage: boolean;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [branchId, setBranchId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [stockId, setStockId] = useState("");
  const [fromLocationId, setFromLocationId] = useState("");
  const [toLocationId, setToLocationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const scopedWarehouses = useMemo(() => warehouses.filter((item) => item.branchId === branchId), [branchId, warehouses]);
  const scopedStocks = useMemo(() => stocks.filter((item) => item.branchId === branchId && item.warehouseId === warehouseId), [branchId, stocks, warehouseId]);
  const scopedLocations = useMemo(() => locations.filter((item) => item.branchId === branchId && item.warehouseId === warehouseId), [branchId, locations, warehouseId]);
  const selectedStock = stocks.find((item) => item.id === stockId);
  const allocatable = selectedStock ? Math.max(0, selectedStock.onHand - selectedStock.allocated) : 0;
  const sourceQuantity = fromLocationId ? locationStocks.find((item) => item.locationId === fromLocationId && item.inventoryBalanceId === stockId)?.quantity ?? 0 : allocatable;

  function setBranch(value: string) {
    setBranchId(value);
    setWarehouseId("");
    setStockId("");
    setFromLocationId("");
    setToLocationId("");
  }

  function setWarehouse(value: string) {
    setWarehouseId(value);
    setStockId("");
    setFromLocationId("");
    setToLocationId("");
  }

  async function submit(action: () => Promise<{ error?: string; success?: string }>) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action();
      setFailed(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (!result.error) router.refresh();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "The warehouse operation failed.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="warehouse-location-workspace">
    <div className="operations-summary"><article><span>Storage locations</span><strong>{locations.length}</strong></article><article><span>Units placed in locations</span><strong>{locations.reduce((sum, item) => sum + item.usedUnits, 0).toLocaleString()}</strong></article><article><span>Locations at capacity</span><strong>{locations.filter((item) => item.capacityUnits !== null && item.usedUnits >= item.capacityUnits).length}</strong></article></div>
    {canManage && <div className="operations-form-grid">
      <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit(() => createWarehouseLocationAction({
          branchId: String(data.get("locationBranch") ?? ""), warehouseId: String(data.get("locationWarehouse") ?? ""),
          code: String(data.get("locationCode") ?? ""), name: String(data.get("locationName") ?? ""),
          kind: String(data.get("locationKind") ?? "BIN"), capacityUnits: String(data.get("capacityUnits") ?? ""),
        }));
      }}>
        <h2><MapPin size={17}/>Create shelf or bin</h2>
        <SearchableSelect ariaLabel="Location branch" name="locationBranch" required placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={(value) => setBranch(value)}/>
        <SearchableSelect ariaLabel="Location warehouse" name="locationWarehouse" required placeholder="Select warehouse" options={warehouses.filter((item) => !branchId || item.branchId === branchId).map((warehouse) => ({ value: warehouse.id, label: `${warehouse.name} · ${branches.find((branch) => branch.id === warehouse.branchId)?.name ?? "Branch"}` }))}/>
        <input name="locationCode" required minLength={1} maxLength={30} placeholder="Location code (e.g. A-01-02)"/>
        <input name="locationName" required minLength={2} maxLength={120} placeholder="Display name"/>
        <SearchableSelect ariaLabel="Location type" name="locationKind" options={["ZONE", "AISLE", "SHELF", "BIN", "RECEIVING", "DISPATCH"].map((kind) => ({ value: kind, label: kind }))}/>
        <label>Capacity (units, optional)<input name="capacityUnits" type="number" min="1" step="1" placeholder="Unlimited"/></label>
        <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Create location</button>
      </form>
      <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit(() => moveInventoryLocationStockAction({
          branchId, warehouseId, inventoryBalanceId: stockId, fromLocationId,
          toLocationId: String(data.get("toLocation") ?? ""), quantity: String(data.get("quantity") ?? ""),
          reason: String(data.get("movementReason") ?? ""),
        }));
      }}>
        <h2><ArrowRightLeft size={17}/>Put away or move stock</h2>
        <SearchableSelect ariaLabel="Stock branch" value={branchId} placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={setBranch}/>
        <SearchableSelect ariaLabel="Stock warehouse" value={warehouseId} placeholder="Select warehouse" options={scopedWarehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))} onChange={setWarehouse}/>
        <SearchableSelect ariaLabel="Inventory item" value={stockId} placeholder="Select product balance" searchPlaceholder="Search stock items" options={scopedStocks.map((stock) => ({ value: stock.id, label: `${stock.label} · ${stock.onHand} on hand` }))} onChange={(value) => { setStockId(value); setFromLocationId(""); }}/>
        <SearchableSelect ariaLabel="Source location" value={fromLocationId} placeholder="Unallocated stock" options={[{ value: "", label: `${t("Unallocated stock")} (${allocatable})` }, ...scopedLocations.map((location) => {
          const quantity = locationStocks.find((item) => item.locationId === location.id && item.inventoryBalanceId === stockId)?.quantity ?? 0;
          return { value: location.id, label: `${location.code} · ${quantity} units`, disabled: quantity < 1 };
        })]} onChange={(value) => { setFromLocationId(value); if (value === toLocationId) setToLocationId(""); }}/>
        <SearchableSelect ariaLabel="Destination location" name="toLocation" required placeholder="Select destination" value={toLocationId} onChange={setToLocationId} options={scopedLocations.filter((location) => location.id !== fromLocationId).map((location) => {
          const quantity = locationStocks.filter((item) => item.locationId === location.id).reduce((sum, item) => sum + item.quantity, 0);
          const remaining = location.capacityUnits === null ? null : Math.max(0, location.capacityUnits - quantity);
          return { value: location.id, label: `${location.code} · ${location.name}${remaining === null ? "" : ` · ${remaining} capacity`}`, disabled: remaining === 0 };
        })}/>
        <label>Quantity<input name="quantity" type="number" min="1" max={sourceQuantity || undefined} step="1" required/></label>
        <input name="movementReason" maxLength={250} placeholder="Reason (optional)"/>
        <button className="primary-button action-button" disabled={busy || !stockId || !branchId || !warehouseId || !toLocationId || sourceQuantity < 1}><ArrowRightLeft size={14}/>Move stock</button>
      </form>
    </div>}
    {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    <h2 className="operations-section-heading">Locations and capacity</h2>
    <div className="operations-record-list">{locations.map((location) => {
      const percentage = location.capacityUnits ? Math.min(100, Math.round(location.usedUnits / location.capacityUnits * 100)) : null;
      return <article className="operations-record location-record" key={location.id}><div><strong>{location.code} · {location.name}</strong><span>{location.warehouse} · {branches.find((branch) => branch.id === location.branchId)?.name ?? "Branch"} · {location.kind}</span><small>{location.capacityUnits === null ? `${location.usedUnits} units placed · unlimited capacity` : `${location.usedUnits} / ${location.capacityUnits} units · ${percentage}% capacity`}</small>{percentage !== null && <div className="target-progress"><i style={{ width: `${percentage}%` }}/></div>}</div><div><span className={`status ${location.isActive ? "active" : "neutral"}`}>{location.isActive ? "ACTIVE" : "INACTIVE"}</span>{canManage && <form className="location-settings-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        void submit(() => updateWarehouseLocationAction({
          locationId: location.id, capacityUnits: String(data.get("capacity") ?? ""),
          isActive: String(data.get("active") ?? "") === "true",
        }));
      }}><input name="capacity" type="number" min="1" step="1" defaultValue={location.capacityUnits ?? ""} placeholder="Unlimited capacity"/><SearchableSelect ariaLabel={`Location ${location.code} status`} name="active" defaultValue={location.isActive ? "true" : "false"} options={[{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }]}/><button className="secondary-button compact" disabled={busy}>Save</button></form>}</div></article>;
    })}{locations.length === 0 && <div className="empty-state">Create a zone, shelf or bin to begin tracking put-away locations.</div>}</div>
    <h2 className="operations-section-heading">Recent put-away and relocation history</h2>
    <div className="operations-record-list">{movements.map((movement) => <article className="operations-record" key={movement.id}><div><strong>{movement.type === "PUTAWAY" ? "Put away" : "Relocated"} {movement.quantity} · {movement.sku}</strong><span>{movement.from} → {movement.to} · {movement.actor} · {new Date(movement.createdAt).toLocaleString()}</span><small>{movement.reason || "No note recorded"}</small></div></article>)}{movements.length === 0 && <div className="empty-state">Location movements will be recorded here.</div>}</div>
  </section>;
}

"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, Warehouse } from "lucide-react";
import { createWarehouseAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";

type WarehouseRow = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  status: string;
  branchName: string;
  branchCity: string;
  balanceCount: number;
};
type BranchOption = { id: string; name: string; city: string };

export function WarehouseWorkspace({
  warehouses, branches, canManage,
}: {
  warehouses: WarehouseRow[];
  branches: BranchOption[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [branchId, setBranchId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const filtered = useMemo(() => warehouses.filter((item) =>
    `${item.code} ${item.name} ${item.branchName} ${item.branchCity} ${item.address ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  ), [query, warehouses]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await createWarehouseAction({ branchId, code, name, address });
      setFailed(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (!result.error) {
        setCode("");
        setName("");
        setAddress("");
        router.refresh();
      }
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not create the warehouse.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="warehouse-workspace">
    <div className="warehouse-summary">
      <article><span>Warehouses in scope</span><strong>{warehouses.length}</strong></article>
      <article><span>Active</span><strong>{warehouses.filter(({ status }) => status === "ACTIVE").length}</strong></article>
      <article><span>Inventory balances tracked</span><strong>{warehouses.reduce((sum, item) => sum + item.balanceCount, 0).toLocaleString()}</strong></article>
    </div>
    {canManage && <form className="warehouse-create-form" onSubmit={(event) => void create(event)}>
      <h2><Plus size={16}/>Add warehouse</h2>
      <label>Branch<SearchableSelect ariaLabel="Warehouse branch" placeholder="Select branch" searchPlaceholder="Search branches" value={branchId} onChange={setBranchId} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} — ${branch.city}` }))}/></label>
      <label>Code<input value={code} onChange={(event) => setCode(event.target.value)} required minLength={2} maxLength={20} placeholder="e.g. MAIN"/></label>
      <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={120} placeholder="Warehouse name"/></label>
      <label>Address<input value={address} onChange={(event) => setAddress(event.target.value)} maxLength={250} placeholder="Optional address"/></label>
      <button type="submit" className="primary-button action-button" disabled={busy || !branchId}><Plus size={14}/>{busy ? "Creating..." : "Create warehouse"}</button>
      {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    </form>}
    <label className="table-search warehouse-search"><Search size={15}/><input aria-label="Search warehouses" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search warehouse, branch, code or address"/></label>
    {filtered.length ? <div className="warehouse-list">{filtered.map((item) => <article className="warehouse-card" key={item.id}>
      <span className="warehouse-card-icon"><Warehouse size={18}/></span>
      <div><strong>{item.name}</strong><span>{item.code} · {item.branchName}, {item.branchCity}</span><small>{item.address ?? "No address configured"} · {item.balanceCount} inventory balances</small></div>
      <span className={`status ${item.status === "ACTIVE" ? "active" : "neutral"}`}>{item.status}</span>
    </article>)}</div> : <div className="empty-state">No warehouses match your search.</div>}
  </div>;
}

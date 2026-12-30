"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save } from "lucide-react";
import { createWarehouseAction, updateBranchAction, updateBranchOperatingSettingsAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";

type WarehouseRow = { id: string; code: string; name: string; address: string | null; status: string; productBalances: number };
type EmployeeChoice = { id: string; name: string };

type OperatingConfig = { cashRegisterName: string; invoicePrefix: string; paymentMethods: string[]; taxRate: string };

const PAYMENT_METHOD_OPTIONS = [
  ["CASH", "Cash"],
  ["CARD", "Card"],
  ["BANK_TRANSFER", "Bank transfer"],
  ["DIGITAL", "Digital"],
] as const;

export function BranchDetailTools({ branch, operatingConfig, warehouses, employees, canManage, canBulkUpdateProductTax = false, isClosed = false }: {
  branch: { id: string; name: string; city: string; address: string | null; phone: string | null; email: string | null; status: "ACTIVE" | "INACTIVE"; isMainHub?: boolean; singleStaffManagerCashier?: boolean; managerId: string | null; deputyManagerId: string | null };
  operatingConfig: OperatingConfig;
  warehouses: WarehouseRow[];
  employees: EmployeeChoice[];
  canManage: boolean;
  canBulkUpdateProductTax?: boolean;
  isClosed?: boolean;
}) {
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [warehouseName, setWarehouseName] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");
  const [warehouseAddress, setWarehouseAddress] = useState("");
  const router = useRouter();

  async function saveBranch(formData: FormData) {
    setBusy("branch"); setMessage("");
    try {
      const result = await updateBranchAction(branch.id, {
        name: String(formData.get("name") ?? ""),
        city: String(formData.get("city") ?? ""),
        address: String(formData.get("address") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        email: String(formData.get("email") ?? ""),
        status: String(formData.get("status") ?? "ACTIVE") as "ACTIVE" | "INACTIVE",
        isMainHub: formData.get("isMainHub") === "on",
        singleStaffManagerCashier: formData.get("singleStaffManagerCashier") === "on",
        managerId: String(formData.get("managerId") ?? ""),
        deputyManagerId: String(formData.get("deputyManagerId") ?? ""),
      });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function saveOperatingSettings(formData: FormData) {
    setBusy("operating"); setMessage("");
    try {
      const paymentMethods = PAYMENT_METHOD_OPTIONS
        .filter(([value]) => formData.get(value) === "on")
        .map(([value]) => value);
      const result = await updateBranchOperatingSettingsAction(branch.id, {
        cashRegisterName: String(formData.get("cashRegisterName") ?? ""),
        invoicePrefix: String(formData.get("invoicePrefix") ?? ""),
        taxRate: String(formData.get("taxRate") ?? "0"),
        paymentMethods,
        applyToExistingProducts: formData.get("applyToExistingProducts") === "on",
      });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function addWarehouse(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy("warehouse"); setMessage("");
    try {
      const result = await createWarehouseAction({ branchId: branch.id, name: warehouseName, code: warehouseCode, address: warehouseAddress });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) { setWarehouseName(""); setWarehouseCode(""); setWarehouseAddress(""); router.refresh(); }
    } finally { setBusy(""); }
  }

  return <div className="branch-detail-tools">
    {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    <section className="panel branch-edit-panel"><div className="panel-head"><div className="panel-title">Branch profile</div><span className="panel-caption">Maintain location and contact details</span></div>
      {canManage ? <form action={saveBranch} className="branch-edit-form">
        <div className="field"><label htmlFor="edit-branch-name">Branch name</label><input id="edit-branch-name" name="name" defaultValue={branch.name} required maxLength={120}/></div>
        <div className="field"><label htmlFor="edit-branch-city">City</label><input id="edit-branch-city" name="city" defaultValue={branch.city} required maxLength={100}/></div>
        <div className="field"><label htmlFor="edit-branch-address">Address</label><input id="edit-branch-address" name="address" defaultValue={branch.address ?? ""} maxLength={250}/></div>
        <div className="field"><label htmlFor="edit-branch-phone">Phone</label><input id="edit-branch-phone" name="phone" defaultValue={branch.phone ?? ""} maxLength={32}/></div>
        <div className="field"><label htmlFor="edit-branch-email">Email</label><input id="edit-branch-email" name="email" type="email" defaultValue={branch.email ?? ""}/></div>
        <div className="field"><label htmlFor="edit-branch-status">Status</label><SearchableSelect ariaLabel="Branch status" name="status" defaultValue={branch.status} options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }]}/></div>
        <div className="field"><label htmlFor="edit-branch-manager">Branch manager</label><SearchableSelect ariaLabel="Branch manager" searchPlaceholder="Search employees" name="managerId" defaultValue={branch.managerId ?? ""} placeholder="Not assigned" options={[{ value: "", label: "Not assigned" }, ...employees.map((employee) => ({ value: employee.id, label: employee.name }))]}/></div>
        <div className="field"><label htmlFor="edit-branch-deputy">Deputy manager</label><SearchableSelect ariaLabel="Deputy manager" searchPlaceholder="Search employees" name="deputyManagerId" defaultValue={branch.deputyManagerId ?? ""} placeholder="Not assigned" options={[{ value: "", label: "Not assigned" }, ...employees.map((employee) => ({ value: employee.id, label: employee.name }))]}/></div>
        <div className="field"><label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}><input type="checkbox" name="isMainHub" defaultChecked={Boolean(branch.isMainHub)}/><span>Main branch hub (central lab, lens coordination & assembly)</span></label></div>
        <div className="field"><label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}><input type="checkbox" name="singleStaffManagerCashier" defaultChecked={Boolean(branch.singleStaffManagerCashier)}/><span>Single-staff branch (one employee is both manager and cashier)</span></label></div>
        <button className="primary-button action-button" type="submit" disabled={busy === "branch"}><Save size={14}/>{busy === "branch" ? "Saving..." : "Save profile"}</button>
      </form> : <div className="branch-readonly">{branch.address ?? "No address entered"} · {branch.phone ?? "No phone"} · {branch.email ?? "No email"}</div>}
    </section>
    <section id="branch-operating-settings" className="panel branch-edit-panel"><div className="panel-head"><div className="panel-title">Operating & tax settings</div><span className="panel-caption">Manage tax rate, cash register, invoice prefix and payment methods for active branches</span></div>
      {canManage && !isClosed ? <form action={saveOperatingSettings} className="branch-edit-form">
        <div className="field"><label htmlFor="edit-branch-tax-rate">Tax rate (%)</label><input id="edit-branch-tax-rate" name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={operatingConfig.taxRate} required/><small style={{ color: "#567087" }}>Applies to branch config and unregistered/custom optical order lines. Catalog products also use their own tax rate on Products.</small></div>
        <div className="field"><label htmlFor="edit-branch-register">Cash register name</label><input id="edit-branch-register" name="cashRegisterName" defaultValue={operatingConfig.cashRegisterName} required minLength={2} maxLength={100}/></div>
        <div className="field"><label htmlFor="edit-branch-invoice-prefix">Invoice prefix</label><input id="edit-branch-invoice-prefix" name="invoicePrefix" defaultValue={operatingConfig.invoicePrefix} required minLength={2} maxLength={20}/></div>
        <div className="field"><span>Payment methods</span><div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 6 }}>{PAYMENT_METHOD_OPTIONS.map(([value, label]) => <label key={value} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}><input type="checkbox" name={value} defaultChecked={operatingConfig.paymentMethods.includes(value)}/><span>{label}</span></label>)}</div></div>
        {canBulkUpdateProductTax && <div className="field"><label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}><input type="checkbox" name="applyToExistingProducts"/><span>Also update tax rate on all products in this organization</span></label></div>}
        <button className="primary-button action-button" type="submit" disabled={busy === "operating"}><Save size={14}/>{busy === "operating" ? "Saving..." : "Save tax & operating settings"}</button>
      </form> : <div className="branch-readonly">Tax rate: {operatingConfig.taxRate}% · Register: {operatingConfig.cashRegisterName || "Not set"} · Invoice prefix: {operatingConfig.invoicePrefix || "Not set"} · Methods: {operatingConfig.paymentMethods.join(", ") || "Not set"}</div>}
    </section>
    <section className="panel"><div className="panel-head"><div className="panel-title">Warehouses</div><span className="panel-caption">{warehouses.length} stock locations</span></div>
      <div className="warehouse-list">{warehouses.map((warehouse) => <div className="warehouse-item" key={warehouse.id}><div><strong>{warehouse.name}</strong><span>{warehouse.code} · {warehouse.address ?? "No address"}</span></div><span className={`status ${warehouse.status === "ACTIVE" ? "active" : "neutral"}`}>{warehouse.status} · {warehouse.productBalances} products</span></div>)}</div>
      {!warehouses.length && <div className="empty-state">This branch does not have a warehouse yet.</div>}
      {canManage && <form className="warehouse-create" onSubmit={addWarehouse}><div className="field"><label htmlFor="warehouse-name">Warehouse name</label><input id="warehouse-name" value={warehouseName} onChange={(event) => setWarehouseName(event.target.value)} required minLength={2} maxLength={120} placeholder="Optical shop floor"/></div><div className="field"><label htmlFor="warehouse-code">Code</label><input id="warehouse-code" value={warehouseCode} onChange={(event) => setWarehouseCode(event.target.value)} required minLength={2} maxLength={20} placeholder="SHOP"/></div><div className="field"><label htmlFor="warehouse-address">Address</label><input id="warehouse-address" value={warehouseAddress} onChange={(event) => setWarehouseAddress(event.target.value)} maxLength={250} placeholder="Optional"/></div><button className="secondary-button action-button" type="submit" disabled={busy === "warehouse"}><Plus size={14}/>{busy === "warehouse" ? "Creating..." : "Add warehouse"}</button></form>}
    </section>
  </div>;
}

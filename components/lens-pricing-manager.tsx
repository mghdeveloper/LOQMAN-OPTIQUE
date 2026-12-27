"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { deleteLensPricingRuleAction, getLensPricingMatrixVersionAction, saveLensPricingRuleAction } from "@/app/lens-pricing-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";
import type { LensPricingCategory } from "@prisma/client";

export type LensPricingRuleRow = {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  productId: string | null;
  productLabel: string | null;
  category: LensPricingCategory;
  code: string;
  label: string;
  minValue: string;
  maxValue: string;
  costAmount: string | null;
  sellingAmount: string;
  perEye: boolean;
  isActive: boolean;
  priority: number;
  versionId?: string;
  versionNumber?: number;
};

export type LensPricingVersionRow = {
  id: string;
  matrixId: string;
  matrixName: string;
  productId: string | null;
  supplierId: string | null;
  version: number;
  status: string;
  currencyCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  ruleCount: number;
};

const CATEGORIES: { value: LensPricingCategory; label: string; isRange?: boolean }[] = [
  { value: "BASE_TYPE", label: "Base per lens type" },
  { value: "MATERIAL", label: "Material" },
  { value: "INDEX", label: "Refractive index" },
  { value: "COATING", label: "Coating" },
  { value: "TINT", label: "Tint / color" },
  { value: "SPH_RANGE", label: "SPH range (effective power)", isRange: true },
  { value: "CYL_RANGE", label: "CYL range (|CYL|)", isRange: true },
  { value: "ADD_RANGE", label: "ADD range (|ADD|)", isRange: true },
  { value: "CUSTOM_OPTION", label: "Custom option" },
  { value: "FITTING_FEE", label: "Fitting fee" },
];

function formatEffectiveDate(value: string): string {
  return `${new Date(value).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function LensPricingManager({
  rules,
  versions,
  suppliers,
  lensProducts,
  baseCurrencyCode,
  canManage,
  lockedProductId,
  lockedSupplierId,
}: {
  rules: LensPricingRuleRow[];
  versions: LensPricingVersionRow[];
  suppliers: { id: string; name: string }[];
  lensProducts: { id: string; label: string }[];
  baseCurrencyCode: string;
  canManage: boolean;
  lockedProductId?: string;
  lockedSupplierId?: string | null;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [supplierFilter, setSupplierFilter] = useState("");
  const [category, setCategory] = useState<LensPricingCategory>("BASE_TYPE");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [historyVersion, setHistoryVersion] = useState<{ matrixName: string; number: number; status: string; currencyCode: string } | null>(null);
  const [historyRules, setHistoryRules] = useState<LensPricingRuleRow[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);

  const isRange = Boolean(CATEGORIES.find((c) => c.value === category)?.isRange);
  const visibleRules = rules.filter((r) =>
    (!lockedProductId || r.productId === lockedProductId || (r.productId === null && (!r.supplierId || r.supplierId === lockedSupplierId)))
    && (!supplierFilter || r.supplierId === supplierFilter || r.supplierId === null));
  const visibleVersions = versions.filter((version) =>
    !lockedProductId
    || version.productId === lockedProductId
    || (version.productId === null && (!version.supplierId || version.supplierId === lockedSupplierId)));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const f = new FormData(formElement);
    setBusy(true);
    setMessage("");
    try {
      const result = await saveLensPricingRuleAction({
        supplierId: String(f.get("supplierId") ?? ""),
        productId: String(f.get("productId") ?? ""),
        category,
        code: String(f.get("code") ?? ""),
        label: String(f.get("label") ?? ""),
        minValue: isRange ? String(f.get("minValue") ?? "") : "",
        maxValue: isRange ? String(f.get("maxValue") ?? "") : "",
        costAmount: String(f.get("costAmount") ?? "0"),
        sellingAmount: String(f.get("sellingAmount") ?? "0"),
        perEye: f.get("perEye") === "on",
        isActive: true,
        priority: Number(f.get("priority") ?? 0),
      });
      setIsError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) {
        formElement.reset();
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm(t("Delete this lens pricing rule?"))) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await deleteLensPricingRuleAction(id);
      setIsError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Deleted.");
      if (!result.error) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function viewVersion(id: string) {
    setLoadingHistory(true);
    setHistoryError("");
    try {
      const result = await getLensPricingMatrixVersionAction(id);
      if (result.error || !result.version) {
        setHistoryError(result.error ?? t("Could not load this pricing version."));
        setHistoryVersion(null);
        setHistoryRules([]);
      } else {
        setHistoryVersion(result.version);
        setHistoryRules(result.rules);
      }
    } finally {
      setLoadingHistory(false);
    }
  }

  return <details className="panel" style={{ marginTop: 18, padding: 18 }}>
    <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 15 }}>
      <LocalizedText>Lens pricing matrix (cost & selling per supplier)</LocalizedText>{lockedProductId ? ` · ${lensProducts.find((product) => product.id === lockedProductId)?.label ?? ""}` : ""} · {rules.length}
    </summary>
    <p style={{ color: "#567087", margin: "8px 0 14px", fontSize: 13 }}>
      <LocalizedText>Configure base prices, materials, indices, coatings, tints, SPH/CYL/ADD ranges, custom options, and fitting fees. Supplier-specific rules override global defaults. Missing ranges block pricing.</LocalizedText>
    </p>
    {message && <p className={isError ? "form-error" : "form-success"} role={isError ? "alert" : "status"}>{t(message)}</p>}

    <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}>
      <label style={{ fontSize: 13 }}>
        <LocalizedText>Filter by supplier</LocalizedText>{" "}
        <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}>
          <option value="">{t("All suppliers & global")}</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
    </div>

    {canManage && <form className="management-form" onSubmit={save} style={{ marginBottom: 16 }}>
      <label><LocalizedText>Category</LocalizedText>
        <select value={category} onChange={(e) => setCategory(e.target.value as LensPricingCategory)}>
          {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      <label><LocalizedText>Code</LocalizedText><input name="code" required maxLength={60} placeholder={isRange ? "SPH_225_400" : "PROGRESSIVE"}/></label>
      <label><LocalizedText>Label</LocalizedText><input name="label" required maxLength={120} placeholder={isRange ? "Sphere 2.25-4.00" : "Progressive lens"}/></label>
      {lockedProductId ? <>
        <input type="hidden" name="productId" value={lockedProductId}/>
        <input type="hidden" name="supplierId" value=""/>
      </> : <>
      <label><LocalizedText>Supplier (blank = global)</LocalizedText>
        <select name="supplierId" defaultValue="">
          <option value="">{t("Global default")}</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label><LocalizedText>Lens product (optional override)</LocalizedText>
        <select name="productId" defaultValue="">
          <option value="">{t("All lenses")}</option>
          {lensProducts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      </>}
      {isRange && <>
        <label><LocalizedText>Min power</LocalizedText><input name="minValue" type="number" step="0.01" required placeholder="0.00"/></label>
        <label><LocalizedText>Max power</LocalizedText><input name="maxValue" type="number" step="0.01" required placeholder="2.00"/></label>
      </>}
      <label><LocalizedText>Supplier cost</LocalizedText> ({baseCurrencyCode})<input name="costAmount" type="number" min="0" step="0.01" required placeholder="0.00"/></label>
      <label><LocalizedText>Selling price</LocalizedText> ({baseCurrencyCode})<input name="sellingAmount" type="number" min="0" step="0.01" required placeholder="0.00"/></label>
      <label><LocalizedText>Priority</LocalizedText><input name="priority" type="number" min="0" max="1000" defaultValue={0}/></label>
      <label style={{ display: "flex", alignItems: "center", gap: 6 }}><input type="checkbox" name="perEye" defaultChecked={category !== "FITTING_FEE"}/><span><LocalizedText>Per eye (uncheck for pair/job)</LocalizedText></span></label>
      <button type="submit" className="primary-button action-button" disabled={busy}><Plus size={14}/>{t("Add pricing rule")}</button>
    </form>}

    <div className="table-wrap"><table className="data-table">
      <thead><tr>
        <th>{t("Category")}</th><th>{t("Code / label")}</th><th>{t("Scope")}</th><th>{t("Version")}</th><th>{t("Range")}</th>
        <th>{t("Cost")}</th><th>{t("Selling")}</th><th>{t("Unit")}</th>{canManage && <th/>}
      </tr></thead>
      <tbody>{visibleRules.map((rule) => <tr key={rule.id}>
        <td>{rule.category.replaceAll("_", " ")}</td>
        <td><strong>{rule.label}</strong><small style={{ display: "block", color: "#64748b" }}>{rule.code}</small></td>
        <td>{rule.productLabel ?? rule.supplierName ?? "Global"}</td>
        <td>{rule.versionNumber ? `v${rule.versionNumber}` : "—"}</td>
        <td>{rule.minValue || rule.maxValue ? `${rule.minValue} → ${rule.maxValue}` : "—"}</td>
        <td>{rule.costAmount !== null ? `${rule.costAmount} ${baseCurrencyCode}` : "—"}</td>
        <td><strong>{rule.sellingAmount} {baseCurrencyCode}</strong></td>
        <td>{rule.perEye ? "Per eye" : "Per pair"}</td>
        {canManage && <td><button type="button" className="icon-button" disabled={busy} aria-label={t("Delete rule")} onClick={() => void remove(rule.id)}><Trash2 size={14}/></button></td>}
      </tr>)}</tbody>
    </table></div>
    {!visibleRules.length && <div className="empty-inline">{t("No lens pricing rules configured yet.")}</div>}
    <details style={{ marginTop: 14 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 13 }}>{t("Published version history")} · {visibleVersions.length}</summary>
      {visibleVersions.length ? <div className="table-wrap"><table className="data-table">
        <thead><tr><th>{t("Matrix")}</th><th>{t("Version")}</th><th>{t("Status")}</th><th>{t("Currency")}</th><th>{t("Effective from")}</th><th>{t("Effective to")}</th><th>{t("Rules")}</th><th/></tr></thead>
        <tbody>{visibleVersions.map((version) => <tr key={version.id}>
          <td>{version.matrixName}</td>
          <td>v{version.version}</td>
          <td>{version.status}</td>
          <td>{version.currencyCode}</td>
          <td>{formatEffectiveDate(version.effectiveFrom)}</td>
          <td>{version.effectiveTo ? formatEffectiveDate(version.effectiveTo) : t("Current")}</td>
          <td>{version.ruleCount}</td>
          <td><button type="button" className="text-button" disabled={loadingHistory} onClick={() => void viewVersion(version.id)}>{t("View rules")}</button></td>
        </tr>)}</tbody>
      </table></div> : <div className="empty-inline">{t("No published versions yet.")}</div>}
    </details>
    {historyError && <p className="form-error" role="alert">{t(historyError)}</p>}
    {historyVersion && <section className="panel" style={{ marginTop: 12, padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
        <strong>{t("Version rules")}: {historyVersion.matrixName} · v{historyVersion.number} · {historyVersion.status}</strong>
        <button type="button" className="text-button" onClick={() => { setHistoryVersion(null); setHistoryRules([]); }}>{t("Close")}</button>
      </div>
      <div className="table-wrap"><table className="data-table">
        <thead><tr><th>{t("Category")}</th><th>{t("Code / label")}</th><th>{t("Range")}</th><th>{t("Cost")}</th><th>{t("Selling")}</th><th>{t("Unit")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>{historyRules.map((rule) => <tr key={rule.id}>
          <td>{rule.category.replaceAll("_", " ")}</td>
          <td><strong>{rule.label}</strong><small style={{ display: "block", color: "#64748b" }}>{rule.code}</small></td>
          <td>{rule.minValue || rule.maxValue ? `${rule.minValue} → ${rule.maxValue}` : "—"}</td>
          <td>{rule.costAmount} {historyVersion.currencyCode}</td>
          <td><strong>{rule.sellingAmount} {historyVersion.currencyCode}</strong></td>
          <td>{rule.perEye ? t("Per eye") : t("Per pair")}</td>
          <td>{rule.isActive ? t("Active") : t("Inactive")}</td>
        </tr>)}</tbody>
      </table></div>
      {!historyRules.length && <div className="empty-inline">{t("This version contains no pricing rules.")}</div>}
    </section>}
  </details>;
}

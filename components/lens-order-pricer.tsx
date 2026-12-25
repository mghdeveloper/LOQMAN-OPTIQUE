"use client";

import { useState } from "react";
import { AlertTriangle, Calculator } from "lucide-react";
import { priceLensOrderAction } from "@/app/lens-pricing-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";

type PricerOption = { code: string; label: string; category: string };
type BreakdownLine = { ruleId: string; category: string; code: string; label: string; scope: string; cost: string | null; selling: string };
type PricerBreakdown = {
  right: { sph: string; cyl: string; spherePower: string; absCyl: string; lines: BreakdownLine[]; cost: string | null; selling: string };
  left: { sph: string; cyl: string; spherePower: string; absCyl: string; lines: BreakdownLine[]; cost: string | null; selling: string };
  sharedLines: BreakdownLine[];
  totalCost: string | null;
  grossSelling: string;
  discountAmount: string;
  netSellingExclTax: string;
  taxRate: string;
  taxAmount: string;
  totalInclTax: string;
  profit: string | null;
};

export function LensOrderPricer({
  prescriptionId,
  productId,
  supplierId,
  options,
  currencyCode,
  onApply,
}: {
  prescriptionId: string;
  productId?: string;
  supplierId?: string;
  options: PricerOption[];
  currencyCode: string;
  onApply?: (payload: {
    description: string;
    sellingExclTax: string;
    totalCost: string | null;
    breakdown: PricerBreakdown;
  }) => void;
}) {
  const { t } = useI18n();
  const baseTypes = options.filter((o) => o.category === "BASE_TYPE");
  const materials = options.filter((o) => o.category === "MATERIAL");
  const indices = options.filter((o) => o.category === "INDEX");
  const coatings = options.filter((o) => o.category === "COATING");
  const tints = options.filter((o) => o.category === "TINT");
  const customOptions = options.filter((o) => o.category === "CUSTOM_OPTION");
  const fittingFees = options.filter((o) => o.category === "FITTING_FEE");

  const [baseTypeCode, setBaseTypeCode] = useState(baseTypes[0]?.code ?? "");
  const [materialCode, setMaterialCode] = useState("");
  const [indexCode, setIndexCode] = useState("");
  const [coatingCodes, setCoatingCodes] = useState<string[]>([]);
  const [tintCode, setTintCode] = useState("");
  const [customOptionCodes, setCustomOptionCodes] = useState<string[]>([]);
  const [fittingFeeCode, setFittingFeeCode] = useState("");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canSeeCost, setCanSeeCost] = useState(false);
  const [breakdown, setBreakdown] = useState<PricerBreakdown | null>(null);

  function toggle(code: string, list: string[], setter: (next: string[]) => void) {
    setter(list.includes(code) ? list.filter((c) => c !== code) : [...list, code]);
  }

  async function calculate() {
    if (!prescriptionId || !baseTypeCode) return;
    setBusy(true);
    setError("");
    setBreakdown(null);
    try {
      const result = await priceLensOrderAction({
        prescriptionId,
        productId: productId || undefined,
        supplierId: supplierId || undefined,
        baseTypeCode,
        materialCode: materialCode || undefined,
        indexCode: indexCode || undefined,
        coatingCodes,
        tintCode: tintCode || undefined,
        customOptionCodes,
        fittingFeeCode: fittingFeeCode || undefined,
        discountAmount: discountAmount || "0",
      });
      if (result.error || !result.breakdown) {
        setError(result.error ?? "No matching pricing range found.");
      } else {
        setCanSeeCost(Boolean(result.canSeeCostProfit));
        setBreakdown(result.breakdown);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!baseTypes.length) return null;

  return <section className="panel" style={{ padding: 14, marginTop: 10, background: "#f8fafc", border: "1px solid #cbd5e1" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
      <Calculator size={16}/>
      <strong><LocalizedText>Live lens pricing calculator (from prescription)</LocalizedText></strong>
    </div>
    {!prescriptionId && <p style={{ fontSize: 12, color: "#64748b" }}><LocalizedText>Select a customer prescription first to calculate per-eye lens pricing.</LocalizedText></p>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 8 }}>
      <label style={{ fontSize: 12 }}>{t("Lens type")} *
        <select value={baseTypeCode} onChange={(e) => setBaseTypeCode(e.target.value)}>
          {baseTypes.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
        </select>
      </label>
      {materials.length > 0 && <label style={{ fontSize: 12 }}>{t("Material")}
        <select value={materialCode} onChange={(e) => setMaterialCode(e.target.value)}>
          <option value="">{t("None")}</option>
          {materials.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
        </select>
      </label>}
      {indices.length > 0 && <label style={{ fontSize: 12 }}>{t("Index")}
        <select value={indexCode} onChange={(e) => setIndexCode(e.target.value)}>
          <option value="">{t("None")}</option>
          {indices.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
        </select>
      </label>}
      {tints.length > 0 && <label style={{ fontSize: 12 }}>{t("Tint")}
        <select value={tintCode} onChange={(e) => setTintCode(e.target.value)}>
          <option value="">{t("None")}</option>
          {tints.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
        </select>
      </label>}
      {fittingFees.length > 0 && <label style={{ fontSize: 12 }}>{t("Fitting fee")}
        <select value={fittingFeeCode} onChange={(e) => setFittingFeeCode(e.target.value)}>
          <option value="">{t("None")}</option>
          {fittingFees.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
        </select>
      </label>}
      <label style={{ fontSize: 12 }}>{t("Discount")} ({currencyCode})
        <input type="number" min="0" step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)}/>
      </label>
    </div>
    {(coatings.length > 0 || customOptions.length > 0) && <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8, fontSize: 12 }}>
      {coatings.map((o) => <label key={o.code} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <input type="checkbox" checked={coatingCodes.includes(o.code)} onChange={() => toggle(o.code, coatingCodes, setCoatingCodes)}/>
        <span>{o.label}</span>
      </label>)}
      {customOptions.map((o) => <label key={o.code} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <input type="checkbox" checked={customOptionCodes.includes(o.code)} onChange={() => toggle(o.code, customOptionCodes, setCustomOptionCodes)}/>
        <span>{o.label}</span>
      </label>)}
    </div>}
    <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
      <button type="button" className="secondary-button action-button" disabled={busy || !prescriptionId || !baseTypeCode} onClick={() => void calculate()}>
        {busy ? t("Calculating...") : t("Calculate live lens price")}
      </button>
      {breakdown && onApply && <button type="button" className="primary-button action-button" onClick={() => {
        const baseLabel = baseTypes.find((b) => b.code === baseTypeCode)?.label ?? baseTypeCode;
        const optLabels = [
          materials.find((m) => m.code === materialCode)?.label,
          indices.find((i) => i.code === indexCode)?.label,
          ...coatings.filter((c) => coatingCodes.includes(c.code)).map((c) => c.label),
          tints.find((tItem) => tItem.code === tintCode)?.label,
          ...customOptions.filter((c) => customOptionCodes.includes(c.code)).map((c) => c.label),
        ].filter(Boolean);
        onApply({
          description: [baseLabel, ...optLabels].join(" · "),
          sellingExclTax: breakdown.netSellingExclTax,
          totalCost: breakdown.totalCost,
          breakdown,
        });
      }}>{t("Apply price to order")}</button>}
    </div>
    {error && <p className="form-error" role="alert" style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 6 }}><AlertTriangle size={15}/>{error}</p>}
    {breakdown && <div style={{ marginTop: 10, fontSize: 12, display: "grid", gap: 6 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {([["Right eye (OD)", breakdown.right], ["Left eye (OS)", breakdown.left]] as const).map(([label, eye]) => <div key={label} style={{ background: "#fff", padding: 8, borderRadius: 8, border: "1px solid #e2e8f0" }}>
          <strong>{label}</strong> · SPH {eye.sph} / CYL {eye.cyl} (eff. {eye.spherePower})
          {eye.lines.map((line) => <div key={`${label}-${line.ruleId}`} style={{ display: "flex", justifyContent: "space-between", marginTop: 2 }}>
            <span>{line.label}</span>
            <span>{canSeeCost && line.cost !== null ? `${line.cost} / ` : ""}{line.selling}</span>
          </div>)}
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, borderTop: "1px solid #e2e8f0", marginTop: 4, paddingTop: 4 }}>
            <span>Subtotal</span>
            <span>{canSeeCost && eye.cost !== null ? `${eye.cost} / ` : ""}{eye.selling} {currencyCode}</span>
          </div>
        </div>)}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, background: "#fff", padding: 8, borderRadius: 8, border: "1px solid #e2e8f0", fontWeight: 700 }}>
        <span>{t("Selling (excl. tax)")}: {breakdown.netSellingExclTax} {currencyCode}</span>
        <span>{t("Tax")}: {breakdown.taxAmount} {currencyCode}</span>
        <span>{t("Total (incl. tax)")}: {breakdown.totalInclTax} {currencyCode}</span>
        {canSeeCost && breakdown.totalCost !== null && <span>{t("Supplier cost")}: {breakdown.totalCost} {currencyCode}</span>}
        {canSeeCost && breakdown.profit !== null && <span style={{ color: Number(breakdown.profit) >= 0 ? "#15803d" : "#b91c1c" }}>{t("Profit")}: {breakdown.profit} {currencyCode}</span>}
      </div>
    </div>}
  </section>;
}

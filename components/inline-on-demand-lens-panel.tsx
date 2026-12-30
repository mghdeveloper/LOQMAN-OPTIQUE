"use client";

import { useState } from "react";
import { CheckCircle2, Search, X } from "lucide-react";
import { SearchableSelect } from "@/components/searchable-select";
import { LocalizedText, useI18n } from "@/components/language-provider";
import { checkLensAvailabilityAction } from "@/app/optical-sales-actions";
import { priceLensOrderAction } from "@/app/lens-pricing-actions";
import type { LensMatchResult } from "@/lib/lens-fulfillment";

export type InlineLensFamilyOption = {
  id: string;
  sku: string;
  name: string;
  manufacturer: string | null;
  supplierId: string | null;
  lensSourcingType: string | null;
  retailPrice: string;
  taxRate: string;
  processingFee: string | null;
  specifications: { key: string; value: string }[];
};

export type InlineLensPricingRuleOption = {
  category: string;
  code: string;
  label: string;
  supplierId: string | null;
  productId: string | null;
  priority: number;
};

export type InlineOnDemandLensState = {
  mode: "REGISTERED" | "UNREGISTERED";
  lensFamilyId: string;
  unregisteredLensName: string;
  unregisteredManufacturer: string;
  unregisteredSpecifications: { key: string; value: string }[];
  minimumDiameter: string;
  frameMeasurements: string;
  fittingMeasurements: string;
  pairSellingPrice: string;
  supplierOfferDetails: string;
  manualPriceMode: boolean;
  pricingChoices: {
    baseTypeCode: string;
    materialCode: string;
    indexCode: string;
    tintCode: string;
    coatingCodes: string[];
    customOptionCodes: string[];
    fittingFeeCode: string;
  };
  pricedTotalInclTax: string | null;
  pricedGrossSelling: string | null;
  pricedTaxRate: string | null;
  pricedTaxAmount: string | null;
  pricedLines: { scope: string; label: string; selling: string }[];
  pricedVersionLabels: string[];
  pricingFailure: { message: string; missingCategory: string } | null;
  availabilityStatus: string | null;
  availabilityRight: number | null;
  availabilityLeft: number | null;
  availabilityFulfillment: string | null;
  professionalReviewConfirmed: boolean;
};

export function createInitialInlineOnDemandLens(canUseUnregisteredLens: boolean): InlineOnDemandLensState {
  return {
    mode: canUseUnregisteredLens ? "UNREGISTERED" : "REGISTERED",
    lensFamilyId: "",
    unregisteredLensName: "",
    unregisteredManufacturer: "",
    unregisteredSpecifications: [
      { key: "Lens design", value: "" },
      { key: "Material", value: "" },
      { key: "Index", value: "" },
      { key: "Coatings", value: "" },
      { key: "Tint", value: "" },
    ],
    minimumDiameter: "",
    frameMeasurements: "",
    fittingMeasurements: "",
    pairSellingPrice: "",
    supplierOfferDetails: "",
    manualPriceMode: false,
    pricingChoices: {
      baseTypeCode: "",
      materialCode: "",
      indexCode: "",
      tintCode: "",
      coatingCodes: [],
      customOptionCodes: [],
      fittingFeeCode: "",
    },
    pricedTotalInclTax: null,
    pricedGrossSelling: null,
    pricedTaxRate: null,
    pricedTaxAmount: null,
    pricedLines: [],
    pricedVersionLabels: [],
    pricingFailure: null,
    availabilityStatus: null,
    availabilityRight: null,
    availabilityLeft: null,
    availabilityFulfillment: null,
    professionalReviewConfirmed: false,
  };
}

export function isInlineOnDemandLensReady(
  state: InlineOnDemandLensState,
  input: { prescriptionId: string; canOverridePrices: boolean; canUseUnregisteredLens: boolean; hasRegisteredFamily: boolean; isCustomMade: boolean },
) {
  if (!input.prescriptionId || !state.professionalReviewConfirmed) return false;
  if (state.mode === "UNREGISTERED") {
    return (
      input.canUseUnregisteredLens &&
      state.unregisteredLensName.trim().length >= 2 &&
      /^\d+(?:\.\d{1,2})?$/.test(state.pairSellingPrice) &&
      Number(state.pairSellingPrice) > 0
    );
  }
  if (!input.hasRegisteredFamily || !state.minimumDiameter || Number(state.minimumDiameter) <= 0) return false;
  if (!state.availabilityFulfillment) return false;
  if (!input.isCustomMade) return true;
  if (state.manualPriceMode) {
    return input.canOverridePrices && /^\d+(?:\.\d{1,2})?$/.test(state.pairSellingPrice) && Number(state.pairSellingPrice) > 0;
  }
  if (state.pricedTotalInclTax !== null) return true;
  return Boolean(
    state.pricingFailure &&
      input.canOverridePrices &&
      /^\d+(?:\.\d{1,2})?$/.test(state.pairSellingPrice) &&
      Number(state.pairSellingPrice) > 0,
  );
}

export function InlineOnDemandLensPanel({
  state,
  onChange,
  onRemove,
  branchId,
  prescriptionId,
  allowExpiredPrescription = false,
  lensFamilies,
  pricingRules,
  currencyCode,
  canOverridePrices,
  canUseUnregisteredLens,
  busy,
}: {
  state: InlineOnDemandLensState;
  onChange: (patch: Partial<InlineOnDemandLensState>) => void;
  onRemove: () => void;
  branchId: string;
  prescriptionId: string;
  allowExpiredPrescription?: boolean;
  lensFamilies: InlineLensFamilyOption[];
  pricingRules: InlineLensPricingRuleOption[];
  currencyCode: string;
  canOverridePrices: boolean;
  canUseUnregisteredLens: boolean;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [localBusy, setLocalBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  const selectedFamily = lensFamilies.find((family) => family.id === state.lensFamilyId) ?? null;
  const isUnregistered = state.mode === "UNREGISTERED";
  const formatMoney = (value: string | number) =>
    `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0)} ${currencyCode}`;

  const pricingOptions = (category: string) => {
    const scoped = pricingRules.filter(
      (rule) =>
        rule.category === category &&
        (!rule.productId || rule.productId === selectedFamily?.id) &&
        (!rule.supplierId || rule.supplierId === selectedFamily?.supplierId),
    );
    const byCode = new Map<string, InlineLensPricingRuleOption>();
    for (const rule of scoped) {
      const current = byCode.get(rule.code);
      if (!current || rule.priority > current.priority) byCode.set(rule.code, rule);
    }
    return [...byCode.values()].sort((a, b) => a.label.localeCompare(b.label));
  };

  async function runPriceCheck() {
    if (!prescriptionId || !state.lensFamilyId || !state.pricingChoices.baseTypeCode) return;
    setLocalBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const result = await priceLensOrderAction({
        prescriptionId,
        productId: state.lensFamilyId,
        ...state.pricingChoices,
      });
      if (result.error || !result.breakdown) {
        setFailed(true);
        setMessage(t(result.error ?? "Could not calculate the lens price."));
        onChange({
          pricedTotalInclTax: null,
          pricedGrossSelling: null,
          pricedTaxRate: null,
          pricedTaxAmount: null,
          pricedLines: [],
          pricedVersionLabels: [],
          pricingFailure: result.missingCategory
            ? { message: result.error ?? "A required pricing rule is missing.", missingCategory: result.missingCategory }
            : null,
        });
        return;
      }
      const b = result.breakdown;
      onChange({
        pricedTotalInclTax: b.totalInclTax,
        pricedGrossSelling: b.grossSelling,
        pricedTaxRate: b.taxRate,
        pricedTaxAmount: b.taxAmount,
        pricedLines: [
          ...b.right.lines.map((line) => ({ scope: "OD", label: line.label, selling: line.selling })),
          ...b.left.lines.map((line) => ({ scope: "OS", label: line.label, selling: line.selling })),
          ...b.sharedLines.map((line) => ({ scope: "PAIR", label: line.label, selling: line.selling })),
        ],
        pricedVersionLabels: b.appliedVersions.map((v) => `${v.matrixName} · v${v.version}`),
        pricingFailure: null,
      });
    } finally {
      setLocalBusy(false);
    }
  }

  async function runAvailabilityCheck() {
    if (!branchId || !prescriptionId || !state.lensFamilyId || !state.minimumDiameter) return;
    setLocalBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const result = await checkLensAvailabilityAction({
        branchId,
        prescriptionId,
        allowExpiredPrescription,
        productId: state.lensFamilyId,
        minimumDiameter: state.minimumDiameter,
      });
      if (result.error || !result.availability) {
        setFailed(true);
        setMessage(t(result.error ?? "Could not check availability."));
        onChange({ availabilityStatus: null, availabilityRight: null, availabilityLeft: null, availabilityFulfillment: null });
        return;
      }
      const av = result.availability as LensMatchResult;
      onChange({
        availabilityStatus: av.status,
        availabilityRight: av.rightAvailable,
        availabilityLeft: av.leftAvailable,
        availabilityFulfillment: av.fulfillment,
      });
      setMessage(`${av.status} · OD ${av.rightAvailable} / OS ${av.leftAvailable}`);
    } finally {
      setLocalBusy(false);
    }
  }

  return (
    <section className="panel" style={{ marginTop: 12, padding: 14, border: "1px solid #cbd5e1", background: "#f8fafc" }}>
      <div className="panel-head" style={{ marginBottom: 10 }}>
        <div>
          <strong className="panel-title"><LocalizedText>On-demand lens (same order)</LocalizedText></strong>
          <p style={{ margin: "2px 0 0", fontSize: 12, color: "#64748b" }}>
            <LocalizedText>Uses the branch, customer, prescription, and frame selected in this order.</LocalizedText>
          </p>
        </div>
        <button type="button" className="icon-button" aria-label={t("Remove on-demand lens")} onClick={onRemove} disabled={busy || localBusy}>
          <X size={15} />
        </button>
      </div>

      {!prescriptionId && (
        <p className="my-workspace-warning" role="alert">
          <LocalizedText>Select a customer prescription in this order before configuring an on-demand lens.</LocalizedText>
        </p>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0" }}>
        <button
          type="button"
          className={!isUnregistered ? "primary-button" : "secondary-button"}
          aria-pressed={!isUnregistered}
          onClick={() => {
            setMessage("");
            setFailed(false);
            onChange({
              mode: "REGISTERED",
              professionalReviewConfirmed: false,
            });
          }}
        >
          <LocalizedText>Existing lens family</LocalizedText>
        </button>
        {canUseUnregisteredLens && (
          <button
            type="button"
            className={isUnregistered ? "primary-button" : "secondary-button"}
            aria-pressed={isUnregistered}
            onClick={() => {
              setMessage("");
              setFailed(false);
              onChange({
                mode: "UNREGISTERED",
                lensFamilyId: "",
                pricedTotalInclTax: null,
                pricingFailure: null,
                availabilityFulfillment: null,
                availabilityStatus: null,
                professionalReviewConfirmed: false,
              });
            }}
          >
            <LocalizedText>Not in catalog (new lens details)</LocalizedText>
          </button>
        )}
      </div>

      {!isUnregistered ? (
        <div className="prescription-form-grid">
          <label className="span-two">
            <LocalizedText>Lens family</LocalizedText>
            <SearchableSelect
              ariaLabel={t("Lens family")}
              required
              placeholder={t("Select optical lens family")}
              value={state.lensFamilyId}
              options={lensFamilies.map((family) => ({
                value: family.id,
                label: `${family.name} · ${family.manufacturer ?? t("Manufacturer not set")}`,
                keywords: family.sku,
              }))}
              onChange={(value) => {
                setMessage("");
                setFailed(false);
                onChange({
                  lensFamilyId: value,
                  pricedTotalInclTax: null,
                  pricedGrossSelling: null,
                  pricedTaxRate: null,
                  pricedTaxAmount: null,
                  pricedLines: [],
                  pricedVersionLabels: [],
                  pricingFailure: null,
                  availabilityStatus: null,
                  availabilityFulfillment: null,
                  pairSellingPrice: "",
                  manualPriceMode: false,
                  pricingChoices: { baseTypeCode: "", materialCode: "", indexCode: "", tintCode: "", coatingCodes: [], customOptionCodes: [], fittingFeeCode: "" },
                  professionalReviewConfirmed: false,
                });
              }}
            />
          </label>

          {selectedFamily && (
            <div className="pos-lens-family-details span-two">
              <strong>{selectedFamily.sku} · {selectedFamily.lensSourcingType?.replaceAll("_", " ")}</strong>
              {selectedFamily.lensSourcingType !== "CUSTOM_MADE" && (
                <>
                  <span><LocalizedText>Base lens price</LocalizedText>: {formatMoney(selectedFamily.retailPrice)}</span>
                  {selectedFamily.specifications.map((spec) => (
                    <span key={spec.key}>{spec.key}: {spec.value}</span>
                  ))}
                </>
              )}
            </div>
          )}

          {selectedFamily?.lensSourcingType === "CUSTOM_MADE" && (
            <div className="pos-lens-family-details span-two">
              {canOverridePrices && (
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={state.manualPriceMode}
                    onChange={(event) => onChange({ manualPriceMode: event.target.checked, pricedTotalInclTax: null, pricingFailure: null })}
                  />
                  <LocalizedText>Enter manual pair selling price instead of using the pricing matrix</LocalizedText>
                </label>
              )}

              {state.manualPriceMode && canOverridePrices ? (
                <>
                  <label>
                    {t("Pair selling price before tax")} ({currencyCode})
                    <input
                      required
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={state.pairSellingPrice}
                      onChange={(event) => onChange({ pairSellingPrice: event.target.value })}
                    />
                  </label>
                  <label>
                    <LocalizedText>Supplier offer details</LocalizedText>
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={state.supplierOfferDetails}
                      onChange={(event) => onChange({ supplierOfferDetails: event.target.value })}
                    />
                  </label>
                </>
              ) : (
                <>
                  {(["BASE_TYPE", "MATERIAL", "INDEX", "TINT"] as const).map((category) => {
                    const key = category === "BASE_TYPE" ? "baseTypeCode" : category === "MATERIAL" ? "materialCode" : category === "INDEX" ? "indexCode" : "tintCode";
                    const options = pricingOptions(category);
                    return options.length ? (
                      <label key={category}>
                        {category.replaceAll("_", " ")}
                        <SearchableSelect
                          ariaLabel={category}
                          value={state.pricingChoices[key]}
                          placeholder={`Select ${category.toLowerCase().replaceAll("_", " ")}`}
                          options={[{ value: "", label: t("Not selected") }, ...options.map((rule) => ({ value: rule.code, label: rule.label }))]}
                          onChange={(value) => onChange({
                            pricingChoices: { ...state.pricingChoices, [key]: value },
                            pricedTotalInclTax: null,
                            pricingFailure: null,
                          })}
                        />
                      </label>
                    ) : null;
                  })}
                  {pricingOptions("COATING").length > 0 && (
                    <label>
                      <LocalizedText>Coatings</LocalizedText>
                      <select
                        multiple
                        value={state.pricingChoices.coatingCodes}
                        onChange={(event) => onChange({
                          pricingChoices: { ...state.pricingChoices, coatingCodes: [...event.target.selectedOptions].map((o) => o.value) },
                          pricedTotalInclTax: null,
                          pricingFailure: null,
                        })}
                      >
                        {pricingOptions("COATING").map((rule) => <option key={rule.code} value={rule.code}>{rule.label}</option>)}
                      </select>
                    </label>
                  )}
                  {pricingOptions("CUSTOM_OPTION").length > 0 && (
                    <label>
                      <LocalizedText>Additional options</LocalizedText>
                      <select
                        multiple
                        value={state.pricingChoices.customOptionCodes}
                        onChange={(event) => onChange({
                          pricingChoices: { ...state.pricingChoices, customOptionCodes: [...event.target.selectedOptions].map((o) => o.value) },
                          pricedTotalInclTax: null,
                          pricingFailure: null,
                        })}
                      >
                        {pricingOptions("CUSTOM_OPTION").map((rule) => <option key={rule.code} value={rule.code}>{rule.label}</option>)}
                      </select>
                    </label>
                  )}
                  {pricingOptions("FITTING_FEE").length > 0 && (
                    <label>
                      <LocalizedText>Fitting fee</LocalizedText>
                      <SearchableSelect
                        ariaLabel="Fitting fee"
                        value={state.pricingChoices.fittingFeeCode}
                        options={[{ value: "", label: t("No fitting fee") }, ...pricingOptions("FITTING_FEE").map((rule) => ({ value: rule.code, label: rule.label }))]}
                        onChange={(value) => onChange({
                          pricingChoices: { ...state.pricingChoices, fittingFeeCode: value },
                          pricedTotalInclTax: null,
                          pricingFailure: null,
                        })}
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    className="secondary-button action-button"
                    disabled={busy || localBusy || !prescriptionId || !state.pricingChoices.baseTypeCode}
                    onClick={() => void runPriceCheck()}
                  >
                    <LocalizedText>Calculate lens price from prescription</LocalizedText>
                  </button>
                  {state.pricingFailure && canOverridePrices && (
                    <label className="span-two">
                      {t("Manual pair selling price before tax")} ({currencyCode})
                      <input
                        required
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={state.pairSellingPrice}
                        onChange={(event) => onChange({ pairSellingPrice: event.target.value })}
                      />
                    </label>
                  )}
                  {state.pricedTotalInclTax && (
                    <div className="span-two" style={{ display: "grid", gap: 4 }}>
                      {state.pricedLines.map((line, i) => (
                        <span key={`${line.scope}-${line.label}-${i}`}>{line.scope} · {line.label} · {formatMoney(line.selling)}</span>
                      ))}
                      <strong><LocalizedText>Lens total (incl. tax)</LocalizedText>: {formatMoney(state.pricedTotalInclTax)}</strong>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <label>
            <LocalizedText>Minimum lens diameter (mm)</LocalizedText>
            <input
              type="number"
              min="1"
              step="0.1"
              required
              value={state.minimumDiameter}
              onChange={(event) => onChange({ minimumDiameter: event.target.value, availabilityFulfillment: null, availabilityStatus: null })}
            />
          </label>
          <div style={{ display: "flex", alignItems: "end" }}>
            <button
              type="button"
              className="secondary-button action-button"
              disabled={busy || localBusy || !branchId || !prescriptionId || !state.lensFamilyId || !state.minimumDiameter}
              onClick={() => void runAvailabilityCheck()}
            >
              <Search size={14} /> <LocalizedText>Check right/left availability</LocalizedText>
            </button>
          </div>
          {state.availabilityStatus && (
            <p className="span-two" style={{ margin: 0, fontSize: 12 }}>
              <strong>{state.availabilityStatus}</strong> · OD {state.availabilityRight} / OS {state.availabilityLeft}
              {state.availabilityFulfillment ? ` · ${state.availabilityFulfillment.replaceAll("_", " ")}` : ""}
            </p>
          )}
        </div>
      ) : (
        <div className="prescription-form-grid">
          <label>
            <LocalizedText>Lens name or description</LocalizedText>
            <input
              required
              minLength={2}
              maxLength={120}
              value={state.unregisteredLensName}
              onChange={(event) => onChange({ unregisteredLensName: event.target.value })}
              placeholder={t("e.g. progressive blue-control lens")}
            />
          </label>
          <label>
            <LocalizedText>Manufacturer or supplier brand</LocalizedText>
            <input
              maxLength={120}
              value={state.unregisteredManufacturer}
              onChange={(event) => onChange({ unregisteredManufacturer: event.target.value })}
            />
          </label>
          <label>
            {t("Pair selling price before tax")} ({currencyCode})
            <input
              required
              type="number"
              min="0.01"
              max="999999999.99"
              step="0.01"
              value={state.pairSellingPrice}
              onChange={(event) => onChange({ pairSellingPrice: event.target.value })}
            />
          </label>
          <label>
            <LocalizedText>Minimum lens diameter (mm), if known</LocalizedText>
            <input
              type="number"
              min="1"
              step="0.1"
              value={state.minimumDiameter}
              onChange={(event) => onChange({ minimumDiameter: event.target.value })}
            />
          </label>
          <datalist id="inline-unregistered-lens-spec-keys">
            {["Lens design", "Base type", "Material", "Index", "Coatings", "Tint", "Diameter", "Technology", "Other"].map((key) => <option key={key} value={key} />)}
          </datalist>
          <datalist id="inline-unregistered-lens-spec-values">
            {[...new Set(pricingRules.map((rule) => rule.label))].map((value) => <option key={value} value={value} />)}
          </datalist>
          <div className="span-two" style={{ display: "grid", gap: 6 }}>
            <strong><LocalizedText>Optional lens specifications</LocalizedText></strong>
            {state.unregisteredSpecifications.map((spec, index) => (
              <div className="pos-lens-spec-row" key={`inline-spec-${index}`}>
                <input
                  aria-label={t("Specification name")}
                  list="inline-unregistered-lens-spec-keys"
                  maxLength={60}
                  value={spec.key}
                  onChange={(event) => onChange({
                    unregisteredSpecifications: state.unregisteredSpecifications.map((item, row) => row === index ? { ...item, key: event.target.value } : item),
                  })}
                  placeholder={t("Property")}
                />
                <input
                  aria-label={t("Specification value")}
                  list="inline-unregistered-lens-spec-values"
                  maxLength={160}
                  value={spec.value}
                  onChange={(event) => onChange({
                    unregisteredSpecifications: state.unregisteredSpecifications.map((item, row) => row === index ? { ...item, value: event.target.value } : item),
                  })}
                  placeholder={t("Select or enter a value")}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t("Remove specification")}
                  onClick={() => onChange({
                    unregisteredSpecifications: state.unregisteredSpecifications.filter((_, row) => row !== index),
                  })}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="text-button"
              onClick={() => onChange({ unregisteredSpecifications: [...state.unregisteredSpecifications, { key: "", value: "" }] })}
            >
              <LocalizedText>Add specification</LocalizedText>
            </button>
          </div>
        </div>
      )}

      <div className="prescription-form-grid" style={{ marginTop: 10 }}>
        <label>
          <LocalizedText>Frame measurements</LocalizedText>
          <textarea
            rows={2}
            maxLength={800}
            value={state.frameMeasurements}
            onChange={(event) => onChange({ frameMeasurements: event.target.value })}
            placeholder={t("A, B, DBL, temple...")}
          />
        </label>
        <label>
          <LocalizedText>Fitting measurements</LocalizedText>
          <textarea
            rows={2}
            maxLength={800}
            value={state.fittingMeasurements}
            onChange={(event) => onChange({ fittingMeasurements: event.target.value })}
            placeholder={t("Fitting height...")}
          />
        </label>
        <label className="span-two" style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
          <input
            type="checkbox"
            style={{ width: 18, height: 18, flexShrink: 0 }}
            checked={state.professionalReviewConfirmed}
            onChange={(event) => onChange({ professionalReviewConfirmed: event.target.checked })}
          />
          <CheckCircle2 size={15} />
          <LocalizedText>A qualified optical professional has verified this prescription and the requested lens details.</LocalizedText>
        </label>
      </div>

      {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    </section>
  );
}

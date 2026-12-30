"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardList, FlaskConical, Search, X } from "lucide-react";
import { SearchableSelect } from "@/components/searchable-select";
import { LocalizedText, useI18n } from "@/components/language-provider";
import {
  checkLensAvailabilityAction,
  createCustomerPrescriptionAction,
  createOpticalOrderAction,
  createPrescriptionLensOrderAction,
} from "@/app/optical-sales-actions";
import type { LensMatchResult } from "@/lib/lens-fulfillment";
import { priceLensOrderAction } from "@/app/lens-pricing-actions";
import { PRESCRIPTION_SOURCE_LABELS, PRESCRIPTION_SOURCES, type PrescriptionSourceValue } from "@/lib/prescription-source";

type Customer = { id: string; fullName: string; customerNumber: string; phone: string };
type Branch = { id: string; name: string; paymentMethods: string[] };
type Prescription = { id: string; customerId: string; label: string };
type LensFamily = {
  id: string; sku: string; name: string; manufacturer: string | null; supplierId: string | null; lensSourcingType: string | null;
  retailPrice: string; taxRate: string; processingFee: string | null; specifications: { key: string; value: string }[];
};
type Frame = { id: string; sku: string; name: string; retailPrice: string; variants: { id: string; sku: string; retailPrice: string | null }[] };
type Match = { availability: LensMatchResult; family: { name: string; manufacturer: string | null; retailPrice: string; processingFee: string | null; specifications: { key: string; value: string }[] } };
type BankAccount = { id: string; branchId: string | null; name: string; accountLastFour: string | null; currencyCode: string };
type PricingRuleOption = { category: string; code: string; label: string; supplierId: string | null; productId: string | null; priority: number };
type PricePreviewEye = { spherePower: string; selling: string; lines: { label: string; selling: string }[] };
type LensPricePreview = {
  total: string;
  right: PricePreviewEye;
  left: PricePreviewEye;
  sharedLines: { label: string; selling: string }[];
  grossSelling: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  appliedVersions: { matrixName: string; version: number }[];
};
type LensPricingFailure = { message: string; missingCategory: string };

export function PosLensOrderForm({
  branches,
  customers,
  prescriptions: initialPrescriptions,
  lensFamilies,
  pricingRules,
  frames,
  bankAccounts,
  canEditPrescriptions,
  canOverridePrices,
  canUseUnregisteredLens,
  currencyCode,
  onClose,
  initialBranchId,
  initialCustomerId,
}: {
  branches: Branch[];
  customers: Customer[];
  prescriptions: Prescription[];
  lensFamilies: LensFamily[];
  pricingRules: PricingRuleOption[];
  frames: Frame[];
  bankAccounts: BankAccount[];
  canEditPrescriptions: boolean;
  canOverridePrices: boolean;
  canUseUnregisteredLens: boolean;
  currencyCode: string;
  onClose: () => void;
  initialBranchId?: string;
  initialCustomerId?: string;
}) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const [prescriptions, setPrescriptions] = useState(initialPrescriptions);
  const [branchId, setBranchId] = useState(() => branches.find((branch) => branch.id === initialBranchId)?.id ?? branches[0]?.id ?? "");
  const [customerId, setCustomerId] = useState(initialCustomerId ?? "");
  const [prescriptionId, setPrescriptionId] = useState("");
  const [lensFamilyId, setLensFamilyId] = useState("");
  const [lensEntryMode, setLensEntryMode] = useState<"REGISTERED" | "UNREGISTERED">("REGISTERED");
  const [unregisteredLensName, setUnregisteredLensName] = useState("");
  const [unregisteredManufacturer, setUnregisteredManufacturer] = useState("");
  const [unregisteredSpecifications, setUnregisteredSpecifications] = useState([
    { key: "Lens design", value: "" },
    { key: "Material", value: "" },
    { key: "Index", value: "" },
    { key: "Coatings", value: "" },
    { key: "Tint", value: "" },
  ]);
  const [minimumDiameter, setMinimumDiameter] = useState("");
  const [frameProductId, setFrameProductId] = useState("");
  const [frameVariantId, setFrameVariantId] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const [manualPrescription, setManualPrescription] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [professionalReviewConfirmed, setProfessionalReviewConfirmed] = useState(false);
  const [pricingChoices, setPricingChoices] = useState({ baseTypeCode: "", materialCode: "", indexCode: "", tintCode: "", coatingCodes: [] as string[], customOptionCodes: [] as string[], fittingFeeCode: "" });
  const [pricedLens, setPricedLens] = useState<LensPricePreview | null>(null);
  const [pricingFailure, setPricingFailure] = useState<LensPricingFailure | null>(null);
  const [manualPairSellingPrice, setManualPairSellingPrice] = useState("");
  const [supplierOfferDetails, setSupplierOfferDetails] = useState("");
  const [manualPriceMode, setManualPriceMode] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [manualValues, setManualValues] = useState({ date: new Date().toISOString().slice(0, 10), source: "DOCTOR" as PrescriptionSourceValue, odSph: "", odCyl: "", odAxis: "", odAdd: "", osSph: "", osCyl: "", osAxis: "", osAdd: "" });
  const [depositMethod, setDepositMethod] = useState(
    branches.find((branch) => branch.id === initialBranchId)?.paymentMethods[0] ?? branches[0]?.paymentMethods[0] ?? "CASH",
  );
  const [depositBankAccountId, setDepositBankAccountId] = useState("");
  const customerPrescriptions = prescriptions.filter((prescription) => prescription.customerId === customerId);
  const selectedFrame = frames.find((frame) => frame.id === frameProductId);
  const selectedFamily = lensFamilies.find((family) => family.id === lensFamilyId);
  const isUnregisteredLens = lensEntryMode === "UNREGISTERED";
  const availableRules = pricingRules.filter((rule) => (!rule.productId || rule.productId === lensFamilyId) && (!rule.supplierId || rule.supplierId === selectedFamily?.supplierId));
  const pricingOptions = (category: string) => {
    const scoped = availableRules.filter((rule) => rule.category === category).sort((a, b) => {
      const rank = (rule: PricingRuleOption) => rule.productId ? 3 : rule.supplierId ? 2 : 1;
      return rank(b) - rank(a) || b.priority - a.priority;
    });
    return [...new Map(scoped.map((rule) => [rule.code, rule])).values()];
  };
  const activePricingFailure = pricingFailure ?? (
    selectedFamily?.lensSourcingType === "CUSTOM_MADE" && pricingOptions("BASE_TYPE").length === 0
      ? { message: t("No base lens type is configured in the active pricing matrix."), missingCategory: "BASE_TYPE" as const }
      : null
  );
  const formatMoney = (value: string) => new Intl.NumberFormat(
    locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-MA" : "en-MA",
    { style: "currency", currency: currencyCode },
  ).format(Number(value));
  const currentBranch = branches.find((branch) => branch.id === branchId);
  const depositMethods = currentBranch?.paymentMethods.length ? currentBranch.paymentMethods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"];
  const depositBankAccounts = bankAccounts.filter((account) => account.currencyCode === currencyCode && (account.branchId === null || account.branchId === branchId));
  const lensTotal = selectedFamily?.lensSourcingType === "CUSTOM_MADE"
    ? manualPriceMode
      ? Number(manualPairSellingPrice || 0) * (1 + Number(selectedFamily.taxRate) / 100)
      : Number(pricedLens?.total ?? 0)
    : match ? match.availability.options.length
    ? match.availability.options.reduce((total, option) => total + Number(option.unitPrice || match.family.retailPrice) * option.quantity, 0)
    : Number(match.family.retailPrice) * 2
    : 0;
  const processingFee = match?.availability.fulfillment === "FINISHED_STOCK" || match?.availability.fulfillment === "CUSTOM_MADE" ? 0 : Number(match?.family.processingFee ?? "0");
  const frameTotal = selectedFrame ? Number(selectedFrame.variants.find((variant) => variant.id === frameVariantId)?.retailPrice ?? selectedFrame.retailPrice) : 0;

  async function checkAvailability() {
    setBusy(true);
    setMessage("");
    setMatch(null);
    try {
      const result = await checkLensAvailabilityAction({ branchId, prescriptionId, productId: lensFamilyId, minimumDiameter });
      if (result.error) {
        setFailed(true);
        setMessage(result.error);
      } else {
        setFailed(false);
        if ("availability" in result && result.availability) {
          setMatch(result);
          setProfessionalReviewConfirmed(false);
        } else {
          setFailed(true);
          setMessage("Could not check lens availability.");
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function savePrescription() {
    setBusy(true);
    setMessage("");
    try {
      const date = manualValues.date;
      const od = { sph: manualValues.odSph, cyl: manualValues.odCyl, axis: manualValues.odAxis, add: manualValues.odAdd };
      const os = { sph: manualValues.osSph, cyl: manualValues.osCyl, axis: manualValues.osAxis, add: manualValues.osAdd };
      const result = await createCustomerPrescriptionAction({
        customerId,
        branchId,
        date,
        source: manualValues.source,
        od,
        os,
        notes: "Entered from POS optical lens order.",
      });
      if (result.error || !result.prescriptionId) {
        setFailed(true);
        setMessage(result.error ?? "Could not save this prescription.");
      } else {
        const newPrescription = { id: result.prescriptionId, customerId, label: `Entered today · ${date}` };
        setPrescriptions((current) => [...current, newPrescription]);
        setPrescriptionId(newPrescription.id);
        setPricedLens(null);
        setManualPrescription(false);
        setMatch(null);
        setProfessionalReviewConfirmed(false);
        setFailed(false);
        setMessage(result.success ?? "Prescription saved.");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function calculateCustomPrice() {
    setBusy(true);
    setMessage("");
    setPricedLens(null);
    setPricingFailure(null);
    setManualPairSellingPrice("");
    setSupplierOfferDetails("");
    try {
      const result = await priceLensOrderAction({
        prescriptionId,
        productId: lensFamilyId,
        baseTypeCode: pricingChoices.baseTypeCode,
        materialCode: pricingChoices.materialCode,
        indexCode: pricingChoices.indexCode,
        tintCode: pricingChoices.tintCode,
        coatingCodes: pricingChoices.coatingCodes,
        customOptionCodes: pricingChoices.customOptionCodes,
        fittingFeeCode: pricingChoices.fittingFeeCode,
      });
      if (result.error || !result.breakdown) {
        setFailed(true);
        setMessage(result.error ?? "Could not calculate the made on demand lens price.");
        setPricingFailure(result.missingCategory
          ? { message: result.error ?? "A required pricing rule is missing.", missingCategory: result.missingCategory }
          : null);
        return;
      }
      setPricingFailure(null);
      setPricedLens({
        total: result.breakdown.totalInclTax,
        right: {
          spherePower: result.breakdown.right.spherePower,
          selling: result.breakdown.right.selling,
          lines: result.breakdown.right.lines.map((line) => ({ label: line.label, selling: line.selling })),
        },
        left: {
          spherePower: result.breakdown.left.spherePower,
          selling: result.breakdown.left.selling,
          lines: result.breakdown.left.lines.map((line) => ({ label: line.label, selling: line.selling })),
        },
        sharedLines: result.breakdown.sharedLines.map((line) => ({ label: line.label, selling: line.selling })),
        grossSelling: result.breakdown.grossSelling,
        discountAmount: result.breakdown.discountAmount,
        taxRate: result.breakdown.taxRate,
        taxAmount: result.breakdown.taxAmount,
        appliedVersions: result.breakdown.appliedVersions.map((version) => ({ matrixName: version.matrixName, version: version.version })),
      });
      setFailed(false);
    } finally { setBusy(false); }
  }

  async function submitOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const frameMeasurements = String(form.get("frameMeasurements") ?? "");
      const fittingMeasurements = String(form.get("fittingMeasurements") ?? "");
      const notes = String(form.get("notes") ?? "");
      const deposit = String(form.get("deposit") ?? "0");
      const result = isUnregisteredLens
        ? await createOpticalOrderAction({
            idempotencyKey,
            customerId,
            branchId,
            assignedEmployeeId: "",
            assignToCurrentEmployee: false,
            prescriptionId,
            workflowMode: "STANDARD",
            expectedAt: "",
            notes,
            deposit,
            depositMethod,
            depositBankAccountId,
            unregisteredLens: {
              lensName: unregisteredLensName,
              manufacturer: unregisteredManufacturer,
              specifications: unregisteredSpecifications
                .map((specification) => ({ key: specification.key.trim(), value: specification.value.trim() }))
                .filter((specification) => specification.key && specification.value),
              minimumDiameter,
              frameMeasurements,
              fittingMeasurements,
              professionalReviewConfirmed,
            },
            items: [
              ...(selectedFrame ? [{
                productId: selectedFrame.id,
                ...(frameVariantId ? { variantId: frameVariantId } : {}),
                description: selectedFrame.name,
                quantity: 1,
              }] : []),
              {
                customProductType: "OPHTHALMIC_LENS",
                description: `Made-to-order lens pair: ${unregisteredLensName}`,
                quantity: 1,
                unitPrice: manualPairSellingPrice,
              },
            ],
          })
        : await createPrescriptionLensOrderAction({
            idempotencyKey,
            branchId,
            customerId,
            prescriptionId,
            lensFamilyId,
            pricingCharacteristics: pricingChoices,
            manualPricingException: manualPriceMode || (activePricingFailure && !pricedLens) ? {
              pairSellingPrice: manualPairSellingPrice,
              supplierOfferDetails,
            } : undefined,
            frameProductId,
            frameVariantId,
            frameMeasurements,
            fittingMeasurements,
            minimumDiameter,
            professionalReviewConfirmed,
            deposit,
            depositMethod,
            depositBankAccountId,
            notes,
          });
      if (result.error) {
        setFailed(true);
        setMessage(result.error);
      } else {
        setFailed(false);
        setMessage(result.success ?? "Optical order created.");
        setIdempotencyKey(crypto.randomUUID());
        router.refresh();
        window.setTimeout(onClose, 600);
      }
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="modal-card pos-lens-order-modal" role="dialog" aria-modal="true" aria-labelledby="pos-lens-order-title">
      <div className="modal-head"><div><span className="eyebrow">POINT OF SALE · OPTICAL ORDER</span><h2 id="pos-lens-order-title">Prescription lens order</h2><p>Select a lens family. Made on demand pricing uses the prescription and characteristics selected for this order.</p></div><button className="icon-button" type="button" aria-label="Close optical order" disabled={busy} onClick={onClose}><X size={16}/></button></div>
      <form className="pos-lens-order-form" onSubmit={submitOrder}>
        <div className="pos-lens-order-fields">
          <label>Branch<SearchableSelect ariaLabel="Branch" required value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={(value) => { const nextBranch = branches.find((branch) => branch.id === value); setBranchId(value); setMatch(null); setPricedLens(null); setPricingFailure(null); setManualPairSellingPrice(""); setSupplierOfferDetails(""); setProfessionalReviewConfirmed(false); setDepositMethod(nextBranch?.paymentMethods[0] ?? "CASH"); setDepositBankAccountId(""); }}/></label>
          <label>Customer<SearchableSelect ariaLabel="Customer" searchPlaceholder="Search name, phone or customer number" required value={customerId} options={customers.map((customer) => ({ value: customer.id, label: `${customer.fullName} · ${customer.customerNumber}`, keywords: customer.phone }))} onChange={(value) => { setCustomerId(value); setPrescriptionId(""); setMatch(null); setPricedLens(null); setPricingFailure(null); setManualPairSellingPrice(""); setSupplierOfferDetails(""); setProfessionalReviewConfirmed(false); }}/></label>
          <label>Prescription<SearchableSelect ariaLabel="Prescription" required value={prescriptionId} placeholder="Select current prescription" options={customerPrescriptions.map((prescription) => ({ value: prescription.id, label: prescription.label }))} onChange={(value) => { setPrescriptionId(value); setMatch(null); setPricedLens(null); setPricingFailure(null); setManualPairSellingPrice(""); setSupplierOfferDetails(""); setProfessionalReviewConfirmed(false); }}/></label>
          {canEditPrescriptions && <button type="button" className="text-button pos-lens-add-prescription" onClick={() => { setManualPrescription(!manualPrescription); setMatch(null); }}>{manualPrescription ? "Use a saved prescription" : "Enter a new prescription"}</button>}
          {manualPrescription && canEditPrescriptions && <div className="pos-rx-entry">
            <label>Prescription date<input type="date" value={manualValues.date} onChange={(event) => setManualValues((current) => ({ ...current, date: event.target.value }))} required/></label>
            <label><LocalizedText>Prescription source</LocalizedText><SearchableSelect ariaLabel="Prescription source" value={manualValues.source} options={PRESCRIPTION_SOURCES.map((value) => ({ value, label: t(PRESCRIPTION_SOURCE_LABELS[value]) }))} onChange={(value) => setManualValues((current) => ({ ...current, source: value as PrescriptionSourceValue }))}/></label>
            <p>Enter explicit CYL values, including 0 when there is no cylinder correction.</p>
            <div className="pos-rx-grid">
              <span>Right eye (OD)</span><input type="number" step="0.25" placeholder="SPH" required value={manualValues.odSph} onChange={(event) => setManualValues((current) => ({ ...current, odSph: event.target.value }))}/><input type="number" step="0.25" placeholder="CYL" required value={manualValues.odCyl} onChange={(event) => setManualValues((current) => ({ ...current, odCyl: event.target.value }))}/><input type="number" min="0" max="180" step="1" placeholder="AXIS" value={manualValues.odAxis} onChange={(event) => setManualValues((current) => ({ ...current, odAxis: event.target.value }))}/><input type="number" step="0.25" placeholder="ADD" value={manualValues.odAdd} onChange={(event) => setManualValues((current) => ({ ...current, odAdd: event.target.value }))}/>
              <span>Left eye (OS)</span><input type="number" step="0.25" placeholder="SPH" required value={manualValues.osSph} onChange={(event) => setManualValues((current) => ({ ...current, osSph: event.target.value }))}/><input type="number" step="0.25" placeholder="CYL" required value={manualValues.osCyl} onChange={(event) => setManualValues((current) => ({ ...current, osCyl: event.target.value }))}/><input type="number" min="0" max="180" step="1" placeholder="AXIS" value={manualValues.osAxis} onChange={(event) => setManualValues((current) => ({ ...current, osAxis: event.target.value }))}/><input type="number" step="0.25" placeholder="ADD" value={manualValues.osAdd} onChange={(event) => setManualValues((current) => ({ ...current, osAdd: event.target.value }))}/>
            </div>
            <button type="button" className="secondary-button action-button" disabled={busy || !customerId || !branchId} onClick={savePrescription}><ClipboardList size={14}/>{busy ? "Saving..." : "Save prescription"}</button>
          </div>}
          {canUseUnregisteredLens && <div className="pos-lens-family-details span-two">
            <strong><LocalizedText>Lens family source</LocalizedText></strong>
            <div className="button-group">
              <button type="button" className={isUnregisteredLens ? "secondary-button" : "primary-button"} aria-pressed={!isUnregisteredLens} onClick={() => { setLensEntryMode("REGISTERED"); setMatch(null); setProfessionalReviewConfirmed(false); }}><LocalizedText>Use a registered lens family</LocalizedText></button>
              <button type="button" className={isUnregisteredLens ? "primary-button" : "secondary-button"} aria-pressed={isUnregisteredLens} onClick={() => { setLensEntryMode("UNREGISTERED"); setLensFamilyId(""); setMatch(null); setPricedLens(null); setPricingFailure(null); setManualPriceMode(false); setMinimumDiameter(""); setProfessionalReviewConfirmed(false); }}><LocalizedText>Sell an unregistered made-to-order lens</LocalizedText></button>
            </div>
            {isUnregisteredLens && <p><LocalizedText>Use this separate path when the lens family is not in the catalog. Intake can finish the sale now; supplier procurement and actual invoice cost are handled later.</LocalizedText></p>}
          </div>}
          {!isUnregisteredLens && <label>Lens family<SearchableSelect ariaLabel="Lens family" required placeholder="Select optical lens family" value={lensFamilyId} options={lensFamilies.map((family) => ({ value: family.id, label: `${family.name} · ${family.manufacturer ?? "Manufacturer not set"}`, keywords: family.sku }))} onChange={(value) => { setLensFamilyId(value); setMatch(null); setPricedLens(null); setPricingFailure(null); setManualPairSellingPrice(""); setSupplierOfferDetails(""); setManualPriceMode(false); setPricingChoices({ baseTypeCode: "", materialCode: "", indexCode: "", tintCode: "", coatingCodes: [], customOptionCodes: [], fittingFeeCode: "" }); setProfessionalReviewConfirmed(false); }}/></label>}
          {isUnregisteredLens && <div className="pos-lens-family-details span-two">
            <strong><LocalizedText>Unregistered made-to-order lens details</LocalizedText></strong>
            <p><LocalizedText>Record the lens name and any known properties. Suggested values come from existing pricing options; new values stay on this order and do not change shared catalog data.</LocalizedText></p>
            <label><LocalizedText>Lens name or description</LocalizedText><input required minLength={2} maxLength={120} value={unregisteredLensName} onChange={(event) => setUnregisteredLensName(event.target.value)} placeholder={t("e.g. progressive blue-control lens")}/></label>
            <label><LocalizedText>Manufacturer or supplier brand</LocalizedText><input maxLength={120} value={unregisteredManufacturer} onChange={(event) => setUnregisteredManufacturer(event.target.value)}/></label>
            <datalist id="unregistered-lens-spec-keys">
              {["Lens design", "Base type", "Material", "Index", "Coatings", "Tint", "Diameter", "Technology", "Other"].map((key) => <option key={key} value={key}/>)}
            </datalist>
            <datalist id="unregistered-lens-spec-values">
              {[...new Set(pricingRules.map((rule) => rule.label))].map((value) => <option key={value} value={value}/>)}
            </datalist>
            <div className="span-two">
              <strong><LocalizedText>Optional lens specifications</LocalizedText></strong>
              {unregisteredSpecifications.map((specification, index) => <div className="pos-lens-spec-row" key={`unregistered-spec-${index}`}>
                <input aria-label={t("Specification name")} list="unregistered-lens-spec-keys" maxLength={60} value={specification.key} onChange={(event) => setUnregisteredSpecifications((current) => current.map((item, row) => row === index ? { ...item, key: event.target.value } : item))} placeholder={t("Property")}/>
                <input aria-label={t("Specification value")} list="unregistered-lens-spec-values" maxLength={160} value={specification.value} onChange={(event) => setUnregisteredSpecifications((current) => current.map((item, row) => row === index ? { ...item, value: event.target.value } : item))} placeholder={t("Select or enter a value")}/>
                <button type="button" className="icon-button" aria-label={t("Remove specification")} onClick={() => setUnregisteredSpecifications((current) => current.filter((_, row) => row !== index))}><X size={14}/></button>
              </div>)}
              <button type="button" className="text-button" onClick={() => setUnregisteredSpecifications((current) => [...current, { key: "", value: "" }])}><LocalizedText>Add specification</LocalizedText></button>
            </div>
            <label>{t("Pair selling price before tax")} ({currencyCode})<input required type="number" min="0.01" max="999999999.99" step="0.01" value={manualPairSellingPrice} onChange={(event) => setManualPairSellingPrice(event.target.value)}/></label>
            <label><LocalizedText>Minimum lens diameter (mm), if known</LocalizedText><input type="number" min="1" step="0.1" value={minimumDiameter} onChange={(event) => setMinimumDiameter(event.target.value)}/></label>
            <label className="check-row"><input type="checkbox" checked={professionalReviewConfirmed} onChange={(event) => setProfessionalReviewConfirmed(event.target.checked)}/><CheckCircle2 size={15}/><LocalizedText>A qualified optical professional has verified this prescription and the requested lens details.</LocalizedText></label>
            <p><LocalizedText>The invoice will show the entered selling price. An authorized finance user must record the actual supplier cost before profit is final.</LocalizedText></p>
          </div>}
          {!isUnregisteredLens && selectedFamily && <div className="pos-lens-family-details"><strong>{selectedFamily.sku} · {selectedFamily.lensSourcingType?.replaceAll("_", " ")}</strong>{selectedFamily.lensSourcingType !== "CUSTOM_MADE" && <><span>Base lens price {formatMoney(selectedFamily.retailPrice)}</span>{selectedFamily.specifications.map((spec) => <span key={spec.key}>{spec.key.replaceAll(/([A-Z])/g, " $1").replaceAll("_", " ")}: {spec.value}</span>)}</>}</div>}
          {!isUnregisteredLens && selectedFamily?.lensSourcingType === "CUSTOM_MADE" && <div className="pos-lens-family-details span-two">
            <strong>Made on demand lens characteristics</strong>
            <p><LocalizedText>Lens material, index, coatings and supplier options are separate from prescription values. Choose the supplier-offer characteristics even when they are not written on the prescription.</LocalizedText></p>
            {selectedFamily.specifications.length > 0 && <div><strong><LocalizedText>Supplier offer properties</LocalizedText></strong>{selectedFamily.specifications.map((spec) => <span key={spec.key}>{spec.key.replaceAll(/([A-Z])/g, " $1").replaceAll("_", " ")}: {spec.value}</span>)}</div>}
            {canOverridePrices && <label className="check-row"><input type="checkbox" checked={manualPriceMode} onChange={(event) => { setManualPriceMode(event.target.checked); setPricedLens(null); setPricingFailure(null); setMessage(""); }}/><LocalizedText>Enter manual pair selling price instead of using the pricing matrix</LocalizedText></label>}
            {manualPriceMode && canOverridePrices ? <div className="panel span-two">
              <p><LocalizedText>Select the lens family, enter the agreed pair price, and continue. The price is before tax; actual supplier cost remains pending until recorded on the invoice.</LocalizedText></p>
              <label>{t("Pair selling price before tax")} ({currencyCode})
                <input required type="number" min="0.01" max="999999999999.99" step="0.01" value={manualPairSellingPrice} onChange={(event) => setManualPairSellingPrice(event.target.value)} />
              </label>
              <label>{t("Supplier offer properties or quote details")}
                <textarea maxLength={1500} rows={3} value={supplierOfferDetails} onChange={(event) => setSupplierOfferDetails(event.target.value)} placeholder={t("Record lens characteristics from the supplier offer, if available.")}/>
              </label>
              <p><LocalizedText>The invoice will show the manual selling price and keep profit pending until actual cost is recorded.</LocalizedText></p>
            </div> : <>
            {(["BASE_TYPE", "MATERIAL", "INDEX", "TINT"] as const).map((category) => {
              const key = category === "BASE_TYPE" ? "baseTypeCode" : category === "MATERIAL" ? "materialCode" : category === "INDEX" ? "indexCode" : "tintCode";
              const options = pricingOptions(category);
              return options.length ? <label key={category}>{category.replaceAll("_", " ")}<SearchableSelect ariaLabel={category} value={pricingChoices[key]} placeholder={`Select ${category.toLowerCase().replaceAll("_", " ")}`} options={[{ value: "", label: "Not selected" }, ...options.map((rule) => ({ value: rule.code, label: rule.label }))]} onChange={(value) => { setPricingChoices((current) => ({ ...current, [key]: value })); setPricedLens(null); setPricingFailure(null); }}/></label> : null;
            })}
            {pricingOptions("COATING").length > 0 && <label>Coatings<select multiple value={pricingChoices.coatingCodes} onChange={(event) => { setPricingChoices((current) => ({ ...current, coatingCodes: [...event.target.selectedOptions].map((option) => option.value) })); setPricedLens(null); setPricingFailure(null); }}>{pricingOptions("COATING").map((rule) => <option key={rule.code} value={rule.code}>{rule.label}</option>)}</select><small>Select any coatings requested.</small></label>}
            {pricingOptions("CUSTOM_OPTION").length > 0 && <label>Additional options<select multiple value={pricingChoices.customOptionCodes} onChange={(event) => { setPricingChoices((current) => ({ ...current, customOptionCodes: [...event.target.selectedOptions].map((option) => option.value) })); setPricedLens(null); setPricingFailure(null); }}>{pricingOptions("CUSTOM_OPTION").map((rule) => <option key={rule.code} value={rule.code}>{rule.label}</option>)}</select></label>}
            {pricingOptions("FITTING_FEE").length > 0 && <label>Fitting fee<SearchableSelect ariaLabel="Fitting fee" value={pricingChoices.fittingFeeCode} options={[{ value: "", label: t("No fitting fee") }, ...pricingOptions("FITTING_FEE").map((rule) => ({ value: rule.code, label: rule.label }))]} onChange={(value) => { setPricingChoices((current) => ({ ...current, fittingFeeCode: value })); setPricedLens(null); setPricingFailure(null); }}/></label>}
            <button type="button" className="secondary-button action-button" disabled={busy || !prescriptionId || !pricingChoices.baseTypeCode} onClick={calculateCustomPrice}>Calculate lens price from prescription</button>
            {activePricingFailure && <div className="panel span-two" role="status">
              <strong><LocalizedText>Pricing matrix rule missing</LocalizedText>: {activePricingFailure.missingCategory}</strong>
              <p>{activePricingFailure.message}</p>
              <p><LocalizedText>You may continue with the agreed selling price. The seller does not need to know supplier cost; cost and profit will remain pending until accounting records the supplier cost.</LocalizedText></p>
              {canOverridePrices ? <><label>{t("Pair selling price before tax")} ({currencyCode})
                <input required type="number" min="0.01" step="0.01" value={manualPairSellingPrice} onChange={(event) => setManualPairSellingPrice(event.target.value)} />
              </label>
              <label>{t("Supplier offer properties or quote details")}
                <textarea maxLength={1500} rows={3} value={supplierOfferDetails} onChange={(event) => setSupplierOfferDetails(event.target.value)} placeholder={t("Record lens characteristics from the supplier offer, if available.")}/>
              </label></> : <p><LocalizedText>You do not have permission to enter a manual selling price. Ask a manager to price this lens or grant the price override permission.</LocalizedText></p>}
              <p><LocalizedText>An accounting follow-up task will be linked to this order and invoice.</LocalizedText></p>
            </div>}
            {pricedLens && <div className="pos-lens-family-details">
              <strong><LocalizedText>Calculated price breakdown</LocalizedText></strong>
              {[{ label: "Right eye (OD)", data: pricedLens.right }, { label: "Left eye (OS)", data: pricedLens.left }].map(({ label, data }) => (
                <div key={label}><b><LocalizedText>{label}</LocalizedText> · {data.spherePower} D</b>{data.lines.map((line, index) => <span key={`${line.label}-${index}`}>{line.label} · {formatMoney(line.selling)}</span>)}<span><LocalizedText>Eye total</LocalizedText> · {formatMoney(data.selling)}</span></div>
              ))}
              {pricedLens.sharedLines.map((line, index) => <span key={`${line.label}-${index}`}>{line.label} · {formatMoney(line.selling)}</span>)}
              <span><LocalizedText>Subtotal</LocalizedText> · {formatMoney(pricedLens.grossSelling)}</span>
              {Number(pricedLens.discountAmount) > 0 && <span><LocalizedText>Discount</LocalizedText> · -{formatMoney(pricedLens.discountAmount)}</span>}
              <span><LocalizedText>Tax</LocalizedText> ({pricedLens.taxRate}%) · {formatMoney(pricedLens.taxAmount)}</span>
              <strong><LocalizedText>Total</LocalizedText> · {formatMoney(pricedLens.total)}</strong>
              {pricedLens.appliedVersions.map((version) => <small key={`${version.matrixName}-${version.version}`}><LocalizedText>Pricing source</LocalizedText>: {version.matrixName} · v{version.version}</small>)}
            </div>}
            </>}
          </div>}
          {!isUnregisteredLens && <label>Minimum lens diameter (mm)<input type="number" min="1" step="0.1" value={minimumDiameter} onChange={(event) => { setMinimumDiameter(event.target.value); setMatch(null); setProfessionalReviewConfirmed(false); }} required/><small>Enter the measured requirement. Unspecified stock diameter is not treated as a match.</small></label>}
          <label>Frame<SearchableSelect ariaLabel="Frame" placeholder="Customer-provided frame / no frame" value={frameProductId} options={[{ value: "", label: "Customer-provided frame / no frame" }, ...frames.map((frame) => ({ value: frame.id, label: `${frame.sku} · ${frame.name}` }))]} onChange={(value) => { setFrameProductId(value); setFrameVariantId(""); }}/></label>
          {selectedFrame?.variants.length ? <label>Frame variant<SearchableSelect ariaLabel="Frame variant" required placeholder="Select frame variant" value={frameVariantId} options={selectedFrame.variants.map((variant) => ({ value: variant.id, label: variant.sku }))} onChange={setFrameVariantId}/></label> : null}
          <label>Frame measurements<textarea name="frameMeasurements" maxLength={800} placeholder="A, B, DBL, temple and frame measurements"/></label>
          <label>Fitting measurements<textarea name="fittingMeasurements" maxLength={800} placeholder="Fitting height and other measured values, if applicable"/></label>
          <label>Deposit amount ({currencyCode})<input name="deposit" type="number" min="0" step="0.01" defaultValue="0"/></label>
          <label>Deposit method<SearchableSelect ariaLabel="Deposit method" value={depositMethod} options={depositMethods.map((method) => ({ value: method, label: method.replaceAll("_", " ") }))} onChange={setDepositMethod}/></label>
          {depositMethod !== "CASH" && <label>Deposit bank account<SearchableSelect ariaLabel="Deposit bank account" value={depositBankAccountId} placeholder="Optional bank account" options={[{ value: "", label: depositMethod === "BANK_TRANSFER" ? "Select bank account" : "No bank ledger" }, ...depositBankAccounts.map((account) => ({ value: account.id, label: `${account.name}${account.accountLastFour ? ` ···· ${account.accountLastFour}` : ""}` }))]} onChange={setDepositBankAccountId}/></label>}
          <label className="span-two">Order notes<textarea name="notes" maxLength={1000}/></label>
        </div>
        {!isUnregisteredLens && <button type="button" className="secondary-button action-button" disabled={!branchId || !prescriptionId || !lensFamilyId || !minimumDiameter || busy} onClick={checkAvailability}><Search size={14}/>{busy ? "Checking..." : "Check right/left availability"}</button>}
        {!isUnregisteredLens && match && <section className="pos-lens-match" aria-live="polite">
          <div className="pos-lens-match-heading"><FlaskConical size={17}/><div><strong>{match.availability.status}</strong><span>{match.family.name} · {match.family.manufacturer ?? "Manufacturer not set"} · minimum diameter {minimumDiameter} mm</span></div></div>
          <div className="pos-lens-eye-availability"><span>OD · {match.availability.rightAvailable} available</span><span>OS · {match.availability.leftAvailable} available</span></div>
          {match.availability.fulfillment && <p>Fulfillment: {match.availability.fulfillment.replaceAll("_", " ").toLowerCase()}. {match.availability.expectedLeadTimeDays === null ? "No supplier lead time is configured; no delivery estimate is shown." : `Configured supplier lead time: ${match.availability.expectedLeadTimeDays} days.`}</p>}
          {match.availability.options.map((option) => <span key={`${option.eye}-${option.variantId}`} className="pos-lens-option">{option.eye} · {option.sku} · {option.quantity} stock unit · {formatMoney(option.unitPrice)}</span>)}
          <div className="pos-lens-total"><span>Lens pair {formatMoney(String(lensTotal))}</span>{processingFee > 0 && <span>Laboratory processing {formatMoney(String(processingFee))}</span>}{frameTotal > 0 && <span>Frame {formatMoney(String(frameTotal))}</span>}<strong>Order total {formatMoney(String(lensTotal + processingFee + frameTotal))}</strong></div>
          <div className="pos-lens-review"><label><input type="checkbox" checked={professionalReviewConfirmed} onChange={(event) => setProfessionalReviewConfirmed(event.target.checked)}/><CheckCircle2 size={15}/>A qualified optical professional has verified this prescription and the selected lens family.</label></div>
        </section>}
        {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
        <div className="modal-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary-button action-button" disabled={busy || manualPrescription || (isUnregisteredLens
          ? !canUseUnregisteredLens || !unregisteredLensName.trim() || !/^\d+(?:\.\d{1,2})?$/.test(manualPairSellingPrice) || Number(manualPairSellingPrice) <= 0 || !professionalReviewConfirmed || Boolean(selectedFrame?.variants.length && !frameVariantId)
          : !match?.availability.fulfillment || !professionalReviewConfirmed || (selectedFamily?.lensSourcingType === "CUSTOM_MADE" && (manualPriceMode ? !/^\d+(?:\.\d{1,2})?$/.test(manualPairSellingPrice) || Number(manualPairSellingPrice) <= 0 : !pricedLens && (!activePricingFailure || !canOverridePrices || !/^\d+(?:\.\d{1,2})?$/.test(manualPairSellingPrice) || Number(manualPairSellingPrice) <= 0))))}>{busy ? "Creating order..." : isUnregisteredLens ? t("Confirm made-to-order sale") : t("Confirm order and reserve stock")}</button></div>
      </form>
    </section>
  </div>;
}

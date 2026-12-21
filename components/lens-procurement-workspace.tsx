"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCheck, Truck } from "lucide-react";
import {
  approveLensProcurementRequirementAction,
  submitLensProcurementQuoteAction,
  verifyAndReceiveLensProcurementAction,
} from "@/app/optical-sales-actions";

type Requirement = {
  id: string;
  orderNumber: string;
  customerName: string;
  branchName: string;
  eye: "RIGHT" | "LEFT" | "PAIR";
  productSku: string;
  productName: string;
  manufacturer: string;
  supplierName: string;
  currencyCode: string;
  baseCurrencyCode: string;
  status: string;
  expectedCost: string;
  quotedCost: string | null;
  quotedExchangeRate: string;
  quotedIncludesProcessing: boolean;
  quoteSubmittedById: string | null;
  supplierReference: string;
  expectedLeadTimeDays: number | null;
  expectedAt: string | null;
  purchaseOrderNumber: string | null;
  purchaseOrderStatus: string | null;
  sph: string;
  cyl: string;
  axis: string;
  add: string;
  minimumDiameter: string;
  familySpecifications: string[];
  lastVerificationFailure: string | null;
};

function RequirementCard({
  requirement,
  canQuote,
  canApprove,
  canReceive,
  currentUserId,
}: {
  requirement: Requirement;
  canQuote: boolean;
  canApprove: boolean;
  canReceive: boolean;
  currentUserId: string;
}) {
  const [quotedCost, setQuotedCost] = useState(requirement.quotedCost ?? "");
  const [quotedExchangeRate, setQuotedExchangeRate] = useState(requirement.quotedExchangeRate ?? "1");
  const [quotedIncludesProcessing, setQuotedIncludesProcessing] = useState(requirement.quotedIncludesProcessing);
  const [supplierReference, setSupplierReference] = useState(requirement.supplierReference);
  const [leadTimeDays, setLeadTimeDays] = useState(requirement.expectedLeadTimeDays?.toString() ?? "");
  const [receivedSph, setReceivedSph] = useState(requirement.sph);
  const [receivedCyl, setReceivedCyl] = useState(requirement.cyl);
  const [receivedAxis, setReceivedAxis] = useState(requirement.axis);
  const [receivedAdd, setReceivedAdd] = useState(requirement.add);
  const [diameter, setDiameter] = useState(requirement.minimumDiameter);
  const [receivedFamilySku, setReceivedFamilySku] = useState("");
  const [receivedManufacturer, setReceivedManufacturer] = useState("");
  const [deliveryReference, setDeliveryReference] = useState("");
  const [eyeConfirmed, setEyeConfirmed] = useState(false);
  const [familyConfirmed, setFamilyConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);
  const router = useRouter();

  async function recordQuote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await submitLensProcurementQuoteAction({
        requirementId: requirement.id,
        quotedCost,
        quotedExchangeRate,
        quotedIncludesProcessing,
        supplierReference,
        expectedLeadTimeDays: leadTimeDays ? Number(leadTimeDays) : null,
      });
      setHasError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function requestPurchaseOrder() {
    setBusy(true);
    setMessage("");
    try {
      const result = await approveLensProcurementRequirementAction(requirement.id);
      setHasError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function receiveLens(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await verifyAndReceiveLensProcurementAction({
        requirementId: requirement.id,
        sph: receivedSph,
        cyl: receivedCyl,
        axis: receivedAxis,
        add: receivedAdd,
        diameter,
        receivedFamilySku,
        receivedManufacturer,
        deliveryReference,
        eyeIdentityConfirmed: eyeConfirmed,
        familyAndTreatmentsConfirmed: familyConfirmed,
      });
      setHasError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const eyeLabel = requirement.eye === "RIGHT" ? "Right eye · OD" : requirement.eye === "LEFT" ? "Left eye · OS" : "Pair";
  return (
    <article className="data-card">
      <header className="operations-toolbar">
        <div>
          <strong>{eyeLabel} · {requirement.productName}</strong>
          <span>{requirement.orderNumber} · {requirement.customerName} · {requirement.branchName}</span>
        </div>
        <span className="status-badge">{requirement.status.replaceAll("_", " ")}</span>
      </header>
      <div className="form-grid">
        <div><small>Supplier</small><strong>{requirement.supplierName}</strong></div>
        <div><small>Lens family</small><strong>{requirement.productSku}</strong></div>
        <div><small>Manufacturer</small><strong>{requirement.manufacturer || "Not specified"}</strong></div>
        <div><small>Prescription snapshot</small><strong>SPH {requirement.sph} · CYL {requirement.cyl} · AXIS {requirement.axis || "—"} · ADD {requirement.add || "—"}</strong></div>
        <div><small>Minimum diameter</small><strong>{requirement.minimumDiameter || "Not recorded"} mm</strong></div>
        <div><small>Estimated family cost</small><strong>{new Intl.NumberFormat("en", { style: "currency", currency: requirement.baseCurrencyCode }).format(Number(requirement.expectedCost))}</strong></div>
        {requirement.quotedCost && <div><small>Supplier quote</small><strong>{new Intl.NumberFormat("en", { style: "currency", currency: requirement.currencyCode }).format(Number(requirement.quotedCost))} · {requirement.supplierReference}{requirement.quotedIncludesProcessing ? " · processing included" : ""}</strong></div>}
        {requirement.expectedAt && <div><small>Quoted delivery date</small><strong>{new Date(requirement.expectedAt).toLocaleDateString()}</strong></div>}
        {requirement.purchaseOrderNumber && <div><small>Purchase order</small><strong>{requirement.purchaseOrderNumber} · {requirement.purchaseOrderStatus?.replaceAll("_", " ")}</strong></div>}
      </div>
      {requirement.familySpecifications.length > 0 && (
        <p className="muted-copy">Configured family: {requirement.familySpecifications.join(" · ")}</p>
      )}
      {requirement.lastVerificationFailure && requirement.status === "ORDERED" && (
        <p className="form-error" role="alert">Last delivery was rejected: {requirement.lastVerificationFailure}</p>
      )}
      {message && <p className={hasError ? "form-error" : "form-success"} role={hasError ? "alert" : "status"}>{message}</p>}

      {requirement.status === "OPEN" && canQuote && (
        <form className="form-grid" onSubmit={recordQuote}>
          <label>Quoted cost ({requirement.currencyCode})<input className="input-field" inputMode="decimal" required value={quotedCost} onChange={(event) => setQuotedCost(event.target.value)} /></label>
          <label>{requirement.baseCurrencyCode} per 1 {requirement.currencyCode}<input className="input-field" inputMode="decimal" required value={quotedExchangeRate} onChange={(event) => setQuotedExchangeRate(event.target.value)} /></label>
          <label>Supplier quotation reference<input className="input-field" required minLength={2} maxLength={100} value={supplierReference} onChange={(event) => setSupplierReference(event.target.value)} /></label>
          <label>Quoted lead time (days)<input className="input-field" type="number" min="1" max="365" value={leadTimeDays} onChange={(event) => setLeadTimeDays(event.target.value)} /></label>
          <label className="checkbox-row"><input type="checkbox" checked={quotedIncludesProcessing} onChange={(event) => setQuotedIncludesProcessing(event.target.checked)}/>Supplier quote includes configured processing charges</label>
          <button className="secondary-button" disabled={busy} type="submit"><ClipboardCheck size={15}/>Record quote</button>
        </form>
      )}

      {requirement.status === "OPEN" && requirement.quotedCost && canApprove && requirement.quoteSubmittedById !== currentUserId && (
        <button className="primary-button action-button" disabled={busy} onClick={requestPurchaseOrder}>
          <Truck size={15}/>Approve quote & create purchase order
        </button>
      )}
      {requirement.status === "OPEN" && requirement.quotedCost && canApprove && requirement.quoteSubmittedById === currentUserId && (
        <p className="muted-copy">This quote must be approved by a different authorized user.</p>
      )}

      {requirement.status === "APPROVED" && (
        <p className="muted-copy">Linked purchase order is waiting for its separate purchase-order approval.</p>
      )}

      {requirement.status === "ORDERED" && canReceive && (
        <form className="form-grid" onSubmit={receiveLens}>
          <label>Received SPH<input className="input-field" required value={receivedSph} onChange={(event) => setReceivedSph(event.target.value)} /></label>
          <label>Received CYL<input className="input-field" required value={receivedCyl} onChange={(event) => setReceivedCyl(event.target.value)} /></label>
          <label>Received AXIS<input className="input-field" inputMode="numeric" value={receivedAxis} onChange={(event) => setReceivedAxis(event.target.value)} /></label>
          <label>Received ADD<input className="input-field" value={receivedAdd} onChange={(event) => setReceivedAdd(event.target.value)} /></label>
          <label>Measured diameter (mm)<input className="input-field" required inputMode="decimal" value={diameter} onChange={(event) => setDiameter(event.target.value)} /></label>
          <label>Received family SKU<input className="input-field" required value={receivedFamilySku} onChange={(event) => setReceivedFamilySku(event.target.value)} /></label>
          <label>Received manufacturer<input className="input-field" value={receivedManufacturer} onChange={(event) => setReceivedManufacturer(event.target.value)} /></label>
          <label>Delivery reference<input className="input-field" maxLength={100} value={deliveryReference} onChange={(event) => setDeliveryReference(event.target.value)} /></label>
          <label className="checkbox-row"><input type="checkbox" checked={eyeConfirmed} onChange={(event) => setEyeConfirmed(event.target.checked)} required/>Right/left identity confirmed against the order</label>
          <label className="checkbox-row"><input type="checkbox" checked={familyConfirmed} onChange={(event) => setFamilyConfirmed(event.target.checked)} required/>Lens family, material, index, coatings and treatments verified</label>
          <button className="primary-button action-button" disabled={busy} type="submit"><CheckCircle2 size={15}/>Verify & receive directly to laboratory</button>
        </form>
      )}
      {requirement.status === "RECEIVED" && <p className="form-success"><CheckCircle2 size={15}/> Specifications verified and linked to this customer order.</p>}
    </article>
  );
}

export function LensProcurementWorkspace({
  requirements,
  canQuote,
  canApprove,
  canReceive,
  currentUserId,
}: {
  requirements: Requirement[];
  canQuote: boolean;
  canApprove: boolean;
  canReceive: boolean;
  currentUserId: string;
}) {
  if (!requirements.length) return null;
  return (
    <section className="operations-workspace">
      <div className="operations-toolbar">
        <div><strong>Custom lens procurement</strong><span>Supplier quotes, dual approval, and specification-verified direct-to-lab receiving.</span></div>
      </div>
      <div className="operations-list">
        {requirements.map((requirement) => (
          <RequirementCard key={requirement.id} requirement={requirement} canQuote={canQuote} canApprove={canApprove} canReceive={canReceive} currentUserId={currentUserId}/>
        ))}
      </div>
    </section>
  );
}

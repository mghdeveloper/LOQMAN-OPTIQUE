"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, CircleAlert, CircleCheck, ClipboardCheck, Truck, X } from "lucide-react";
import {
  approveUnregisteredLensSupplierOrderAction,
  approveLensProcurementRequirementAction,
  receiveUnregisteredLensSupplierOrderAction,
  recordUnregisteredLensSupplierQuoteAction,
  requestUnregisteredLensSupplierQuoteAction,
  submitLensProcurementQuoteAction,
  verifyAndReceiveLensProcurementAction,
} from "@/app/optical-sales-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";
import { SearchableSelect } from "@/components/searchable-select";

export type LensProcurementRequirementOption = {
  id: string;
  orderId: string;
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
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  purchaseOrderStatus: string | null;
  sph: string;
  cyl: string;
  axis: string;
  add: string;
  minimumDiameter: string;
  familySpecifications: string[];
  lastVerificationFailures: string[];
};

export type UnregisteredLensProcurementOption = {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  branchName: string;
  status: string;
  lensName: string;
  manufacturer: string;
  specifications: { key: string; value: string }[];
  rightPrescription: { sph: string; cyl: string; axis: string; add: string };
  leftPrescription: { sph: string; cyl: string; axis: string; add: string };
  minimumDiameter: string;
  supplierId: string | null;
  supplierName: string | null;
  currencyCode: string;
  requestReference: string;
  supplierQuoteReference: string;
  quotedCost: string;
  quotedExchangeRate: string;
  expectedLeadTimeDays: number | null;
  expectedAt: string | null;
  quoteSubmittedById: string | null;
  supplierOrderReference: string;
  deliveryReference: string;
};

type LensSupplierOption = { id: string; label: string; currencyCode: string };

function RequirementCard({
  requirement,
  canQuote,
  canApprove,
  canSkipPriceApproval = false,
  canReceive,
  currentUserId,
  onNotice,
}: {
  requirement: LensProcurementRequirementOption;
  canQuote: boolean;
  canApprove: boolean;
  canSkipPriceApproval?: boolean;
  canReceive: boolean;
  currentUserId: string;
  onNotice: (message: string, kind: "success" | "error", href?: string) => void;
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
  const router = useRouter();
  const { locale } = useI18n();
  const localeTag = locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US";

  async function runAction(action: () => Promise<{ error?: string; success?: string; purchaseOrderId?: string; verificationMismatches?: string[] }>) {
    setBusy(true);
    try {
      const result = await action();
      if (result.error) {
        onNotice(result.error, "error", requirement.purchaseOrderId
          ? `/purchasing#purchase-order-${requirement.purchaseOrderId}`
          : `/purchasing#lens-requirement-${requirement.id}`);
        if (result.verificationMismatches?.length) router.refresh();
      } else {
        onNotice(result.success ?? "Action completed", "success", result.purchaseOrderId ? `/purchasing#purchase-order-${result.purchaseOrderId}` : undefined);
        router.refresh();
      }
    } catch (error) {
      console.error("Lens procurement action failed.", error);
      onNotice("Unable to complete this lens procurement action. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function recordQuote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(() => submitLensProcurementQuoteAction({
      requirementId: requirement.id,
      quotedCost,
      quotedExchangeRate,
      quotedIncludesProcessing,
      supplierReference,
      expectedLeadTimeDays: leadTimeDays ? Number(leadTimeDays) : null,
    }));
  }

  async function receiveLens(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction(() => verifyAndReceiveLensProcurementAction({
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
      }));
  }

  const eyeLabel = requirement.eye === "RIGHT" ? "Right eye · OD" : requirement.eye === "LEFT" ? "Left eye · OS" : "Pair";
  return (
    <article className="data-card" id={`lens-requirement-${requirement.id}`}>
      <header className="operations-toolbar">
        <div>
          <strong><LocalizedText>{eyeLabel}</LocalizedText> · {requirement.productName}</strong>
          <span>{requirement.orderNumber} · {requirement.customerName} · {requirement.branchName}</span>
        </div>
        <span className="status-badge"><LocalizedText>{requirement.status.replaceAll("_", " ")}</LocalizedText></span>
      </header>
      <div className="form-grid">
        <div><small><LocalizedText>Supplier</LocalizedText></small><strong>{requirement.supplierName}</strong></div>
        <div><small><LocalizedText>Lens family</LocalizedText></small><strong>{requirement.productSku}</strong></div>
        <div><small><LocalizedText>Manufacturer</LocalizedText></small><strong>{requirement.manufacturer || <LocalizedText>Not specified</LocalizedText>}</strong></div>
        <div><small><LocalizedText>Prescription snapshot</LocalizedText></small><strong>SPH {requirement.sph} · CYL {requirement.cyl} · AXIS {requirement.axis || "—"} · ADD {requirement.add || "—"}</strong></div>
        <div><small><LocalizedText>Minimum diameter</LocalizedText></small><strong>{requirement.minimumDiameter || <LocalizedText>Not recorded</LocalizedText>} mm</strong></div>
        <div><small><LocalizedText>Estimated family cost</LocalizedText></small><strong>{new Intl.NumberFormat(localeTag, { style: "currency", currency: requirement.baseCurrencyCode }).format(Number(requirement.expectedCost))}</strong></div>
        {requirement.quotedCost && <div><small><LocalizedText>Supplier quote</LocalizedText></small><strong>{new Intl.NumberFormat(localeTag, { style: "currency", currency: requirement.currencyCode }).format(Number(requirement.quotedCost))} · {requirement.supplierReference}{requirement.quotedIncludesProcessing ? <> · <LocalizedText>processing included</LocalizedText></> : ""}</strong></div>}
        {requirement.expectedAt && <div><small><LocalizedText>Quoted delivery date</LocalizedText></small><strong>{new Date(requirement.expectedAt).toLocaleDateString(localeTag)}</strong></div>}
        {requirement.purchaseOrderNumber && <div><small><LocalizedText>Purchase order</LocalizedText></small><strong>{requirement.purchaseOrderId
          ? <Link href={`/purchasing#purchase-order-${requirement.purchaseOrderId}`}>{requirement.purchaseOrderNumber}</Link>
          : requirement.purchaseOrderNumber} · <LocalizedText>{requirement.purchaseOrderStatus?.replaceAll("_", " ") ?? "Not specified"}</LocalizedText></strong></div>}
      </div>
      {requirement.familySpecifications.length > 0 && (
        <p className="muted-copy"><LocalizedText>Configured family:</LocalizedText> {requirement.familySpecifications.join(" · ")}</p>
      )}
      {requirement.lastVerificationFailures.length > 0 && requirement.status === "ORDERED" && (
        <div className="form-error" role="alert"><LocalizedText>Last delivery was rejected:</LocalizedText> {requirement.lastVerificationFailures.map((failure) => <span key={failure}><LocalizedText>{failure}</LocalizedText> </span>)}</div>
      )}

      {requirement.status === "OPEN" && canQuote && (
        <form className="form-grid" onSubmit={recordQuote}>
          <label><LocalizedText>Quoted cost</LocalizedText> ({requirement.currencyCode})<input className="input-field" inputMode="decimal" required value={quotedCost} onChange={(event) => setQuotedCost(event.target.value)} /></label>
          <label>{requirement.baseCurrencyCode} <LocalizedText>per 1</LocalizedText> {requirement.currencyCode}<input className="input-field" inputMode="decimal" required value={quotedExchangeRate} onChange={(event) => setQuotedExchangeRate(event.target.value)} /></label>
          <label><LocalizedText>Supplier quotation reference</LocalizedText><input className="input-field" required minLength={2} maxLength={100} value={supplierReference} onChange={(event) => setSupplierReference(event.target.value)} /></label>
          <label><LocalizedText>Quoted lead time (days)</LocalizedText><input className="input-field" type="number" min="1" max="365" value={leadTimeDays} onChange={(event) => setLeadTimeDays(event.target.value)} /></label>
          <label className="checkbox-row"><input type="checkbox" checked={quotedIncludesProcessing} onChange={(event) => setQuotedIncludesProcessing(event.target.checked)}/><LocalizedText>Supplier quote includes configured processing charges</LocalizedText></label>
          <button className="secondary-button" disabled={busy} type="submit"><ClipboardCheck size={15}/><LocalizedText>Record quote</LocalizedText></button>
        </form>
      )}

      {requirement.status === "OPEN" && requirement.quotedCost && canApprove && (requirement.quoteSubmittedById !== currentUserId || canSkipPriceApproval) && (
        <button className="primary-button action-button" disabled={busy} onClick={() => void runAction(() => approveLensProcurementRequirementAction(requirement.id))}>
          <Truck size={15}/><LocalizedText>{requirement.quoteSubmittedById === currentUserId ? "Skip approval & create purchase order" : "Approve quote & create purchase order"}</LocalizedText>
        </button>
      )}
      {requirement.status === "OPEN" && requirement.quotedCost && canApprove && requirement.quoteSubmittedById === currentUserId && !canSkipPriceApproval && (
        <p className="muted-copy"><LocalizedText>This quote must be approved by a different authorized user.</LocalizedText></p>
      )}

      {requirement.status === "APPROVED" && (
        <p className="muted-copy"><LocalizedText>Linked purchase order is waiting for its separate purchase-order approval.</LocalizedText></p>
      )}

      {requirement.status === "ORDERED" && canReceive && (
        <form className="form-grid" onSubmit={receiveLens}>
          <label><LocalizedText>Received SPH</LocalizedText><input className="input-field" required value={receivedSph} onChange={(event) => setReceivedSph(event.target.value)} /></label>
          <label><LocalizedText>Received CYL</LocalizedText><input className="input-field" required value={receivedCyl} onChange={(event) => setReceivedCyl(event.target.value)} /></label>
          <label><LocalizedText>Received AXIS</LocalizedText><input className="input-field" inputMode="numeric" value={receivedAxis} onChange={(event) => setReceivedAxis(event.target.value)} /></label>
          <label><LocalizedText>Received ADD</LocalizedText><input className="input-field" value={receivedAdd} onChange={(event) => setReceivedAdd(event.target.value)} /></label>
          <label><LocalizedText>Measured diameter (mm)</LocalizedText><input className="input-field" required inputMode="decimal" value={diameter} onChange={(event) => setDiameter(event.target.value)} /></label>
          <label><LocalizedText>Received family SKU</LocalizedText><input className="input-field" required value={receivedFamilySku} onChange={(event) => setReceivedFamilySku(event.target.value)} /></label>
          <label><LocalizedText>Received manufacturer</LocalizedText><input className="input-field" value={receivedManufacturer} onChange={(event) => setReceivedManufacturer(event.target.value)} /></label>
          <label><LocalizedText>Delivery reference</LocalizedText><input className="input-field" maxLength={100} value={deliveryReference} onChange={(event) => setDeliveryReference(event.target.value)} /></label>
          <label className="checkbox-row"><input type="checkbox" checked={eyeConfirmed} onChange={(event) => setEyeConfirmed(event.target.checked)} required/><LocalizedText>Right/left identity confirmed against the order</LocalizedText></label>
          <label className="checkbox-row"><input type="checkbox" checked={familyConfirmed} onChange={(event) => setFamilyConfirmed(event.target.checked)} required/><LocalizedText>Lens family, material, index, coatings and treatments verified</LocalizedText></label>
          <button className="primary-button action-button" disabled={busy} type="submit"><CheckCircle2 size={15}/><LocalizedText>Verify & receive directly to laboratory</LocalizedText></button>
        </form>
      )}
      {requirement.status === "RECEIVED" && <p className="form-success"><CheckCircle2 size={15}/><LocalizedText>Specifications verified and linked to this customer order.</LocalizedText></p>}
    </article>
  );
}

function UnregisteredLensRequestCard({
  request,
  suppliers,
  canQuote,
  canApprove,
  canSkipPriceApproval = false,
  canReceive,
  currentUserId,
  onNotice,
}: {
  request: UnregisteredLensProcurementOption;
  suppliers: LensSupplierOption[];
  canQuote: boolean;
  canApprove: boolean;
  canSkipPriceApproval?: boolean;
  canReceive: boolean;
  currentUserId: string;
  onNotice: (message: string, kind: "success" | "error", href?: string) => void;
}) {
  const { t } = useI18n();
  const [supplierId, setSupplierId] = useState(request.supplierId ?? "");
  const [requestReference, setRequestReference] = useState(request.requestReference);
  const [quoteReference, setQuoteReference] = useState(request.supplierQuoteReference);
  const [quotedCost, setQuotedCost] = useState(request.quotedCost);
  const [exchangeRate, setExchangeRate] = useState(request.quotedExchangeRate || "1");
  const [leadTimeDays, setLeadTimeDays] = useState(request.expectedLeadTimeDays?.toString() ?? "");
  const [orderReference, setOrderReference] = useState(request.supplierOrderReference);
  const [deliveryReference, setDeliveryReference] = useState(request.deliveryReference);
  const [specificationsConfirmed, setSpecificationsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function run(action: () => Promise<{ error?: string; success?: string }>) {
    setBusy(true);
    try {
      const result = await action();
      if (result.error) {
        onNotice(result.error, "error", `/my-workspace#optical-order-${request.orderId}`);
      } else {
        onNotice(result.success ?? "Action completed", "success");
        router.refresh();
      }
    } catch (error) {
      console.error("Unregistered lens procurement action failed.", error);
      onNotice("Unable to update this supplier request. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  function recordSupplierRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(() => requestUnregisteredLensSupplierQuoteAction({
      requestId: request.id,
      supplierId,
      requestReference,
    }));
  }

  function recordSupplierQuote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(() => recordUnregisteredLensSupplierQuoteAction({
      requestId: request.id,
      supplierQuoteReference: quoteReference,
      quotedCost,
      quotedExchangeRate: exchangeRate,
      expectedLeadTimeDays: leadTimeDays ? Number(leadTimeDays) : null,
    }));
  }

  function approveSupplierOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(() => approveUnregisteredLensSupplierOrderAction({
      requestId: request.id,
      supplierOrderReference: orderReference,
    }));
  }

  function receiveSupplierOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(() => receiveUnregisteredLensSupplierOrderAction({
      requestId: request.id,
      deliveryReference,
      specificationsConfirmed,
    }));
  }

  const formatEye = (eye: UnregisteredLensProcurementOption["rightPrescription"]) =>
    `SPH ${eye.sph} · CYL ${eye.cyl} · AXIS ${eye.axis || "—"} · ADD ${eye.add || "—"}`;

  return <article className="operations-card unregistered-lens-procurement-card" id={`unregistered-lens-request-${request.id}`}>
    <div className="operations-card-header">
      <div>
        <strong>{request.lensName} · <LocalizedText>Unregistered lens pair</LocalizedText></strong>
        <span><LocalizedText>Order</LocalizedText> {request.orderNumber} · {request.customerName} · {request.branchName}</span>
      </div>
      <span className={`status-pill status-${request.status.toLowerCase()}`}><LocalizedText>{request.status}</LocalizedText></span>
    </div>
    <div className="unregistered-lens-procurement-details">
      {request.manufacturer && <span><LocalizedText>Manufacturer</LocalizedText>: {request.manufacturer}</span>}
      {request.minimumDiameter && <span><LocalizedText>Minimum diameter</LocalizedText>: {request.minimumDiameter} mm</span>}
      <span><LocalizedText>Right eye (OD)</LocalizedText>: {formatEye(request.rightPrescription)}</span>
      <span><LocalizedText>Left eye (OS)</LocalizedText>: {formatEye(request.leftPrescription)}</span>
      <strong><LocalizedText>Supplier specifications</LocalizedText></strong>
      {request.specifications.length
        ? request.specifications.map((specification, index) => <span key={`${specification.key}-${index}`}>{specification.key}: {specification.value}</span>)
        : <span><LocalizedText>No additional properties were provided.</LocalizedText></span>}
      <p><LocalizedText>This is a supplier request record, not a catalog item or stock purchase order. Record the actual final cost on the customer invoice after the lens is received.</LocalizedText></p>
    </div>
    {request.status === "OPEN" && canQuote && <form className="form-grid" onSubmit={recordSupplierRequest}>
      <label><LocalizedText>Supplier</LocalizedText><SearchableSelect required value={supplierId} onChange={setSupplierId} placeholder="Select supplier" options={[
        { value: "", label: t("Select supplier") },
        ...suppliers.map((supplier) => ({ value: supplier.id, label: `${supplier.label} · ${supplier.currencyCode}` })),
      ]}/></label>
      <label><LocalizedText>Request reference</LocalizedText><input className="input-field" required minLength={2} maxLength={100} value={requestReference} onChange={(event) => setRequestReference(event.target.value)} placeholder="Supplier request or message reference"/></label>
      <button className="primary-button action-button" type="submit" disabled={busy || !suppliers.length}><Truck size={15}/><LocalizedText>Record supplier request</LocalizedText></button>
    </form>}
    {request.status === "REQUESTED" && canQuote && <form className="form-grid" onSubmit={recordSupplierQuote}>
      <p className="muted-copy"><LocalizedText>Supplier contacted</LocalizedText>: {request.supplierName} · {request.requestReference}</p>
      <label><LocalizedText>Supplier quote reference</LocalizedText><input className="input-field" required minLength={2} maxLength={100} value={quoteReference} onChange={(event) => setQuoteReference(event.target.value)}/></label>
      <label><LocalizedText>Quoted pair cost</LocalizedText> ({request.currencyCode})<input className="input-field" required type="number" min="0.01" step="0.01" value={quotedCost} onChange={(event) => setQuotedCost(event.target.value)}/></label>
      <label><LocalizedText>Exchange rate to base currency</LocalizedText><input className="input-field" required type="number" min="0.00000001" step="0.00000001" value={exchangeRate} onChange={(event) => setExchangeRate(event.target.value)}/></label>
      <label><LocalizedText>Expected lead time (days)</LocalizedText><input className="input-field" type="number" min="1" max="365" value={leadTimeDays} onChange={(event) => setLeadTimeDays(event.target.value)}/></label>
      <button className="primary-button action-button" type="submit" disabled={busy}><ClipboardCheck size={15}/><LocalizedText>Submit supplier quote for approval</LocalizedText></button>
    </form>}
    {request.status === "QUOTED" && <div className="form-grid">
      <p className="muted-copy"><LocalizedText>Quote</LocalizedText>: {request.quotedCost} {request.currencyCode} · <LocalizedText>Reference</LocalizedText>: {request.supplierQuoteReference}{currentUserId === request.quoteSubmittedById && !canSkipPriceApproval ? <> · <LocalizedText>Awaiting an authorized second person to approve and place the order.</LocalizedText></> : ""}</p>
      {canApprove && currentUserId === request.quoteSubmittedById && !canSkipPriceApproval && <p className="field-error"><LocalizedText>The quote submitter cannot approve the supplier order.</LocalizedText></p>}
      {canApprove && (currentUserId !== request.quoteSubmittedById || canSkipPriceApproval) && <form className="form-grid" onSubmit={approveSupplierOrder}>
        <label><LocalizedText>Supplier order confirmation reference</LocalizedText><input className="input-field" required minLength={2} maxLength={100} value={orderReference} onChange={(event) => setOrderReference(event.target.value)}/></label>
        <button className="primary-button action-button" type="submit" disabled={busy}><CheckCircle2 size={15}/><LocalizedText>{currentUserId === request.quoteSubmittedById ? "Skip approval & place supplier order" : "Approve and place supplier order"}</LocalizedText></button>
      </form>}
    </div>}
    {request.status === "ORDERED" && canReceive && <form className="form-grid" onSubmit={receiveSupplierOrder}>
      <label><LocalizedText>Delivery reference</LocalizedText><input className="input-field" required minLength={2} maxLength={100} value={deliveryReference} onChange={(event) => setDeliveryReference(event.target.value)}/></label>
      <label className="checkbox-row"><input type="checkbox" checked={specificationsConfirmed} onChange={(event) => setSpecificationsConfirmed(event.target.checked)} required/><LocalizedText>Both lenses match the prescription and all recorded supplier specifications.</LocalizedText></label>
      <button className="primary-button action-button" type="submit" disabled={busy}><CheckCircle2 size={15}/><LocalizedText>Verify and receive lenses</LocalizedText></button>
    </form>}
    {request.status === "RECEIVED" && <p className="form-success"><CheckCircle2 size={15}/><LocalizedText>Lens receipt verified and ready for the laboratory workflow.</LocalizedText></p>}
  </article>;
}

export function LensProcurementWorkspace({
  requirements,
  unregisteredRequests,
  suppliers,
  canQuote,
  canApprove,
  canSkipPriceApproval = false,
  canReceive,
  currentUserId,
  onNotice,
}: {
  requirements: LensProcurementRequirementOption[];
  unregisteredRequests: UnregisteredLensProcurementOption[];
  suppliers: LensSupplierOption[];
  canQuote: boolean;
  canApprove: boolean;
  canSkipPriceApproval?: boolean;
  canReceive: boolean;
  currentUserId: string;
  onNotice?: (message: string, kind: "success" | "error", href?: string) => void;
}) {
  const [localNotice, setLocalNotice] = useState<{ message: string; kind: "success" | "error"; href?: string } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { t } = useI18n();
  const clearNotice = useCallback(() => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    setLocalNotice(null);
  }, []);
  const showLocalNotice = useCallback((message: string, kind: "success" | "error", href?: string) => {
    setLocalNotice({ message, kind, href });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setLocalNotice(null), 8000);
  }, []);
  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);
  const announce = onNotice ?? showLocalNotice;
  if (!requirements.length && !unregisteredRequests.length) return null;
  return (
    <section className="operations-workspace">
      <div className="operations-toolbar">
        <div><strong><LocalizedText>Custom lens procurement</LocalizedText></strong><span><LocalizedText>Supplier quotes, dual approval, and specification-verified direct-to-lab receiving.</LocalizedText></span></div>
      </div>
      <div className="operations-list">
        {requirements.map((requirement) => (
          <RequirementCard key={requirement.id} requirement={requirement} canQuote={canQuote} canApprove={canApprove} canSkipPriceApproval={canSkipPriceApproval} canReceive={canReceive} currentUserId={currentUserId} onNotice={announce}/>
        ))}
        {unregisteredRequests.map((request) => (
          <UnregisteredLensRequestCard key={request.id} request={request} suppliers={suppliers} canQuote={canQuote} canApprove={canApprove} canSkipPriceApproval={canSkipPriceApproval} canReceive={canReceive} currentUserId={currentUserId} onNotice={announce}/>
        ))}
      </div>
      {!onNotice && localNotice && typeof document !== "undefined" && createPortal(<div className="workspace-toast-stack">
        <div className={`workspace-toast is-${localNotice.kind}`} role={localNotice.kind === "error" ? "alert" : "status"}>
          {localNotice.kind === "error" ? <CircleAlert size={18}/> : <CircleCheck size={18}/>}
          <div className="workspace-toast-copy">
            <strong><LocalizedText>{localNotice.kind === "error" ? "Action failed" : "Action completed"}</LocalizedText></strong>
            <span><LocalizedText>{localNotice.message}</LocalizedText></span>
            {localNotice.href && <Link href={localNotice.href}><LocalizedText>{localNotice.href.includes("#purchase-order-") ? "Open purchase order" : "Open lens requirement"}</LocalizedText></Link>}
          </div>
          <button type="button" className="workspace-toast-dismiss" aria-label={t("Dismiss notification")} onClick={clearNotice}><X size={15}/></button>
        </div>
      </div>, document.body)}
    </section>
  );
}

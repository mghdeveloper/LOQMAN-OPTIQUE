"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, FileClock, History, Plus, Printer, Save } from "lucide-react";
import { createCustomerPrescriptionAction, updateCustomerPrescriptionAction } from "@/app/optical-sales-actions";
import { LocalizedText } from "@/components/language-provider";
import { SearchableSelect } from "@/components/searchable-select";
import { isStoredPrescriptionAttachmentUrl } from "@/lib/prescription-attachment";
import { getPrescriptionSourceLabel, PRESCRIPTION_SOURCE_LABELS, PRESCRIPTION_SOURCES, type PrescriptionSourceValue } from "@/lib/prescription-source";

type EyeValues = { sph: string; cyl: string; axis: string; add: string; pd: string; nearPd: string; prism: string; base: string };
type Prescription = {
  id: string;
  customerId: string;
  customerName: string;
  customerNumber: string;
  branchName: string;
  date: string;
  expiresAt: string | null;
  nextExamAt: string | null;
  doctorName: string | null;
  source?: PrescriptionSourceValue;
  pd: string | null;
  attachmentUrl: string | null;
  notes: string | null;
  status: string;
  od: EyeValues;
  os: EyeValues;
  revisions: { id: string; reason: string | null; createdAt: string; changedBy: string; date: string | null; pd: string | null; od: EyeValues; os: EyeValues }[];
};
type Option = { id: string; label: string };
type PrescriptionFields = {
  customerId: string;
  branchId: string;
  date: string;
  expiresAt: string;
  nextExamAt: string;
  doctorName: string;
  source: PrescriptionSourceValue;
  pd: string;
  attachmentUrl: string;
  notes: string;
  od: EyeValues;
  os: EyeValues;
};

const eyeFields: { key: keyof EyeValues; label: string }[] = [
  { key: "sph", label: "SPH" }, { key: "cyl", label: "CYL" }, { key: "axis", label: "AXIS" }, { key: "add", label: "ADD" },
  { key: "pd", label: "PD" }, { key: "nearPd", label: "Near PD" }, { key: "prism", label: "Prism" }, { key: "base", label: "Base" },
];

export function PrescriptionWorkspace({
  prescriptions,
  customers,
  branches,
  canEdit,
}: {
  prescriptions: Prescription[];
  customers: Option[];
  branches: Option[];
  canEdit: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function save<T extends object>(action: (payload: T) => Promise<{ error?: string; success?: string }>, payload: T) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action(payload);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) {
        setCreating(false);
        setEditing("");
        router.refresh();
      }
      return !result.error;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="prescription-workspace">
      <div className="workspace-toolbar"><p>Medical records are permission-restricted. Every open and change is recorded for audit.</p>{canEdit && <button className="primary-button action-button" onClick={() => { setCreating(!creating); setEditing(""); }}><Plus size={16}/>New prescription</button>}</div>
      {creating && <PrescriptionForm customers={customers} branches={branches} busy={busy} onCancel={() => setCreating(false)} onSave={(payload) => save(createCustomerPrescriptionAction, payload)} />}
      {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
      <div className="prescription-list">
        {prescriptions.map((prescription) => <article className="prescription-card" key={prescription.id}>
          <div className="prescription-card-head"><div className="prescription-mark"><Eye size={18}/></div><div className="prescription-title"><span className="eyebrow">{prescription.customerNumber} · {prescription.branchName}</span><h2>{prescription.customerName}</h2><p>Issued {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(prescription.date))} · {prescription.status.replaceAll("_", " ")}</p></div><div className="prescription-actions">{canEdit && <button className="secondary-button action-button" onClick={() => { setEditing(editing === prescription.id ? "" : prescription.id); setCreating(false); }}><History size={15}/>{editing === prescription.id ? "Close editor" : "Revise"}</button>}<button className="secondary-button action-button" onClick={() => window.print()}><Printer size={15}/>Print</button></div></div>
          {editing === prescription.id ? <PrescriptionForm prescription={prescription} customers={customers} branches={branches} busy={busy} onCancel={() => setEditing("")} onSave={(payload, reason) => save(updateCustomerPrescriptionAction, {
            prescriptionId: prescription.id,
            reason,
            date: payload.date,
            expiresAt: payload.expiresAt,
            nextExamAt: payload.nextExamAt,
            doctorName: payload.doctorName,
            source: payload.source,
            pd: payload.pd,
            attachmentUrl: payload.attachmentUrl,
            notes: payload.notes,
            od: payload.od,
            os: payload.os,
          })}/> : <div className="prescription-details">
            <EyeTable title="Right eye · OD" values={prescription.od}/><EyeTable title="Left eye · OS" values={prescription.os}/>
            <div className="prescription-meta"><div><span><LocalizedText>Prescription source</LocalizedText></span><strong><LocalizedText>{getPrescriptionSourceLabel(prescription.source)}</LocalizedText></strong></div><div><span>Doctor / specialist</span><strong>{prescription.doctorName || "—"}</strong></div><div><span>Binocular PD</span><strong>{prescription.pd || "—"}</strong></div><div><span>Expiry</span><strong>{prescription.expiresAt ? new Date(prescription.expiresAt).toLocaleDateString() : "No expiry recorded"}</strong></div><div><span>Next exam</span><strong>{prescription.nextExamAt ? new Date(prescription.nextExamAt).toLocaleDateString() : "—"}</strong></div></div>
            {prescription.notes && <p className="prescription-notes">{prescription.notes}</p>}
            {prescription.attachmentUrl && <a className="text-button" href={prescription.attachmentUrl} target="_blank" rel="noreferrer">View prescription attachment</a>}
            <details className="prescription-revisions"><summary><FileClock size={14}/>Revision history ({prescription.revisions.length})</summary>{prescription.revisions.length ? prescription.revisions.map((revision) => <details className="prescription-revision-entry" key={revision.id}><summary>{new Date(revision.createdAt).toLocaleString()} · {revision.changedBy} · {revision.reason || "Updated"}</summary><p>Previous prescription date: {revision.date ? new Date(revision.date).toLocaleDateString() : "—"} · PD {revision.pd || "—"}</p><div className="revision-eye-grid"><EyeTable title="Previous right eye · OD" values={revision.od}/><EyeTable title="Previous left eye · OS" values={revision.os}/></div></details>) : <p>No revisions recorded.</p>}</details>
          </div>}
        </article>)}
      </div>
      {prescriptions.length === 0 && <div className="empty-inline">No prescriptions recorded yet.</div>}
    </div>
  );
}

function EyeTable({ title, values }: { title: string; values: EyeValues }) {
  return <section className="eye-values"><h3>{title}</h3><div className="eye-value-grid">{eyeFields.map(({ key, label }) => <div key={key}><span>{label}</span><strong>{values[key] || "—"}</strong></div>)}</div></section>;
}

function PrescriptionForm({
  prescription,
  customers,
  branches,
  busy,
  onCancel,
  onSave,
}: {
  prescription?: Prescription;
  customers: Option[];
  branches: Option[];
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: PrescriptionFields, reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  return <form className="prescription-form" onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const eye = (side: "od" | "os"): EyeValues => Object.fromEntries(eyeFields.map(({ key }) => [key, text(`${side}.${key}`)])) as EyeValues;
    const payload: PrescriptionFields = {
      customerId: text("customerId"),
      branchId: text("branchId"),
      date: text("date"),
      expiresAt: text("expiresAt"),
      nextExamAt: text("nextExamAt"),
      doctorName: text("doctorName"),
      source: (PRESCRIPTION_SOURCES.includes(text("source") as PrescriptionSourceValue) ? text("source") : "DOCTOR") as PrescriptionSourceValue,
      pd: text("pd"),
      attachmentUrl: form.get("removeAttachment") === "on" ? "" : text("attachmentUrl"),
      notes: text("notes"),
      od: eye("od"),
      os: eye("os"),
    };
    if (prescription && reason.trim().length < 4) return;
    setAttachmentError("");
    const file = form.get("attachmentFile");
    let uploadedAttachmentUrl = "";
    let saved = false;
    try {
      if (file instanceof File && file.size > 0) {
        setUploading(true);
        const uploadData = new FormData();
        uploadData.set("file", file);
        const response = await fetch("/api/prescription-attachments", { method: "POST", body: uploadData });
        const result = await response.json() as { attachmentUrl?: string; error?: string };
        if (!response.ok || !result.attachmentUrl) throw new Error(result.error ?? "Prescription attachment upload failed.");
        uploadedAttachmentUrl = result.attachmentUrl;
        payload.attachmentUrl = uploadedAttachmentUrl;
        setUploading(false);
      }

      saved = await onSave(payload, reason);
      if (saved && prescription?.attachmentUrl && prescription.attachmentUrl !== payload.attachmentUrl && isStoredPrescriptionAttachmentUrl(prescription.attachmentUrl)) {
        const response = await fetch(prescription.attachmentUrl, { method: "DELETE" });
        if (!response.ok) {
          const result = await response.json() as { error?: string };
          throw new Error(result.error ?? "The previous attachment could not be removed.");
        }
      } else if (!saved && uploadedAttachmentUrl) {
        const response = await fetch(uploadedAttachmentUrl, { method: "DELETE" });
        if (!response.ok) {
          const result = await response.json() as { error?: string };
          throw new Error(result.error ?? "The unused uploaded file could not be removed.");
        }
      }
    } catch (error) {
      let message = error instanceof Error ? error.message : "The prescription could not be saved.";
      if (uploadedAttachmentUrl && !saved) {
        try {
          const response = await fetch(uploadedAttachmentUrl, { method: "DELETE" });
          if (!response.ok) {
            const result = await response.json() as { error?: string };
            throw new Error(result.error ?? "The unused uploaded file could not be removed.");
          }
        } catch (cleanupError) {
          const cleanupMessage = cleanupError instanceof Error ? cleanupError.message : "The unused uploaded file could not be removed.";
          message = `${message} ${cleanupMessage}`;
        }
      }
      setAttachmentError(message);
    } finally {
      setUploading(false);
    }
  }}>
    <div className="prescription-form-head"><div><span className="eyebrow">{prescription ? "REVISE WITH HISTORY" : "NEW MEDICAL RECORD"}</span><h3>{prescription ? "Update prescription" : "Record prescription"}</h3></div><button type="button" className="icon-button" aria-label="Close prescription form" disabled={busy || uploading} onClick={onCancel}>×</button></div>
    <div className="prescription-form-grid">
      <label>Customer<SearchableSelect ariaLabel="Customer" searchPlaceholder="Search customers" name="customerId" required defaultValue={prescription?.customerId ?? ""} disabled={Boolean(prescription)} options={customers.map((option) => ({ value: option.id, label: option.label }))}/></label>
      <label>Branch<SearchableSelect ariaLabel="Branch" name="branchId" required defaultValue={branches.find((branch) => branch.label === prescription?.branchName)?.id ?? branches[0]?.id ?? ""} options={branches.map((option) => ({ value: option.id, label: option.label }))}/></label>
      <label>Prescription date<input type="date" name="date" required defaultValue={prescription?.date.slice(0, 10) ?? new Date().toISOString().slice(0, 10)}/></label>
      <label>Expiry date<input type="date" name="expiresAt" defaultValue={prescription?.expiresAt?.slice(0, 10) ?? ""}/></label>
      <label>Next exam<input type="date" name="nextExamAt" defaultValue={prescription?.nextExamAt?.slice(0, 10) ?? ""}/></label>
      <label><LocalizedText>Prescription source</LocalizedText><SearchableSelect ariaLabel="Prescription source" name="source" required defaultValue={prescription?.source ?? "DOCTOR"} options={PRESCRIPTION_SOURCES.map((value) => ({ value, label: PRESCRIPTION_SOURCE_LABELS[value] }))}/></label>
      <label>Doctor / specialist<input name="doctorName" defaultValue={prescription?.doctorName ?? ""}/></label>
      <label>Binocular PD<input name="pd" inputMode="decimal" defaultValue={prescription?.pd ?? ""}/></label>
      <label className="span-two"><LocalizedText>Prescription attachment (optional; PDF, JPEG, PNG, or WebP, up to 10 MB)</LocalizedText><input name="attachmentFile" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"/></label>
      <input type="hidden" name="attachmentUrl" value={prescription?.attachmentUrl ?? ""}/>
      {prescription?.attachmentUrl && <div className="span-two prescription-attachment-current">
        <a className="text-button" href={prescription.attachmentUrl} target="_blank" rel="noreferrer"><LocalizedText>View current attachment</LocalizedText></a>
        <label><input type="checkbox" name="removeAttachment"/> <LocalizedText>Remove current attachment</LocalizedText></label>
      </div>}
      {attachmentError && <p className="span-two form-error" role="alert">{attachmentError}</p>}
      <EyeInput title="Right eye · OD" name="od" values={prescription?.od}/>
      <EyeInput title="Left eye · OS" name="os" values={prescription?.os}/>
      {prescription && <label className="span-two">Reason for revision<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={4} required placeholder="Required for medical record history"/></label>}
      <label className="span-two">Clinical notes<textarea name="notes" rows={2} defaultValue={prescription?.notes ?? ""}/></label>
    </div>
    <div className="prescription-form-actions"><button type="button" className="secondary-button" disabled={busy || uploading} onClick={onCancel}>Cancel</button><button className="primary-button action-button" disabled={busy || uploading || (Boolean(prescription) && reason.trim().length < 4)}><Save size={15}/>{uploading ? "Uploading..." : busy ? "Saving..." : prescription ? "Save revision" : "Save prescription"}</button></div>
  </form>;
}

function EyeInput({ title, name, values }: { title: string; name: "od" | "os"; values?: EyeValues }) {
  return <fieldset className="eye-inputs"><legend>{title}</legend>{eyeFields.map(({ key, label }) => <label key={key}>{label}<input name={`${name}.${key}`} required={key === "sph"} inputMode={["sph", "cyl", "add", "pd", "nearPd", "prism"].includes(key) ? "decimal" : "text"} defaultValue={values?.[key] ?? ""}/></label>)}</fieldset>;
}

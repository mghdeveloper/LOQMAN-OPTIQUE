"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LocalizedText, useI18n } from "@/components/language-provider";

export type OpticalWorkflowDocumentItem = {
  id: string;
  documentKey: string;
  version: number;
  category: string;
  originalName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  uploadedAt: string;
  uploadedBy: string;
};

type StageOption = { id: string; label: string };

export function OpticalWorkflowDocuments({
  orderId,
  stages,
  documents,
  missingRequiredCategories = [],
  canManage,
  canUpload = canManage,
}: {
  orderId: string;
  stages: StageOption[];
  documents: OpticalWorkflowDocumentItem[];
  missingRequiredCategories?: string[];
  canManage: boolean;
  canUpload?: boolean;
}) {
  const router = useRouter();
  const { locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [hasError, setHasError] = useState(false);
  const grouped = new Map<string, OpticalWorkflowDocumentItem[]>();
  for (const document of documents) grouped.set(document.documentKey, [...(grouped.get(document.documentKey) ?? []), document]);

  async function upload(formData: FormData) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/optical-orders/${orderId}/documents`, { method: "POST", body: formData });
      const result = await response.json() as { error?: string };
      setHasError(!response.ok);
      setMessage(response.ok ? "Document versions uploaded." : result.error ?? "Document upload failed.");
      if (response.ok) {
        router.refresh();
        return true;
      }
      return false;
    } catch (error) {
      setHasError(true);
      setMessage(error instanceof Error ? error.message : "Document upload failed because the request could not be completed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <section className="optical-workflow-documents">
    <h3><LocalizedText>Supporting documents</LocalizedText> · {documents.length}</h3>
    {grouped.size ? <div className="optical-workflow-document-groups">
      {[...grouped.entries()].map(([key, versions]) => <details key={key}>
        <summary>{key} · {versions.length} <LocalizedText>versions</LocalizedText></summary>
        {versions.map((document) => <p key={document.id}>
          <a href={`/api/optical-workflow-documents/${document.id}`} download><strong>v{document.version} · {document.originalName}</strong></a>
          <span> · <LocalizedText>{document.category}</LocalizedText> · {document.uploadedBy} · {new Date(document.uploadedAt).toLocaleString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-FR" : "en-US")}</span>
          <small> · {(document.byteSize / 1024).toFixed(0)} KB · SHA-256 {document.sha256.slice(0, 12)}…</small>
        </p>)}
      </details>)}
    </div> : <p><LocalizedText>No supporting documents have been uploaded.</LocalizedText></p>}
    {canUpload && <details className="optical-workflow-document-upload-details">
      <summary><LocalizedText>Upload new version</LocalizedText></summary>
      <form className="optical-workflow-document-upload" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new FormData(form);
        void upload(formData).then((success) => { if (success) form.reset(); });
      }}>
        <label><LocalizedText>Document version key</LocalizedText><input name="documentKey" required minLength={2} maxLength={40} pattern="[A-Za-z][A-Za-z0-9_]+" placeholder="INSURANCE_CLAIM"/></label>
        <label><LocalizedText>Document category</LocalizedText>
          <select key={missingRequiredCategories.join(":")} name="category" defaultValue={missingRequiredCategories[0] ?? "OTHER"}>
            {["FRAME_CARD", "OPTICAL_PRESCRIPTION", "PRESCRIPTION", "FRAME", "INSURANCE", "ACCESSORY", "LAB_QC", "ORDER", "ORDER_PAYMENT", "WARRANTY", "OTHER"].map((category) => <option value={category} key={category}><LocalizedText>{category}</LocalizedText></option>)}
          </select>
        </label>
        <label><LocalizedText>Related workflow stage</LocalizedText>
          <select name="stageId" defaultValue={canManage ? "" : stages.length === 1 ? stages[0].id : ""} required={!canManage}>
            {canManage && <option value=""><LocalizedText>Order-level document</LocalizedText></option>}
              {!canManage && stages.length !== 1 && <option value="" disabled><LocalizedText>Related workflow stage</LocalizedText></option>}
            {stages.map((stage) => <option value={stage.id} key={stage.id}>{stage.label}</option>)}
          </select>
        </label>
        <label><LocalizedText>Files (PDF, JPEG, PNG, WebP; up to 10 MB each)</LocalizedText><input type="file" name="files" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" multiple required/></label>
        <button type="submit" className="secondary-button" disabled={busy}><LocalizedText>Upload new version</LocalizedText></button>
      </form>
    </details>}
    {message && <p className={hasError ? "error-message" : "success-message"} role="status">{message}</p>}
  </section>;
}

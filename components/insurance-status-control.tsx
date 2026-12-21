"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";

type InsuranceStatus = "REQUESTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export function InsuranceStatusControl({
  claim,
  onSave,
}: {
  claim: { status: InsuranceStatus; claimReference: string | null; notes: string | null };
  onSave: (status: InsuranceStatus, reference: string, notes: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<InsuranceStatus>("IN_PROGRESS");
  const [reference, setReference] = useState(claim.claimReference ?? "");
  const [notes, setNotes] = useState(claim.notes ?? "");
  const [open, setOpen] = useState(false);

  if (!open) return <button className="text-button" onClick={() => setOpen(true)}><Pencil size={13}/>{t("Update status")}</button>;

  return <form className="insurance-status-form" onSubmit={async (event) => {
    event.preventDefault();
    if (await onSave(status, reference, notes)) setOpen(false);
  }}>
    <SearchableSelect
      ariaLabel={t("Claim status")}
      value={status}
      options={[
        { value: "IN_PROGRESS", label: t("In progress") },
        ...(claim.status === "IN_PROGRESS" ? [{ value: "COMPLETED", label: t("Completed") }] : []),
        { value: "CANCELLED", label: t("Cancelled") },
      ]}
      onChange={(value) => setStatus(value as InsuranceStatus)}
    />
    <input aria-label={t("Claim reference")} value={reference} onChange={(event) => setReference(event.target.value)} placeholder={t("Claim reference")}/>
    <input aria-label={t("Notes")} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("Notes")}/>
    <button className="primary-button action-button">{t("Save")}</button>
  </form>;
}

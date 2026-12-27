"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { deactivateOpticalSlaPolicyAction, saveOpticalSlaPolicyAction } from "@/app/optical-sla-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";

type Policy = { id: string; branchId: string | null; taskType: string; targetMinutes: number; pauseSessionTypes: string[]; escalationMinutes: number[]; escalationRoleNames: string[] };
const pauseOptions = ["WAIT_INTERNAL_APPROVAL", "WAIT_SUPPLIER", "WAIT_CUSTOMER", "WAIT_MATERIAL", "WAIT_UNASSIGNED"] as const;

export function OpticalSlaPolicyManager({ policies, branches }: { policies: Policy[]; branches: { id: string; name: string }[] }) {
  const router = useRouter();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const selectedPauseTypes = form.getAll("pauseSessionTypes").map(String).filter((value) => pauseOptions.includes(value as typeof pauseOptions[number])) as (typeof pauseOptions[number])[];
    setBusy(true); setNotice("");
    try {
      const result = await saveOpticalSlaPolicyAction({
        branchId: String(form.get("branchId") ?? ""), taskType: String(form.get("taskType") ?? ""), targetMinutes: Number(form.get("targetMinutes")),
        pauseSessionTypes: selectedPauseTypes,
        escalationMinutes: String(form.get("escalationMinutes") ?? "0,60,240,480").split(",").map((value) => Number(value.trim())),
        escalationRoleNames: String(form.get("escalationRoleNames") ?? "").split(",").map((value) => value.trim()).filter(Boolean),
      });
      setNotice(result.error ?? result.success ?? "");
      if (!result.error) { formElement.reset(); router.refresh(); }
    } finally { setBusy(false); }
  }

  async function deactivate(policyId: string) {
    setBusy(true); setNotice("");
    try { const result = await deactivateOpticalSlaPolicyAction(policyId); setNotice(result.error ?? result.success ?? ""); if (!result.error) router.refresh(); }
    finally { setBusy(false); }
  }

  return <section className="management-table-panel optical-sla-manager">
    <div className="management-section-heading"><div><span className="eyebrow"><LocalizedText>SERVICE LEVELS</LocalizedText></span><h2><LocalizedText>Operational SLA policies</LocalizedText></h2><p><LocalizedText>Time in selected waiting categories pauses the SLA clock. Escalation minutes are offsets after the target is missed.</LocalizedText></p></div></div>
    <form className="operations-form" onSubmit={(event) => void save(event)}>
      <select name="branchId" defaultValue=""><option value="">{t("All branches")}</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
      <input name="taskType" required minLength={2} maxLength={60} pattern="[A-Z_]+" placeholder={t("Task type, for example SUPPLIER_FOLLOW_UP")}/>
      <label><LocalizedText>Target processing minutes</LocalizedText><input name="targetMinutes" required type="number" min={1} max={525600} defaultValue={240}/></label>
      <label><LocalizedText>Escalation offsets in minutes</LocalizedText><input name="escalationMinutes" required defaultValue="0,60,240,480"/></label>
      <input name="escalationRoleNames" placeholder={t("Escalation role names, comma separated")}/>
      <fieldset><legend><LocalizedText>Pause clock during</LocalizedText></legend>{pauseOptions.map((type) => <label key={type}><input type="checkbox" name="pauseSessionTypes" value={type} defaultChecked={type !== "WAIT_INTERNAL_APPROVAL" && type !== "WAIT_UNASSIGNED"}/> <LocalizedText>{type.replaceAll("_", " ")}</LocalizedText></label>)}</fieldset>
      <button className="primary-button action-button" disabled={busy}><LocalizedText>Save SLA policy</LocalizedText></button>
    </form>
    {notice && <p className="notice" role="status"><LocalizedText>{notice}</LocalizedText></p>}
    <div className="operations-record-list">{policies.map((policy) => <article className="operations-record" key={policy.id}><div><strong>{policy.taskType}</strong><span>{policy.branchId ? branches.find((branch) => branch.id === policy.branchId)?.name ?? t("Branch") : t("All branches")} · <LocalizedText>target</LocalizedText> {policy.targetMinutes} <LocalizedText>min</LocalizedText> · <LocalizedText>escalate at</LocalizedText> {policy.escalationMinutes.join(", ")} <LocalizedText>min after target</LocalizedText></span><small><LocalizedText>Pause</LocalizedText>: {policy.pauseSessionTypes.map((type) => t(type.replaceAll("_", " "))).join(", ") || t("No waiting category")}{policy.escalationRoleNames.length ? ` · ${t("Roles")}: ${policy.escalationRoleNames.join(", ")}` : ""}</small></div><button type="button" className="danger-button compact" disabled={busy} onClick={() => void deactivate(policy.id)}><LocalizedText>Deactivate</LocalizedText></button></article>)}{!policies.length && <div className="empty-state"><LocalizedText>No SLA policies configured.</LocalizedText></div>}</div>
  </section>;
}

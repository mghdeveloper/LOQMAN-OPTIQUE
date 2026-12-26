"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { deactivateOpticalSlaPolicyAction, saveOpticalSlaPolicyAction } from "@/app/optical-sla-actions";

type Policy = { id: string; branchId: string | null; taskType: string; targetMinutes: number; pauseSessionTypes: string[]; escalationMinutes: number[]; escalationRoleNames: string[] };
const pauseOptions = ["WAIT_INTERNAL_APPROVAL", "WAIT_SUPPLIER", "WAIT_CUSTOMER", "WAIT_MATERIAL", "WAIT_UNASSIGNED"] as const;

export function OpticalSlaPolicyManager({ policies, branches }: { policies: Policy[]; branches: { id: string; name: string }[] }) {
  const router = useRouter();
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
    <div className="management-section-heading"><div><span className="eyebrow">SERVICE LEVELS</span><h2>Operational SLA policies</h2><p>Time in selected waiting categories pauses the SLA clock. Escalation minutes are offsets after the target is missed.</p></div></div>
    <form className="operations-form" onSubmit={(event) => void save(event)}>
      <select name="branchId" defaultValue=""><option value="">All branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
      <input name="taskType" required minLength={2} maxLength={60} pattern="[A-Z_]+" placeholder="Task type, for example SUPPLIER_FOLLOW_UP"/>
      <label>Target processing minutes<input name="targetMinutes" required type="number" min={1} max={525600} defaultValue={240}/></label>
      <label>Escalation offsets in minutes<input name="escalationMinutes" required defaultValue="0,60,240,480"/></label>
      <input name="escalationRoleNames" placeholder="Escalation role names, comma separated"/>
      <fieldset><legend>Pause clock during</legend>{pauseOptions.map((type) => <label key={type}><input type="checkbox" name="pauseSessionTypes" value={type} defaultChecked={type !== "WAIT_INTERNAL_APPROVAL" && type !== "WAIT_UNASSIGNED"}/> {type.replaceAll("_", " ")}</label>)}</fieldset>
      <button className="primary-button action-button" disabled={busy}>Save SLA policy</button>
    </form>
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="operations-record-list">{policies.map((policy) => <article className="operations-record" key={policy.id}><div><strong>{policy.taskType}</strong><span>{policy.branchId ? branches.find((branch) => branch.id === policy.branchId)?.name ?? "Branch" : "All branches"} · target {policy.targetMinutes} min · escalate at {policy.escalationMinutes.join(", ")} min after target</span><small>Pause: {policy.pauseSessionTypes.join(", ") || "No waiting category"}{policy.escalationRoleNames.length ? ` · Roles: ${policy.escalationRoleNames.join(", ")}` : ""}</small></div><button type="button" className="danger-button compact" disabled={busy} onClick={() => void deactivate(policy.id)}>Deactivate</button></article>)}{!policies.length && <div className="empty-state">No SLA policies configured.</div>}</div>
  </section>;
}

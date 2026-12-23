"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LocalizedText } from "@/components/language-provider";
import {
  createOpticalWorkflowTemplateAction,
  updateOpticalWorkflowTemplateAction,
} from "@/app/optical-sales-actions";

export type OpticalWorkflowTemplateOption = {
  id: string;
  branchId: string | null;
  branchName: string | null;
  name: string;
  description: string | null;
  revision: number;
  isActive: boolean;
  isDefault: boolean;
  requiresFrame: boolean;
  requiresInsurance: boolean;
  requiresLens: boolean;
  requiresAccessories: boolean;
  defaultDueDays: number;
  escalationAfterDays: number;
  defaultDepartment: string | null;
};

type BranchOption = { id: string; label: string };

function readSettings(form: FormData, branchId: string) {
  return {
    branchId,
    ...readEditableSettings(form),
  };
}

function readEditableSettings(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    description: String(form.get("description") ?? ""),
    isActive: form.get("isActive") === "on",
    isDefault: form.get("isDefault") === "on",
    requiresFrame: form.get("requiresFrame") === "on",
    requiresInsurance: form.get("requiresInsurance") === "on",
    requiresLens: form.get("requiresLens") === "on",
    requiresAccessories: form.get("requiresAccessories") === "on",
    defaultDueDays: Number(form.get("defaultDueDays") ?? 3),
    escalationAfterDays: Number(form.get("escalationAfterDays") ?? 2),
    defaultDepartment: String(form.get("defaultDepartment") ?? ""),
  };
}

export function OpticalWorkflowTemplateManager({
  templates,
  branches,
  canManageGlobal,
}: {
  templates: OpticalWorkflowTemplateOption[];
  branches: BranchOption[];
  canManageGlobal: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(action: () => Promise<{ error?: string; success?: string }>) {
    setBusy(true);
    setMessage("");
    try {
      const result = await action();
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (!result.error) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return <details className="optical-workflow-template-manager">
    <summary><LocalizedText>Workflow templates</LocalizedText> · {templates.length}</summary>
    <p><LocalizedText>Templates affect new orders only; existing orders retain their saved workflow snapshot.</LocalizedText></p>
    <div className="optical-workflow-template-list">
      {templates.map((template) => <details className="optical-workflow-template-card" key={template.id}>
        <summary>
          <strong>{template.name}</strong> · {template.branchName ?? <LocalizedText>All branches</LocalizedText>} · r{template.revision}
          {template.isDefault ? <> · <LocalizedText>Default</LocalizedText></> : ""}
          {!template.isActive ? <> · <LocalizedText>Inactive</LocalizedText></> : ""}
        </summary>
        <form onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save(() => updateOpticalWorkflowTemplateAction({
            templateId: template.id,
            revision: template.revision,
            settings: readEditableSettings(form),
          }));
        }}>
          <label><LocalizedText>Name</LocalizedText><input name="name" required minLength={2} maxLength={80} defaultValue={template.name}/></label>
          <label><LocalizedText>Description</LocalizedText><input name="description" maxLength={500} defaultValue={template.description ?? ""}/></label>
          <div className="workflow-template-options">
            <label><input type="checkbox" name="requiresFrame" defaultChecked={template.requiresFrame}/><LocalizedText>Frame production / inspection (not stock-held frames)</LocalizedText></label>
            <label><input type="checkbox" name="requiresInsurance" defaultChecked={template.requiresInsurance}/><LocalizedText>Insurance processing</LocalizedText></label>
            <label><input type="checkbox" name="requiresLens" defaultChecked={template.requiresLens}/><LocalizedText>External lens procurement / inspection (must link a real purchase)</LocalizedText></label>
            <label><input type="checkbox" name="requiresAccessories" defaultChecked={template.requiresAccessories}/><LocalizedText>Accessories availability</LocalizedText></label>
          </div>
          <label><LocalizedText>Default stage duration (days)</LocalizedText><input name="defaultDueDays" type="number" min={0} max={365} required defaultValue={template.defaultDueDays}/></label>
          <label><LocalizedText>Escalate after (overdue days)</LocalizedText><input name="escalationAfterDays" type="number" min={1} max={365} required defaultValue={template.escalationAfterDays}/></label>
          <label><LocalizedText>Default department</LocalizedText><input name="defaultDepartment" maxLength={80} defaultValue={template.defaultDepartment ?? ""}/></label>
          <label><input type="checkbox" name="isActive" defaultChecked={template.isActive}/><LocalizedText>Active</LocalizedText></label>
          <label><input type="checkbox" name="isDefault" defaultChecked={template.isDefault}/><LocalizedText>Default for its branch scope</LocalizedText></label>
          <button type="submit" className="secondary-button" disabled={busy}><LocalizedText>Save template</LocalizedText></button>
        </form>
      </details>)}
    </div>
    <form className="optical-workflow-template-create" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void save(() => createOpticalWorkflowTemplateAction(readSettings(form, String(form.get("branchId") ?? ""))));
      event.currentTarget.reset();
    }}>
      <h4><LocalizedText>Create workflow template</LocalizedText></h4>
      <label><LocalizedText>Template scope</LocalizedText>
        <select name="branchId" defaultValue={canManageGlobal ? "" : branches[0]?.id ?? ""} required={!canManageGlobal}>
          {canManageGlobal && <option value=""><LocalizedText>All branches</LocalizedText></option>}
          {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.label}</option>)}
        </select>
      </label>
      <label><LocalizedText>Name</LocalizedText><input name="name" required minLength={2} maxLength={80}/></label>
      <label><LocalizedText>Description</LocalizedText><input name="description" maxLength={500}/></label>
      <div className="workflow-template-options">
        <label><input type="checkbox" name="requiresFrame"/><LocalizedText>Frame production / inspection (not stock-held frames)</LocalizedText></label>
        <label><input type="checkbox" name="requiresInsurance"/><LocalizedText>Insurance processing</LocalizedText></label>
        <label><input type="checkbox" name="requiresLens"/><LocalizedText>External lens procurement / inspection (must link a real purchase)</LocalizedText></label>
        <label><input type="checkbox" name="requiresAccessories"/><LocalizedText>Accessories availability</LocalizedText></label>
      </div>
      <label><LocalizedText>Default stage duration (days)</LocalizedText><input name="defaultDueDays" type="number" min={0} max={365} required defaultValue={3}/></label>
      <label><LocalizedText>Escalate after (overdue days)</LocalizedText><input name="escalationAfterDays" type="number" min={1} max={365} required defaultValue={2}/></label>
      <label><LocalizedText>Default department</LocalizedText><input name="defaultDepartment" maxLength={80}/></label>
      <label><input type="checkbox" name="isActive" defaultChecked/><LocalizedText>Active</LocalizedText></label>
      <label><input type="checkbox" name="isDefault"/><LocalizedText>Default for its branch scope</LocalizedText></label>
      <button type="submit" className="primary-button action-button" disabled={busy}><LocalizedText>Create template</LocalizedText></button>
    </form>
    {message && <p className={error ? "error-message" : "success-message"} role="status">{message}</p>}
  </details>;
}

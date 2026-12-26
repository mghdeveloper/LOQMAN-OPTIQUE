"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LocalizedText } from "@/components/language-provider";
import type { Prisma } from "@prisma/client";
import {
  createOpticalWorkflowTemplateAction,
  updateOpticalWorkflowTemplateAction,
} from "@/app/optical-sales-actions";
import { ALL_WORKFLOW_STAGE_CODES, getOpticalWorkflowStagePolicy, WORKFLOW_STAGE_LABELS, type OpticalWorkflowStagePolicy } from "@/lib/optical-workflow";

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
  stagePolicies: Record<string, OpticalWorkflowStagePolicy>;
};

type BranchOption = { id: string; label: string };
type GroupOption = { id: string; label: string };

function readSettings(form: FormData, branchId: string) {
  return {
    branchId,
    ...readEditableSettings(form),
  };
}

function readEditableSettings(form: FormData) {
  const stagePolicies: Record<string, OpticalWorkflowStagePolicy> = {};
  for (const code of ALL_WORKFLOW_STAGE_CODES) {
    const policy: OpticalWorkflowStagePolicy = {};
    const dueDays = String(form.get(`policy_${code}_dueDays`) ?? "");
    const escalationAfterDays = String(form.get(`policy_${code}_escalationAfterDays`) ?? "");
    const idleAfterHours = String(form.get(`policy_${code}_idleAfterHours`) ?? "");
    const departmentId = String(form.get(`policy_${code}_departmentId`) ?? "");
    const roleId = String(form.get(`policy_${code}_roleId`) ?? "");
    const notifyDepartment = form.getAll(`policy_${code}_notifyDepartment`).includes("true");
    const notifyBranchManager = form.getAll(`policy_${code}_notifyBranchManager`).includes("true");
    const instructions = String(form.get(`policy_${code}_instructions`) ?? "").trim();
    const checklist = String(form.get(`policy_${code}_checklist`) ?? "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const dependenciesText = String(form.get(`policy_${code}_dependencies`) ?? "").trim();
    if (dueDays) policy.dueDays = Number(dueDays);
    if (escalationAfterDays) policy.escalationAfterDays = Number(escalationAfterDays);
    if (idleAfterHours) policy.idleAfterHours = Number(idleAfterHours);
    if (departmentId) policy.departmentId = departmentId;
    if (roleId) policy.roleId = roleId;
    if (form.has(`policy_${code}_notifyDepartment`)) policy.notifyDepartment = notifyDepartment;
    if (form.has(`policy_${code}_notifyBranchManager`)) policy.notifyBranchManager = notifyBranchManager;
    if (form.has(`policy_${code}_instructions`)) policy.instructions = instructions;
    if (form.has(`policy_${code}_checklist`)) policy.checklist = checklist;
    if (dependenciesText) {
      const parsed = JSON.parse(dependenciesText) as unknown;
      if (!Array.isArray(parsed)) throw new Error(`Dependencies for ${code} must be a JSON array.`);
      policy.dependencies = parsed.map((dependency) => ({ ...(dependency as Record<string, unknown>), targetStageCode: code })) as OpticalWorkflowStagePolicy["dependencies"];
    } else if (form.has(`policy_${code}_dependencies`)) {
      policy.dependencies = [];
    }
    if (Object.keys(policy).length) stagePolicies[code] = policy;
  }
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
    stagePolicies,
  };
}

function StagePolicyFields({
  policies,
  departments,
  roles,
}: {
  policies: Record<string, OpticalWorkflowStagePolicy>;
  departments: GroupOption[];
  roles: GroupOption[];
}) {
  return <details className="workflow-stage-policy-settings">
    <summary><LocalizedText>Per-stage timing and team routing</LocalizedText></summary>
    <div className="workflow-stage-policy-list">
      {ALL_WORKFLOW_STAGE_CODES.map((code) => {
        const policy = getOpticalWorkflowStagePolicy(policies as Prisma.JsonValue, code);
        return <fieldset key={code}>
          <legend><LocalizedText>{WORKFLOW_STAGE_LABELS[code] ?? code}</LocalizedText></legend>
          <label><LocalizedText>Stage instructions</LocalizedText>
            <textarea name={`policy_${code}_instructions`} rows={2} maxLength={800} defaultValue={policy.instructions ?? ""}/>
          </label>
          <label><LocalizedText>Required completion checklist (one item per line)</LocalizedText>
            <textarea name={`policy_${code}_checklist`} rows={3} maxLength={4000} defaultValue={policy.checklist?.join("\n") ?? ""}/>
          </label>
          <label><LocalizedText>Additional dependency rules (JSON)</LocalizedText>
            <textarea name={`policy_${code}_dependencies`} rows={3} maxLength={12000} defaultValue={policy.dependencies?.length ? JSON.stringify(policy.dependencies, null, 2) : ""} placeholder={'[{"id":"supplier-po","sourceType":"PURCHASE_ORDER","sourceKey":"LENS_PROCUREMENT_REQUIREMENTS","targetStageCode":"LENS_VERIFICATION","type":"REQUIRES_VERIFICATION","mandatory":true,"overridePermissions":[],"explanation":"Receive and verify the ordered lenses."}]'}/>
          </label>
          <label><LocalizedText>Stage duration override in days (blank uses default)</LocalizedText>
            <input name={`policy_${code}_dueDays`} type="number" min={0} max={365} defaultValue={policy.dueDays ?? ""}/>
          </label>
          <label><LocalizedText>Escalate after overdue days (blank uses default)</LocalizedText>
            <input name={`policy_${code}_escalationAfterDays`} type="number" min={1} max={365} defaultValue={policy.escalationAfterDays ?? ""}/>
          </label>
          {code === "ASSEMBLY" && <label><LocalizedText>Alert after inactive laboratory hours</LocalizedText>
            <input name={`policy_${code}_idleAfterHours`} type="number" min={1} max={8760} defaultValue={policy.idleAfterHours ?? ""}/>
          </label>}
          <label><LocalizedText>Claimable department/team</LocalizedText>
            <select name={`policy_${code}_departmentId`} defaultValue={policy.departmentId ?? ""}>
              <option value=""><LocalizedText>Any active employee</LocalizedText></option>
              {departments.map((department) => <option value={department.id} key={department.id}>{department.label}</option>)}
            </select>
          </label>
          <label><LocalizedText>Claimable role (optional additional requirement)</LocalizedText>
            <select name={`policy_${code}_roleId`} defaultValue={policy.roleId ?? ""}>
              <option value=""><LocalizedText>Any role</LocalizedText></option>
              {roles.map((role) => <option value={role.id} key={role.id}>{role.label}</option>)}
            </select>
          </label>
              <label><input type="hidden" name={`policy_${code}_notifyDepartment`} value="false"/><input type="checkbox" name={`policy_${code}_notifyDepartment`} value="true" defaultChecked={policy.notifyDepartment !== false}/><LocalizedText>Notify this stage&apos;s department/team</LocalizedText></label>
          <label><input type="hidden" name={`policy_${code}_notifyBranchManager`} value="false"/><input type="checkbox" name={`policy_${code}_notifyBranchManager`} value="true" defaultChecked={policy.notifyBranchManager !== false}/><LocalizedText>Escalate to branch manager</LocalizedText></label>
        </fieldset>;
      })}
    </div>
  </details>;
}

export function OpticalWorkflowTemplateManager({
  templates,
  branches,
  canManageGlobal,
  departments,
  roles,
}: {
  templates: OpticalWorkflowTemplateOption[];
  branches: BranchOption[];
  canManageGlobal: boolean;
  departments: GroupOption[];
  roles: GroupOption[];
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
          <StagePolicyFields policies={template.stagePolicies} departments={departments} roles={roles}/>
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
      <StagePolicyFields policies={{}} departments={departments} roles={roles}/>
      <label><input type="checkbox" name="isActive" defaultChecked/><LocalizedText>Active</LocalizedText></label>
      <label><input type="checkbox" name="isDefault"/><LocalizedText>Default for its branch scope</LocalizedText></label>
      <button type="submit" className="primary-button action-button" disabled={busy}><LocalizedText>Create template</LocalizedText></button>
    </form>
    {message && <p className={error ? "error-message" : "success-message"} role="status">{message}</p>}
  </details>;
}

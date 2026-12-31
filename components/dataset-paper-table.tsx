"use client";

import { deleteDatasetEntry, saveDatasetEntry, updateDatasetEntry } from "@/app/dataset-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";
import { useDatasetFormActions } from "@/components/dataset-form-actions";

type PaperField = { name: string; label: string; kind?: "text" | "number" | "select"; placeholder?: string; required?: boolean; options?: { value: string; label: string }[] };
type SavedRow = { id: string; invoiceNumber: string; values: Record<string, string | null> };

function EntryControl({ field, name, defaultValue, formId }: { field: PaperField; name: string; defaultValue?: string | null; formId?: string }) {
  const { t } = useI18n();
  if (field.kind === "select") return <select className="dataset-paper-input" name={name} form={formId} defaultValue={defaultValue ?? ""} required={field.required}><option value=""><LocalizedText>Select</LocalizedText></option>{field.options?.map((option) => <option key={option.value} value={option.value}><LocalizedText>{option.label}</LocalizedText></option>)}</select>;
  return <input className="dataset-paper-input" name={name} form={formId} defaultValue={defaultValue ?? undefined} type={field.kind ?? "text"} required={field.required} min={field.kind === "number" ? "0" : undefined} step={field.kind === "number" ? "0.01" : undefined} placeholder={field.placeholder ? t(field.placeholder) : (field.kind === "number" ? "0.00" : "—")}/>;
}

export function DatasetPaperTable({ station, branchId, branches, fields, defaultDay, branchSelectorHref = "/dataset/branch", savedRows = [], showMeta = true }: {
  station: "branch" | "reception" | "lens" | "network" | "branch_old_balance" | "network_old_balance";
  branchId: string;
  branches: { id: string; name: string; code: string }[];
  fields: PaperField[];
  defaultDay: string;
  branchSelectorHref?: string;
  savedRows?: SavedRow[];
  showMeta?: boolean;
}) {
  const { t } = useI18n();
  const { pending, message, failed, run } = useDatasetFormActions();
  const newFormId = `new-${station}-${branchId}`;
  return <div className={`dataset-paper-form${showMeta ? "" : " dataset-paper-no-meta"}`}>
    <div className="dataset-paper-meta"><label>{t("Work date")}<span className="dataset-readonly-date">{defaultDay}</span></label>{branches.length > 1 ? <form method="get" action={branchSelectorHref} className="dataset-branch-selector"><label>{t("Branch")}<select name="branchId" defaultValue={branchId} required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.code}</option>)}</select></label><button className="secondary-button" type="submit">{t("Show branch")}</button></form> : <label>{t("Branch")}<span className="dataset-readonly-date">{branches[0] ? `${branches[0].name} · ${branches[0].code}` : t("No linked branch")}</span></label>}</div>
    {message && <p className={failed ? "dataset-save-error" : "dataset-save-success"} role={failed ? "alert" : "status"}><LocalizedText>{message}</LocalizedText></p>}
    <form id={newFormId} onSubmit={(event) => { event.preventDefault(); run(newFormId, saveDatasetEntry, true); }}><input type="hidden" name="station" value={station}/><input type="hidden" name="day" value={defaultDay}/><input type="hidden" name="branchId" value={branchId}/></form>
    <div className="table-wrap dataset-paper-wrap"><table className="data-table dataset-paper-table"><thead><tr><th><LocalizedText>Invoice number</LocalizedText></th>{fields.map((field) => <th key={field.name}><LocalizedText>{field.label}</LocalizedText></th>)}<th><LocalizedText>Actions</LocalizedText></th></tr></thead><tbody>
      {savedRows.map((row) => {
        const formId = `edit-${station}-${row.id}`;
        return <tr className="dataset-paper-saved-row" key={row.id}>
          <td><form id={formId}><input type="hidden" name="id" value={row.id}/><input type="hidden" name="station" value={station}/><input type="hidden" name="branchId" value={branchId}/></form><input className="dataset-paper-input" name="invoiceNumber" form={formId} defaultValue={row.invoiceNumber} required/></td>
          {fields.map((field) => <td key={field.name}><EntryControl field={field} name={field.name} defaultValue={row.values[field.name]} formId={formId}/></td>)}
          <td className="dataset-paper-actions"><button className="secondary-button" type="button" disabled={pending} onClick={() => run(formId, updateDatasetEntry)}><LocalizedText>Save changes</LocalizedText></button><button className="danger-button" type="button" disabled={pending} onClick={() => run(formId, deleteDatasetEntry, true, false)}><LocalizedText>Remove</LocalizedText></button></td>
        </tr>;
      })}
      <tr className="dataset-paper-entry-row"><td><input className="dataset-paper-input" name="invoiceNumber" form={newFormId} required placeholder={t("Invoice number")}/></td>{fields.map((field) => <td key={field.name}><EntryControl field={field} name={field.name} formId={newFormId}/></td>)}<td><button className="primary-button" type="submit" form={newFormId} disabled={pending}>{t("Save row")}</button></td></tr>
    </tbody></table></div>
    <p className="dataset-paper-help"><LocalizedText>Enter one paper line, then save it. Saved lines stay visible above the blank row.</LocalizedText></p>
  </div>;
}

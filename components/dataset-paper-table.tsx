import { deleteDatasetEntry, saveDatasetEntry, updateDatasetEntry } from "@/app/dataset-actions";

type PaperField = { name: string; label: string; kind?: "text" | "number" | "select"; placeholder?: string; required?: boolean; options?: { value: string; label: string }[] };
type SavedRow = { id: string; invoiceNumber: string; values: Record<string, string | null> };

function EntryControl({ field, name, defaultValue, formId }: { field: PaperField; name: string; defaultValue?: string | null; formId?: string }) {
  if (field.kind === "select") return <select className="dataset-paper-input" name={name} form={formId} defaultValue={defaultValue ?? ""} required={field.required}><option value="">Select</option>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
  return <input className="dataset-paper-input" name={name} form={formId} defaultValue={defaultValue ?? undefined} type={field.kind ?? "text"} required={field.required} min={field.kind === "number" ? "0" : undefined} step={field.kind === "number" ? "0.01" : undefined} placeholder={field.placeholder ?? (field.kind === "number" ? "0.00" : "—")}/>;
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
  return <div className={`dataset-paper-form${showMeta ? "" : " dataset-paper-no-meta"}`}>
    <div className="dataset-paper-meta"><label>Work date<span className="dataset-readonly-date">{defaultDay}</span></label>{branches.length > 1 ? <form method="get" action={branchSelectorHref} className="dataset-branch-selector"><label>Branch<select name="branchId" defaultValue={branchId} required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.code}</option>)}</select></label><button className="secondary-button" type="submit">Show branch</button></form> : <label>Branch<span className="dataset-readonly-date">{branches[0] ? `${branches[0].name} · ${branches[0].code}` : "No linked branch"}</span></label>}</div>
    <div className="table-wrap dataset-paper-wrap"><table className="data-table dataset-paper-table"><thead><tr><th>Invoice number</th>{fields.map((field) => <th key={field.name}>{field.label}</th>)}<th>Actions</th></tr></thead><tbody>
      {savedRows.map((row) => {
        const formId = `edit-${station}-${row.id}`;
        return <tr className="dataset-paper-saved-row" key={row.id}>
          <td><form id={formId} action={updateDatasetEntry}><input type="hidden" name="id" value={row.id}/><input type="hidden" name="station" value={station}/><input type="hidden" name="branchId" value={branchId}/></form><input className="dataset-paper-input" name="invoiceNumber" form={formId} defaultValue={row.invoiceNumber} required/></td>
          {fields.map((field) => <td key={field.name}><EntryControl field={field} name={field.name} defaultValue={row.values[field.name]} formId={formId}/></td>)}
          <td className="dataset-paper-actions"><button className="secondary-button" type="submit" form={formId} formAction={updateDatasetEntry}>Save changes</button><button className="danger-button" type="submit" form={formId} formAction={deleteDatasetEntry} formNoValidate>Remove</button></td>
        </tr>;
      })}
    </tbody></table></div>
    <form action={saveDatasetEntry} className="dataset-paper-form dataset-paper-new-form">
      <input type="hidden" name="station" value={station}/><input type="hidden" name="day" value={defaultDay}/><input type="hidden" name="branchId" value={branchId}/>
      <div className="table-wrap dataset-paper-wrap"><table className="data-table dataset-paper-table"><tbody><tr className="dataset-paper-entry-row"><td><input className="dataset-paper-input" name="invoiceNumber" required placeholder="Invoice number"/></td>{fields.map((field) => <td key={field.name}><EntryControl field={field} name={field.name}/></td>)}<td><button className="primary-button" type="submit">Save row</button></td></tr></tbody></table></div>
      <p className="dataset-paper-help">Enter one paper line, then save it. Saved lines stay visible above the blank row.</p>
    </form>
  </div>;
}

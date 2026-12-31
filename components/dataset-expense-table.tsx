import { deleteDatasetBranchExpense, saveDatasetBranchExpense, updateDatasetBranchExpense } from "@/app/dataset-actions";

export function DatasetExpenseTable({ branchId, branches, day, rows, showMeta = true }: {
  branchId: string;
  branches: { id: string; name: string; code: string }[];
  day: string;
  rows: { id: string; expenseName: string; amount: string }[];
  showMeta?: boolean;
}) {
  return <div className={`dataset-paper-form${showMeta ? "" : " dataset-paper-no-meta"}`}><div className="dataset-paper-meta"><label>Work date<span className="dataset-readonly-date">{day}</span></label>{branches.length > 1 ? <form method="get" action="/dataset/branch" className="dataset-branch-selector"><label>Branch<select name="branchId" defaultValue={branchId} required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.code}</option>)}</select></label><button className="secondary-button" type="submit">Show branch</button></form> : <label>Branch<span className="dataset-readonly-date">{branches[0] ? `${branches[0].name} · ${branches[0].code}` : "No linked branch"}</span></label>}</div>
    <div className="table-wrap dataset-paper-wrap"><table className="data-table dataset-paper-table"><thead><tr><th>Additional need / expense</th><th>Amount (MAD)</th><th>Actions</th></tr></thead><tbody>{rows.map((row) => { const formId = `edit-expense-${row.id}`; return <tr className="dataset-paper-saved-row" key={row.id}>
      <td><form id={formId} action={updateDatasetBranchExpense}><input type="hidden" name="id" value={row.id}/><input type="hidden" name="branchId" value={branchId}/></form><input className="dataset-paper-input" form={formId} name="expenseName" defaultValue={row.expenseName} required/></td>
      <td><input className="dataset-paper-input" form={formId} name="amount" type="number" min="0" step="0.01" defaultValue={row.amount} required/></td>
      <td className="dataset-paper-actions"><button className="secondary-button" type="submit" form={formId} formAction={updateDatasetBranchExpense}>Save changes</button><button className="danger-button" type="submit" form={formId} formAction={deleteDatasetBranchExpense} formNoValidate>Remove</button></td>
    </tr>; })}</tbody></table></div>
    <form action={saveDatasetBranchExpense} className="dataset-paper-form dataset-paper-new-form"><input type="hidden" name="day" value={day}/><input type="hidden" name="branchId" value={branchId}/>
      <div className="table-wrap dataset-paper-wrap"><table className="data-table dataset-paper-table"><tbody><tr className="dataset-paper-entry-row"><td><input className="dataset-paper-input" name="expenseName" required placeholder="Rent, marketing, supplies..."/></td><td><input className="dataset-paper-input" name="amount" type="number" min="0" step="0.01" required placeholder="0.00"/></td><td><button className="primary-button" type="submit">Save row</button></td></tr></tbody></table></div>
      <p className="dataset-paper-help">Add a branch expense such as rent, marketing or supplies. It is recorded separately from invoice sales.</p>
    </form>
  </div>;
}

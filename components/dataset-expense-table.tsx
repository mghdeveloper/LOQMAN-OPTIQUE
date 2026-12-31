"use client";

import { deleteDatasetBranchExpense, saveDatasetBranchExpense, updateDatasetBranchExpense } from "@/app/dataset-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";

export function DatasetExpenseTable({ branchId, day, rows, showMeta = true }: {
  branchId: string;
  day: string;
  rows: { id: string; expenseName: string; amount: string }[];
  showMeta?: boolean;
}) {
  const { t } = useI18n();
  const formId = `new-branch-expense-${branchId}`;
  return <div className={`dataset-paper-form${showMeta ? "" : " dataset-paper-no-meta"}`}>
    <form id={formId} action={saveDatasetBranchExpense}>
      <input type="hidden" name="day" value={day}/><input type="hidden" name="branchId" value={branchId}/>
    </form>
    <div className="table-wrap dataset-paper-wrap"><table className="data-table dataset-paper-table">
      <thead><tr><th><LocalizedText>Additional need / expense</LocalizedText></th><th><LocalizedText>Amount (MAD)</LocalizedText></th><th><LocalizedText>Actions</LocalizedText></th></tr></thead>
      <tbody>
        {rows.map((row) => {
          const rowFormId = `edit-expense-${row.id}`;
          return <tr className="dataset-paper-saved-row" key={row.id}>
            <td><form id={rowFormId} action={updateDatasetBranchExpense}><input type="hidden" name="id" value={row.id}/><input type="hidden" name="branchId" value={branchId}/></form><input className="dataset-paper-input" form={rowFormId} name="expenseName" defaultValue={row.expenseName} required/></td>
            <td><input className="dataset-paper-input" form={rowFormId} name="amount" type="number" min="0" step="0.01" defaultValue={row.amount} required/></td>
            <td className="dataset-paper-actions"><button className="secondary-button" type="submit" form={rowFormId} formAction={updateDatasetBranchExpense}>{t("Save changes")}</button><button className="danger-button" type="submit" form={rowFormId} formAction={deleteDatasetBranchExpense} formNoValidate>{t("Remove")}</button></td>
          </tr>;
        })}
        <tr className="dataset-paper-entry-row"><td><input className="dataset-paper-input" form={formId} name="expenseName" required placeholder={t("Rent, marketing, supplies...")}/></td><td><input className="dataset-paper-input" form={formId} name="amount" type="number" min="0" step="0.01" required placeholder="0.00"/></td><td><button className="primary-button" type="submit" form={formId}>{t("Save row")}</button></td></tr>
      </tbody>
    </table></div>
    <p className="dataset-paper-help"><LocalizedText>Add a branch expense such as rent, marketing or supplies. It is recorded separately from invoice sales.</LocalizedText></p>
  </div>;
}

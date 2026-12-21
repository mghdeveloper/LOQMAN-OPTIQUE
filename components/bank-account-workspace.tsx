"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Landmark, Plus, ToggleLeft, ToggleRight } from "lucide-react";
import { saveBankAccountAction, setBankAccountActiveAction } from "@/app/bank-account-actions";
import { useI18n } from "@/components/language-provider";

type Account = {
  id: string;
  name: string;
  bankName: string | null;
  accountLastFour: string | null;
  branchId: string | null;
  branch: string | null;
  currencyCode: string;
  openingBalance: string;
  isActive: boolean;
};

export function BankAccountWorkspace({ accounts, branches }: { accounts: Account[]; branches: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState<Account | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const data = new FormData(event.currentTarget);
    try {
      const result = await saveBankAccountAction({
        ...(editing ? { id: editing.id } : {}),
        branchId: String(data.get("branchId") ?? ""),
        name: String(data.get("name") ?? ""),
        bankName: String(data.get("bankName") ?? ""),
        accountLastFour: String(data.get("accountLastFour") ?? ""),
        currencyCode: String(data.get("currencyCode") ?? ""),
        openingBalance: String(data.get("openingBalance") ?? ""),
      });
      setError(Boolean(result.error));
      setMessage(t(result.error ?? result.success ?? "Saved."));
      if (!result.error) {
        setEditing(null);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggle(account: Account) {
    const result = await setBankAccountActiveAction({ id: account.id, isActive: !account.isActive });
    setError(Boolean(result.error));
    setMessage(t(result.error ?? result.success ?? "Saved."));
    if (!result.error) router.refresh();
  }

  return <div className="bank-account-workspace">
    <div className="panel-head"><div><h2>{t("Bank accounts")}</h2><p>{t("Only account names and last four digits are stored; do not enter credentials or full account numbers.")}</p></div>
      <button type="button" className="primary-button action-button" onClick={() => setEditing({ id: "", name: "", bankName: "", accountLastFour: "", branchId: "", branch: null, currencyCode: "MAD", openingBalance: "0.00", isActive: true })}><Plus size={15}/>{t("Add bank account")}</button>
    </div>
    {message && <p className={error ? "form-error" : "form-success"} role={error ? "alert" : "status"}>{message}</p>}
    {editing && <form className="panel bank-account-form" onSubmit={save}>
      <div className="field"><label htmlFor="bank-account-name">{t("Account name")}</label><input id="bank-account-name" name="name" required maxLength={100} defaultValue={editing.name}/></div>
      <div className="field"><label htmlFor="bank-name">{t("Bank name")}</label><input id="bank-name" name="bankName" maxLength={100} defaultValue={editing.bankName ?? ""}/></div>
      <div className="field"><label htmlFor="bank-last-four">{t("Account last four digits")}</label><input id="bank-last-four" name="accountLastFour" inputMode="numeric" pattern="[0-9]{0,4}" maxLength={4} defaultValue={editing.accountLastFour ?? ""}/></div>
      <div className="field"><label htmlFor="bank-currency">{t("Currency")}</label><input id="bank-currency" name="currencyCode" required pattern="[A-Z]{3}" maxLength={3} defaultValue={editing.currencyCode}/></div>
      <div className="field"><label htmlFor="bank-opening-balance">{t("Opening balance")}</label><input id="bank-opening-balance" name="openingBalance" type="number" min="0" step="0.01" required defaultValue={editing.openingBalance}/></div>
      <div className="field"><label htmlFor="bank-branch">{t("Branch")}</label><select id="bank-branch" name="branchId" defaultValue={editing.branchId ?? ""}><option value="">{t("Organization-wide")}</option>{branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}</select></div>
      <div className="invoice-modal-actions"><button type="button" className="secondary-button" onClick={() => setEditing(null)} disabled={busy}>{t("Cancel")}</button><button type="submit" className="primary-button" disabled={busy}>{busy ? t("Saving...") : t("Save")}</button></div>
    </form>}
    {accounts.length ? <div className="table-wrap"><table className="data-table"><thead><tr>{["Account name", "Bank name", "Last four", "Branch", "Currency", "Opening balance", "Status", "Actions"].map((item) => <th key={item}>{t(item)}</th>)}</tr></thead><tbody>
      {accounts.map((account) => <tr key={account.id}><td><strong><Landmark size={14}/> {account.name}</strong></td><td>{account.bankName ?? "—"}</td><td>{account.accountLastFour ? `•••• ${account.accountLastFour}` : "—"}</td><td>{account.branch ?? t("Organization-wide")}</td><td>{account.currencyCode}</td><td>{new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(account.openingBalance))} {account.currencyCode}</td><td>{t(account.isActive ? "Active" : "Inactive")}</td><td><button type="button" className="secondary-button action-button" onClick={() => setEditing(account)}>{t("Edit")}</button> <button type="button" className="icon-button" aria-label={t(account.isActive ? "Deactivate" : "Activate")} title={t(account.isActive ? "Deactivate" : "Activate")} onClick={() => void toggle(account)}>{account.isActive ? <ToggleRight size={16}/> : <ToggleLeft size={16}/>}</button></td></tr>)}
    </tbody></table></div> : <div className="empty-state">{t("No bank accounts have been configured.")}</div>}
  </div>;
}

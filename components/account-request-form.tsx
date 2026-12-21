"use client";

import { useActionState } from "react";
import { Send } from "lucide-react";
import { accountRequestAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";

type BranchOption = { id: string; name: string; city: string };
type RequestState = { error?: string; success?: string };

export function AccountRequestForm({ branches }: { branches: BranchOption[] }) {
  const { t } = useI18n();
  const initialState: RequestState = {};
  const [state, action, pending] = useActionState(accountRequestAction, initialState);
  return (
    <form className="login-card" style={{ width: "min(520px,100%)" }} action={action}>
      <h2>{t("Request access")}</h2><p>{t("Every request is reviewed by a workspace administrator before activation.")}</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div className="field"><label htmlFor="fullName">{t("Full name")}</label><input id="fullName" name="fullName" autoComplete="name" required maxLength={120} placeholder={t("Your full name")}/></div>
        <div className="field"><label htmlFor="phone">{t("Phone")}</label><input id="phone" name="phone" autoComplete="tel" required maxLength={32} placeholder="+212..."/></div>
      </div>
      <div className="field"><label htmlFor="requestEmail">{t("Work email")}</label><input id="requestEmail" name="email" type="email" autoComplete="email" required placeholder="name@company.ma"/></div>
      <div className="field"><label htmlFor="branchId">{t("Requested branch")}</label>
        <SearchableSelect ariaLabel={t("Requested branch")} name="branchId" required placeholder={t("Select a branch")} searchPlaceholder={t("Search branches")} options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} — ${branch.city}` }))}/>
      </div>
      <div className="field"><label htmlFor="position">{t("Requested position")}</label><input id="position" name="position" required maxLength={100} placeholder="e.g. Optical Specialist"/></div>
      <div className="field"><label htmlFor="reason">{t("Reason for access")}</label><textarea id="reason" name="reason" required minLength={10} maxLength={1500} placeholder={t("Briefly explain your role and what access you need")}/></div>
      {state.error && <p className="form-error" role="alert">{t(state.error)}</p>}
      {state.success && <p className="form-success" role="status">{t(state.success)}</p>}
      <button className="primary-button action-button" type="submit" disabled={pending || branches.length === 0} style={{ width: "100%", justifyContent: "center" }}>
        <Send size={15}/>{pending ? t("Submitting...") : t("Submit for review")}
      </button>
      {branches.length === 0 && <div className="demo-note">{t("No active branches are configured yet. Contact the administrator.")}</div>}
    </form>
  );
}

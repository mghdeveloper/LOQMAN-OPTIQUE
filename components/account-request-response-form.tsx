"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import { respondToAccountRequestAction } from "@/app/actions";
import { useI18n } from "@/components/language-provider";

export function AccountRequestResponseForm({ token, email }: { token: string; email: string }) {
  const { t } = useI18n();
  const initialState: { error?: string; success?: string } = {};
  const [state, action, pending] = useActionState(respondToAccountRequestAction, initialState);
  return <form className="login-card" action={action}>
    <div className="brand-mark" style={{ background: "#e9f4fa", color: "#1d67b3", borderColor: "#d1e5ef" }}><Send size={20}/></div>
    <h2>{t("Provide requested information")}</h2>
    <p>{t("Submit your response to the administrator. This secure link expires after 48 hours and can only be used once.")}</p>
    <input type="hidden" name="token" value={token}/>
    <input type="hidden" name="email" value={email}/>
    <div className="field"><label htmlFor="request-response">{t("Your response")}</label><textarea id="request-response" name="response" minLength={10} maxLength={2000} required placeholder={t("Provide the information requested by the administrator.")}/></div>
    {state.error && <p className="form-error" role="alert">{t(state.error)}</p>}
    {state.success && <p className="form-success" role="status">{t(state.success)} <Link href="/account-request">{t("Submit another request")}</Link></p>}
    {!state.success && <button className="primary-button action-button" type="submit" disabled={pending}>{pending ? t("Submitting...") : t("Submit response")}</button>}
  </form>;
}

"use client";

import { useActionState } from "react";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { activateAccountAction } from "@/app/actions";
import { useI18n } from "@/components/language-provider";

export function ActivateAccountForm({ token, email }: { token: string; email: string }) {
  const { t } = useI18n();
  const initialState: { error?: string; success?: string } = {};
  const [state, action, pending] = useActionState(activateAccountAction, initialState);
  return <form className="login-card" action={action}>
    <div className="brand-mark" style={{ background: "#e9f4fa", color: "#1d67b3", borderColor: "#d1e5ef" }}><CheckCircle2 size={20}/></div>
    <h2>{t("Activate your account")}</h2><p>{t("Choose a password with at least 12 characters. This invitation can only be used once.")}</p>
    <input type="hidden" name="token" value={token}/>
    <input type="hidden" name="email" value={email}/>
    <div className="field"><label htmlFor="new-password">{t("New password")}</label><input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></div>
    {state.error && <p className="form-error" role="alert">{t(state.error)}</p>}
    {state.success && <p className="form-success" role="status">{t(state.success)} <Link href="/login">{t("Sign in")}</Link></p>}
    {!state.success && <button className="primary-button action-button" type="submit" disabled={pending}>{pending ? t("Activating...") : t("Activate account")}</button>}
  </form>;
}

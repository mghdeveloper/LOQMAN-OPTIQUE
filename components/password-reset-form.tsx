"use client";

import { useActionState } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { resetPasswordAction } from "@/app/user-admin-actions";
import { useI18n } from "@/components/language-provider";

export function PasswordResetForm({ token, email }: { token: string; email: string }) {
  const { t } = useI18n();
  const initialState: { error?: string; success?: string } = {};
  const [state, action, pending] = useActionState(resetPasswordAction, initialState);
  return <form className="login-card" action={action}>
    <div className="brand-mark" style={{ background: "#e9f4fa", color: "#1d67b3", borderColor: "#d1e5ef" }}><KeyRound size={20}/></div>
    <h2>{t("Reset your password")}</h2>
    <p>{t("Choose a password with at least 12 characters. This one-time link expires after one hour.")}</p>
    <input type="hidden" name="token" value={token}/>
    <input type="hidden" name="email" value={email}/>
    <div className="field"><label htmlFor="reset-password">{t("New password")}</label><input id="reset-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required/></div>
    {state.error && <p className="form-error" role="alert">{t(state.error)}</p>}
    {state.success && <p className="form-success" role="status">{t(state.success)} <Link href="/login">{t("Sign in")}</Link></p>}
    {!state.success && <button className="primary-button action-button" type="submit" disabled={pending}>{pending ? t("Resetting...") : t("Set new password")}</button>}
  </form>;
}

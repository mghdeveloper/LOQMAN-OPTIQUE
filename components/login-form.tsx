"use client";

import { useActionState } from "react";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { loginAction } from "@/app/actions";
import { useI18n } from "@/components/language-provider";

export function LoginForm() {
  const { t } = useI18n();
  const [state, action, pending] = useActionState(loginAction, { error: "" });
  return (
    <form className="login-card" action={action}>
      <div className="brand-mark" style={{ background: "#e9f4fa", color: "#1d67b3", borderColor: "#d1e5ef" }}>LO</div>
      <h2>{t("Welcome back")}</h2>
      <p>{t("Sign in to your Loqman Optique workspace.")}</p>
      <div className="field"><label htmlFor="email">{t("Work email")}</label><input id="email" name="email" type="email" autoComplete="username" placeholder="name@loqmanoptique.ma" required /></div>
      <div className="field"><label htmlFor="password">{t("Password")}</label><input id="password" name="password" type="password" autoComplete="current-password" placeholder={t("Enter your password")} required /></div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <button className="primary-button action-button" type="submit" disabled={pending} style={{ width: "100%", justifyContent: "center", marginTop: 8 }}>
        <KeyRound size={16}/>{pending ? t("Signing in...") : t("Sign in")}
      </button>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, fontSize: 12 }}>
        <Link href="/account-request" style={{ color: "#1d67b3" }}>{t("Request an account")}</Link>
        <span style={{ color: "#9aabba" }}>{t("First admin? See README setup")}</span>
      </div>
    </form>
  );
}

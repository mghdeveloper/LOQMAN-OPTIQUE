import { PasswordResetForm } from "@/components/password-reset-form";

export const instant = false;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; email?: string }> }) {
  const { token = "", email = "" } = await searchParams;
  return <main className="login-form-side" style={{ minHeight: "100vh", background: "#f4f7fb" }}><PasswordResetForm token={token} email={email}/></main>;
}

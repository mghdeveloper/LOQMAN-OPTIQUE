import { ActivateAccountForm } from "@/components/activate-account-form";

export const instant = false;

export default async function ActivatePage({ searchParams }: { searchParams: Promise<{ token?: string; email?: string }> }) {
  const { token = "", email = "" } = await searchParams;
  return <main className="login-form-side" style={{ minHeight: "100vh", background: "#f4f7fb" }}><ActivateAccountForm token={token} email={email}/></main>;
}

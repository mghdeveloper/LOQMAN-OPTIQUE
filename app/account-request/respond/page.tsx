import { AccountRequestResponseForm } from "@/components/account-request-response-form";

export const instant = false;

export default async function AccountRequestResponsePage({ searchParams }: { searchParams: Promise<{ token?: string; email?: string }> }) {
  const { token = "", email = "" } = await searchParams;
  return <main className="login-form-side" style={{ minHeight: "100vh", background: "#f4f7fb" }}><AccountRequestResponseForm token={token} email={email}/></main>;
}

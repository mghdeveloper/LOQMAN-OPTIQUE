import { AccountRequestForm } from "@/components/account-request-form";
import { getPrisma } from "@/lib/prisma";
import { LocalizedText } from "@/components/language-provider";

export const instant = false;

export default async function AccountRequestPage() {
  const prisma = getPrisma();
  const organization = await prisma.organization.findFirst({ where: { status: "ACTIVE" }, select: { id: true } });
  const branches = organization
    ? await prisma.branch.findMany({
        where: { organizationId: organization.id, onboardingStatus: { notIn: ["SUSPENDED", "CLOSED"] } },
        select: { id: true, name: true, city: true },
        orderBy: [{ city: "asc" }, { name: "asc" }],
      })
    : [];
  return (
    <main className="login-page">
      <section className="login-brand">
        <div className="brand"><div className="brand-mark">LO</div><div><div className="brand-name">LOQMAN OPTIQUE</div><div className="brand-sub">ACCOUNT REQUEST</div></div></div>
        <div className="login-copy"><h1><LocalizedText>Join the Loqman team.</LocalizedText></h1><p><LocalizedText>Account requests are reviewed by an authorized administrator. Approved employees receive a time-limited activation link and set their own password.</LocalizedText></p></div>
      </section>
      <section className="login-form-side"><AccountRequestForm branches={branches}/></section>
    </main>
  );
}

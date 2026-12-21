import { Landmark } from "lucide-react";
import { LocalizedText } from "@/components/language-provider";
import { BankAccountWorkspace } from "@/components/bank-account-workspace";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export const instant = false;

export default async function BankAccountsPage() {
  const user = await requirePermission("manage_bank_accounts");
  const prisma = getPrisma();
  const [accounts, branches] = await Promise.all([
    prisma.bankAccount.findMany({
      where: {
        organizationId: user.organizationId,
        ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }),
      },
      include: { branch: { select: { name: true } } },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    }),
    prisma.branch.findMany({
      where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return <div className="workspace">
    <div className="page-heading"><div className="heading-title"><div className="heading-icon"><Landmark size={20}/></div><div><h1><LocalizedText>Bank accounts</LocalizedText></h1><p><LocalizedText>Manage branch and organization bank accounts used to record invoice payments.</LocalizedText></p></div></div></div>
    <section className="panel"><BankAccountWorkspace
      accounts={accounts.map((account) => ({
        id: account.id,
        name: account.name,
        bankName: account.bankName,
        accountLastFour: account.accountLastFour,
        branchId: account.branchId,
        branch: account.branch?.name ?? null,
        currencyCode: account.currencyCode,
        openingBalance: account.openingBalance.toString(),
        isActive: account.isActive,
      }))}
      branches={branches}
    /></section>
  </div>;
}

import { Prisma } from "@prisma/client";

type BranchReader = Pick<Prisma.TransactionClient, "branch">;

export function findAccessibleActiveFinanceBranch(
  reader: BranchReader,
  input: { organizationId: string; branchId: string; scopeAllBranches: boolean; branchIds: string[] },
) {
  return reader.branch.findFirst({
    where: {
      id: input.branchId,
      organizationId: input.organizationId,
      status: "ACTIVE",
      ...(!input.scopeAllBranches ? { AND: [{ id: { in: input.branchIds } }] } : {}),
    },
    select: { id: true },
  });
}

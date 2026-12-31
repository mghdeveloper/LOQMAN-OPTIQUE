import { getCurrentUser } from "@/lib/auth";
import { canAccessDatasetBranch, datasetJson, datasetPermissionError } from "@/lib/dataset-api";
import { mobileApiError } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";

const amount = (value: unknown) => Number(value ?? 0);

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_view");
  if (permissionError) return permissionError;
  const url = new URL(request.url);
  const monthText = url.searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(monthText)) return mobileApiError("INVALID_MONTH", "Use a month in YYYY-MM format.", 400);
  const month = new Date(`${monthText}-01T00:00:00.000Z`);
  const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
  const branchId = url.searchParams.get("branchId");
  if (branchId && branchId !== "all" && !canAccessDatasetBranch(user, branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const branchScope = branchId && branchId !== "all" ? { branchId } : user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
  const prisma = getPrisma();
  const [branches, records, statements] = await Promise.all([
    prisma.branch.findMany({ where: { organizationId: user.organizationId, ...branchScope }, select: { id: true, name: true } }),
    prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, day: { gte: month, lt: end }, station: { in: ["lens", "reception"] }, ...branchScope }, orderBy: [{ branchId: "asc" }, { invoiceNumber: "asc" }] }),
    prisma.datasetCompanyStatement.findMany({ where: { organizationId: user.organizationId, month, ...branchScope }, orderBy: [{ companyName: "asc" }, { branchId: "asc" }] }),
  ]);
  const groups = new Map<string, { branchId: string; invoiceNumber: string; lens: number; reception: number; lensRows: number; receptionRows: number; companies: Set<string> }>();
  const companyTotals = new Map<string, number>();
  for (const row of records) {
    const key = `${row.branchId}:${row.invoiceNumber}`;
    const group = groups.get(key) ?? { branchId: row.branchId, invoiceNumber: row.invoiceNumber, lens: 0, reception: 0, lensRows: 0, receptionRows: 0, companies: new Set<string>() };
    if (row.station === "lens") {
      group.lens += amount(row.glassesCost); group.lensRows++;
      if (row.companyName) {
        group.companies.add(row.companyName);
        const companyKey = `${row.branchId}:${row.companyName}`;
        companyTotals.set(companyKey, (companyTotals.get(companyKey) ?? 0) + amount(row.glassesCost));
      }
    }
    if (row.station === "reception") { group.reception += amount(row.glassesCost); group.receptionRows++; }
    groups.set(key, group);
  }
  const invoiceComparisons = [...groups.values()].map((row) => ({
    ...row, companies: [...row.companies], difference: row.lens - row.reception,
    matched: row.lensRows > 0 && row.receptionRows === 1 && row.lens === row.reception,
    result: row.lensRows === 0 ? "MISSING_LENS_ENTRY" : row.receptionRows === 0 ? "MISSING_RECEPTION_ENTRY" : row.receptionRows > 1 ? "DUPLICATE_RECEPTION_ENTRY" : row.lens !== row.reception ? "AMOUNT_DIFFERS" : "MATCHED",
  }));
  const companyComparisons = statements.map((row) => {
    const entered = companyTotals.get(`${row.branchId}:${row.companyName}`) ?? 0;
    return { id: row.id, branchId: row.branchId, branchName: branches.find((branch) => branch.id === row.branchId)?.name ?? null, companyName: row.companyName, statementRef: row.statementRef, requestedTotal: amount(row.requestedTotal), enteredTotal: entered, difference: entered - amount(row.requestedTotal), notes: row.notes };
  });
  const lensTotal = invoiceComparisons.reduce((sum, row) => sum + row.lens, 0);
  const receptionTotal = invoiceComparisons.reduce((sum, row) => sum + row.reception, 0);
  const companyStatementDifference = companyComparisons.reduce((sum, row) => sum + row.difference, 0);
  return datasetJson({
    month: monthText, branchId: branchId ?? "all", invoiceComparisons, companyComparisons,
    summary: {
      lensTotal, receptionTotal, employeeEntryDifference: lensTotal - receptionTotal,
      companyStatementDifference, invoicesToCheck: invoiceComparisons.filter((row) => !row.matched).length,
    },
  });
}

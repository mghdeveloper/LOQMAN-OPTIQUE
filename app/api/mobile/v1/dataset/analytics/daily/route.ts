import { getCurrentUser } from "@/lib/auth";
import { canAccessDatasetBranch, datasetJson, datasetPermissionError, parseDatasetDate } from "@/lib/dataset-api";
import { mobileApiError } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";

const n = (value: unknown) => Number(value ?? 0);

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const permissionError = datasetPermissionError(user, "dataset_view");
  if (permissionError) return permissionError;
  const url = new URL(request.url);
  const dayText = url.searchParams.get("day");
  const day = parseDatasetDate(dayText);
  if (!day) return mobileApiError("INVALID_DATE", "Use a date in YYYY-MM-DD format.", 400);
  const branchId = url.searchParams.get("branchId");
  if (branchId && branchId !== "all" && !canAccessDatasetBranch(user, branchId)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const branchScope = branchId && branchId !== "all" ? { branchId } : user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
  const prisma = getPrisma();
  const [branches, records, expenses] = await Promise.all([
    prisma.branch.findMany({ where: { organizationId: user.organizationId, ...branchScope }, select: { id: true, name: true } }),
    prisma.datasetEntry.findMany({ where: { organizationId: user.organizationId, day, ...branchScope }, orderBy: [{ branchId: "asc" }, { invoiceNumber: "asc" }, { createdAt: "asc" }] }),
    prisma.datasetBranchExpense.findMany({ where: { organizationId: user.organizationId, day, ...branchScope }, orderBy: [{ branchId: "asc" }, { createdAt: "asc" }] }),
  ]);
  const grouped = new Map<string, typeof records>();
  for (const row of records) {
    const key = `${row.branchId}:${row.invoiceNumber}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }
  const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));
  const lines = [...grouped.values()].map((rows) => {
    const first = (station: string) => rows.find((row) => row.station === station);
    const stationRows = (station: string) => rows.filter((row) => row.station === station);
    const branch = first("branch");
    const reception = first("reception");
    const lensRows = stationRows("lens");
    const lensTotal = lensRows.reduce((sum, row) => sum + n(row.glassesCost), 0);
    const network = first("network");
    const branchOldRows = stationRows("branch_old_balance");
    const networkOldRows = stationRows("network_old_balance");
    const branchOld = branchOldRows.reduce((sum, row) => sum + n(row.oldBalancePaid), 0);
    const networkOld = networkOldRows.reduce((sum, row) => sum + n(row.oldBalancePaid), 0);
    const hasOld = branchOldRows.length > 0 || networkOldRows.length > 0;
    const hasNew = ["branch", "reception", "lens", "network"].some((station) => stationRows(station).length > 0);
    const flags: string[] = [];
    if (hasNew) {
      if (!branch) flags.push("Missing branch sales entry");
      if (!reception) flags.push("Missing reception costs");
      if (!lensRows.length) flags.push("Missing lens cost");
      if (!network) flags.push("Missing daily invoice and payment entry");
    }
    if (hasOld) {
      if (!branchOldRows.length) flags.push("Missing branch payment for previous invoice");
      if (!networkOldRows.length) flags.push("Missing daily payment for previous invoice");
      if (branchOld !== networkOld) flags.push("Old payment differs");
    }
    if (["branch", "reception", "network", "branch_old_balance", "network_old_balance"].some((station) => stationRows(station).length > 1)) flags.push("Duplicate station entry");
    if (reception && lensRows.length && n(reception.glassesCost) !== lensTotal) flags.push("Glasses cost differs");
    if (branch && network && n(branch.paidAmount) !== n(network.paidAmount)) flags.push("New payment differs");
    if ((branch?.frame || branch?.glasses) && network && !network.itemSummary) flags.push("Network item description missing");
    const invoiceCost = n(reception?.frameCost) + n(reception?.mountingCost) + n(reception?.glassesCost) + n(reception?.insuranceCost);
    return {
      branchId: rows[0].branchId, branchName: branchNames.get(rows[0].branchId) ?? null,
      invoiceNumber: rows[0].invoiceNumber, customerName: branch?.customerName ?? null,
      frame: branch?.frame ?? null, glasses: branch?.glasses ?? null,
      branchPaidAmount: branch ? n(branch.paidAmount) : null,
      dailyPaidAmount: network ? n(network.paidAmount) : null,
      branchPreviousInvoicePaid: hasOld ? branchOld : null,
      dailyPreviousInvoicePaid: hasOld ? networkOld : null,
      receptionInvoiceCost: reception ? invoiceCost : null,
      receptionGlassesCost: reception ? n(reception.glassesCost) : null,
      lensGlassesCost: lensRows.length ? lensTotal : null,
      invoiceTotal: network?.invoiceTotal == null ? null : n(network.invoiceTotal),
      itemsSold: network?.itemSummary ?? null, hasInsurance: network?.hasInsurance ?? null,
      paymentsReceived: n(network?.paidAmount) + networkOld, flags,
    };
  });
  const paymentsReceived = lines.reduce((sum, row) => sum + row.paymentsReceived, 0);
  const invoiceCosts = lines.reduce((sum, row) => sum + (row.receptionInvoiceCost ?? 0), 0);
  const expensesTotal = expenses.reduce((sum, row) => sum + n(row.amount), 0);
  return datasetJson({
    day: day.toISOString().slice(0, 10), branchId: branchId ?? "all", lines,
    summary: {
      paymentsReceived, invoiceCosts, additionalExpenses: expensesTotal,
      netResult: paymentsReceived - invoiceCosts - expensesTotal,
      newPaymentDifference: lines.reduce((sum, row) => sum + (row.branchPaidAmount !== null && row.dailyPaidAmount !== null ? row.dailyPaidAmount - row.branchPaidAmount : 0), 0),
      previousInvoicePaymentDifference: lines.reduce((sum, row) => sum + (row.branchPreviousInvoicePaid !== null && row.dailyPreviousInvoicePaid !== null ? row.dailyPreviousInvoicePaid - row.branchPreviousInvoicePaid : 0), 0),
      framesToRestock: lines.filter((row) => Boolean(row.frame)).length,
      glassesSold: lines.filter((row) => Boolean(row.glasses)).length,
      invoicesToReview: lines.filter((row) => row.flags.length > 0).length,
    },
    expenses: expenses.map((row) => ({ id: row.id, branchId: row.branchId, branchName: branchNames.get(row.branchId) ?? null, expenseName: row.expenseName, amount: n(row.amount) })),
  });
}

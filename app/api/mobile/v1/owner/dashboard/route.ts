import { getCurrentUser } from "@/lib/auth";
import { datasetJson, parseDatasetDate } from "@/lib/dataset-api";
import { mobileApiError } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";
import { getMobileLanguage, localizeReconciliationNote } from "@/lib/mobile-language";
import { calculateRecordedPayments } from "@/lib/dataset-reconciliation";
import { getPrisma } from "@/lib/prisma";

const n = (value: unknown) => Number(value ?? 0);
type RecordRow = Awaited<ReturnType<ReturnType<typeof getPrisma>["datasetEntry"]["findMany"]>>[number];

export async function GET(request: Request) {
  const language = getMobileLanguage(request);
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("dataset_view")) {
    return mobileApiError("PERMISSION_DENIED", "Owner analytics require dataset viewing permission.", 403);
  }

  const url = new URL(request.url);
  const dayText = url.searchParams.get("day") ?? getDatasetToday();
  const day = parseDatasetDate(dayText);
  if (!day) return mobileApiError("INVALID_DATE", "Use a date in YYYY-MM-DD format.", 400);
  const monthText = url.searchParams.get("month") ?? dayText.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(monthText)) return mobileApiError("INVALID_MONTH", "Use a month in YYYY-MM format.", 400);
  const monthStart = new Date(`${monthText}-01T00:00:00.000Z`);
  if (Number.isNaN(monthStart.getTime()) || monthStart.toISOString().slice(0, 7) !== monthText) {
    return mobileApiError("INVALID_MONTH", "Use a valid month in YYYY-MM format.", 400);
  }
  const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
  const defaultFrom = `${dayText.slice(0, 7)}-01`;
  const fromText = url.searchParams.get("from") ?? defaultFrom;
  const toText = url.searchParams.get("to") ?? dayText;
  const from = parseDatasetDate(fromText);
  const to = parseDatasetDate(toText);
  if (!from || !to || from > to) return mobileApiError("INVALID_PERIOD", "Choose a valid stock period with start date before end date.", 400);
  if ((to.getTime() - from.getTime()) / 86_400_000 > 366) return mobileApiError("PERIOD_TOO_LONG", "Stock periods cannot exceed 366 days.", 400);

  const prisma = getPrisma();
  const branches = await prisma.branch.findMany({
    where: { organizationId: user.organizationId, ...(user.scopeAllBranches ? {} : { id: { in: user.branchIds } }) },
    select: { id: true, name: true, code: true },
    orderBy: { name: "asc" },
  });
  const accessibleBranchIds = branches.map((branch) => branch.id);
  const requestedBranchId = url.searchParams.get("branchId");
  if (requestedBranchId && requestedBranchId !== "all" && !accessibleBranchIds.includes(requestedBranchId)) {
    return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  }
  const selectedBranchIds = requestedBranchId && requestedBranchId !== "all"
    ? [requestedBranchId]
    : accessibleBranchIds;
  const [dayRows, expenses, monthRows, statements, stockSales] = await Promise.all([
    prisma.datasetEntry.findMany({
      where: { organizationId: user.organizationId, branchId: { in: selectedBranchIds }, day, station: { in: ["branch", "branch_old_balance", "reception", "lens", "network", "network_old_balance"] } },
      orderBy: [{ branchId: "asc" }, { invoiceNumber: "asc" }, { createdAt: "asc" }],
    }),
    prisma.datasetBranchExpense.findMany({
      where: { organizationId: user.organizationId, branchId: { in: selectedBranchIds }, day },
      select: { id: true, branchId: true, expenseName: true, amount: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.datasetEntry.findMany({
      where: { organizationId: user.organizationId, branchId: { in: selectedBranchIds }, day: { gte: monthStart, lt: monthEnd }, station: { in: ["lens", "reception"] } },
      select: { branchId: true, station: true, invoiceNumber: true, companyName: true, glassesCost: true },
      orderBy: [{ branchId: "asc" }, { invoiceNumber: "asc" }],
    }),
    prisma.datasetCompanyStatement.findMany({
      where: { organizationId: user.organizationId, branchId: { in: selectedBranchIds }, month: monthStart },
      select: { branchId: true, companyName: true, requestedTotal: true },
    }),
    prisma.datasetEntry.findMany({
      where: { organizationId: user.organizationId, branchId: { in: selectedBranchIds }, day: { gte: from, lt: new Date(to.getTime() + 86_400_000) }, station: "branch", frame: { not: null } },
      select: { branchId: true, frame: true },
    }),
  ]);

  const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));
  const grouped = new Map<string, RecordRow[]>();
  for (const row of dayRows) {
    const key = `${row.branchId}:${row.invoiceNumber}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }
  const lines = [...grouped.values()].map((rows) => {
    const first = (station: string) => rows.find((row) => row.station === station);
    const stationRows = (station: string) => rows.filter((row) => row.station === station);
    const branch = first("branch");
    const reception = first("reception");
    const network = first("network");
    const lensRows = stationRows("lens");
    const branchOldRows = stationRows("branch_old_balance");
    const networkOldRows = stationRows("network_old_balance");
    const branchOld = branchOldRows.reduce((sum, row) => sum + n(row.oldBalancePaid), 0) + n(branch?.oldBalancePaid);
    const networkOld = networkOldRows.reduce((sum, row) => sum + n(row.oldBalancePaid), 0) + n(network?.oldBalancePaid);
    const branchOldRecorded = branchOldRows.length > 0 || branch?.oldBalancePaid != null;
    const networkOldRecorded = networkOldRows.length > 0 || network?.oldBalancePaid != null;
    const lensTotal = lensRows.reduce((sum, row) => sum + n(row.glassesCost), 0);
    const receptionCost = n(reception?.frameCost) + n(reception?.mountingCost) + n(reception?.glassesCost) + n(reception?.insuranceCost);
    const hasNew = ["branch", "reception", "lens", "network"].some((station) => stationRows(station).length > 0);
    const hasOld = branchOldRows.length > 0 || networkOldRows.length > 0 || branchOld > 0 || networkOld > 0;
    const flags: string[] = [];
    if (hasNew) {
      if (!branch) flags.push("Missing branch sales entry");
      if (!reception) flags.push("Missing reception costs");
      if (!lensRows.length) flags.push("Missing lens cost");
      if (!network) flags.push("Missing daily invoice and payment entry");
    }
    if (hasOld) {
      if (!branchOldRows.length && !n(branch?.oldBalancePaid)) flags.push("Missing branch payment for previous invoice");
      if (!networkOldRows.length && !n(network?.oldBalancePaid)) flags.push("Missing daily payment for previous invoice");
      if (branchOld !== networkOld) flags.push("Old payment differs");
    }
    if (["branch", "reception", "network", "branch_old_balance", "network_old_balance"].some((station) => stationRows(station).length > 1)) flags.push("Duplicate station entry");
    if (reception && lensRows.length && n(reception.glassesCost) !== lensTotal) flags.push("Glasses cost differs");
    if (branch && network && n(branch.paidAmount) !== n(network.paidAmount)) flags.push("New payment differs");
    if ((branch?.frame || branch?.glasses) && network && !network.itemSummary) flags.push("Network item description missing");
    return {
      branchId: rows[0].branchId,
      branchName: branchNameById.get(rows[0].branchId) ?? "Branch",
      invoiceNumber: rows[0].invoiceNumber,
      hasBranchEntry: Boolean(branch),
      hasNewEntry: hasNew,
      hasNetworkEntry: Boolean(network),
      customerName: branch?.customerName ?? null,
      frame: branch?.frame ?? null,
      glasses: branch?.glasses ?? null,
      invoiceTotal: n(network?.invoiceTotal),
      branchPaid: n(branch?.paidAmount),
      networkPaid: n(network?.paidAmount),
      branchOldPayment: branchOld,
      networkOldPayment: networkOld,
      receptionCost,
      lensGlassesCost: lensTotal,
      receptionGlassesCost: n(reception?.glassesCost),
      hasInsurance: network?.hasInsurance ?? null,
      proofPhotoUrl: branch?.proofPhotoUrl ?? branchOldRows.find((row) => row.proofPhotoUrl)?.proofPhotoUrl ?? null,
      paymentReceived: calculateRecordedPayments({
        branchPaid: branch?.paidAmount == null ? null : n(branch.paidAmount),
        networkPaid: network?.paidAmount == null ? null : n(network.paidAmount),
        branchOldPaid: branchOldRecorded ? branchOld : null,
        networkOldPaid: networkOldRecorded ? networkOld : null,
      }),
      flags,
    };
  });

  const paymentsReceived = lines.reduce((sum, line) => sum + line.paymentReceived, 0);
  const invoiceCosts = lines.reduce((sum, line) => sum + line.receptionCost, 0);
  const additionalExpenses = expenses.reduce((sum, expense) => sum + n(expense.amount), 0);
  const newPaymentDifference = lines.reduce((sum, line) =>
    sum + (line.hasBranchEntry && line.hasNetworkEntry ? line.networkPaid - line.branchPaid : 0), 0);
  const previousPaymentDifference = lines.reduce((sum, line) => sum + (line.branchOldPayment || line.networkOldPayment ? line.networkOldPayment - line.branchOldPayment : 0), 0);
  const companyTotals = new Map<string, number>();
  for (const row of monthRows) {
    if (row.station !== "lens" || !row.companyName) continue;
    const key = `${row.branchId}:${row.companyName}`;
    companyTotals.set(key, (companyTotals.get(key) ?? 0) + n(row.glassesCost));
  }
  const monthlyGroups = new Map<string, { lens: number; reception: number; lensRows: number; receptionRows: number }>();
  for (const row of monthRows) {
    const key = `${row.branchId}:${row.invoiceNumber}`;
    const group = monthlyGroups.get(key) ?? { lens: 0, reception: 0, lensRows: 0, receptionRows: 0 };
    if (row.station === "lens") { group.lens += n(row.glassesCost); group.lensRows++; }
    if (row.station === "reception") { group.reception += n(row.glassesCost); group.receptionRows++; }
    monthlyGroups.set(key, group);
  }
  const lensTotal = [...monthlyGroups.values()].reduce((sum, row) => sum + row.lens, 0);
  const receptionTotal = [...monthlyGroups.values()].reduce((sum, row) => sum + row.reception, 0);
  const companyStatementDifference = statements.reduce((sum, statement) =>
    sum + (companyTotals.get(`${statement.branchId}:${statement.companyName}`) ?? 0) - n(statement.requestedTotal), 0);
  const monthlyIssues = [...monthlyGroups.values()].filter((row) =>
    row.lensRows === 0 || row.receptionRows !== 1 || row.lens !== row.reception).length;

  const groupedFrames = new Map<string, { branchId: string; frameName: string; quantity: number }>();
  for (const sale of stockSales) {
    const frameName = sale.frame?.trim().replace(/\s+/g, " ");
    if (!frameName) continue;
    const key = `${sale.branchId}:${frameName.toLocaleLowerCase("en")}`;
    const existing = groupedFrames.get(key);
    if (existing) existing.quantity++;
    else groupedFrames.set(key, { branchId: sale.branchId, frameName, quantity: 1 });
  }
  const stockByBranch = selectedBranchIds.map((branchId) => {
    const frames = [...groupedFrames.values()]
      .filter((frame) => frame.branchId === branchId)
      .sort((left, right) => left.frameName.localeCompare(right.frameName, undefined, { sensitivity: "base" }));
    return { branchId, branchName: branchNameById.get(branchId) ?? "Branch", frames, total: frames.reduce((sum, frame) => sum + frame.quantity, 0) };
  });
  const uniqueFrames = new Set([...groupedFrames.values()].map((frame) => frame.frameName.toLocaleLowerCase("en")));

  return datasetJson({
    user: { id: user.id, name: user.fullName, email: user.email },
    day: dayText,
    month: monthText,
    branchId: requestedBranchId ?? "all",
    branches,
    summary: {
      invoiceCount: lines.filter((line) => line.hasNewEntry).length,
      invoiceSales: lines.reduce((sum, line) => sum + line.invoiceTotal, 0),
      paymentsReceived,
      invoiceCosts,
      additionalExpenses,
      netResult: paymentsReceived - invoiceCosts - additionalExpenses,
      newPaymentDifference,
      previousPaymentDifference,
      invoicesToReview: lines.filter((line) => line.flags.length > 0).length,
      insuredInvoiceCount: lines.filter((line) => line.hasInsurance === true).length,
      frameSales: lines.filter((line) => Boolean(line.frame)).length,
      glassesSold: lines.filter((line) => Boolean(line.glasses)).length,
    },
    lines: lines.map((line) => ({
      ...line,
      flags: line.flags.map((flag) => localizeReconciliationNote(flag, language)),
    })),
    expenses: expenses.map((expense) => ({
      id: expense.id, branchId: expense.branchId, branchName: branchNameById.get(expense.branchId) ?? "Branch",
      expenseName: expense.expenseName, amount: n(expense.amount),
    })),
    monthly: {
      lensTotal, receptionTotal, employeeDifference: lensTotal - receptionTotal,
      companyStatementDifference, invoicesToCheck: monthlyIssues,
    },
    stock: {
      from: fromText, to: toText,
      totalFrames: stockSales.length,
      distinctFrames: uniqueFrames.size,
      branches: stockByBranch,
    },
  });
}

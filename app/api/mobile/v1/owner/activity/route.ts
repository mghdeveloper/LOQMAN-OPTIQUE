import { getCurrentUser } from "@/lib/auth";
import { datasetJson } from "@/lib/dataset-api";
import { mobileApiError } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";
import { getPrisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("dataset_view")) {
    return mobileApiError("PERMISSION_DENIED", "Owner activity requires dataset viewing permission.", 403);
  }
  const url = new URL(request.url);
  const branchId = url.searchParams.get("branchId");
  const branches = await getPrisma().branch.findMany({
    where: {
      organizationId: user.organizationId,
      ...(branchId && branchId !== "all" ? { id: branchId } : user.scopeAllBranches ? {} : { id: { in: user.branchIds } }),
    },
    select: { id: true, name: true },
  });
  if (branchId && branchId !== "all" && !branches.some((branch) => branch.id === branchId)) {
    return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  }
  const sinceText = url.searchParams.get("since");
  const since = sinceText ? new Date(sinceText) : null;
  if (sinceText && (!since || Number.isNaN(since.getTime()))) {
    return mobileApiError("INVALID_TIMESTAMP", "Use a valid ISO timestamp for since.", 400);
  }
  const day = url.searchParams.get("day") ?? getDatasetToday();
  const dayDate = new Date(`${day}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(dayDate.getTime()) || dayDate.toISOString().slice(0, 10) !== day) {
    return mobileApiError("INVALID_DATE", "Use a date in YYYY-MM-DD format.", 400);
  }
  const serverTime = new Date();
  const branchRows = await getPrisma().datasetEntry.findMany({
    where: {
      organizationId: user.organizationId,
      branchId: { in: branches.map((branch) => branch.id) },
      day: dayDate,
      station: { in: ["branch", "branch_old_balance"] },
      ...(since ? { createdAt: { gt: since } } : {}),
    },
    select: {
      id: true, branchId: true, station: true, invoiceNumber: true, customerName: true,
      paidAmount: true, oldBalancePaid: true, frame: true, glasses: true, proofPhotoUrl: true, createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: since ? 100 : 20,
  });
  const branchNameById = new Map(branches.map((branch) => [branch.id, branch.name]));
  return datasetJson({
    serverTime: serverTime.toISOString(),
    entries: branchRows.map((row) => ({
      id: row.id, branchId: row.branchId, branchName: branchNameById.get(row.branchId) ?? "Branch",
      station: row.station, invoiceNumber: row.invoiceNumber, customerName: row.customerName,
      paidAmount: row.paidAmount == null ? null : Number(row.paidAmount),
      oldBalancePaid: row.oldBalancePaid == null ? null : Number(row.oldBalancePaid),
      frame: row.frame, glasses: row.glasses, proofPhotoUrl: row.proofPhotoUrl,
      createdAt: row.createdAt.toISOString(),
    })),
  });
}

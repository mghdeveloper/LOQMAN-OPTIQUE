import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { datasetEntryJson, datasetPermissionError, datasetStationPermissions, datasetJson, canAccessDatasetBranch, type DatasetStation } from "@/lib/dataset-api";
import { mobileApiError, readMobileJson } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";
import { notifyOwnersOfBranchDatasetEntry } from "@/lib/owner-push";

const stationSchema = z.enum(["branch", "branch_old_balance", "reception", "lens", "network", "network_old_balance"]);
const nullableText = z.string().trim().max(1000).nullable().optional();
const nullableMoney = z.number().finite().nonnegative().nullable().optional();
const entrySchema = z.object({
  branchId: z.uuid(), station: stationSchema, invoiceNumber: z.string().trim().min(1).max(100),
  customerName: nullableText, companyName: nullableText, itemSummary: nullableText,
  invoiceTotal: nullableMoney, hasInsurance: z.boolean().nullable().optional(),
  frame: nullableText, glasses: nullableText, measurements: nullableText,
  frameCost: nullableMoney, mountingCost: nullableMoney, glassesCost: nullableMoney, insuranceCost: nullableMoney,
  paidAmount: nullableMoney, oldBalancePaid: nullableMoney,
}).strict().superRefine((value, context) => {
  if (value.station === "network" && (!value.itemSummary || value.invoiceTotal == null || value.paidAmount == null || value.hasInsurance == null)) {
    context.addIssue({ code: "custom", message: "Network entries require invoice total, items sold, paid amount and insurance status." });
  }
  if ((value.station === "branch_old_balance" || value.station === "network_old_balance") && value.oldBalancePaid == null) {
    context.addIssue({ code: "custom", message: "Previous invoice payment amount is required." });
  }
});

const select = {
  id: true, branchId: true, enteredById: true, day: true, station: true, invoiceNumber: true,
  customerName: true, companyName: true, itemSummary: true, invoiceTotal: true, hasInsurance: true,
  frame: true, glasses: true, measurements: true, frameCost: true, mountingCost: true,
  glassesCost: true, insuranceCost: true, paidAmount: true, oldBalancePaid: true, proofPhotoUrl: true,
  createdAt: true, updatedAt: true,
} as const;

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const canViewAll = user.roles.includes("Super Administrator") || user.permissions.has("dataset_view");
  if (!canViewAll && !Object.values(datasetStationPermissions).some((permission) => user.roles.includes("Super Administrator") || user.permissions.has(permission))) {
    return mobileApiError("PERMISSION_DENIED", "Your account cannot view dataset entries.", 403);
  }
  const url = new URL(request.url);
  const requestedStation = url.searchParams.get("station");
  if (requestedStation && !stationSchema.safeParse(requestedStation).success) return mobileApiError("INVALID_STATION", "Choose a supported dataset station.", 400);
  if (requestedStation && !canViewAll) {
    const permissionError = datasetPermissionError(user, datasetStationPermissions[requestedStation as DatasetStation]);
    if (permissionError) return permissionError;
  }
  const today = getDatasetToday();
  const requestedDay = url.searchParams.get("day");
  const day = canViewAll && requestedDay ? requestedDay : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(new Date(`${day}T00:00:00.000Z`).getTime())) {
    return mobileApiError("INVALID_DATE", "Use a date in YYYY-MM-DD format.", 400);
  }
  const accessibleStations = Object.keys(datasetStationPermissions).filter((station) => canViewAll || user.roles.includes("Super Administrator") || user.permissions.has(datasetStationPermissions[station as DatasetStation]));
  const requestedBranch = url.searchParams.get("branchId");
  const requestStation = requestedStation as DatasetStation | null;
  if (requestedBranch && !canAccessDatasetBranch(user, requestedBranch, requestStation ?? undefined)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const branchScope = requestedBranch && canAccessDatasetBranch(user, requestedBranch, requestStation ?? undefined)
    ? { branchId: requestedBranch }
    : requestedStation === "lens" && user.permissions.has("dataset_lens_entry")
      ? {}
      : (requestedStation === "network" || requestedStation === "network_old_balance") && user.permissions.has("dataset_network_entry")
        ? {}
        : { branchId: { in: user.branchIds } };
  const rows = await getPrisma().datasetEntry.findMany({
    where: {
      organizationId: user.organizationId,
      ...branchScope,
      day: new Date(`${day}T00:00:00.000Z`),
      station: requestedStation ? requestedStation : { in: [...new Set(accessibleStations)] },
    },
    select, orderBy: [{ station: "asc" }, { createdAt: "asc" }], take: 1000,
  });
  return datasetJson({ day, entries: rows.map(datasetEntryJson) });
}

export async function POST(request: Request) {
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = entrySchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the dataset entry.", 400);
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const value = parsed.data;
  const permissionError = datasetPermissionError(user, datasetStationPermissions[value.station]);
  if (permissionError) return permissionError;
  if (!canAccessDatasetBranch(user, value.branchId, value.station)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: value.branchId, organizationId: user.organizationId }, select: { id: true, name: true } });
  if (!branch) return mobileApiError("BRANCH_NOT_FOUND", "Choose a branch in your organization.", 404);
  const duplicate = await prisma.datasetEntry.findFirst({ where: { organizationId: user.organizationId, branchId: value.branchId, station: value.station, invoiceNumber: value.invoiceNumber }, select: { id: true } });
  if (duplicate) return mobileApiError("DUPLICATE_INVOICE", "This invoice number already exists in this dataset table for this branch.", 409);
  const row = await prisma.datasetEntry.create({ data: {
    organizationId: user.organizationId, branchId: value.branchId, enteredById: user.id,
    day: new Date(`${getDatasetToday()}T00:00:00.000Z`), station: value.station, invoiceNumber: value.invoiceNumber,
    customerName: value.station === "branch" ? value.customerName ?? null : null,
    companyName: value.station === "lens" ? value.companyName ?? null : null,
    itemSummary: value.station === "network" ? value.itemSummary ?? null : null,
    invoiceTotal: value.station === "network" ? value.invoiceTotal ?? null : null,
    hasInsurance: value.station === "network" ? value.hasInsurance ?? null : null,
    frame: value.station === "branch" ? value.frame ?? null : null,
    glasses: value.station === "branch" ? value.glasses ?? null : null,
    measurements: value.station === "branch" ? value.measurements ?? null : null,
    frameCost: value.station === "reception" ? value.frameCost ?? null : null,
    mountingCost: value.station === "reception" ? value.mountingCost ?? null : null,
    glassesCost: value.station === "reception" || value.station === "lens" ? value.glassesCost ?? null : null,
    insuranceCost: value.station === "reception" ? value.insuranceCost ?? null : null,
    paidAmount: value.station === "branch" || value.station === "network" ? value.paidAmount ?? null : null,
    oldBalancePaid: value.station === "branch_old_balance" || value.station === "network_old_balance" ? value.oldBalancePaid ?? null : null,
  }, select });
  if (value.station === "branch" || value.station === "branch_old_balance") {
    await notifyOwnersOfBranchDatasetEntry({
      organizationId: user.organizationId,
      branchId: value.branchId,
      branchName: branch.name,
      invoiceNumber: value.invoiceNumber,
      entryId: row.id,
      station: value.station,
      proofPhotoUrl: row.proofPhotoUrl,
    });
  }
  return datasetJson({ entry: datasetEntryJson(row) }, 201);
}

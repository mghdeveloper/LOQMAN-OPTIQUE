import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { canAccessDatasetBranch, datasetEntryJson, datasetJson, datasetPermissionError, datasetStationPermissions, type DatasetStation } from "@/lib/dataset-api";
import { mobileApiError, readMobileJson } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";

const nullableText = z.string().trim().max(1000).nullable().optional();
const nullableMoney = z.number().finite().nonnegative().nullable().optional();
const updateSchema = z.object({
  invoiceNumber: z.string().trim().min(1).max(100).optional(),
  customerName: nullableText, companyName: nullableText, itemSummary: nullableText,
  invoiceTotal: nullableMoney, hasInsurance: z.boolean().nullable().optional(),
  frame: nullableText, glasses: nullableText, measurements: nullableText,
  frameCost: nullableMoney, mountingCost: nullableMoney, glassesCost: nullableMoney, insuranceCost: nullableMoney,
  paidAmount: nullableMoney, oldBalancePaid: nullableMoney,
}).strict();

const select = {
  id: true, branchId: true, enteredById: true, day: true, station: true, invoiceNumber: true,
  customerName: true, companyName: true, itemSummary: true, invoiceTotal: true, hasInsurance: true,
  frame: true, glasses: true, measurements: true, frameCost: true, mountingCost: true,
  glassesCost: true, insuranceCost: true, paidAmount: true, oldBalancePaid: true,
  createdAt: true, updatedAt: true,
} as const;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const { id } = await params;
  const prisma = getPrisma();
  const existing = await prisma.datasetEntry.findFirst({ where: { id, organizationId: user.organizationId, day: new Date(`${getDatasetToday()}T00:00:00.000Z`) } });
  if (!existing) return mobileApiError("ENTRY_NOT_FOUND", "Today's dataset entry was not found.", 404);
  const permissionError = datasetPermissionError(user, datasetStationPermissions[existing.station as DatasetStation]);
  if (permissionError) return permissionError;
  if (!canAccessDatasetBranch(user, existing.branchId, existing.station as DatasetStation)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = updateSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the dataset entry.", 400);
  const value = parsed.data;
  const invoiceNumber = value.invoiceNumber ?? existing.invoiceNumber;
  if (invoiceNumber !== existing.invoiceNumber) {
    const duplicate = await prisma.datasetEntry.findFirst({ where: { organizationId: user.organizationId, branchId: existing.branchId, station: existing.station, invoiceNumber, id: { not: existing.id } }, select: { id: true } });
    if (duplicate) return mobileApiError("DUPLICATE_INVOICE", "This invoice number already exists in this dataset table for this branch.", 409);
  }
  const merged = {
    itemSummary: value.itemSummary === undefined ? existing.itemSummary : value.itemSummary,
    invoiceTotal: value.invoiceTotal === undefined ? existing.invoiceTotal : value.invoiceTotal,
    hasInsurance: value.hasInsurance === undefined ? existing.hasInsurance : value.hasInsurance,
    paidAmount: value.paidAmount === undefined ? existing.paidAmount : value.paidAmount,
  };
  const mergedOldBalancePaid = value.oldBalancePaid === undefined ? existing.oldBalancePaid : value.oldBalancePaid;
  if ((existing.station === "branch_old_balance" || existing.station === "network_old_balance") && mergedOldBalancePaid == null) {
    return mobileApiError("VALIDATION_ERROR", "Previous invoice payment amount is required.", 400);
  }
  if (existing.station === "network" && (!merged.itemSummary || merged.invoiceTotal == null || merged.paidAmount == null || merged.hasInsurance == null)) {
    return mobileApiError("VALIDATION_ERROR", "Network entries require invoice total, items sold, paid amount and insurance status.", 400);
  }
  const row = await prisma.datasetEntry.update({ where: { id: existing.id }, data: {
    invoiceNumber,
    customerName: existing.station === "branch" ? value.customerName === undefined ? existing.customerName : value.customerName : null,
    companyName: existing.station === "lens" ? value.companyName === undefined ? existing.companyName : value.companyName : null,
    itemSummary: existing.station === "network" ? merged.itemSummary : null,
    invoiceTotal: existing.station === "network" ? merged.invoiceTotal : null,
    hasInsurance: existing.station === "network" ? merged.hasInsurance : null,
    frame: existing.station === "branch" ? value.frame === undefined ? existing.frame : value.frame : null,
    glasses: existing.station === "branch" ? value.glasses === undefined ? existing.glasses : value.glasses : null,
    measurements: existing.station === "branch" ? value.measurements === undefined ? existing.measurements : value.measurements : null,
    frameCost: existing.station === "reception" ? value.frameCost === undefined ? existing.frameCost : value.frameCost : null,
    mountingCost: existing.station === "reception" ? value.mountingCost === undefined ? existing.mountingCost : value.mountingCost : null,
    glassesCost: existing.station === "reception" || existing.station === "lens" ? value.glassesCost === undefined ? existing.glassesCost : value.glassesCost : null,
    insuranceCost: existing.station === "reception" ? value.insuranceCost === undefined ? existing.insuranceCost : value.insuranceCost : null,
    paidAmount: existing.station === "branch" || existing.station === "network" ? merged.paidAmount : null,
    oldBalancePaid: existing.station === "branch_old_balance" || existing.station === "network_old_balance" ? mergedOldBalancePaid : null,
  }, select });
  return datasetJson({ entry: datasetEntryJson(row) });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const { id } = await params;
  const prisma = getPrisma();
  const existing = await prisma.datasetEntry.findFirst({ where: { id, organizationId: user.organizationId, day: new Date(`${getDatasetToday()}T00:00:00.000Z`) } });
  if (!existing) return mobileApiError("ENTRY_NOT_FOUND", "Today's dataset entry was not found.", 404);
  const permissionError = datasetPermissionError(user, datasetStationPermissions[existing.station as DatasetStation]);
  if (permissionError) return permissionError;
  if (!canAccessDatasetBranch(user, existing.branchId, existing.station as DatasetStation)) return mobileApiError("BRANCH_ACCESS_DENIED", "Your account cannot access this branch.", 403);
  await prisma.datasetEntry.delete({ where: { id: existing.id } });
  return datasetJson({ success: true, id: existing.id });
}

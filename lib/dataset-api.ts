import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { mobileApiError } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";

export const datasetStationPermissions = {
  branch: "dataset_branch_entry",
  branch_old_balance: "dataset_branch_entry",
  reception: "dataset_reception_entry",
  lens: "dataset_lens_entry",
  network: "dataset_network_entry",
  network_old_balance: "dataset_network_entry",
} as const;

export type DatasetStation = keyof typeof datasetStationPermissions;
export type DatasetApiUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export function canUseDatasetPermission(user: DatasetApiUser, permission: string) {
  return user.roles.includes("Super Administrator") || user.permissions.has(permission);
}

export function datasetPermissionError(user: DatasetApiUser | null, permission: string) {
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!canUseDatasetPermission(user, permission)) return mobileApiError("PERMISSION_DENIED", "Your account is not authorized to use this dataset.", 403);
  return null;
}

export function canAccessDatasetBranch(user: DatasetApiUser, branchId: string, station?: DatasetStation) {
  if (user.branchIds.includes(branchId)) return true;
  return (station === "lens" && canUseDatasetPermission(user, datasetStationPermissions.lens))
    || ((station === "network" || station === "network_old_balance") && canUseDatasetPermission(user, datasetStationPermissions.network));
}

export function parseDatasetDate(value: string | null | undefined, fallback = getDatasetToday()) {
  const day = value || fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day ? null : date;
}

export function datasetEntryJson(row: {
  id: string; branchId: string; enteredById: string; day: Date; station: string; invoiceNumber: string;
  customerName: string | null; companyName: string | null; itemSummary: string | null; invoiceTotal: unknown;
  hasInsurance: boolean | null; frame: string | null; glasses: string | null; measurements: string | null;
  frameCost: unknown; mountingCost: unknown; glassesCost: unknown; insuranceCost: unknown;
  paidAmount: unknown; oldBalancePaid: unknown; proofPhotoUrl?: string | null; createdAt: Date; updatedAt: Date;
}) {
  const decimal = (value: unknown) => value === null || value === undefined ? null : Number(value);
  return {
    id: row.id, branchId: row.branchId, enteredById: row.enteredById,
    day: row.day.toISOString().slice(0, 10), station: row.station, invoiceNumber: row.invoiceNumber,
    customerName: row.customerName, companyName: row.companyName, itemSummary: row.itemSummary,
    invoiceTotal: decimal(row.invoiceTotal), hasInsurance: row.hasInsurance,
    frame: row.frame, glasses: row.glasses, measurements: row.measurements,
    frameCost: decimal(row.frameCost), mountingCost: decimal(row.mountingCost),
    glassesCost: decimal(row.glassesCost), insuranceCost: decimal(row.insuranceCost),
    paidAmount: decimal(row.paidAmount), oldBalancePaid: decimal(row.oldBalancePaid),
    proofPhotoUrl: row.proofPhotoUrl ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getAccessibleDatasetBranches(user: DatasetApiUser, allBranches = false) {
  return getPrisma().branch.findMany({
    where: { organizationId: user.organizationId, ...(allBranches ? {} : { id: { in: user.branchIds } }) },
    select: { id: true, name: true, code: true }, orderBy: { name: "asc" },
  });
}

export function datasetJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

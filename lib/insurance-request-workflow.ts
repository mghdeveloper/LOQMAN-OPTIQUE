export type InsuranceRequestStatus = "REQUESTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export const EXTERNAL_INSURANCE_PROVIDERS = [
  "MaCNSS / CNSS",
  "CNOPS",
  "Wafa Assurance",
  "AXA Assurance Maroc",
  "RMA",
  "Sanlam Maroc",
  "AtlantaSanad",
  "MCMA / MAMDA",
  "Allianz Maroc",
  "MGPAP",
] as const;

export const DEFAULT_STORE_WARRANTY_DETAILS = "Store warranty (replace or refund on product defect)";

export function getDefaultStoreWarrantyExpiry(fromDate = new Date()): string {
  const expiry = new Date(fromDate);
  expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  return expiry.toISOString().slice(0, 10);
}

const transitions: Record<InsuranceRequestStatus, InsuranceRequestStatus[]> = {
  REQUESTED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canUpdateInsuranceRequestStatus(current: InsuranceRequestStatus, next: InsuranceRequestStatus) {
  return (current === "IN_PROGRESS" && next === "IN_PROGRESS") || transitions[current].includes(next);
}

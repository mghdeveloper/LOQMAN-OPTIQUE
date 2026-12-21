export type InsuranceRequestStatus = "REQUESTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

const transitions: Record<InsuranceRequestStatus, InsuranceRequestStatus[]> = {
  REQUESTED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canUpdateInsuranceRequestStatus(current: InsuranceRequestStatus, next: InsuranceRequestStatus) {
  return (current === "IN_PROGRESS" && next === "IN_PROGRESS") || transitions[current].includes(next);
}

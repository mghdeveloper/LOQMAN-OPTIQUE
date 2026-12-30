export const PRESCRIPTION_SOURCES = ["DOCTOR", "BRANCH_MEASUREMENT", "OLD_GLASSES"] as const;
export type PrescriptionSourceValue = (typeof PRESCRIPTION_SOURCES)[number];

export const PRESCRIPTION_SOURCE_LABELS: Record<PrescriptionSourceValue, string> = {
  DOCTOR: "Customer's doctor prescription",
  BRANCH_MEASUREMENT: "Optical branch measurement",
  OLD_GLASSES: "Measured from old glasses",
};

export function getPrescriptionSourceLabel(source: string | null | undefined): string {
  if (source === "DOCTOR" || source === "BRANCH_MEASUREMENT" || source === "OLD_GLASSES") {
    return PRESCRIPTION_SOURCE_LABELS[source];
  }
  return PRESCRIPTION_SOURCE_LABELS.DOCTOR;
}

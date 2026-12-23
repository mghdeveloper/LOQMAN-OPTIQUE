import { z } from "zod";

const storedAttachmentPattern = /^\/api\/prescription-attachments\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/i;

export function isStoredPrescriptionAttachmentUrl(value: string) {
  return storedAttachmentPattern.test(value);
}

export const prescriptionAttachmentUrlSchema = z.string().refine((value) => {
  if (value === "" || isStoredPrescriptionAttachmentUrl(value)) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}, "Use an uploaded document or a secure HTTPS URL.");

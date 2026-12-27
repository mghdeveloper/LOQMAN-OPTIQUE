import { NextResponse } from "next/server";
import { z } from "zod";
import { createCustomerPrescriptionAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";
import { prescriptionAttachmentUrlSchema } from "@/lib/prescription-attachment";

const eyeSchema = z.object({
  sph: z.string().trim().min(1).max(12),
  cyl: z.string().trim().max(12).optional(),
  axis: z.string().trim().max(8).optional(),
  add: z.string().trim().max(12).optional(),
  pd: z.string().trim().max(12).optional(),
  nearPd: z.string().trim().max(12).optional(),
  prism: z.string().trim().max(12).optional(),
  base: z.string().trim().max(24).optional(),
});

const prescriptionSchema = z.object({
  customerId: z.uuid(),
  date: z.iso.date(),
  expiresAt: z.union([z.iso.date(), z.literal("")]).optional(),
  nextExamAt: z.union([z.iso.date(), z.literal("")]).optional(),
  doctorName: z.string().trim().max(120).optional(),
  pd: z.string().trim().max(12).optional(),
  attachmentUrl: prescriptionAttachmentUrlSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
  od: eyeSchema,
  os: eyeSchema,
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["view_prescriptions", "workflow_step_intake"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("edit_customers") && !user.permissions.has("workflow_step_intake")) {
    return mobileApiError("PERMISSION_DENIED", "Your account cannot record prescriptions.", 403);
  }

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = prescriptionSchema.safeParse(body.data);
  if (!parsed.success) {
    return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the prescription details.", 400);
  }

  const result = await createCustomerPrescriptionAction({ ...parsed.data, branchId: employee.branchId });
  if ("error" in result && result.error) return mobileApiError("PRESCRIPTION_NOT_CREATED", result.error, 400);
  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}

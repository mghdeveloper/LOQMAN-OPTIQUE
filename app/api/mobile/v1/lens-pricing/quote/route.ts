import { NextResponse } from "next/server";
import { z } from "zod";
import { priceLensOrderAction } from "@/app/lens-pricing-actions";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";

const quoteSchema = z.object({
  customerId: z.uuid(),
  prescriptionId: z.uuid(),
  productId: z.uuid(),
  baseTypeCode: z.string().trim().min(1).max(60),
  materialCode: z.string().trim().max(60).optional().default(""),
  indexCode: z.string().trim().max(60).optional().default(""),
  tintCode: z.string().trim().max(60).optional().default(""),
  coatingCodes: z.array(z.string().trim().max(60)).max(20).default([]),
  customOptionCodes: z.array(z.string().trim().max(60)).max(20).default([]),
  fittingFeeCode: z.string().trim().max(60).optional().default(""),
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["create_sales", "workflow_step_intake"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("view_prescriptions")) {
    return mobileApiError("PRESCRIPTION_ACCESS_REQUIRED", "Your account cannot use a prescription for lens pricing.", 403);
  }

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = quoteSchema.safeParse(body.data);
  if (!parsed.success) {
    return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the lens quote details.", 400);
  }

  const prisma = getPrisma();
  const [customer, prescription, lensFamily] = await Promise.all([
    prisma.customer.findFirst({
      where: { id: parsed.data.customerId, organizationId: user.organizationId, status: "ACTIVE" },
      select: { id: true },
    }),
    prisma.customerPrescription.findFirst({
      where: {
        id: parsed.data.prescriptionId,
        customerId: parsed.data.customerId,
        status: "ACTIVE",
        branchId: employee.branchId,
        customer: { organizationId: user.organizationId },
      },
      select: { id: true },
    }),
    prisma.product.findFirst({
      where: {
        id: parsed.data.productId,
        organizationId: user.organizationId,
        status: "ACTIVE",
        productType: "OPHTHALMIC_LENS",
        lensSourcingType: "CUSTOM_MADE",
      },
      select: { id: true },
    }),
  ]);
  if (!customer || !prescription) return mobileApiError("PRESCRIPTION_NOT_FOUND", "Select an active prescription belonging to this customer and branch.", 404);
  if (!lensFamily) return mobileApiError("LENS_FAMILY_NOT_FOUND", "Select an active made-to-order lens family.", 404);

  const result = await priceLensOrderAction({
    prescriptionId: parsed.data.prescriptionId,
    productId: parsed.data.productId,
    baseTypeCode: parsed.data.baseTypeCode,
    materialCode: parsed.data.materialCode,
    indexCode: parsed.data.indexCode,
    tintCode: parsed.data.tintCode,
    coatingCodes: parsed.data.coatingCodes,
    customOptionCodes: parsed.data.customOptionCodes,
    fittingFeeCode: parsed.data.fittingFeeCode,
  });
  if ("error" in result && result.error) {
    return NextResponse.json({
      error: {
        code: result.missingCategory ? "LENS_PRICING_RULE_MISSING" : "LENS_QUOTE_FAILED",
        message: result.error,
        missingCategory: result.missingCategory ?? null,
        eye: result.eye ?? null,
      },
    }, { status: result.missingCategory ? 422 : 400, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { reportOpticalOrderIssueAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";
import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";

const issueSchema = z.object({
  stageId: z.union([z.uuid(), z.literal("")]).optional().default(""),
  category: z.enum(["DATA_ENTRY", "SUPPLIER_DEFECT", "MANUFACTURING_DEFECT", "CUSTOMER_INFORMATION", "PRESCRIPTION_MEASUREMENT", "TRANSPORT_DAMAGE", "PROCESS_SYSTEM", "UNKNOWN"]),
  severity: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]),
  description: z.string().trim().min(5).max(2000),
  subcategory: z.string().trim().max(100).optional(),
  rootCauseCategory: z.string().trim().max(100).optional(),
  blockScope: z.enum(["TASK", "RESOURCE", "ORDER", "QUALITY", "DELIVERY", "FINANCIAL"]).optional(),
  affectedResources: z.array(z.enum(["FRAME", "LENS", "PRESCRIPTION", "INSURANCE", "INSURANCE_DOCUMENT", "SHIPMENT", "CUSTOMER"])).max(12).optional(),
  affectedTaskCodes: z.array(z.string().trim().min(2).max(80)).max(30).optional(),
  supplierReference: z.string().trim().max(120).optional(),
  customerReference: z.string().trim().max(120).optional(),
  shipmentReference: z.string().trim().max(120).optional(),
  detectionDate: z.string().optional(),
  qualityImpact: z.string().trim().max(1000).optional(),
  financialImpact: z.string().trim().max(15).optional(),
  deliveryImpactHours: z.number().int().min(0).max(8760).nullable().optional(),
  recurrenceOfId: z.union([z.uuid(), z.literal("")]).optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_ORDER_ID", "The optical order ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = issueSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the issue details.", 400);

  const result = await reportOpticalOrderIssueAction({
    ...parsed.data,
    orderId: id,
    linkedEventId: "",
  });
  if ("error" in result && result.error) return mobileApiError("ISSUE_NOT_REPORTED", result.error, 422);
  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}

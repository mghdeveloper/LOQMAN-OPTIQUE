import { NextResponse } from "next/server";
import { z } from "zod";
import { updateOpticalOrderWorkflowStageAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";
import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";

const stageActionSchema = z.object({
  action: z.enum([
    "START", "PAUSE", "RESUME", "COMPLETE", "RECEIVE", "REJECT", "REOPEN", "ASSIGN",
    "ROUTE_TO_GROUP", "CLAIM", "SKIP", "MARK_NOT_APPLICABLE", "SET_DEADLINE",
    "OVERRIDE_DEPENDENCY", "RECORD_CONTACT_ATTEMPT",
  ]),
  notes: z.string().trim().max(1000).default(""),
  checklistResults: z.record(z.string(), z.boolean()).optional(),
  assignedEmployeeId: z.uuid().optional(),
  assignedDepartmentId: z.uuid().optional(),
  assignedRoleId: z.uuid().optional(),
  dueAt: z.union([z.iso.date(), z.literal("")]).optional(),
  handedToName: z.string().trim().max(120).optional(),
  receivedByName: z.string().trim().max(120).optional(),
  identityRef: z.string().trim().max(100).optional(),
  signatureRef: z.string().trim().max(500).optional(),
  supplierReference: z.string().trim().max(120).optional(),
  dispatchReference: z.string().trim().max(120).optional(),
  dependencyId: z.string().trim().min(1).max(80).optional(),
  communicationOutcome: z.enum(["SUCCESSFUL_CONTACT", "NO_ANSWER", "FAILED_CONTACT", "RESCHEDULED"]).optional(),
  communicationMethod: z.enum(["PHONE", "SMS", "WHATSAPP", "EMAIL", "IN_PERSON", "OTHER"]).optional(),
  messageReference: z.string().trim().max(160).optional(),
  packageCondition: z.enum(["GOOD", "PARTIAL", "DAMAGED"]).optional(),
}).strict();

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_STAGE_ID", "The workflow step ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = stageActionSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the workflow update.", 400);

  const result = await updateOpticalOrderWorkflowStageAction({ ...parsed.data, stageId: id });
  if ("error" in result && result.error) {
    const status = /permission|assigned to your employee|branch scope/i.test(result.error) ? 403
      : /concurrently|changed concurrently/i.test(result.error) ? 409
        : 422;
    return mobileApiError("WORKFLOW_ACTION_REJECTED", result.error, status);
  }

  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

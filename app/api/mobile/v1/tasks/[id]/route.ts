import { NextResponse } from "next/server";
import { z } from "zod";
import { approveOpticalTaskAction, completeOpticalTaskAction } from "@/app/optical-sales-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";
import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";

const taskActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("COMPLETE"),
    notes: z.string().trim().min(5).max(2000),
    evidenceDocumentId: z.uuid().optional(),
    result: z.enum(["PASS", "FAIL"]).optional(),
  }).strict(),
  z.object({
    action: z.literal("APPROVE"),
    note: z.string().trim().min(5).max(1000),
    customerApprovalReference: z.string().trim().max(160).optional(),
  }).strict(),
]);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return mobileApiError("INVALID_TASK_ID", "The operational task ID is invalid.", 400);
  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = taskActionSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the task update.", 400);

  if (parsed.data.action === "APPROVE") {
    const permissionError = mobilePermissionError(user, ["manage_optical_workflow", "manage_accounting"]);
    if (permissionError) return permissionError;
  } else {
    const permissionError = mobilePermissionError(user, ["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
    if (permissionError) return permissionError;
  }

  const result = parsed.data.action === "APPROVE"
    ? await approveOpticalTaskAction(id, parsed.data.note, parsed.data.customerApprovalReference)
    : await completeOpticalTaskAction({
        taskId: id,
        notes: parsed.data.notes,
        evidenceDocumentId: parsed.data.evidenceDocumentId,
        result: parsed.data.result,
      });

  if ("error" in result && result.error) {
    const status = /permission|assigned employee|branch scope/i.test(result.error) ? 403
      : /concurrently|changed concurrently/i.test(result.error) ? 409
        : 422;
    return mobileApiError("TASK_ACTION_REJECTED", result.error, status);
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

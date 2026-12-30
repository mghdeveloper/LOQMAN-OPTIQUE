import assert from "node:assert/strict";
import test from "node:test";
import { translateMessage } from "../components/language-provider";

const workspaceMessages = [
  "On this page of your authorized work queue",
  "Recommended next action",
  "Recommended because this task is overdue.",
  "Recommended because this order has a customer delivery commitment.",
  "Recommended because this task is ready and you are authorized to act.",
  "Work on",
  "Continue",
  "Completed today",
];

const dashboardMessages = [
  "Open optical tasks",
  "Running lab timers",
  "Unresolved optical issues",
  "Overdue workflow stages",
  "Unassigned workflow stages",
  "Dashboard figures use authorized PostgreSQL records and convert sales using their recorded exchange rates. Sales totals include tax; net revenue excludes tax and reflects recorded returns. Posted-ledger result includes posted income and expense accounts only; it is not a verified net-profit or full accounting-reconciliation figure.",
];

const navigationAndStageMessages = [
  "Optical Care",
  "Management & Finance",
  "General Guide",
  "Form, photos & warranty",
  "Frame sourcing",
  "Delivery to main branch",
  "Main branch reception",
  "Send lens specs to coordinator",
  "Order lenses from supplier",
  "Verify arrived lenses",
  "Lab queue, cutting & fitting",
  "Final assembly, cleaning & case",
  "Final quality inspection",
  "Return delivery to branch",
  "Branch arrival confirmation",
  "Insurance documentation",
  "Customer handover & payment",
  "Deliveries",
  "Main reception",
  "Supplier lenses",
  "Lab queue",
  "Assembly & QC",
];

const auditEventMessages = [
  "Auth Login",
  "Optical Issue Reported",
  "Optical Workflow Claim",
  "Optical Workflow Complete",
  "Optical Workflow Document Uploaded",
  "Optical Order Created",
  "Optical Order Insurance Tax Recorded",
  "Sale Payment Recorded",
  "Prescription Created",
  "Optical Order Issue",
  "Optical Order Workflow Stage",
  "Optical Order",
  "Finance Entry",
  "Sale Payment",
  "Customer Prescription",
  "Search action, actor, record or branch",
  "No additional details.",
];

test("workspace labels and dynamic recommendation messages are translated in French and Arabic", () => {
  for (const locale of ["fr", "ar"] as const) {
    for (const message of workspaceMessages) {
      assert.notEqual(translateMessage(locale, message), message, `${locale} is missing: ${message}`);
    }
  }
});

test("dashboard labels and explanatory text are translated in French and Arabic", () => {
  for (const locale of ["fr", "ar"] as const) {
    for (const message of dashboardMessages) {
      assert.notEqual(translateMessage(locale, message), message, `${locale} is missing: ${message}`);
    }
  }
});

test("navigation groups, workflow queues, and stage names are translated in French and Arabic", () => {
  for (const locale of ["fr", "ar"] as const) {
    for (const message of navigationAndStageMessages) {
      assert.notEqual(translateMessage(locale, message), message, `${locale} is missing: ${message}`);
    }
  }
});

test("audit activity names, record types, and details labels are translated", () => {
  for (const locale of ["fr", "ar"] as const) {
    for (const message of auditEventMessages) {
      assert.notEqual(translateMessage(locale, message), message, `${locale} is missing: ${message}`);
    }
  }
});

test("backend response messages shown in the workspace use the selected locale", () => {
  assert.equal(
    translateMessage("ar", "An action is already being processed. Please wait."),
    "يوجد إجراء قيد المعالجة. يرجى الانتظار.",
  );
  assert.equal(
    translateMessage("fr", "Authentication required."),
    "Authentification requise.",
  );
  assert.equal(
    translateMessage("ar", "Add on-demand lens"),
    "إضافة عدسة حسب الطلب",
  );
  assert.equal(
    translateMessage("fr", "External company insurance paperwork"),
    "Dossier d'assurance / mutuelle externe",
  );
  assert.equal(
    translateMessage("ar", "Laboratory start verified. 15-minute countdown is running."),
    "تم تأكيد بدء المختبر. العد التنازلي لمدة 15 دقيقة يعمل الآن.",
  );
});

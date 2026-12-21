import { FinanceEntryStatus, FinanceEntryType, Prisma } from "@prisma/client";
import { getFinanceApprovalDecision } from "@/lib/finance-approval";
import { getNextRecurringDate } from "@/lib/finance-recurring";
import { getPrisma } from "@/lib/prisma";

export async function generateDueRecurringExpenseDrafts(input: {
  organizationId: string;
  actorId?: string;
  branchIds?: string[];
}) {
  const prisma = getPrisma();
  const today = new Date();
  const dueSchedules = await prisma.recurringExpense.findMany({
    where: {
      organizationId: input.organizationId,
      isActive: true,
      nextDueAt: { lte: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) },
      ...(input.branchIds ? { branchId: { in: input.branchIds } } : {}),
    },
    orderBy: [{ nextDueAt: "asc" }, { createdAt: "asc" }],
    take: 100,
  });
  let generated = 0;
  let skippedConcurrent = 0;
  for (const schedule of dueSchedules) {
    const actorId = input.actorId ?? schedule.createdById;
    try {
      const created = await prisma.$transaction(async (tx) => {
        const current = await tx.recurringExpense.findFirst({
          where: {
            id: schedule.id,
            organizationId: input.organizationId,
            isActive: true,
            nextDueAt: schedule.nextDueAt,
            ...(input.branchIds ? { branchId: { in: input.branchIds } } : {}),
          },
        });
        if (!current) return false;
        const rules = await tx.workflowRule.findMany({
          where: {
            organizationId: input.organizationId,
            entityType: "FINANCE_ENTRY",
            isActive: true,
            OR: [{ branchId: current.branchId }, { branchId: null }],
          },
          orderBy: { thresholdAmount: "desc" },
        });
        const decision = getFinanceApprovalDecision(rules, current.branchId, current.amount);
        const entry = await tx.financeEntry.create({
          data: {
            organizationId: input.organizationId,
            branchId: current.branchId,
            recordedById: actorId,
            type: FinanceEntryType.EXPENSE,
            category: current.category,
            description: `${current.title} · ${current.description}`,
            amount: current.amount,
            method: current.method,
            reference: `Recurring expense · ${current.title}`,
            sourceType: "RECURRING_EXPENSE",
            sourceId: `${current.id}:${current.nextDueAt.toISOString().slice(0, 10)}`,
            status: decision.requiresApproval ? FinanceEntryStatus.PENDING_APPROVAL : FinanceEntryStatus.APPROVED,
            ...(!decision.requiresApproval ? { approvedById: actorId, approvedAt: new Date() } : {}),
            incurredAt: current.nextDueAt,
          },
        });
        const occurrence = await tx.recurringExpenseOccurrence.create({
          data: { scheduleId: current.id, financeEntryId: entry.id, occurrenceDate: current.nextDueAt },
        });
        await tx.userNotification.upsert({
          where: {
            userId_type_sourceId: {
              userId: current.createdById,
              type: "RECURRING_EXPENSE_DRAFT",
              sourceId: `${current.id}:${current.nextDueAt.toISOString().slice(0, 10)}`,
            },
          },
          create: {
            organizationId: input.organizationId,
            userId: current.createdById,
            branchId: current.branchId,
            type: "RECURRING_EXPENSE_DRAFT",
            title: `Recurring expense draft created: ${current.title}`,
            message: "A draft finance entry was generated automatically. Review it in Finance; it has not been marked paid.",
            href: "/finance",
            sourceId: `${current.id}:${current.nextDueAt.toISOString().slice(0, 10)}`,
          },
          update: {},
        });
        if (decision.requiresApproval) {
          await tx.workflowRequest.create({
            data: {
              organizationId: input.organizationId,
              branchId: current.branchId,
              ruleId: decision.rule?.id ?? null,
              entityType: "FINANCE_ENTRY",
              entityId: entry.id,
              title: `Recurring expense: ${current.title}`,
              amount: current.amount,
              approverPermission: decision.rule?.approverPermission ?? "approve_finance_entries",
              requestedById: actorId,
            },
          });
        }
        const changed = await tx.recurringExpense.updateMany({
          where: {
            id: current.id,
            organizationId: input.organizationId,
            isActive: true,
            nextDueAt: current.nextDueAt,
            ...(input.branchIds ? { branchId: { in: input.branchIds } } : {}),
          },
          data: { nextDueAt: getNextRecurringDate(current.nextDueAt, current.interval) },
        });
        if (changed.count !== 1) throw new Error("Recurring expense schedule changed while generating its draft.");
        await tx.auditLog.create({
          data: {
            organizationId: input.organizationId,
            actorId,
            action: "finance.recurring_expense_draft_generated",
            entity: "RecurringExpense",
            entityId: current.id,
            branchId: current.branchId,
            metadata: {
              occurrenceId: occurrence.id,
              financeEntryId: entry.id,
              dueAt: current.nextDueAt.toISOString(),
              status: entry.status,
              automated: !input.actorId,
            },
          },
        });
        return true;
      }, { isolationLevel: "Serializable" });
      if (created) generated += 1;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const target = error.meta?.target;
        if ((Array.isArray(target) && target.includes("scheduleId") && target.includes("occurrenceDate"))
          || (typeof target === "string" && target.includes("RecurringExpenseOccurrence_scheduleId_occurrenceDate"))) {
          continue;
        }
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        skippedConcurrent += 1;
        continue;
      }
      throw error;
    }
  }
  return { generated, skippedConcurrent };
}

import { JournalEntryStatus, Prisma } from "@prisma/client";

type DraftLine = {
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  description: string;
};

export async function createAccountingDraft(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    branchId: string | null;
    periodId: string;
    createdById: string;
    number: string;
    entryDate: Date;
    description: string;
    sourceType: string;
    sourceId: string;
    lines: DraftLine[];
  },
) {
  const totalDebits = input.lines.reduce((total, line) => total.plus(line.debit), new Prisma.Decimal(0));
  const totalCredits = input.lines.reduce((total, line) => total.plus(line.credit), new Prisma.Decimal(0));
  if (!totalDebits.greaterThan(0) || !totalDebits.equals(totalCredits)) {
    throw new Error("Accounting draft lines must balance.");
  }
  const journal = await tx.journalEntry.create({
    data: {
      organizationId: input.organizationId,
      branchId: input.branchId,
      periodId: input.periodId,
      createdById: input.createdById,
      number: input.number,
      entryDate: input.entryDate,
      description: input.description,
      status: JournalEntryStatus.DRAFT,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      lines: { create: input.lines },
    },
    select: { id: true },
  });
  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.createdById,
      action: "accounting.source_journal_draft_created",
      entity: "JournalEntry",
      entityId: journal.id,
      branchId: input.branchId,
      metadata: { sourceType: input.sourceType, sourceId: input.sourceId, status: JournalEntryStatus.DRAFT },
    },
  });
  return journal;
}

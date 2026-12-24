import { FinanceEntryStatus, FinanceEntryType, Prisma } from "@prisma/client";

export const INSURANCE_TAX_SOURCE_TYPE = "OPTICAL_ORDER_INSURANCE_TAX";
export const INSURANCE_TAX_FINANCE_CATEGORY = "INSURANCE_TAX";

/**
 * Computes the automatic state insurance tax obligation for an order based on
 * the organization's configured policy.
 */
export function resolveInsuranceTaxAmount(input: {
  enabled: boolean;
  configuredAmount: Prisma.Decimal | number | string;
}): Prisma.Decimal {
  if (!input.enabled) return new Prisma.Decimal(0);
  const amount = new Prisma.Decimal(input.configuredAmount);
  if (amount.lessThanOrEqualTo(0)) return new Prisma.Decimal(0);
  return amount.toDecimalPlaces(2);
}

/**
 * Idempotently posts the store's mandatory state insurance tax obligation into
 * FinanceEntry (as an APPROVED EXPENSE) and stamps the OpticalOrder so admins,
 * accountants, and reports immediately reflect the real net profit and tax owed.
 */
export async function recordAutomaticInsuranceTax(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    branchId: string;
    orderId: string;
    orderNumber: string;
    customerName: string;
    actorId: string;
  },
): Promise<{ recorded: boolean; amount: Prisma.Decimal }> {
  const [organization, order, existingEntry] = await Promise.all([
    tx.organization.findUnique({
      where: { id: input.organizationId },
      select: {
        baseCurrencyCode: true,
        insuranceTaxEnabled: true,
        insuranceTaxAmount: true,
        insuranceTaxLabel: true,
      },
    }),
    tx.opticalOrder.findUnique({
      where: { id: input.orderId },
      select: { id: true, insuranceTaxRecordedAt: true, insuranceTaxAmount: true },
    }),
    tx.financeEntry.findFirst({
      where: {
        organizationId: input.organizationId,
        sourceType: INSURANCE_TAX_SOURCE_TYPE,
        sourceId: input.orderId,
        status: { not: FinanceEntryStatus.CANCELLED },
      },
      select: { id: true, amount: true },
    }),
  ]);

  if (!organization || !order) return { recorded: false, amount: new Prisma.Decimal(0) };
  if (order.insuranceTaxRecordedAt || existingEntry) {
    return {
      recorded: false,
      amount: existingEntry?.amount ?? order.insuranceTaxAmount,
    };
  }

  const taxAmount = resolveInsuranceTaxAmount({
    enabled: organization.insuranceTaxEnabled,
    configuredAmount: organization.insuranceTaxAmount,
  });
  if (taxAmount.isZero()) return { recorded: false, amount: taxAmount };

  const now = new Date();
  const label = organization.insuranceTaxLabel.trim() || "Insurance state tax";
  const financeEntry = await tx.financeEntry.create({
    data: {
      organizationId: input.organizationId,
      branchId: input.branchId,
      recordedById: input.actorId,
      approvedById: input.actorId,
      approvedAt: now,
      type: FinanceEntryType.EXPENSE,
      category: INSURANCE_TAX_FINANCE_CATEGORY,
      description: `${label} · ${input.orderNumber} (${input.customerName})`,
      amount: taxAmount,
      method: "BANK_TRANSFER",
      reference: `INSTAX-${input.orderNumber}`,
      sourceType: INSURANCE_TAX_SOURCE_TYPE,
      sourceId: input.orderId,
      status: FinanceEntryStatus.APPROVED,
      incurredAt: now,
    },
    select: { id: true },
  });

  await tx.opticalOrder.update({
    where: { id: input.orderId },
    data: {
      insuranceTaxAmount: taxAmount,
      insuranceTaxRecordedAt: now,
    },
  });

  await tx.opticalOrderEvent.create({
    data: {
      orderId: input.orderId,
      actorId: input.actorId,
      status: "NEW",
      description: `${label} recorded: ${taxAmount.toFixed(2)} ${organization.baseCurrencyCode} (Finance entry ${financeEntry.id.slice(0, 8)}).`,
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: "optical_order.insurance_tax_recorded",
      entity: "FinanceEntry",
      entityId: financeEntry.id,
      branchId: input.branchId,
      metadata: {
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        amount: taxAmount.toFixed(2),
        currency: organization.baseCurrencyCode,
        label,
      },
    },
  });

  return { recorded: true, amount: taxAmount };
}

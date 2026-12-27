import { Prisma, PrismaClient } from "@prisma/client";
import type { LensPricingRuleInput } from "@/lib/lens-pricing";

type LensPricingDatabase = PrismaClient | Prisma.TransactionClient;

export type LoadedLensPricingRule = LensPricingRuleInput & {
  supplierName: string | null;
  productLabel: string | null;
};

export async function loadActiveLensPricingRules(
  db: LensPricingDatabase,
  organizationId: string,
  at = new Date(),
  includeInactive = false,
): Promise<LoadedLensPricingRule[]> {
  const versions = await db.lensPricingMatrixVersion.findMany({
    where: {
      matrix: { organizationId, isActive: true },
      status: "PUBLISHED",
      effectiveFrom: { lte: at },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
    },
    include: {
      matrix: {
        include: {
          product: { select: { sku: true, name: true } },
          supplier: { select: { name: true } },
        },
      },
      rules: {
        where: includeInactive ? undefined : { isActive: true },
        orderBy: [{ category: "asc" }, { priority: "desc" }, { minValue: "asc" }, { label: "asc" }],
        include: {
          product: { select: { sku: true, name: true } },
          supplier: { select: { name: true } },
        },
      },
    },
  });

  const versionsPerMatrix = new Map<string, number>();
  for (const version of versions) {
    const count = (versionsPerMatrix.get(version.matrixId) ?? 0) + 1;
    versionsPerMatrix.set(version.matrixId, count);
    if (count > 1) {
      throw new Error(`Pricing matrix "${version.matrix.name}" has multiple published versions effective at the same time.`);
    }
  }

  return versions.flatMap((version) => version.rules.map((rule) => ({
    ...rule,
    productId: rule.productId,
    supplierId: rule.supplierId,
    matrixId: version.matrix.id,
    matrixName: version.matrix.name,
    matrixPriority: version.matrix.priority,
    matrixIsDefault: version.matrix.isDefault,
    versionId: version.id,
    versionNumber: version.version,
    currencyCode: version.currencyCode,
    supplierName: rule.supplier?.name ?? null,
    productLabel: rule.product ? `${rule.product.sku} · ${rule.product.name}` : null,
  })));
}

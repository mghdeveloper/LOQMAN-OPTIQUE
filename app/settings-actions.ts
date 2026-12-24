"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

const insuranceTaxSettingsSchema = z.object({
  insuranceTaxEnabled: z.boolean(),
  insuranceTaxAmount: z.string().regex(/^\d+(?:\.\d{1,2})?$/, "Enter a valid non-negative tax amount (up to 2 decimals)."),
  insuranceTaxLabel: z.string().trim().min(2, "Enter a label for the insurance tax.").max(120),
});

export async function updateInsuranceTaxSettingsAction(input: {
  insuranceTaxEnabled: boolean;
  insuranceTaxAmount: string;
  insuranceTaxLabel: string;
}) {
  const user = await requirePermission("manage_company_settings");
  const parsed = insuranceTaxSettingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the insurance tax settings." };
  const amount = new Prisma.Decimal(parsed.data.insuranceTaxAmount).toDecimalPlaces(2);
  if (amount.greaterThan(100000)) return { error: "Insurance tax amount seems unexpectedly large." };

  const prisma = getPrisma();
  await prisma.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: user.organizationId },
      data: {
        insuranceTaxEnabled: parsed.data.insuranceTaxEnabled,
        insuranceTaxAmount: amount,
        insuranceTaxLabel: parsed.data.insuranceTaxLabel,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "settings.insurance_tax_updated",
        entity: "Organization",
        entityId: user.organizationId,
        metadata: {
          insuranceTaxEnabled: parsed.data.insuranceTaxEnabled,
          insuranceTaxAmount: amount.toFixed(2),
          insuranceTaxLabel: parsed.data.insuranceTaxLabel,
        },
      },
    });
  });

  revalidatePath("/settings");
  revalidatePath("/insurance");
  revalidatePath("/finance");
  revalidatePath("/accounting");
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return { success: "Insurance tax settings saved. New insured orders will automatically post this tax obligation to Finance." };
}

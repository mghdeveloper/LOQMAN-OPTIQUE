import { NextResponse } from "next/server";
import { LensPricingCategory } from "@prisma/client";
import { z } from "zod";
import { saveLensPricingRuleAction } from "@/app/lens-pricing-actions";
import { getCurrentUser } from "@/lib/auth";
import { mobileApiError, mobilePermissionError, readMobileJson } from "@/lib/mobile-api";

const ruleSchema = z.object({
  supplierId: z.union([z.uuid(), z.literal("")]).optional(),
  productId: z.union([z.uuid(), z.literal("")]).optional(),
  category: z.nativeEnum(LensPricingCategory),
  code: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(120),
  minValue: z.union([z.literal(""), z.number().finite().min(-30).max(30)]).optional(),
  maxValue: z.union([z.literal(""), z.number().finite().min(-30).max(30)]).optional(),
  costAmount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  sellingAmount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  perEye: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
  priority: z.number().int().min(0).max(1000).optional().default(0),
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["manage_prices"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = ruleSchema.safeParse(body.data);
  if (!parsed.success) {
    return mobileApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Review the lens pricing rule.", 400);
  }

  const result = await saveLensPricingRuleAction(parsed.data);
  if ("error" in result && result.error) return mobileApiError("LENS_PRICING_RULE_NOT_SAVED", result.error, 400);
  return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
}

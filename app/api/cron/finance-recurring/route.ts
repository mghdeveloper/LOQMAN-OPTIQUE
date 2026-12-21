import { timingSafeEqual } from "node:crypto";
import { getPrisma } from "@/lib/prisma";
import { generateDueRecurringExpenseDrafts } from "@/lib/recurring-expense-service";

function hasValidCronAuthorization(request: Request, secret: string) {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedBytes = Buffer.from(secret);
  const providedBytes = Buffer.from(provided);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) {
    return Response.json({ error: "Recurring expense scheduler is not configured." }, { status: 503 });
  }
  if (!hasValidCronAuthorization(request, secret)) {
    return Response.json({ error: "Unauthorized scheduler request." }, { status: 401 });
  }

  const now = new Date();
  const dueThrough = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const organizations = await getPrisma().recurringExpense.groupBy({
    by: ["organizationId"],
    where: { isActive: true, nextDueAt: { lte: dueThrough } },
    orderBy: { organizationId: "asc" },
  });
  let generated = 0;
  let skippedConcurrent = 0;
  for (const { organizationId } of organizations) {
    const result = await generateDueRecurringExpenseDrafts({ organizationId });
    generated += result.generated;
    skippedConcurrent += result.skippedConcurrent;
  }
  return Response.json({ generated, skippedConcurrent, organizationsProcessed: organizations.length });
}

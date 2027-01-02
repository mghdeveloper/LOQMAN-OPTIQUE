import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { mobileApiError, readMobileJson } from "@/lib/mobile-api";
import { datasetJson } from "@/lib/dataset-api";

const tokenSchema = z.object({
  token: z.string().trim().min(1).max(4096),
  previousToken: z.string().trim().max(4096).nullable().optional(),
  language: z.enum(["en", "fr", "ar"]),
}).strict();

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("dataset_view")) {
    return mobileApiError("PERMISSION_DENIED", "Owner access is required to register push notifications.", 403);
  }

  const body = await readMobileJson(request);
  if ("response" in body) return body.response;
  const parsed = tokenSchema.safeParse(body.data);
  if (!parsed.success) return mobileApiError("VALIDATION_ERROR", "Review the notification registration data.", 400);

  const prisma = getPrisma();
  const { token, previousToken, language } = parsed.data;
  if (previousToken && previousToken !== token) {
    await prisma.ownerPushDevice.deleteMany({
      where: { token: previousToken, userId: user.id, organizationId: user.organizationId },
    });
  }
  await prisma.ownerPushDevice.upsert({
    where: { token },
    create: { token, language, userId: user.id, organizationId: user.organizationId },
    update: { language, userId: user.id, organizationId: user.organizationId },
  });
  return datasetJson({ success: true });
}

export async function DELETE(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const token = new URL(request.url).searchParams.get("token");
  if (!token) return mobileApiError("VALIDATION_ERROR", "A notification token is required.", 400);

  await getPrisma().ownerPushDevice.deleteMany({
    where: { token, userId: user.id, organizationId: user.organizationId },
  });
  return datasetJson({ success: true });
}

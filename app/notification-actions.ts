"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export async function markNotificationReadAction(input: { notificationId: string }) {
  const user = await requireAnyPermission(["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"]);
  const parsed = z.object({ notificationId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid notification." };
  const changed = await getPrisma().userNotification.updateMany({
    where: {
      id: parsed.data.notificationId,
      organizationId: user.organizationId,
      userId: user.id,
      ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }),
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  if (changed.count !== 1) return { error: "Notification was not found or was already read." };
  revalidatePath("/notifications");
  return { success: "Notification marked as read." };
}

export async function markAllNotificationsReadAction() {
  const user = await requireAnyPermission(["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"]);
  const changed = await getPrisma().userNotification.updateMany({
    where: {
      organizationId: user.organizationId,
      userId: user.id,
      ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }),
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  revalidatePath("/notifications");
  return { success: `${changed.count} notification${changed.count === 1 ? "" : "s"} marked as read.` };
}

export async function dismissNotificationAction(input: { notificationId: string }) {
  const user = await requireAnyPermission(["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"]);
  const parsed = z.object({ notificationId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid notification." };
  const removed = await getPrisma().userNotification.updateMany({
    where: {
      id: parsed.data.notificationId,
      organizationId: user.organizationId,
      userId: user.id,
      ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }),
    },
    data: { dismissedAt: new Date() },
  });
  if (removed.count !== 1) return { error: "Notification was not found or was already dismissed." };
  revalidatePath("/notifications");
  return { success: "Notification dismissed from your inbox." };
}

export async function setNotificationPreferenceAction(input: { eventType: string; enabled: boolean; channel?: "IN_APP" | "BROWSER" }) {
  const user = await requireAnyPermission(["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"]);
  const parsed = z.object({ eventType: z.string().trim().min(1).max(100), enabled: z.boolean(), channel: z.enum(["IN_APP", "BROWSER"]).optional().default("IN_APP") }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid notification event." };
  await getPrisma().notificationPreference.upsert({
    where: { userId_eventType_channel: { userId: user.id, eventType: parsed.data.eventType, channel: parsed.data.channel } },
    create: { organizationId: user.organizationId, userId: user.id, eventType: parsed.data.eventType, channel: parsed.data.channel, enabled: parsed.data.enabled },
    update: { enabled: parsed.data.enabled },
  });
  revalidatePath("/notifications");
  return { success: parsed.data.enabled ? "Notification preference enabled." : "Notification preference disabled." };
}

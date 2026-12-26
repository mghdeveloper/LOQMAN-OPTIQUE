import { Prisma } from "@prisma/client";

type PreferenceReader = Pick<Prisma.TransactionClient, "notificationPreference">;
type NotificationWriter = Pick<Prisma.TransactionClient, "notificationPreference" | "userNotification">;

export async function createPreferredInAppNotifications(reader: NotificationWriter, input: {
  organizationId: string;
  branchId?: string | null;
  type: string;
  title: string;
  message: string;
  href: string;
  sourceId: string;
  userIds: string[];
}) {
  const recipients = await applyInAppNotificationPreferences(reader, input.organizationId, input.type, input.userIds);
  if (!recipients.length) return 0;
  const result = await reader.userNotification.createMany({
    data: recipients.map((userId) => ({ organizationId: input.organizationId, branchId: input.branchId, userId, type: input.type, title: input.title, message: input.message, href: input.href, sourceId: input.sourceId })),
    skipDuplicates: true,
  });
  return result.count;
}

export function filterDisabledNotificationRecipients(recipientIds: string[], disabledIds: string[]) {
  const disabled = new Set(disabledIds);
  return [...new Set(recipientIds)].filter((id) => !disabled.has(id));
}

export async function applyInAppNotificationPreferences(reader: PreferenceReader, organizationId: string, eventType: string, recipientIds: string[]) {
  const uniqueRecipients = [...new Set(recipientIds)];
  if (!uniqueRecipients.length) return [];
  const disabled = await reader.notificationPreference.findMany({
    where: { organizationId, eventType, channel: "IN_APP", enabled: false, userId: { in: uniqueRecipients } },
    select: { userId: true },
  });
  return filterDisabledNotificationRecipients(uniqueRecipients, disabled.map(({ userId }) => userId));
}

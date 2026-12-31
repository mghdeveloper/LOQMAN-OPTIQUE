import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

function canViewNotifications(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return user.roles.includes("Super Administrator") ||
    ["view_notifications", "view_finances", "manage_payments", "view_optical_workflow", "manage_optical_workflow", "dataset_view"]
      .some((permission) => user.permissions.has(permission));
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!canViewNotifications(user)) return Response.json({ error: "You do not have permission to view notifications." }, { status: 403 });

  const where = {
    organizationId: user.organizationId,
    userId: user.id,
    readAt: null,
    dismissedAt: null,
    ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }),
  };
  const [unreadCount, latest, browserPreference] = await Promise.all([
    getPrisma().userNotification.count({ where }),
    getPrisma().userNotification.findFirst({
      where,
      select: { id: true, title: true, message: true, href: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    getPrisma().notificationPreference.findUnique({ where: { userId_eventType_channel: { userId: user.id, eventType: "*", channel: "BROWSER" } }, select: { enabled: true } }),
  ]);
  return Response.json({
    unreadCount,
    browserNotificationsEnabled: browserPreference?.enabled ?? false,
    latest: latest ? { ...latest, createdAt: latest.createdAt.toISOString() } : null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

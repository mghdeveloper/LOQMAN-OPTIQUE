import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPrisma } from "@/lib/prisma";
import { resolveEffectivePermissions } from "@/lib/permission-overrides";
import { ALL_WORKFLOW_PERMISSIONS } from "@/lib/optical-workflow-permissions";

export const SESSION_COOKIE = "loqman_session";
const SESSION_DURATION_MS = 12 * 60 * 60 * 1000;

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string) {
  const prisma = getPrisma();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  const userAgent = (await headers()).get("user-agent")?.slice(0, 500) ?? null;

  await prisma.session.create({
    data: { userId, tokenHash: hashToken(token), userAgent, expiresAt },
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function getCurrentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await getPrisma().session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: {
        include: {
          roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
          branches: { select: { branchId: true } },
          permissionOverrides: { include: { permission: { select: { code: true } } } },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date() || session.user.status !== "ACTIVE") {
    if (session && !session.revokedAt) {
      await getPrisma().session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    }
    return null;
  }

  const permissions = resolveEffectivePermissions(
    session.user.roles.flatMap((userRole) =>
      userRole.role.permissions.map((rolePermission) => rolePermission.permission.code),
    ),
    session.user.permissionOverrides.map(({ granted, permission }) => ({ granted, code: permission.code })),
  );
  const roles = session.user.roles.map(({ role }) => role.name);
  const workspaceOnlyPermissions = new Set([
    "create_sales", "view_sales", "collect_invoice_payments", "view_orders", "view_lab_jobs",
    "view_optical_workflow", "manage_optical_workflow", "view_prescriptions", "view_customers",
    "create_customers", "edit_customers", "view_products", "view_insurance_requests",
    "create_insurance_requests", "manage_insurance_requests", "view_purchasing",
    "create_purchase_orders", "approve_purchase_orders", "receive_goods",
    ...ALL_WORKFLOW_PERMISSIONS,
  ]);
  const effectivePermissions = session.user.workspaceOnly
    ? new Set([...permissions].filter((permission) => workspaceOnlyPermissions.has(permission)))
    : permissions;

  return {
    id: session.user.id,
    organizationId: session.user.organizationId,
    email: session.user.email,
    fullName: session.user.fullName,
    workspaceOnly: session.user.workspaceOnly,
    roles,
    branchIds: session.user.branches.map(({ branchId }) => branchId),
    scopeAllBranches: roles.includes("Super Administrator") || effectivePermissions.has("view_all_branches"),
    permissions: effectivePermissions,
  };
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requirePermission(permission: string) {
  const user = await requireUser();
  if (!user.roles.includes("Super Administrator") && !user.permissions.has(permission)) {
    redirect("/unauthorized");
  }
  return user;
}

export async function requireAnyPermission(permissions: string[]) {
  const user = await requireUser();
  if (!user.roles.includes("Super Administrator") && !permissions.some((permission) => user.permissions.has(permission))) {
    redirect("/unauthorized");
  }
  return user;
}

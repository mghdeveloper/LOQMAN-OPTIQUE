"use server";

import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hashToken, requirePermission } from "@/lib/auth";
import { resolveEffectivePermissions } from "@/lib/permission-overrides";
import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";
import { getPrisma } from "@/lib/prisma";

const uuid = z.uuid();

export async function createRoleAction(input: { name: string; description: string }) {
  const actor = await requirePermission("manage_roles");
  if (!actor.scopeAllBranches) return { error: "Only an organization-wide administrator can create or change organization roles." };
  const parsed = z.object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter a role name and a description under 300 characters." };
  if (parsed.data.name.toLocaleLowerCase() === "super administrator") return { error: "The Super Administrator role is reserved." };
  try {
    await getPrisma().$transaction(async (tx) => {
      const role = await tx.role.create({
        data: { organizationId: actor.organizationId, name: parsed.data.name, description: parsed.data.description || null },
      });
      await tx.auditLog.create({
        data: { organizationId: actor.organizationId, actorId: actor.id, action: "role.created", entity: "Role", entityId: role.id, metadata: { name: role.name } },
      });
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { error: "A role with that name already exists." };
    throw error;
  }
  revalidatePath("/users");
  return { success: "Role created. It has no permissions until you configure the matrix." };
}

export async function saveRolePermissionsAction(input: { roleId: string; permissionIds: string[] }) {
  const actor = await requirePermission("manage_roles");
  if (!actor.scopeAllBranches) return { error: "Only an organization-wide administrator can change organization roles." };
  const parsed = z.object({ roleId: uuid, permissionIds: z.array(uuid).max(200) }).safeParse(input);
  if (!parsed.success || new Set(parsed.data?.permissionIds ?? []).size !== parsed.data?.permissionIds.length) {
    return { error: "Choose a valid role and a unique set of permissions." };
  }
  const prisma = getPrisma();
  const role = await prisma.role.findFirst({
    where: { id: parsed.data.roleId, organizationId: actor.organizationId },
    include: { permissions: { include: { permission: { select: { code: true } } } } },
  });
  if (!role) return { error: "Role not found in your organization." };
  if (role.name === "Super Administrator") return { error: "The Super Administrator role is protected from permission-matrix edits." };
  const permissions = await prisma.permission.findMany({
    where: { id: { in: parsed.data.permissionIds } },
    select: { id: true, code: true },
  });
  if (permissions.length !== parsed.data.permissionIds.length) return { error: "One or more selected permissions are unavailable." };
  if (!actor.roles.includes("Super Administrator") && permissions.some(({ code }) => !actor.permissions.has(code))) {
    return { error: "You cannot grant a permission that you do not have yourself." };
  }
  const removesRoleAdministration = role.permissions.some(({ permission }) => permission.code === "manage_roles") &&
    !permissions.some(({ code }) => code === "manage_roles");
  if (removesRoleAdministration) {
    const activeUsers = await prisma.user.findMany({
      where: { organizationId: actor.organizationId, status: "ACTIVE" },
      include: {
        roles: { include: { role: { include: { permissions: { include: { permission: { select: { code: true } } } } } } } },
        permissionOverrides: { include: { permission: { select: { code: true } } } },
      },
    });
    const remainingAdmins = activeUsers.filter((activeUser) => resolveEffectivePermissions(
      activeUser.roles.flatMap(({ role: assignedRole }) => assignedRole.id === role.id
        ? permissions.map(({ code }) => code)
        : assignedRole.permissions.map(({ permission }) => permission.code)),
      activeUser.permissionOverrides.map(({ granted, permission }) => ({ granted, code: permission.code })),
    ).has("manage_roles"));
    if (!remainingAdmins.length) return { error: "Keep at least one active role administrator for this organization." };
  }
  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
    if (permissions.length) {
      await tx.rolePermission.createMany({
        data: permissions.map(({ id }) => ({ roleId: role.id, permissionId: id })),
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorId: actor.id,
        action: "role.permissions_updated",
        entity: "Role",
        entityId: role.id,
        metadata: { permissionCodes: permissions.map(({ code }) => code) },
      },
    });
  });
  revalidatePath("/users");
  revalidatePath("/dashboard");
  return { success: `Permissions saved for ${role.name}.` };
}

export async function saveUserAccessPolicyAction(input: {
  userId: string;
  fullName: string;
  phone: string;
  position: string;
  workspaceOnly: boolean;
  roleIds: string[];
  branchIds: string[];
  overrides: { permissionId: string; granted: boolean | null }[];
}) {
  const actor = await requirePermission("manage_roles");
  const parsed = z.object({
    userId: uuid,
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(32),
    position: z.string().trim().min(2).max(100),
    workspaceOnly: z.boolean(),
    roleIds: z.array(uuid).max(50),
    branchIds: z.array(uuid).min(1).max(200),
    overrides: z.array(z.object({ permissionId: uuid, granted: z.boolean().nullable() })).max(200),
  }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid user, at least one branch, roles, and permission overrides." };
  const { userId, fullName, phone, position, workspaceOnly, roleIds, branchIds, overrides } = parsed.data;
  if (new Set(roleIds).size !== roleIds.length || new Set(branchIds).size !== branchIds.length ||
      new Set(overrides.map(({ permissionId }) => permissionId)).size !== overrides.length) {
    return { error: "Duplicate role, branch, or permission selections are not allowed." };
  }
  const isOwnSuperAdmin = userId === actor.id && actor.roles.includes("Super Administrator");
  if (userId === actor.id && !isOwnSuperAdmin) return { error: "You cannot edit your own profile or access policy. Ask another administrator." };
  if (!actor.scopeAllBranches && branchIds.some((branchId) => !actor.branchIds.includes(branchId))) {
    return { error: "You can only assign branches within your own authorized scope." };
  }

  const prisma = getPrisma();
  const target = await prisma.user.findFirst({
    where: {
      id: userId,
      organizationId: actor.organizationId,
      ...(!actor.scopeAllBranches ? { branches: { some: { branchId: { in: actor.branchIds } } } } : {}),
    },
    include: {
      branches: { select: { branchId: true } },
      employee: { select: { id: true, status: true } },
      roles: { include: { role: { include: { permissions: { include: { permission: { select: { code: true } } } } } } } },
      permissionOverrides: { include: { permission: { select: { code: true } } } },
    },
  });
  if (!target) return { error: "User not found in your authorized organization and branch scope." };
  const targetIsSuperAdmin = target.roles.some(({ role }) => role.name === "Super Administrator");
  if (isOwnSuperAdmin) {
    if (!targetIsSuperAdmin) return { error: "Only the default Super Administrator account can edit its own permissions." };
    const permissionRows = await prisma.permission.findMany({ where: { id: { in: overrides.map(({ permissionId }) => permissionId) } }, select: { id: true, code: true } });
    if (permissionRows.length !== overrides.length) return { error: "One or more selected permissions are unavailable." };
    const permissionById = new Map(permissionRows.map(({ id, code }) => [id, code]));
    const explicitOverrides = overrides.filter(({ granted }) => granted !== null);
    const effectiveOwnPermissions = resolveEffectivePermissions(
      target.roles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.code)),
      explicitOverrides.flatMap(({ permissionId, granted }) => {
        const code = permissionById.get(permissionId);
        return code ? [{ code, granted: Boolean(granted) }] : [];
      }),
    );
    if (!effectiveOwnPermissions.has("manage_roles")) return { error: "The default administrator must keep permission management access." };
    await prisma.$transaction(async (tx) => {
      await tx.userPermission.deleteMany({ where: { userId: actor.id } });
      if (explicitOverrides.length) {
        await tx.userPermission.createMany({
          data: explicitOverrides.map(({ permissionId, granted }) => ({ userId: actor.id, permissionId, granted: Boolean(granted) })),
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: actor.organizationId,
          actorId: actor.id,
          action: "user.access_policy_updated",
          entity: "User",
          entityId: actor.id,
          metadata: {
            profileUpdated: false,
            ownSuperAdminPermissionsOnly: true,
            overrides: explicitOverrides.map(({ permissionId, granted }) => ({ permissionCode: permissionById.get(permissionId), granted })),
          },
        },
      });
    });
    revalidatePath("/users");
    revalidatePath("/dashboard");
    return { success: `Permissions saved for ${target.fullName}.` };
  }
  if (!actor.scopeAllBranches && target.branches.some(({ branchId }) => !actor.branchIds.includes(branchId))) {
    return { error: "This account also has access outside your branch scope and must be managed by a group-wide administrator." };
  }
  if (targetIsSuperAdmin && !actor.roles.includes("Super Administrator")) {
    return { error: "Only a Super Administrator may change another Super Administrator's access." };
  }
  if (workspaceOnly && targetIsSuperAdmin) {
    return { error: "Super Administrator accounts cannot be restricted to employee workspace access." };
  }

  const [roles, branches, permissionRows] = await Promise.all([
    prisma.role.findMany({
      where: { id: { in: roleIds }, organizationId: actor.organizationId },
      include: { permissions: { include: { permission: { select: { code: true } } } } },
    }),
    prisma.branch.findMany({
      where: { id: { in: branchIds }, organizationId: actor.organizationId },
      select: { id: true },
    }),
    prisma.permission.findMany({ where: { id: { in: overrides.map(({ permissionId }) => permissionId) } }, select: { id: true, code: true } }),
  ]);
  if (roles.length !== roleIds.length || branches.length !== branchIds.length || permissionRows.length !== overrides.length) {
    return { error: "One or more selected roles, branches, or permissions are unavailable." };
  }
  if (roles.some(({ name }) => name === "Super Administrator") && !actor.roles.includes("Super Administrator")) {
    return { error: "Only a Super Administrator may assign the Super Administrator role." };
  }
  const preservedBranchIds = actor.scopeAllBranches
    ? []
    : target.branches.map(({ branchId }) => branchId).filter((branchId) => !actor.branchIds.includes(branchId));
  const nextBranchIds = [...new Set([...branchIds, ...preservedBranchIds])];

  const permissionById = new Map(permissionRows.map(({ id, code }) => [id, code]));
  const effective = resolveEffectivePermissions(
    roles.flatMap((role) => role.permissions.map(({ permission }) => permission.code)),
    overrides.flatMap(({ permissionId, granted }) => {
      const code = permissionById.get(permissionId);
      return code && granted !== null ? [{ code, granted }] : [];
    }),
  );
  if (workspaceOnly && (!target.employee || target.employee.status !== "ACTIVE")) {
    return { error: "Workspace-only access requires an active employee profile linked to this account." };
  }
  if (workspaceOnly && !["create_sales", "view_orders", "view_lab_jobs", "view_optical_workflow", "manage_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS].some((code) => effective.has(code))) {
    return { error: "Grant at least one optical order, laboratory, or workflow permission before enabling workspace-only access." };
  }
  if (!actor.roles.includes("Super Administrator") && [...effective].some((code) => !actor.permissions.has(code))) {
    return { error: "This user policy would grant a permission that you do not have yourself." };
  }

  const currentAdminCodes = resolveEffectivePermissions(
    target.roles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.code)),
    target.permissionOverrides.map(({ granted, permission }) => ({ granted, code: permission.code })),
  );
  if (target.status === "ACTIVE" && currentAdminCodes.has("manage_roles") && !effective.has("manage_roles")) {
    const activeAdmins = await prisma.user.findMany({
      where: { organizationId: actor.organizationId, status: "ACTIVE" },
      include: {
        roles: { include: { role: { include: { permissions: { include: { permission: { select: { code: true } } } } } } } },
        permissionOverrides: { include: { permission: { select: { code: true } } } },
      },
    });
    const remainingAdmins = activeAdmins.filter((admin) => admin.id !== target.id && resolveEffectivePermissions(
      admin.roles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.code)),
      admin.permissionOverrides.map(({ granted, permission }) => ({ granted, code: permission.code })),
    ).has("manage_roles"));
    if (!remainingAdmins.length) return { error: "Keep at least one active role administrator for this organization." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { fullName, phone: phone || null, workspaceOnly } });
    await tx.employee.updateMany({
      where: { userId },
      data: { fullName, phone: phone || null, position, email: target.email },
    });
    await tx.userRole.deleteMany({ where: { userId } });
    await tx.userBranchAccess.deleteMany({ where: { userId } });
    await tx.userPermission.deleteMany({ where: { userId } });
    if (roleIds.length) await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId, roleId })) });
    await tx.userBranchAccess.createMany({ data: nextBranchIds.map((branchId) => ({ userId, branchId })) });
    const explicitOverrides = overrides.filter(({ granted }) => granted !== null);
    if (explicitOverrides.length) {
      await tx.userPermission.createMany({
        data: explicitOverrides.map(({ permissionId, granted }) => ({ userId, permissionId, granted: Boolean(granted) })),
      });
    }
    await tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorId: actor.id,
        action: "user.access_policy_updated",
        entity: "User",
        entityId: userId,
        metadata: {
          profileUpdated: true,
          workspaceOnly,
          roleIds,
          branchIds: nextBranchIds,
          overrides: explicitOverrides.map(({ permissionId, granted }) => ({ permissionCode: permissionById.get(permissionId), granted })),
        },
      },
    });
    if (target.status !== "ACTIVE") {
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
  });
  revalidatePath("/users");
  revalidatePath("/dashboard");
  revalidatePath("/my-workspace");
  return { success: `Access policy updated for ${target.fullName}.` };
}

export async function revokeUserSessionsAction(userId: string) {
  const actor = await requirePermission("manage_roles");
  const parsed = uuid.safeParse(userId);
  if (!parsed.success || parsed.data === actor.id) return { error: "Choose another valid user." };
  const prisma = getPrisma();
  const target = await prisma.user.findFirst({
    where: {
      id: parsed.data,
      organizationId: actor.organizationId,
      ...(!actor.scopeAllBranches ? { branches: { some: { branchId: { in: actor.branchIds } } } } : {}),
    },
    include: { roles: { include: { role: { select: { name: true } } } }, branches: { select: { branchId: true } } },
  });
  if (!target) return { error: "User not found in your authorized scope." };
  if (!actor.scopeAllBranches && target.branches.some(({ branchId }) => !actor.branchIds.includes(branchId))) {
    return { error: "This account also has access outside your branch scope and must be managed by a group-wide administrator." };
  }
  if (target.roles.some(({ role }) => role.name === "Super Administrator") && !actor.roles.includes("Super Administrator")) {
    return { error: "Only a Super Administrator may terminate another Super Administrator's sessions." };
  }
  const result = await prisma.$transaction(async (tx) => {
    const sessions = await tx.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({
      data: { organizationId: actor.organizationId, actorId: actor.id, action: "user.sessions_revoked", entity: "User", entityId: target.id, metadata: { count: sessions.count } },
    });
    return sessions.count;
  });
  revalidatePath("/users");
  return { success: `Terminated ${result} active session${result === 1 ? "" : "s"} for ${target.fullName}.` };
}

export async function createPasswordResetLinkAction(userId: string) {
  const actor = await requirePermission("manage_roles");
  const parsed = uuid.safeParse(userId);
  if (!parsed.success || parsed.data === actor.id) return { error: "Choose another valid user." };
  const prisma = getPrisma();
  const target = await prisma.user.findFirst({
    where: {
      id: parsed.data,
      organizationId: actor.organizationId,
      status: "ACTIVE",
      ...(!actor.scopeAllBranches ? { branches: { some: { branchId: { in: actor.branchIds } } } } : {}),
    },
    include: { roles: { include: { role: { select: { name: true } } } }, branches: { select: { branchId: true } } },
  });
  if (!target) return { error: "An active user in your authorized scope was not found." };
  if (!actor.scopeAllBranches && target.branches.some(({ branchId }) => !actor.branchIds.includes(branchId))) {
    return { error: "This account also has access outside your branch scope and must be managed by a group-wide administrator." };
  }
  if (target.roles.some(({ role }) => role.name === "Super Administrator") && !actor.roles.includes("Super Administrator")) {
    return { error: "Only a Super Administrator may reset another Super Administrator's password." };
  }
  const token = randomBytes(32).toString("base64url");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { passwordResetTokenHash: hashToken(token), passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
    await tx.auditLog.create({
      data: { organizationId: actor.organizationId, actorId: actor.id, action: "user.password_reset_link_created", entity: "User", entityId: target.id },
    });
  });
  const resetUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(target.email)}`;
  revalidatePath("/users");
  return { success: `One-time reset link created for ${target.fullName}. It expires in one hour.`, resetUrl };
}

export async function resetPasswordAction(
  _previous: { error?: string; success?: string },
  formData: FormData,
): Promise<{ error?: string; success?: string }> {
  const parsed = z.object({
    token: z.string().min(20).max(100),
    email: z.email().max(254).transform((value) => value.toLowerCase()),
    password: z.string().min(12).max(200),
  }).safeParse({
    token: formData.get("token"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Use a valid reset link and a password of at least 12 characters." };
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || user.status !== "ACTIVE" || !user.passwordResetTokenHash || !user.passwordResetExpiresAt ||
      user.passwordResetExpiresAt <= new Date() || user.passwordResetTokenHash !== hashToken(parsed.data.token)) {
    return { error: "This reset link is invalid, expired, or already used. Ask an administrator for a new one." };
  }
  const passwordHash = await hash(parsed.data.password, 12);
  const reset = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: {
        id: user.id,
        status: "ACTIVE",
        passwordResetTokenHash: hashToken(parsed.data.token),
        passwordResetExpiresAt: { gt: new Date() },
      },
      data: {
        passwordHash,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      },
    });
    if (!updated.count) return false;
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "account.password_reset", entity: "User", entityId: user.id },
    });
    return true;
  });
  if (!reset) return { error: "This reset link has already been used or expired. Ask an administrator for a new one." };
  revalidatePath("/account-requests");
  revalidatePath("/users");
  revalidatePath("/dashboard");
  redirect("/login");
}

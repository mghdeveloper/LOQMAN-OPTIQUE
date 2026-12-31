import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export type MobileUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export function mobileApiError(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readMobileJson(request: Request): Promise<{ data: unknown } | { response: NextResponse }> {
  try {
    return { data: await request.json() };
  } catch {
    return { response: mobileApiError("INVALID_JSON", "Request body must be valid JSON.", 400) };
  }
}

export async function getActiveMobileEmployee(user: MobileUser) {
  return getPrisma().employee.findFirst({
    where: {
      userId: user.id,
      status: "ACTIVE",
      // A branch being inactive must not make a valid employee account link
      // disappear. Operational routes apply their own branch-status checks.
      branch: { organizationId: user.organizationId },
    },
    select: {
      id: true,
      fullName: true,
      employeeNumber: true,
      position: true,
      branchId: true,
      departmentId: true,
      branch: {
        select: {
          id: true,
          name: true,
          isMainHub: true,
          operationalConfig: { select: { paymentMethods: true } },
        },
      },
      department: { select: { id: true, name: true } },
    },
  });
}

export function mobilePermissionError(user: MobileUser | null, permissions: readonly string[]) {
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  if (user.roles.includes("Super Administrator") || permissions.some((permission) => user.permissions.has(permission))) return null;
  return mobileApiError("PERMISSION_DENIED", "Your account is not authorized to perform this action.", 403);
}

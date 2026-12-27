import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError } from "@/lib/mobile-api";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) {
    return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);
  }

  const methods = employee.branch.operationalConfig?.paymentMethods;
  return NextResponse.json({
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      roles: user.roles,
      permissions: [...user.permissions],
      workspaceOnly: user.workspaceOnly,
      scopeAllBranches: user.scopeAllBranches,
    },
    employee: {
      id: employee.id,
      name: employee.fullName ?? user.fullName,
      number: employee.employeeNumber,
      position: employee.position,
      department: employee.department?.name ?? null,
    },
    branch: {
      id: employee.branch.id,
      name: employee.branch.name,
      isMainHub: employee.branch.isMainHub,
      paymentMethods: Array.isArray(methods) && methods.length ? methods : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"],
    },
  }, { headers: { "Cache-Control": "no-store" } });
}

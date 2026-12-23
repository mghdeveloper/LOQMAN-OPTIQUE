import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export const instant = false;

export default async function ERPLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const requestHeaders = await headers();
  const currentPath = requestHeaders.get("x-current-path");
  if (user.workspaceOnly && currentPath !== "/my-workspace") redirect("/my-workspace");
  return <AppShell userName={user.fullName} roleName={user.roles[0] ?? "Employee"} permissions={[...user.permissions]} roles={user.roles} workspaceOnly={user.workspaceOnly}>{children}</AppShell>;
}

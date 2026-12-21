import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth";

export const instant = false;

export default async function ERPLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <AppShell userName={user.fullName} roleName={user.roles[0] ?? "Employee"} permissions={[...user.permissions]} roles={user.roles}>{children}</AppShell>;
}

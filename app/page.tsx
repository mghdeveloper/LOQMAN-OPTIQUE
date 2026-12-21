import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getAccessibleLandingPath } from "@/lib/erp-navigation";

export const instant = false;

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  redirect(getAccessibleLandingPath(user.permissions, user.roles));
}

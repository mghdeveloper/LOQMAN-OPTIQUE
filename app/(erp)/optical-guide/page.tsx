import { requireAnyPermission } from "@/lib/auth";
import { OpticalSystemGuide } from "@/components/optical-system-guide";

export default async function OpticalGuidePage() {
  await requireAnyPermission(["view_orders", "view_lab_jobs", "view_optical_workflow", "manage_optical_workflow"]);
  return <OpticalSystemGuide />;
}

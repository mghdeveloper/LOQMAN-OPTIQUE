import { getCurrentUser } from "@/lib/auth";
import { datasetJson, datasetPermissionError, getAccessibleDatasetBranches } from "@/lib/dataset-api";
import { mobileApiError } from "@/lib/mobile-api";
import { getDatasetToday } from "@/lib/dataset-date";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);
  const canView = user.roles.includes("Super Administrator") || user.permissions.has("dataset_view");
  const permissions = ["dataset_branch_entry", "dataset_reception_entry", "dataset_lens_entry", "dataset_network_entry"];
  if (!canView && !permissions.some((permission) => user.permissions.has(permission))) {
    return mobileApiError("PERMISSION_DENIED", "Your account has no dataset access.", 403);
  }
  const branches = await getAccessibleDatasetBranches(user, user.permissions.has("dataset_lens_entry") || user.permissions.has("dataset_network_entry") || user.roles.includes("Super Administrator"));
  return datasetJson({
    today: getDatasetToday(),
    permissions: [...user.permissions].filter((permission) => permission.startsWith("dataset_")),
    branches,
    modules: {
      branchSales: user.roles.includes("Super Administrator") || user.permissions.has("dataset_branch_entry"),
      invoiceCosts: user.roles.includes("Super Administrator") || user.permissions.has("dataset_reception_entry"),
      glassesCompanyCosts: user.roles.includes("Super Administrator") || user.permissions.has("dataset_lens_entry"),
      dailyInvoicePayments: user.roles.includes("Super Administrator") || user.permissions.has("dataset_network_entry"),
      ownerDailyAnalytics: canView,
      ownerMonthlyAnalytics: canView,
    },
  });
}

export function calculateRecordedPayments(input: {
  branchPaid: number | null;
  networkPaid: number | null;
  branchOldPaid: number | null;
  networkOldPaid: number | null;
}) {
  return (input.branchPaid ?? input.networkPaid ?? 0)
    + (input.branchOldPaid ?? input.networkOldPaid ?? 0);
}

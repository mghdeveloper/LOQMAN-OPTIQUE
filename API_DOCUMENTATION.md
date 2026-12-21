# Server actions and application interfaces

This V1 uses Next.js Server Actions rather than a public REST API. Actions validate input server-side, resolve the session from an HTTP-only cookie, enforce organization and permission scope, and write audit records for key operations.

## Authentication

- `loginAction`: email/password login; only active users can create a database-backed 12-hour session.
- `logoutAction`: revokes the database session and clears the HTTP-only cookie.
- `accountRequestAction`: public account request creation; a request is never an active login.
- `reviewAccountRequestAction`: administrator approval/rejection. Approval assigns a role and branch and returns a one-time activation link to the reviewer.
- `activateAccountAction`: consumes the invitation and sets the employee's password.

## Catalog and operations

- `createRecordAction("branches" | "products" | "customers" | "suppliers", values)`: permission-checked organization-scoped creation; product records can include up to five optional HTTPS image URLs.
- `updateBranchAction` / `createWarehouseAction`: maintain branch profile fields and add a warehouse with initialized stock balances.
- `archiveProductAction` / `createProductVariantAction`: preserve historical product records and create variants with independent warehouse balances.
- `adjustInventoryAction`: branch- and warehouse-authorized base-product or variant adjustment with optimistic version checking and a movement ledger record; reductions cannot bypass reserved or lot-tracked quantities.
- `createStockTransferAction` / `transitionStockTransferAction`: request, approve/reject, dispatch, and receive variant-aware inter-branch transfers. Dispatch and receipt persist lot allocations and movement records transactionally.
- `createPurchaseOrderAction` / `reviewPurchaseOrderAction` / `receivePurchaseOrderAction`: request and review purchase orders and record partial or full receipts into warehouse stock, with optional lot/expiry capture. Lens procurement orders are excluded from ordinary stock receipt.
- `generateProductBarcodeAction` and `GET /api/barcodes/{code}`: generate an internal EAN-13 code and render an authenticated Code 128 label image for printing.
- `receiveInventoryBatchAction` / `writeOffExpiredBatchAction`: record lot receipt or ledgered expired-stock write-off.
- `startInventoryCountAction` / `saveInventoryCountAction` / `completeInventoryCountAction`: snapshot, save and reconcile physical counts with stale-version protection and auditable adjustments.
- `createSupplierInvoiceAction` / `recordSupplierPaymentAction` / `getSupplierStatementAction`: record invoices against received quantities, reconcile payments and retrieve paged supplier ledger statements.
- `checkoutSaleAction`: validates branch, customer, products, variants, prices, taxes and payment; writes sale lines, payment, expiry-aware FIFO stock deductions, movement entries and audit record transactionally. Duplicate submissions use a unique idempotency key.
- `createCustomerForPosAction`: creates a branch-scoped customer directly from POS and writes the customer registration timeline event.
- `createCustomerPrescriptionAction` / `updateCustomerPrescriptionAction`: create audited medical records and preserve old values in revision snapshots.
- `checkLensAvailabilityAction`: checks an active prescription and lens family, matches right and left eyes independently (including exact AXIS/ADD and measured minimum diameter), and returns only exact stock or production routes within configured manufacturer ranges. Prescription access is audited.
- `createPrescriptionLensOrderAction`: creates the customer-specific order from POS, snapshots the prescription and price/cost details, reserves selected lens and frame stock, creates a linked lab job, and records procurement requirements for configured custom manufacturing.
- `submitLensProcurementQuoteAction` / `approveLensProcurementRequirementAction`: record supplier quote, reference, lead time, exchange rate and whether the quote includes configured processing charges, then create a linked purchase order pending independent approval.
- `reviewPurchaseOrderAction`: advances a linked lens requirement to ordered only when its purchase order is approved; rejection reopens the requirement and clears the PO link.
- `verifyAndReceiveLensProcurementAction`: compare each delivered eye against the saved prescription and lens-family snapshot, audit rejected deliveries, and record accepted supplier payable and cost snapshots without writing general inventory. Supplier-included processing charges are carried into actual lab cost without adding the configured internal processing cost again. Both verified eyes advance the linked order and lab job to receiving/QC.
- `updateCustomerProfileAction` / `mergeCustomerRecordsAction` / `addCustomerTimelineEventAction`: maintain customer profiles and merge duplicate histories safely.
- `createOpticalOrderAction` / `transitionOpticalOrderAction` / `recordOpticalOrderPaymentAction`: create prescription-snapshotted optical orders, enforce status transitions and record deposits/balances.
- `createLabJobAction` / `updateLabJobAction`: link laboratory work to an order, consume reserved stock through batch-aware inventory movements when production starts, block custom-lens lab progression until all required lenses are received and verified, require a recorded QC checklist before an order can be marked ready, and reject cancellation after stock consumption or committed supplier orders. Pre-production cancellation releases reservations.
- `createAppointmentAction` / `rescheduleAppointmentAction` / `updateAppointmentStatusAction`: schedule, reschedule and complete branch-scoped appointments with employee overlap protection.
- `requestCustomerReturnAction` / `transitionCustomerReturnAction`: link returns and warranties to original sale lines, require inspection and only restock explicitly sellable items.
- `createInsuranceClaimRequestAction` / `updateInsuranceClaimRequestAction`: track customer-provided insurer paperwork and printable claim summaries without storing insurer form scans.
- `createFinanceEntryAction` / `openCashSessionAction` / `recordCashMovementAction` / `closeCashSessionAction`: record branch-scoped income, expenses and cash movements; close drawer against a counted balance and audit the variance. A partial database index and serializable transaction prevent duplicate open drawers.
- `initializeAccountingAction` / `createAccountAction` / `createFiscalPeriodAction` / `createJournalEntryAction` / `postJournalEntryAction` / `closeFiscalPeriodAction`: initialize accounts and a fiscal period, create balanced draft journals, post immutable entries and close periods only after drafts are resolved.
- `createEmployeeAction` / `updateEmployeeProfileAction` / `createEmployeeShiftAction` / `cancelEmployeeShiftAction` / `recordAttendanceAction` / `requestLeaveAction` / `reviewLeaveRequestAction` / `createPerformanceReviewAction`: manage branch-scoped employee profiles, shifts with overlap validation, attendance, leave decisions and coaching reviews. Employee profile events appear in the HR audit-history view. Leave submission currently requires the HR permission; branch sales in reviews are not attributed to individuals.
- The Finance, Accounting, HR and Reports workspaces read organization-scoped Prisma data. Management report drill-downs export the currently filtered, most recent 2,000 source records per report to CSV.
- `globalSearchAction`: returns only record classes the signed-in user may view and only within their organization/branch scope.

Server action contracts are internal to this app and may change with the UI. Do not expose them as unauthenticated external APIs.

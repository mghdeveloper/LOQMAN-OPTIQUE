# Permissions and access control

Authorization is performed on the server in `lib/auth.ts`, server actions and server-rendered module routes. Sidebar visibility is only a usability aid and is not an authorization boundary.

Each user is linked to organization roles and explicit branch access. Cross-branch access requires the explicit `view_all_branches` permission (or the `Super Administrator` role); `manage_branches` does not itself grant group-wide data access.

The first-admin bootstrap creates the default organization, an active first Super Administrator, reusable permission codes, organization-scoped roles, and the required role-permission joins. It is intentionally unavailable after the first user exists.

Account requests are public but remain `PENDING`. Approval requires `approve_account_requests` and `invite_users`, rejects self-review, assigns a role and accessible branch, creates a pending-acceptance employee account, and issues a single-use activation token that expires after 48 hours. The employee sets their own password before login is enabled. Elevated organization roles also require the acting administrator to hold every permission being assigned.

The administration workspace lets organization-wide role administrators create roles and edit the permission matrix. Role changes are organization-scoped, audited, and cannot grant a permission the acting administrator does not already hold. At least one active user must retain `manage_roles`.

User policies can add explicit allow/deny overrides to inherited role permissions. The server resolves these overrides for every authenticated request; a deny removes a role grant. Scoped administrators can edit only users and branches within their accessible scope, and cannot change organization-wide roles or assign branches outside that scope.

Account requests support `PENDING`, `UNDER_REVIEW`, `NEEDS_INFORMATION`, `APPROVED`, `REJECTED`, and `EXPIRED`. Every review transition is audited; approval records the assigned role and branch. A request for more information produces a single-use response link that expires after 48 hours. Administrators may issue a single-use password-reset link for an active account; it expires after one hour, and successful reset revokes the user's sessions.

Login records include the user agent for active-session/device review. IP addresses are not collected. Account-request attachments and automatic email delivery are not configured; administrators share activation/reset links through an approved channel.

## Operational onboarding

- New branches start inactive and cannot sell, transfer stock or enter normal branch finance until an administrator has approved readiness and explicitly activates them.
- Branch activation rechecks the persisted warehouse, product pricing, approved opening stock, register/payment/tax/invoice settings, accounts/fiscal period, active branch manager and cashier, and recorded integration/test-sale validations.
- Opening stock can be entered before activation only as a positive, permission-checked inventory adjustment; it creates an inventory movement and audit event.
- The `Cashier` role is POS/customer-facing only. Cashier users cannot create or approve purchase orders, receive goods, adjust/transfer stock, manage prices, refund customers, view finance, or administer users.
- `create_purchase_orders`, `approve_purchase_orders`, `receive_goods`, `adjust_inventory`, `transfer_inventory`, `manage_prices`, `customer_refunds`, and `manage_payments` remain separate capabilities.
- User invitations require explicit role and branch assignment. Suspension and deactivation revoke active sessions; reactivation is limited to previously accepted suspended users. Administrators can edit role/branch scopes, individual permission overrides, terminate sessions, and issue password-reset links.

Sensitive prescriptions are excluded from global search. Prescription module access requires `view_prescriptions`.

Default roles are created by the bootstrap command. Custom roles begin with no permissions; assign only the capabilities required by the job.

The operational workspaces use separate view/manage permissions and enforce organization and branch scope in their server routes and actions:

- Warehouse locations track zones, aisles, shelves, bins, receiving and dispatch locations with optional unit capacity. Put-away and relocation use location balances and an append-only movement log without changing warehouse-level on-hand quantities.
- Budgets require approval unless a configured threshold rule permits automatic approval. Spending is written to Finance and checked against the approved budget; overruns enter the approval queue.
- Sales targets derive actuals from POS sales attributed to the active employee account. Commission payouts are generated per employee target, separately approved, and recorded as finance expenses only when paid.
- Campaigns support audience labels and channels. Active coupons are validated at POS, discount/tax snapshots are recorded on the sale, and usage limits are enforced transactionally. Loyalty point changes are recorded in an append-only ledger.
- Shipments may reference sales, stock transfers or purchase orders and maintain a status event history. Delivery carrier and tracking information are recorded on the shipment.
- Workflow rules define branch-aware approval thresholds and required permission codes. Budget and budget-overrun requests are routed through the approval queue; other existing purchasing and transfer approvals continue to use their dedicated workflows.
- Customer-support tickets are branch-scoped, prioritized, assigned to active branch employees, and support status changes, internal replies, resolution notes and satisfaction ratings.
- Optical-order stage and issue visibility uses `view_optical_workflow`; assignments, confirmations, rejections and issue investigation use `manage_optical_workflow`. Both checks run in server actions and are constrained to the order's organization and branch. Super Administrators bypass these permission checks as usual.

Campaign audience labels are operational metadata; automated email/SMS delivery and customer segmentation are not configured. Shipment tracking updates are entered by staff; carrier APIs are not configured. Commission payouts are finance expenses and do not replace payroll processing.

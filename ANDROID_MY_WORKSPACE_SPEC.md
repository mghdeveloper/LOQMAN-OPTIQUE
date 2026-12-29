# Android My Workspace parity specification

## Purpose

Build Android **My Workspace** as the mobile workbench for an employee's optical-order workflow and operational tasks. It should let staff see what needs attention, understand why a step can or cannot proceed, complete the work with the same evidence and controls as the web application, and hand work to the next role without losing its audit trail.

This is a mobile-first implementation of the existing web workspace, not a separate workflow engine. Use the server's stage state, permissions, branch scope, checklists, validation, and audit events as the source of truth. Do not decide locally that a blocked step is ready or bypass a server rejection.

## Primary navigation and screens

### 1. Workspace home

The initial screen should load the employee's assigned/claimable workflow tasks and operational tasks, then summarize the actionable workload:

- Recommended next task, chosen from currently actionable work and visibly labeled as a recommendation.
- Counts for ready, in-progress, waiting/blocked, overdue/at-risk, open issues, and completed today where the server provides enough data.
- Manager exception section for orders or tasks requiring intervention. Hide manager-only controls and data from users without the corresponding permissions.
- Incoming branch-transfer inbox when the user can handle transfers.
- Notifications with unread/read state, timestamp, and a deep link to the related order, task, issue, or transfer.
- Quick actions: create an optical order, create/select a customer, and record a prescription when permitted.

Counts and recommended work must be computed from the loaded, permission-scoped data. Clearly label partial results if the API is paginated; never present a page of results as the entire workload.

### 2. Work queue

Provide a searchable, filterable queue. On a phone, use horizontally scrollable filter chips or a filter sheet rather than squeezing every control into one row.

**Queue tabs**

- All my work
- Order intake
- Deliveries
- Main reception
- Supplier lenses
- Lab queue
- Assembly and QC
- Ready for customer

**Cross-queue filters**

- Ready, in progress, waiting/blocked, approvals, overdue, issues, completed today, and at-risk.
- Branch, when the user's access allows branch selection.
- Search by order number, customer, issue, supplier, purchase order, shipment, or employee where those fields are returned by the API.

Each queue card should show order number, customer, branch, due date/age, stage, assigned employee, readiness state, and a concise reason when it is blocked or waiting. Make primary action and status unmistakable. Tapping a card opens its order workspace; tapping a notification or search result should open the same detail destination.

Support refresh, pagination/infinite loading, empty results, filter reset, and a visible active-filter count. Keep queue and filter state when returning from order detail.

### 3. Order workspace

The order screen should organize information into compact sections or tabs:

1. **Summary:** order/customer/branch, status, expected date, order total, paid amount, balance, suspension/hold, warranty, and assigned employee.
2. **Items and prescription:** item descriptions, quantities, prices, manual-price indicator, prescription and lens details only when authorized.
3. **Workflow:** ordered stages, current stage, state, due date, assignee, checklist progress, dependency/readiness reasons, and recent action history.
4. **Issues:** active and resolved issues, severity, affected stage/resource, owner, and due date.
5. **Documents:** required and missing document categories, existing versions, upload, and download.
6. **Transfers, lab, procurement, and insurance:** show relevant records and actions only when present and permitted.
7. **Payments:** balance and payment history, with a record-payment action only when authorized.

Keep the most actionable current stage near the top. Long prescription values, audit history, and document version details should be expandable. Preserve the server's stage sequence and labels; do not infer a different workflow from order status.

### 4. Stage detail and action flow

Opening a stage should show its instructions, checklist, dependencies/readiness reasons, previous attempts/events, current assignee, and all relevant forms. Stage controls should be contextual rather than presenting every action at once.

Support the server's stage actions where available: `START`, `PAUSE`, `RESUME`, `COMPLETE`, `RECEIVE`, `REJECT`, `REOPEN`, `ASSIGN`, `ROUTE_TO_GROUP`, `CLAIM`, `SKIP`, `MARK_NOT_APPLICABLE`, `SET_DEADLINE`, `OVERRIDE_DEPENDENCY`, and `RECORD_CONTACT_ATTEMPT`.

- Show only actions the user is allowed to take and that are appropriate to the current stage state.
- A claim action is available for an unassigned, ready stage only when claimable. Display the assignee and disable conflicting claim/start actions while a request is pending.
- Capture checklist results, notes, and stage-specific fields before submitting. Preserve entered form values on validation/network errors.
- Explain blocked dependencies and the permission needed for any override; never offer an override as a normal completion shortcut.
- Ask for confirmation before reject, skip, reopen, or any irreversible/high-impact action.
- After success, refresh the order and queue from the server. Do not update local status optimistically in a way that can show a false success.
- For concurrent state changes, show the server's conflict message and offer refresh/retry.

#### Stage-specific behavior

Use the workflow stage code to choose the form; stage labels and checklists can vary by template, so do not hard-code checklist text.

| Stage | Mobile form and completion requirements |
| --- | --- |
| Order intake / registration | Confirm customer, branch, prescription and requested work. Allow standard or prescription-lens order creation only with the required permissions and server-provided options. |
| Document preparation | Show required document categories and missing categories. Upload each required file under its matching category; an `OTHER` document does not satisfy a required category. |
| Frame sourcing | Show procurement/stock state, product and supplier details, and the linked purchase order. Capture sourcing/inspection evidence; do not mark sourced while required procurement/receipt is incomplete. |
| Outbound delivery / return delivery | Capture courier or handoff name, receiving contact, dispatch reference, required checklist, and notes. |
| Main branch reception / branch reception | Capture receiver, checklist, and package condition (`GOOD`, `PARTIAL`, `DAMAGED`). A damaged/partial delivery must use the rejection/issue path rather than a successful receipt. |
| Forward lens specifications | Show authorized prescription and lens family/specification details. Confirm right/left values, material/index/coatings/options, and handoff notes. |
| Supplier lens order / lens procurement | Show registered requirements and unregistered made-to-order requests, supplier, quote, currency, reference, lead time, and order/receiving status. Quote approval and receiving must use dedicated procurement actions, not a generic stage completion. |
| Lens verification | Show each eye's requested and received specifications. Capture verification notes. Provide an explicit reject/mismatch path that alerts the coordinator and records the reason. |
| Lab cutting/fitting / assembly | Show lab job, workstation if applicable, prescription/lens specifications, due date, tracking reference, cost only to authorized users, and quality checks. Support creating/updating a lab job only when permitted. |
| Final assembly | Checklist for lens mounting/orientation, frame adjustment/cleanliness, case, accessories, and warranty card where applicable. Require completion notes. |
| Final QC / final quality control | Independent quality checklist and inspection notes. A failed inspection must create/reopen the relevant rework or issue path rather than mark the order ready. |
| Insurance processing | Display current insurance request and status; provide authorized create/update/document actions. |
| Customer notification | Record outcome (`SUCCESSFUL_CONTACT`, `NO_ANSWER`, `FAILED_CONTACT`, `RESCHEDULED`), method, optional message reference, and notes. A failed contact is a recorded attempt, not a successful completion. |
| Customer delivery / delivered | Show outstanding balance and stop handover when it is above zero. Capture every required checklist item, released-by, received-by, identity reference, signed-receipt reference, and handover/warranty note. |

### 5. Payment and customer handover

Show the outstanding balance in the order summary and near the handover action. When recording a payment, validate a positive amount no greater than the current balance, select a supported payment method, and offer only bank accounts appropriate to the branch and base currency. Capture an optional reference. Refresh balance and payment history after success.

The server must reject handover while an outstanding balance or blocking issue exists. Display the reason and a route to payment or issue resolution; do not hide the handover button without explanation.

### 6. Operational tasks

Display assigned operational tasks separately from optical workflow stages, but use the same card/detail conventions. Show title, description, type, priority, due date, trigger reason, assignee, linked order/issue/invoice, active work session, and approval state.

The web workspace supports more than simple completion. Android parity should cover:

- Assignment, handover/reassignment, and tracked work-session start/pause/resume/stop.
- Evidence/documents and task notes.
- Task completion, including required result and evidence.
- Approval/rejection with reason when approval is required.
- Recording task cost and applicable financial impact.
- Deep links to linked orders, invoices, and issues.

Do not show approve or cost controls without the relevant permission. The current mobile operational-task endpoint only exposes `COMPLETE` and `APPROVE`; other listed task operations need mobile API support before they can be implemented safely.

### 7. Manager exception center

For users with the appropriate management permissions, provide a focused list of holds, overdue/at-risk orders, unresolved issues, supplier/material discrepancies, financial review, customer change approvals, and workflow exceptions.

Each exception should state what happened, its impact, affected order/stage, owner, age/due date, and the exact permitted resolution actions. Require a reason for overrides, approvals, reassignment, cancellation, or other consequential actions. Keep a visible audit/activity trail after resolution.

### 8. Branch-transfer inbox

Show incoming transfers with source/destination branches, order, status, dispatch reference, package details, and recorded documents. Provide the appropriate action for the transfer state:

- Receive: receiving employee, identity reference, signature reference, and note.
- Reject: required explanation.
- Return dispatch/receive: handoff and receiving information with references.
- Cancel: required explanation when permitted.

Order-level transfer requests should select from authorized active branches and capture an optional note. Refresh order and inbox after each transition. Never treat a transfer receipt as a workflow-stage completion unless the server has done so.

### 9. Create order and prescription

The workspace quick-create flow should support:

- Customer lookup and customer creation when permitted.
- Existing prescription selection or detailed prescription entry when permitted.
- Product search, variant selection, quantity, stock availability, and price.
- Manual-price override only with the matching permission; visibly mark manual price.
- On-demand/unregistered lens request creation with lens specifications, requested prescription snapshot, sell price and procurement information as supported by the server.
- Workflow template/mode, expected date, warranty, notes, deposit/payment method, and bank account where applicable.
- Idempotency key for order creation and a recoverable result if the client retries after a network interruption.

Use `/api/mobile/v1/order-options` as the source of order products, lens families, pricing options, templates, payment accounts, branch information, and transfer branches. It currently filters out some non-stock and custom-made products from its general product list; confirm the right on-demand-lens creation route and flow with the mobile API before assuming those items can be created from standard product selection.

## Permissions, privacy, and branch scope

- Fetch the authenticated employee, role, permission, workspace-only, and branch context from `/api/mobile/v1/me`.
- Treat API responses as authoritative. Hiding controls is UX only; every action must still be validated by the server.
- Respect active-employee requirements, user branch scope, workspace-only assignment rules, and the special cross-branch-at-hub permission rules.
- Never expose prescription, customer contact, product cost, or financial data unless the API explicitly returns it to that user.
- Do not cache sensitive prescription or identity/signature values in persistent device storage. Clear user-scoped data on logout/account switch.
- Use HTTPS and the established authentication mechanism; do not embed credentials or bypass session/token handling.

## Mobile interaction and reliability requirements

- Fit a single-handed portrait layout: large touch targets, sticky bottom primary action on long forms, clear back navigation, and no desktop-width tables.
- Use searchable dropdowns for long lists (customers, products, suppliers, branches, employees, workstations); use native date/time and numeric keyboards where appropriate.
- Support the app's English, French, and Arabic locales. Arabic must use RTL layout, including navigation, icons where directional, forms, and error placement. Use translated server labels where available and preserve unknown values rather than rendering blank text.
- Provide loading skeletons, pull-to-refresh, actionable empty states, inline field validation, explicit API/network errors, retry, and a no-connection state. Never display a success toast unless the server confirms success.
- Do not queue or replay irreversible stage, payment, transfer, approval, or handover actions offline. If offline drafts are supported, label them as unsent and require confirmation once reconnected.
- Prevent double submissions and keep inputs available when the request fails.
- Provide accessible labels, screen-reader status announcements, adequate contrast, and permission/status indicators that do not rely on color alone.

## Existing backend integration

The following mobile v1 APIs already exist and should be reused where their contract matches:

| Capability | Existing endpoint |
| --- | --- |
| Employee, branch, roles, permissions | `GET /api/mobile/v1/me` |
| Workspace tasks, notifications and operational work | `GET /api/mobile/v1/workspace` |
| Order detail and workflow/issue/lab/transfer summary | `GET /api/mobile/v1/orders/{id}` |
| Workflow stage transition | `PATCH /api/mobile/v1/workflow/stages/{id}` |
| Report order issue | `POST /api/mobile/v1/orders/{id}/issues` |
| Record order payment | `POST /api/mobile/v1/orders/{id}/payments` |
| Record customer custody/handover | `POST /api/mobile/v1/orders/{id}/custody` |
| Request branch transfer | `POST /api/mobile/v1/orders/{id}/transfers` |
| Transfer dispatch/receive/reject/return/cancel | `PATCH /api/mobile/v1/transfers/{id}` |
| Complete or approve operational task | `PATCH /api/mobile/v1/tasks/{id}` |
| Order creation options | `GET /api/mobile/v1/order-options` |
| Create optical order | `POST /api/mobile/v1/orders` |
| Create prescription | `POST /api/mobile/v1/prescriptions` |
| Upload order workflow documents | `POST /api/optical-orders/{id}/documents` (multipart form) |

The document upload endpoint accepts PDF, JPEG, PNG, and WebP files, with server-enforced size/count/category/stage constraints. Use its actual response and errors; do not rely solely on client-side file extension checks.

## Mobile API gaps to resolve for full parity

The following web capabilities do not have a corresponding dedicated mobile v1 route in the routes inspected for this specification. They must be added to the API, or an existing authenticated API contract must be verified before Android depends on it:

1. **Workspace feed completeness:** web My Workspace includes richer queue filters, pagination, issue/document details, branch transfer metadata, procurement data, and manager workload. The mobile workspace feed must return sufficient fields and pagination/filter metadata without leaking unauthorized data.
2. **Operational-task lifecycle:** task assignment/handover, tracked work sessions, cost, evidence, and broader completion/approval flows. The current mobile task PATCH supports only complete and approve.
3. **Lens procurement:** supplier quote request/submission, approval, supplier order, receiving, verification, and unregistered lens procurement lifecycle.
4. **Frame procurement:** create/link purchase order, receive/reserve frame, and expose procurement state/action contract.
5. **Lab jobs:** create/update lab job, workstation selection, quality-check updates, and event history.
6. **Insurance workflow:** create/update insurance request, status, claim reference, and related-document actions.
7. **Customer lookup/creation and search:** the current mobile order-options route returns product and order configuration, not customer lookup/creation data.
8. **Document retrieval and notifications:** confirm authenticated mobile download behavior for document versions and add read/acknowledge support if notifications should be marked read.
9. **Issue resolution and exception management:** the mobile issue endpoint creates an issue; full manager resolution, assignment, corrective action, approval, and financial/material exception actions need explicit API contracts.
10. **On-demand lens/order parity:** verify a supported create-order payload for unregistered/on-demand lenses, arbitrary allowed specifications, sell price, procurement linkage, and later cost capture. Do not silently substitute a catalog lens or generic item if the request cannot be represented.

Each added endpoint must reuse the existing server actions/domain rules and enforce authentication, organization, employee, permission, and branch scope. Define typed request/response schemas, explicit validation and conflict errors, and audit logging. Prefer idempotency keys for retriable create/financial operations.

## Acceptance criteria

1. An employee sees only authorized, branch-scoped tasks and can distinguish ready, in-progress, blocked, waiting, overdue, and completed work.
2. A task card opens a complete order/stage context with checklist, dependencies, assignee, recent activity, issues, and required documents.
3. A user can complete each permitted standard and hub-and-spoke stage with all required stage-specific fields. Missing required inputs are explained; server rejections preserve entered values.
4. A blocked dependency or permission failure is explained with the relevant reason; the app cannot bypass it by changing local state.
5. A delivery with a balance or blocking issue cannot be handed over; a payment and subsequent handover update the order correctly.
6. Document upload uses the required category and stage, and uploaded required categories are reflected after refresh.
7. Branch transfer receipt/rejection/return actions capture the required custody details and update both order and inbox.
8. Role and branch changes are reflected after reload; inaccessible prescription/contact/cost data is never rendered from stale cached data.
9. Workspace filters, search, pagination, refresh, deep links, empty/error states, and Arabic RTL layout work on common phone sizes.
10. Every action shows an explicit server-confirmed result, prevents duplicate submission, and leaves an auditable event.
11. The mobile UI does not claim full parity for any capability whose required API contract is still missing; those controls remain unavailable until the API is implemented.

## Web reference

Use the web workspace as the behavioral reference while implementing:

- `app/(erp)/my-workspace/page.tsx` for server-side access, filtering, and workspace data.
- `components/my-workspace.tsx` for queue, order, stage, handover, payment, and issue interactions.
- `lib/optical-workflow.ts` for workflow stage definitions and checklists.
- `lib/optical-workflow-permissions.ts` for stage-to-permission and queue mappings.
- `app/api/mobile/v1/workspace/route.ts` for the current mobile workspace feed.
- `app/api/mobile/v1/workflow/stages/[id]/route.ts` for the current mobile stage-action contract.

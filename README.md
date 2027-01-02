# Loqman Optique Enterprise

Loqman Optique Enterprise is a multi-branch optical retail management platform built with Next.js, TypeScript, PostgreSQL and Prisma.

## Local setup

1. Install Node.js 20.9 or newer and PostgreSQL.
2. From this folder, install dependencies and create your local environment file:

   ```powershell
   npm install
   Copy-Item .env.example .env
   ```

3. Edit `.env` locally and set a valid PostgreSQL `DATABASE_URL`. Do not paste credentials into source control or chat.
4. Apply the version-controlled migration and generate the database client:

   ```powershell
   npm run db:deploy
   npm run db:generate
   ```

5. Create the first verified administrator:

   ```powershell
   npm run db:bootstrap-admin
   ```

   The command prompts for the initial administrator name, email and password. It activates the first administrator, creates the initial organization and Casablanca branch, seeds scoped roles and permissions, and records the bootstrap in the audit log. It refuses to run if any user already exists.

6. Start the app:

   ```powershell
   npm run dev
   ```

Open `http://localhost:3000`. Sign in with the first admin account. Employees can submit requests at `/account-request`; they cannot sign in until an administrator assigns a role and they activate their invitation.

## Render test deployment (Docker)

This test deployment runs Next.js and PostgreSQL in one Docker web service. Push this repository to GitHub, create a Render Blueprint from it, and select a paid web-service plan that supports a persistent disk. Render's free filesystem is ephemeral; the included 10 GB disk mounts at `/var/data` and stores both PostgreSQL data and product images.

During Blueprint setup, provide `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (at least 12 characters), and `NEXT_PUBLIC_APP_URL` (the service's public `https://...onrender.com` URL). Render generates `POSTGRES_PASSWORD`. If deploying the Docker service without the Blueprint and `POSTGRES_PASSWORD` is missing, startup generates a random database password and stores it in `PGDATA` on the persistent disk; keep that disk attached. On the first startup, the container starts PostgreSQL on loopback only, creates the non-superuser application role and database, runs `prisma migrate deploy`, creates the first administrator if no users exist, and then starts Next.js on Render's `PORT`.

After confirming that the first administrator can sign in, remove the three `BOOTSTRAP_ADMIN_*` values from the Render environment. The bootstrap is guarded by the user count and will not replace an existing account, but removing those credentials is still recommended. Keep the disk attached across deploys; deleting it deletes the database and uploaded images. This single-container database is for testing only; use Render Postgres or another managed database for production.

The Blueprint also defines a daily recurring-finance cron service. Set the same `CRON_SECRET` (at least 32 characters) on the web and cron services, and set `FINANCE_CRON_URL` on the cron service to `https://<your-web-service-host>/api/cron/finance-recurring`. The job creates due expense drafts and in-app reminders for their schedule owners; drafts are never marked paid automatically. Review them in Finance. The Accounting workspace's control checks compare operational balances with posted ledger balances; they flag differences and do not create adjustment entries.

The Blueprint also defines a separate optical-workflow reminder service that runs every 15 minutes. Set the same `CRON_SECRET` and set `OPTICAL_WORKFLOW_CRON_URL` on that service to `https://<your-web-service-host>/api/cron/optical-workflow`; this job sends due and overdue stage reminders without running the finance job. In-app issue alerts are delivered by the application and surfaced within 10 seconds while a user session is active. Uploads use `OPTICAL_WORKFLOW_DOCUMENT_STORAGE_DIR` (the Blueprint persists it at `/var/data/optical-workflow-documents`), so configure durable private storage for other deployments too. The migrations backfill workflow stages with explicitly inferred history. Built-in roles receive the workflow permissions in the migration; grant `view_optical_workflow` or `manage_optical_workflow` to existing custom roles through Users & Roles as appropriate.

For a non-stock frame, users with workflow, purchasing-view, and purchase-order-creation permissions can submit a linked frame purchase order from the order's Frame Request stage. A different authorized purchaser must approve it; receiving then updates the frame request and stock, after which an authorized workflow user reserves the received frame to the optical order. Apply schema changes with `npm run db:deploy`.

New optical orders create a linked sales invoice at placement. Catalog tax is included in the invoice totals; custom service lines retain description snapshots. Deposits use the invoice payment ledger and update the applicable cash/bank movement, customer receivable, and balanced journal in the same transaction. Invoice creation requires an open fiscal period and the configured accounts; cash deposits also require an open branch register. Stock-tracked items are reserved at order creation and are not deducted again as POS stock; actual reserved-stock consumption posts COGS when laboratory production begins. Later order payments and reversals update the linked invoice and order balance together. Historical optical orders created before this linkage still require a separately reviewed backfill; do not assume their old optical-payment records were posted to cash/bank or accounting.

Both workflow-stage completion and direct status changes block customer handover until the linked invoice balance is fully paid.

Optical operations now persist supplier escalation settings, laboratory workstations and timer sessions, custody handovers, employee optical tasks, and employee/system-account links. The dashboard reports open optical tasks and active laboratory timers. Apply `20261223000000_optical_operations` with `npm run db:deploy`; it was applied to both `loqman_optique_test` and `loqman_optique` during validation.

PostgreSQL reservation/concurrency tests run only when `TEST_DATABASE_URL` points to a dedicated database whose name contains `test`. Without that setting, they are skipped; passing the local unit suite alone does not verify PostgreSQL concurrency or production permissions.

Lens pricing rules are stored as published matrix versions. The lens-pricing migration groups and copies existing rules into version 1 without changing their amounts, using the organization's configured base currency; later edits publish a new version rather than rewriting prior rule rows. Custom-made optical orders also keep a separate price snapshot with the applied version IDs and full breakdown, so routine order reads do not automatically expose its cost data. Authorized price-override users may instead enter a manual pair selling price without configuring every matrix rule; the invoice keeps its supplier cost pending until recorded. Invoices also support either per-item supplier costs or one audited invoice-level cost total. The latter is used for invoice earnings but is not allocated to individual product lines. Matrix quotes still require consistent currencies and coverage of prescription ranges. Apply migrations with `npm run db:deploy` and regenerate Prisma Client with `npm run db:generate` before starting the application.

The Loqman Android owner app can receive Firebase Cloud Messaging alerts when a branch invoice or a payment on a previous invoice is added through the web or mobile dataset. Attaching a proof photo updates that invoice's notification with the image preview. Before enabling delivery, deploy the `20270206120000_owner_push_devices` migration and configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` as server secrets. Register the Android package `com.app.loqmanapp` in the same Firebase project and install its `google-services.json` locally in the Android app before building; do not commit private service-account credentials.

For local Docker testing:

```sh
docker build -t loqman-optique-test .
docker run --rm -p 3000:3000 \
  -e POSTGRES_PASSWORD='use-a-local-test-secret' \
  -e BOOTSTRAP_ADMIN_NAME='Test Administrator' \
  -e BOOTSTRAP_ADMIN_EMAIL='admin@example.test' \
  -e BOOTSTRAP_ADMIN_PASSWORD='use-a-strong-test-password' \
  -v loqman-optique-test-data:/var/lib/postgresql/data \
  loqman-optique-test
```

Open `http://localhost:3000/login`.

## Working workflows

- Organization-scoped branch, product, customer and supplier creation.
- Server-enforced role and permission checks.
- Administrator account-request approval, role assignment and time-limited password activation.
- Branch directory and branch dashboards with employee, sales, inventory, warehouse, purchase, transfer, expense and audit summaries.
- Branch profile maintenance and warehouse creation; existing inventory is assigned to a default warehouse by the Operations migration.
- Product catalog with optical metadata, optional drag-and-drop JPEG/PNG/WebP image uploads, soft archiving, variants, and warehouse-level variant stock balances.
- Warehouse-specific inventory adjustments with variant selection, expiry-aware FIFO depletion and a recorded movement ledger.
- Variant-aware POS and stock transfers; transfer dispatch/receipt preserves lot, expiry and unit-cost allocations.
- Barcode generation and printable Code 128 labels for products and variants.
- Purchase-order requests, approval/rejection, partial receipt with optional lot/expiry details, supplier invoices and payments.
- Supplier account statements with running balances and paged ledger history.
- Physical inventory counts with stale-snapshot protection and ledgered reconciliation; expired batches can be written off.
- POS sales with server-calculated decimal totals, payment recording, stock deduction, audit events and idempotent submissions.
- Invoice management with due dates/automatic overdue status, later and split payments, bank-account links, audited payment reversals, customer advances/allocations, and a sales dashboard that separates collections, refunds and receivables.
- Customer profiles, duplicate merging, permission-gated timelines and prescription revision history.
- Prescription-snapshotted optical orders, exact right/left lens matching, reserved-stock fulfillment, custom-lens supplier quote and dual-approval purchase-order lifecycle, specification-verified direct-to-lab receiving, and laboratory quality control.
- Optical-order workflow stages with conditional component checkpoints, branch-scoped employee assignment, due dates, immutable confirmation/rejection history, linked issue investigations, and gates connecting custom-lens receipt and laboratory QC to customer readiness and delivery.
- Employee My Workspace with an active HR-linked account gate, assigned-step queue, overdue/issue alerts, order creation, payments, custody handover, insurance/frame/accessory/lens/lab actions, and private per-step evidence uploads. Workspace-only accounts are limited to their linked branch and assigned workflow operations.
- Daily, weekly and monthly appointment views with employee assignment, rescheduling and status tracking.
- Return and warranty requests linked to original sales, with explicit inspection, optional restocking, tax-aware credit notes, and refund/store-credit accounting.
- Customer insurance paperwork requests with insurer/policy/member references and printable claim summaries.
- Operational finance dashboard with income/expense recording, receivables/payables estimates and branch cash-drawer reconciliation.
- Organization-scoped chart of accounts, fiscal periods, balanced double-entry journals, posting locks and period-close controls.
- HR employee profiles and branch assignments, shift scheduling with overlap checks, attendance, reviewed leave requests, employee audit history and performance notes with branch sales explicitly labeled as non-employee-attributed.
- Drill-down management reports for sales, inventory, supplier invoices, finance entries, customers and laboratory jobs, with filtered CSV export.
- Dashboard aggregates from PostgreSQL, scoped to the signed-in user's access.
- CSV export and client-side filtering for loaded records.

Invoice printing uses the browser print dialog (including Save as PDF); automated email delivery and a configured mail provider are not included. The local PostgreSQL database reported all 47 migrations applied during the Stage 10 review; the deployed/production target has not been checked. PostgreSQL permission, migration/backfill, upload-access, receiving and concurrency tests must pass against an isolated test database before production use; this run skipped 7 PostgreSQL tests because `TEST_DATABASE_URL` was not configured. The Stage 9 management dashboard uses bounded recent samples; its report views also cap source records. Remaining gaps include employee self-service leave requests, employee document storage, employee-attributed sales KPIs, full bank-account reconciliation, purchase returns, and transfer in-transit valuation. Finance operating-result figures are not a substitute for posted accounting statements. Do not treat production readiness as approved until the gates in [the Stage 10 verification report](./docs/stage10-verification.md) are closed.

## Android My Workspace API

The Android employee app uses the production origin `https://loqman-optique.onrender.com` and the versioned mobile endpoints below. The app must use HTTPS and preserve the `loqman_session` HttpOnly cookie returned by `POST /api/auth/login` with a persistent OkHttp `CookieJar`; the login response does not issue a bearer token. Sign out with `POST /api/auth/logout`. Session lifetime, organization, branch, employee, and effective permissions are determined by the server.

- `GET /api/mobile/v1/me` — current user, linked active employee, home branch, allowed payment methods, roles and effective permissions.
- `GET /api/mobile/v1/workspace?q=...` — visible workflow task cards and notifications, filtered by authenticated employee, role, permissions and branch scope.
- `GET /api/mobile/v1/order-options` — active home-branch catalog with available stock, variants, payment methods, bank accounts, and active workflow templates.
- `GET /api/customers?q=...` and `POST /api/customers` — search/create customers. Android should omit `branchId`; the API assigns the linked employee's branch.
- `GET /api/prescriptions?customerId=...` and `POST /api/mobile/v1/prescriptions` — view/create prescriptions subject to prescription permissions. Prescription creation uses the employee's branch.
- `POST /api/prescription-attachments` — upload one prescription image/PDF with multipart field `file`; pass the returned `attachmentUrl` to prescription creation. This upload requires both prescription-view and customer-edit permission.
- `POST /api/mobile/v1/orders` and `GET /api/mobile/v1/orders/{id}` — create an idempotent order in the employee's branch and retrieve its permitted details.
- `PATCH /api/mobile/v1/workflow/stages/{stageId}` — execute an allowed workflow action; the server validates assignment, permission, readiness, required evidence and concurrency.
- `PATCH /api/mobile/v1/tasks/{taskId}` — approve an eligible task or record its completion, result and evidence.
- `POST /api/mobile/v1/orders/{id}/issues` — report an order issue.
- `POST /api/mobile/v1/orders/{id}/payments` — record an authorized invoice payment.
- `POST /api/mobile/v1/orders/{id}/transfers` and `PATCH /api/mobile/v1/transfers/{transferId}` — request, dispatch, receive, reject, return or cancel a branch transfer; manager authorization is required.
- `GET|POST /api/optical-orders/{id}/documents` — list/upload private order documents. Use multipart fields `documentKey`, `category`, `stageId`, and one or more `files`.
- `POST /api/optical-order-transfers/{id}/receipt-photo` — attach an optional transfer receipt image using multipart fields `receiptType` and `photo`.

Mobile API errors use `{ "error": { "code": "...", "message": "..." } }` for the new versioned routes. The app should localize known error codes and never display an untranslated server message when a translation exists. Existing customer, prescription and upload routes may still return their legacy `{ "error": "..." }` shape. Do not treat client-hidden buttons as authorization: server permission and branch checks remain authoritative. The mobile routes must be deployed before the Android app can call them in production.

## Useful commands

- `npm run dev` — local development
- `npm run typecheck` — TypeScript checks
- `npm run lint` — ESLint
- `npm run i18n:audit` — scan application source for untranslated UI and server messages; use `-- --strict` to fail when gaps remain
- `npm run build` — production build
- `npm run db:generate` — generate Prisma Client
- `npm run db:migrate` — create/apply a development migration
- `npm run db:deploy` — apply committed migrations
- `npm run db:seed` — seed initial organization and catalog categories
- `npm run db:bootstrap-admin` — one-time first-admin setup

See [INSTALLATION.md](./INSTALLATION.md), [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md), [PERMISSIONS.md](./PERMISSIONS.md), and [SECURITY.md](./SECURITY.md).

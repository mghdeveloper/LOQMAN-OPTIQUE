# Database schema

PostgreSQL is the source of truth. `prisma/schema.prisma` describes the current model, and every schema change must be captured in `prisma/migrations`.

The initial migration creates organization/legal-entity/branch relationships, scoped users and roles, permissions, sessions, account requests, audit records, customers and prescriptions, catalog products, branch inventory and movement ledger, suppliers, purchases, sales and payments, laboratory jobs, and expenses. The Operations migration adds optical catalog fields and variants, warehouses, branch administration fields, expanded supplier profiles, purchase-order items, and transfer workflows. The Operations completion migration adds variant sale/transfer lines, transfer lot allocations, supplier invoices/payments/ledger entries, inventory lots and counts, and barcode uniqueness. The Optical Sales completion migration adds prescription revisions/access history, customer timelines, optical order and payment records, lab job events, appointment scheduling, inspected return workflows, and insurance claim request tracking. The Management migration adds organization-scoped finance entries and cash sessions, chart-of-account/journal/fiscal-period records, attendance, leave requests, employee shifts and performance reviews, and extends employee contact/profile fields.

## Integrity and isolation

- UUID primary keys and foreign keys link the organization hierarchy.
- Customers, products, product categories, brands and suppliers are organization-scoped.
- Roles are scoped to an organization; permissions are reusable codes.
- Inventory balances identify branch, warehouse, product, and optional variant. A custom partial unique index protects base-product balances because PostgreSQL treats NULL values as distinct in ordinary unique indexes.
- Purchase-order organization IDs and inventory warehouse IDs are backfilled before becoming required. Existing branches receive a `MAIN` warehouse and existing balances are assigned to it.
- Sales use PostgreSQL decimal columns and a unique idempotency key.
- Sale, payment and inventory movements are written in one serializable transaction.
- Inventory lot depletion is FIFO and excludes expired lots; each batch-related stock movement is linked to its batch. Manual adjustments cannot reduce tracked lot or reserved quantities.
- Transfer dispatch stores source lot allocations; receipt recreates the corresponding destination lots without crediting dispatched stock twice.
- Inventory counts snapshot balance versions. Reconciliation is rejected if stock moved after the snapshot, or if a count would consume reserved or tracked-lot stock.
- Supplier ledger entries track receipts and payments; the completion migration backfills existing supplier balances as opening entries.
- Supplier invoice lines are limited to received, uninvoiced purchase quantities. Payments update both supplier and invoice balances transactionally.
- Product barcodes are unique within an organization; variant barcodes have a unique index. Barcode collision checks also cover the other catalog table.
- Product image URLs are stored as an optional JSON array; product creation accepts up to five HTTPS URLs.
- Account requests have a partial unique index preventing concurrent open requests for one email.
- Prescription data, revision snapshots and access events have dedicated tables. Current prescription values are snapshotted on optical orders so later prescription changes cannot alter an existing order.
- Customer timelines record sales, payments, prescriptions, orders, laboratory work, appointments, returns and insurance requests. Medical timeline fields remain permission-gated.
- Optical orders and laboratory jobs have auditable status events and preserve branch/employee assignments.
- Customer returns link to original sale lines and remain pending inspection until an authorized completion decision selects which lines may be restocked.
- Insurance claim requests track customer-provided paperwork against a sale; they store insurer, policy and claim references and do not upload insurer forms.
- Finance entries, cash sessions, cash movements, journals, attendance, leave, and performance reviews carry organization/branch scope and audit records through their server actions.
- Partial unique indexes ensure one OPEN cash session per branch and prevent duplicate base product inventory balances despite nullable variant IDs.
- Posted journal entries are treated as immutable by server actions; closing a fiscal period is blocked while draft entries remain.
- Employee profile changes preserve unrelated branch grants, and moving employees clears stale branch-manager references.

## Migration workflow

For development, change the Prisma schema and run `npm run db:migrate`, then commit the generated migration. Review data-preserving backfills before applying migrations that add required columns. For an environment with committed migrations, use `npm run db:deploy`. Never edit a deployed migration; create a new one instead.

PostgreSQL access must be configured locally with `DATABASE_URL`. A migration is not complete until `prisma migrate status` reports it applied successfully. The Management migration also adds a partial PostgreSQL index for one open cash drawer per branch, which Prisma's schema DSL does not express; retain this SQL index when reviewing future migrations.

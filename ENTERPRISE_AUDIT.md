# LOQMAN OPTIQUE Enterprise Audit

## Audit scope

Audited the PostgreSQL Prisma schema, migrations, server actions, inventory helpers, POS, purchasing, receiving, supplier payments, returns, accounting, permissions and UI entry points.

## Status summary

| Area | Status | Evidence |
|---|---|---|
| Product master data | PARTIAL | Product variants and optical JSON metadata exist; specialized supplier, origin and warranty fields were added, but frame/lens/contact-lens schemas are not yet typed into separate enforced models. |
| Supplier and procurement | PARTIAL | Supplier records, PO approval, receipts, invoices and payments exist. Supplier unit cost, currency, exchange rate, landed-cost fields and rejected/damaged receipt quantities were added. Three-way matching remains incomplete. |
| Landed cost | PARTIAL | Quantity-allocation landed cost fields and the pricing helper are implemented. Freight/import allocations are not yet exposed as persisted allocation records in the UI. |
| Inventory valuation | PARTIAL | Moving weighted-average cost and historical cost fields were added; existing batch stock uses FIFO for sale and transfer deduction. A valuation-policy model is not enforced across every pool. |
| Stock adjustments | PARTIAL | Count, damage, loss and optimistic adjustment workflows exist. Approval by a separate role is not yet enforced for every financial adjustment. |
| Pricing | PARTIAL | Server-side catalog prices and a centralized margin/markup/discount validator exist, but POS manual overrides and category/branch/customer price lists are not complete. |
| POS sale | PARTIAL | Duplicate keys, server-calculated prices/tax, partial payments, stock deduction and immutable sale snapshots are implemented. Lens package assembly and fully configurable lens options are not complete. |
| Laboratory | PARTIAL | Laboratory jobs and status history exist, but external supplier invoice cost uniqueness and internal/external costing require additional reconciliation controls. |
| Returns | PARTIAL | Inspection-controlled restocking and refund reversal exist; full credit-note and accounting reversals remain incomplete. |
| Accounting | PARTIAL | Double-entry journals, periods and posted-entry immutability exist. POS creates sale/COGS journals only when the configured accounts and open period exist. Purchase, payment and return journals are not yet fully automated. |
| Profitability | PARTIAL | Sale cost and gross-profit fields are available, but the report group does not yet calculate all branch/category/brand/supplier profitability views. |
| Multi-currency | PARTIAL | Sale, purchase, supplier invoice and supplier payment currency snapshots were added. Consolidated reporting and configurable exchange-rate maintenance remain incomplete. |
| Security | PARTIAL | Organization/branch permissions and audit logging exist. Cost visibility, refund, adjustment and override permissions need finer action-level separation. |
| Initial setup and branch activation | IMPLEMENTED WITH MANUAL TEST-SALE ATTESTATION | Persistent organization and branch checklists, branch lifecycle, readiness gates, approval/activation actions, user invitation states and permission scopes are enforced server-side. The test-sale step is an audited administrator attestation, not a synthetic posted sale. |

## Implemented corrections

- Added organization base currency and inventory valuation policy fields.
- Added inventory current-cost and total-value fields.
- Added inventory movement unit-cost and total-cost audit fields.
- Added purchase currency, exchange rate, freight, insurance, customs, other cost and discount fields.
- Added purchase-line supplier cost, landed cost and rejected/damaged quantities.
- Added sale paid, balance, discount, cost, currency and exchange snapshots.
- Added immutable sale-line original price, discount and cost snapshots.
- Added customer balances and updated them for partial sales and refunds.
- Added moving-weighted-average and landed-cost calculation helpers.
- Added server-side sale cost snapshots and optional sale/COGS double-entry journals.
- Added 2,100 Output Tax Payable to the standard chart initializer.
- Added migration backfills for historical sale, invoice, payment and inventory values.
- Added a Node test suite for landed cost, weighted average, margin/markup, gross profit and discount authorization.
- Added resumable organization/branch onboarding records with owners, timestamps, blockers and reviewer attribution.
- Added branch setup configuration for cash register, payment methods, invoice numbering, tax, pricing approval, opening inventory, accounting and operational validation.
- New branches start inactive; POS and standard optical/finance workflows require both active branch status and onboarding approval.
- Added least-privilege user invitation, branch-scoped assignment, suspension/deactivation with session revocation, and cashier privilege checks.
- Added separate purchasing, goods receipt, inventory adjustment, pricing, refund and branch-approval permissions; branch management no longer implies all-branch scope.
- Added activation checks against warehouses, manager/cashier access, products/prices, stock, cash/tax/invoice configuration, accounting and audit-recorded readiness validations.
- Dashboard now distinguishes setup, partial activation and operational mode, and hides sales KPIs until at least one authorized branch is active.

## Migrations

- `20270121140000_enterprise_cost_audit` — enterprise costing, snapshot and currency fields with historical backfills.
- `20270122120000_branch_onboarding` — persistent onboarding records, lifecycle states, least-privilege permission codes and legacy branch/user-state backfills.

## Automated tests

Executed with `npm run test`.

- 5 tests passed.
- Landed cost 120 MAD/unit.
- Moving weighted average 130 MAD/unit.
- Margin and markup formulas.
- Gross profit 170 MAD and 56.67 percent margin.
- Discount over authorization requires approval.
- Branch readiness blockers, optional supplier setup, active-manager assignment, cashier permission restrictions and activation-state gates.

No integration test database was available for concurrent POS or purchase workflows in this run. Final verification completed:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — 5 passed.
- `npm run build` — passed.
- `npx prisma migrate status` — database is up to date.

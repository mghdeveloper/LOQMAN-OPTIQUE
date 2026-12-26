# Stage 10 verification report

This report records checks actually performed in the local workspace. It is not a production sign-off.

## Current verification

| Check | Result | Evidence / limitation |
|---|---|---|
| Unit and non-PostgreSQL suite | Pass: 109 passed, 0 failed | `npm test`; 7 PostgreSQL tests skipped because `TEST_DATABASE_URL` is not configured. |
| TypeScript | Pass | `npm run typecheck` completed without diagnostics. |
| Production compilation | Pass | `npm run build` completed and generated routes. |
| Prisma schema validation | Pass | `npx prisma validate`. |
| Local migration status | Pass | `npx prisma migrate status`: 47 migrations, local database up to date. This does not verify a deployed target. |
| ESLint | Pass | `npm run lint` completed with no errors or warnings after fixing React ref access, effect initialization and JSX escaping. |
| Dependency audit | Fail / outstanding | `npm audit --omit=dev` reports 5 high findings through Prisma CLI/config dependencies. Fix requires a compatible patched Prisma line; the current registry has no matching Prisma 7 patch and Prisma 8 client/adapter packages were not available together. No forced major upgrade was made. |
| End-to-end / browser / mobile / RTL | Not run | No browser E2E harness is configured in this repository. |
| Production backup and restore | Not verified | No production database or backup credentials were supplied. Follow [production backup and recovery](./production-backup-recovery.md). |

## Defects discovered and corrected

- Full ESLint found render-path ref access in workspace toast handling, synchronous notification-permission state initialization, and an unescaped apostrophe in workflow configuration. These were corrected; full lint now passes.
- The project declared ESLint 10 while the installed Next.js ESLint plugins support ESLint through 9. The dev dependency was moved to ESLint 9 so the configured toolchain has compatible peer versions.
- Removed two stale unused symbols reported by ESLint.
- The dependency audit still reports five high findings in Prisma CLI/config transitive dependencies. They remain open because the available fix crosses the Prisma major and matching client/adapter releases are unavailable together in the current registry.

## Workflow stages and completion evidence

The source defines 22 distinct stage codes across its standard and hub-spoke profiles, while the Stage 10 request refers to 19 original stages. All 22 codes have a backend validation policy and the workflow test suite checks policy coverage. The system uses conditional dependencies, so not every code is instantiated for every order.

| Stage code | Completion evidence enforced by backend policy |
|---|---|
| ORDER_REGISTRATION | Valid customer, branch and item; persisted registration event. |
| DOCUMENT_PREPARATION | Required order documents, customer identity and prescription snapshot. |
| FRAME_REQUEST | Request and notes; procurement approval/receipt and reservation when procurement is used. |
| OUTBOUND_DELIVERY | Dispatch record and custody handover. |
| MAIN_BRANCH_RECEPTION | Dispatched transfer, inspection and custody receipt. |
| LENS_SPECS_FORWARD | Saved right/left prescription and lens characteristics, with confirmation notes. |
| LENS_SUPPLIER_ORDER | Approved supplier PO linked to each active lens requirement and adequate quantity. |
| LENS_VERIFICATION | Accepted receipt and verified specifications for every required lens. |
| LENS_PROCUREMENT | Organization/branch/supplier-matched PO, accepted receipt quantity and specs. |
| LAB_CUTTING_FITTING | Linked lab job and recorded cutting/fitting result. |
| ASSEMBLY | Linked lab job and assembly result. |
| FINAL_ASSEMBLY | Fit, cleanliness and pack-out evidence. |
| FINAL_QUALITY_CONTROL / FINAL_QC | Linked lab result, passing QC checks, authorized inspection and evidence. |
| RETURN_DELIVERY | Return dispatch and custody handover. |
| BRANCH_RECEPTION | Return receipt, physical inspection and custody confirmation. |
| INSURANCE_PROCESSING | Linked insurance request, paperwork and current outcome or authorized waiver. |
| ACCESSORIES | Pack applicable accessories or record an authorized not-required reason. |
| READY_FOR_CUSTOMER | All mandatory release, quality and financial requirements. |
| CUSTOMER_NOTIFICATION | Recorded contact method, time and employee. |
| CUSTOMER_DELIVERY / DELIVERED | Confirmed custody handover, release eligibility and full payment. |

## Mandatory scenario evidence

| Scenario | Verification status |
|---|---|
| A. Insurance parallel to lens procurement | Unit test confirms insurance can run after its own prerequisites in parallel with production. |
| B. Lens inspection needs actual inspection request | Lens QC and procurement unit tests exist; no end-to-end request/inspection run was performed. |
| C. Supplier ordering requires linked valid PO | Unit test rejects missing, unapproved, wrong-branch, duplicate-product and under-quantity PO records. PostgreSQL flow not run. |
| D. Partial supplier receipt | Not verified in Stage 10; requires the skipped PostgreSQL receiving tests and a dedicated test DB. |
| E. Selective insurance issue blocking | Unit test verifies issue impact blocks linked/affected tasks without globally blocking unrelated work. |
| F. Critical prescription mismatch | Prescription mismatch and selective issue impact have unit coverage; no full order-to-handover E2E scenario was run. |
| G. External physical correction remains unresolved | Issue lifecycle tests keep submitted/resolved work blocked pending independent verification. |
| H. Reporter cannot verify own issue | Backend rule exists, but a direct API authorization test was not run. |
| I. Reopen resolved issue with preserved history | Not covered by an executed test in this run. |
| J. Failed QC creates controlled rework | QC rejects failing checks; a complete rework/reinspection cycle was not run end to end. |
| K. Authorized optional accessory NOT_REQUIRED | Unit test verifies optional accessory does not block assembly; authorized reason path has no E2E run. |
| L. Unauthorized financial/quality API bypass | Permission helper tests passed; direct adversarial API tests were not run. |
| M. Template edits preserve existing order snapshot | Snapshot architecture exists; this exact regression was not verified by an executed test. |
| N. Concurrent receive/complete idempotency | PostgreSQL concurrency tests were skipped; not verified. |
| O. Handover requires payment and quality | Unit tests cover payment and notification gates; no full browser handover run was performed. |
| P. Supplier delay follow-up without unrelated blocking | SLA timer unit tests passed; supplier notification and independent-task continuation were not exercised end to end. |
| Q. Customer change triggers targeted revalidation | Not covered by an executed test in this run. |
| R. Damaged shipment exception | Custody path and discrepancy actions exist; damaged receipt transaction was not integration-tested. |
| S. Returns/warranty linked to original order | Existing data model/actions link records; this run did not execute a return/warranty integration test. |
| T. Active and waiting labor separation | Unit tests verify recorded session types and exclude open sessions from duration totals. |

## Production gates still open

1. Configure a dedicated PostgreSQL test database with `TEST_DATABASE_URL` (database name must include `test`) and run all 7 skipped tests, including branch isolation and concurrency cases.
2. Add browser E2E coverage for My Workspace roles, the 20 scenarios, responsive layouts and Arabic RTL.
3. Resolve the five high dependency findings with a compatible supported Prisma/client/adapter release, then rerun `npm audit`, tests and build.
4. Obtain an approved production backup, verify a restore in isolation, then review and apply migrations to the target through the deployment runbook.
5. Verify production private document storage, cron secrets and role/branch access using a staging deployment before release.

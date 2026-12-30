import assert from "node:assert/strict";
import test from "node:test";
import { BranchReadinessSnapshot, cashierPermissionsAreRestricted, collectBranchReadinessBlockers, getBranchSetupStepBlocker, isBranchOperational } from "../lib/onboarding-readiness";

const readyBranch: BranchReadinessSnapshot = {
  branchExists: true,
  hasAddress: true,
  hasWarehouse: true,
  hasManager: true,
  hasActiveManager: true,
  hasSupplier: false,
  hasProducts: true,
  pricingApproved: true,
  hasOpeningStock: true,
  openingInventoryApproved: true,
  hasCashRegister: true,
  hasPaymentMethods: true,
  hasInvoiceConfiguration: true,
  hasTaxConfiguration: true,
  hasAccountingConfiguration: true,
  hasActiveCashier: true,
  hasIntegrationValidation: true,
  hasTestSaleValidation: true,
};

test("ready branch has no activation blockers when suppliers are optional", () => {
  assert.deepEqual(collectBranchReadinessBlockers(readyBranch), []);
});

test("activation requires approved opening inventory and cashier permissions", () => {
  const blockers = collectBranchReadinessBlockers({
    ...readyBranch,
    openingInventoryApproved: false,
    hasActiveCashier: false,
  });
  assert.ok(blockers.some((blocker) => /Approve the recorded opening inventory/.test(blocker)));
  assert.ok(blockers.some((blocker) => /branch-scoped cashier/.test(blocker)));
});

test("branch manager must have an active user account", () => {
  const blockers = collectBranchReadinessBlockers({ ...readyBranch, hasActiveManager: false });
  assert.ok(blockers.some((blocker) => /manager needs an active user account/.test(blocker)));
});

test("ready branch setup steps have no blocker", () => {
  assert.equal(getBranchSetupStepBlocker("branch_created", readyBranch), null);
  assert.equal(getBranchSetupStepBlocker("warehouse", readyBranch), null);
});

test("branch setup reports a specific requirement and leaves unknown steps unclassified", () => {
  assert.equal(getBranchSetupStepBlocker("branch_created", { ...readyBranch, hasAddress: false }), "Add a branch address.");
  assert.equal(getBranchSetupStepBlocker("cash_configuration", { ...readyBranch, hasCashRegister: false }), "Configure a named cash register.");
  assert.equal(getBranchSetupStepBlocker("management_users", { ...readyBranch, hasActiveCashier: false }), "Invite and activate a branch-scoped cashier with POS access.");
  assert.equal(getBranchSetupStepBlocker("management_users", readyBranch), null);
  assert.equal(getBranchSetupStepBlocker("future_step", readyBranch), undefined);
});

test("cashier can use POS without procurement or stock privileges", () => {
  assert.equal(cashierPermissionsAreRestricted(["view_products", "create_customers", "view_customers", "create_sales", "view_sales"]), true);
  assert.equal(cashierPermissionsAreRestricted(["create_sales", "create_purchase_orders"]), false);
  assert.equal(cashierPermissionsAreRestricted(["create_sales", "manage_inventory"]), false);
});

test("branch operations require both active status and onboarding approval", () => {
  assert.equal(isBranchOperational("ACTIVE", "ACTIVE"), true);
  assert.equal(isBranchOperational("ACTIVE", "APPROVED"), false);
  assert.equal(isBranchOperational("INACTIVE", "ACTIVE"), false);
});

test("single-staff branch mode gives a specific manager POS blocker when missing", () => {
  const singleStaffMissingPos: BranchReadinessSnapshot = {
    ...readyBranch,
    singleStaffManagerCashier: true,
    hasActiveCashier: false,
  };
  assert.equal(
    getBranchSetupStepBlocker("management_users", singleStaffMissingPos),
    "Give the assigned branch manager POS access (create_sales) for single-staff setup.",
  );
  assert.equal(
    getBranchSetupStepBlocker("access_control", singleStaffMissingPos),
    "Give the assigned branch manager POS access (create_sales) for single-staff setup.",
  );
  assert.ok(
    collectBranchReadinessBlockers(singleStaffMissingPos).some((b) => /single-staff setup/.test(b)),
  );
  assert.deepEqual(
    collectBranchReadinessBlockers({ ...readyBranch, singleStaffManagerCashier: true, hasActiveCashier: true }),
    [],
  );
});

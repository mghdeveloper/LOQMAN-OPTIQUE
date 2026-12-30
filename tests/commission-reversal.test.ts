import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCommissionAmount,
  computeCommissionReversal,
  computePayrollEntryNetPay,
} from "../lib/commission-math";

test("computes commission on net revenue excluding tax", () => {
  assert.equal(computeCommissionAmount("1000.00", "5").toFixed(2), "50.00");
  assert.equal(computeCommissionAmount("0.00", "5").toFixed(2), "0.00");
  assert.equal(computeCommissionAmount("1000.00", "0").toFixed(2), "0.00");
});

test("reverses commission proportionally on refunds and never produces positive reversal", () => {
  assert.equal(computeCommissionReversal({ refundedNetExclTax: "400.00", commissionRatePercent: "5" }).toFixed(2), "-20.00");
  assert.equal(computeCommissionReversal({ refundedNetExclTax: "0.00", commissionRatePercent: "5" }).toFixed(2), "0.00");
  assert.equal(computeCommissionReversal({ refundedNetExclTax: "-50.00", commissionRatePercent: "5" }).toFixed(2), "0.00");
});

test("computes payroll entry net pay with base, bonus, commission reversals, and deductions", () => {
  assert.equal(
    computePayrollEntryNetPay({
      baseSalary: "5000.00",
      bonusAmount: "500.00",
      commissionAmount: "180.00",
      deductionAmount: "200.00",
    }).toFixed(2),
    "5480.00",
  );
  assert.equal(
    computePayrollEntryNetPay({
      baseSalary: "5000.00",
      bonusAmount: "0.00",
      commissionAmount: "-20.00",
      deductionAmount: "0.00",
    }).toFixed(2),
    "4980.00",
  );
});

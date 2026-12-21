import test from "node:test";
import assert from "node:assert/strict";
import { getInvoicePaymentStatus } from "../lib/invoice-status";

test("overdue status requires an outstanding balance and a due date before today", () => {
  assert.equal(getInvoicePaymentStatus({ status: "UNPAID", balance: "20.00", paid: "0", dueAt: "2025-01-01" }, "2025-01-02"), "OVERDUE");
  assert.equal(getInvoicePaymentStatus({ status: "UNPAID", balance: "20.00", paid: "0", dueAt: "2025-01-02" }, "2025-01-02"), "UNPAID");
  assert.equal(getInvoicePaymentStatus({ status: "UNPAID", balance: "0", paid: "20.00", dueAt: "2025-01-01" }, "2025-01-02"), "PAID");
  assert.equal(getInvoicePaymentStatus({ status: "REFUNDED", balance: "0", paid: "0", dueAt: "2025-01-01" }, "2025-01-02"), "REFUNDED");
});

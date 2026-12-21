import assert from "node:assert/strict";
import test from "node:test";
import { currencyToMinorUnits, sumPositivePaymentMinorUnits } from "../lib/invoice-payment";

test("split invoice payments sum exactly in minor currency units", () => {
  const amount = sumPositivePaymentMinorUnits(["200", "300.01", "0.99"]);
  assert.equal(amount, 50100n);
});

test("invoice payment parsing rejects zero, excess precision, and oversized amounts", () => {
  assert.throws(() => sumPositivePaymentMinorUnits(["0.00"]), /greater than zero/);
  assert.throws(() => currencyToMinorUnits("10.001"), /valid payment amount/);
  assert.throws(() => currencyToMinorUnits("1000000000000.00"), /valid payment amount/);
});

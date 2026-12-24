import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { resolveInsuranceTaxAmount } from "../lib/insurance-tax";

test("insurance tax resolves to configured amount when enabled", () => {
  assert.equal(
    resolveInsuranceTaxAmount({ enabled: true, configuredAmount: new Prisma.Decimal("50.00") }).toFixed(2),
    "50.00",
  );
  assert.equal(
    resolveInsuranceTaxAmount({ enabled: true, configuredAmount: "75.5" }).toFixed(2),
    "75.50",
  );
});

test("insurance tax resolves to zero when disabled or non-positive", () => {
  assert.equal(
    resolveInsuranceTaxAmount({ enabled: false, configuredAmount: new Prisma.Decimal("50.00") }).toFixed(2),
    "0.00",
  );
  assert.equal(
    resolveInsuranceTaxAmount({ enabled: true, configuredAmount: "0" }).toFixed(2),
    "0.00",
  );
  assert.equal(
    resolveInsuranceTaxAmount({ enabled: true, configuredAmount: "-10" }).toFixed(2),
    "0.00",
  );
});

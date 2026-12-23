import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { priceOpticalInvoiceLines } from "../lib/optical-invoice";

test("optical invoice pricing applies tax and line rounding with decimal arithmetic", () => {
  const invoice = priceOpticalInvoiceLines([
    {
      productId: null,
      variantId: null,
      description: "Custom fitting",
      sku: null,
      quantity: 1,
      unitPrice: new Prisma.Decimal("0.03"),
      taxRate: new Prisma.Decimal("20"),
      unitCostSnapshot: new Prisma.Decimal("0"),
    },
    {
      productId: "product-id",
      variantId: null,
      description: "Lens pair",
      sku: "LENS-PAIR",
      quantity: 2,
      unitPrice: new Prisma.Decimal("19.99"),
      taxRate: new Prisma.Decimal("20"),
      unitCostSnapshot: new Prisma.Decimal("7.50"),
    },
  ]);

  assert.equal(invoice.subtotal.toFixed(2), "40.01");
  assert.equal(invoice.tax.toFixed(2), "8.01");
  assert.equal(invoice.total.toFixed(2), "48.02");
  assert.equal(invoice.items[0].taxAmount.toFixed(2), "0.01");
  assert.equal(invoice.items[1].costSnapshot.toFixed(2), "15.00");
});

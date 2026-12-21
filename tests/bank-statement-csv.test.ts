import assert from "node:assert/strict";
import test from "node:test";
import { parseBankStatementCsv } from "../lib/bank-statement-csv";

test("parses quoted comma-delimited statements with a UTF-8 BOM", () => {
  const rows = parseBankStatementCsv('\uFEFFDate,Amount,Description,Reference\r\n2026-12-20,"1,234.56","POS, deposit",TX-1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].occurredAt.toISOString(), "2026-12-20T00:00:00.000Z");
  assert.equal(rows[0].amount.toFixed(2), "1234.56");
  assert.equal(rows[0].description, "POS, deposit");
  assert.equal(rows[0].reference, "TX-1");
});

test("parses semicolon-delimited European amounts and localized dates", () => {
  const rows = parseBankStatementCsv("Date operation;Montant;Libelle;Ref\n21/12/2026;1.234,56;Virement entrant;A-2\n22/12/2026;-20,50;Frais bancaires;");
  assert.equal(rows[0].amount.toFixed(2), "1234.56");
  assert.equal(rows[0].occurredAt.toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(rows[1].amount.toFixed(2), "-20.50");
  assert.equal(rows[1].reference, null);
});

test("parses repeated thousands separators without treating them as decimal places", () => {
  const rows = parseBankStatementCsv("Date;Amount;Description\n2026-12-21;1.234.567;Deposit\n2026-12-22;1.234.567,89;Deposit");
  assert.equal(rows[0].amount.toFixed(2), "1234567.00");
  assert.equal(rows[1].amount.toFixed(2), "1234567.89");
});

test("rejects malformed, ambiguous, and invalid statement rows instead of partially importing", () => {
  assert.throws(() => parseBankStatementCsv("date;amount;memo text\n2026-12-21;5;Deposit"), /needs date, amount, and description/);
  assert.throws(() => parseBankStatementCsv("date,amount,description\n2026-02-30,5,Deposit"), /Invalid date/);
  assert.throws(() => parseBankStatementCsv('date,amount,description\n2026-12-21,5,"unclosed'), /Unclosed quoted field/);
  assert.throws(() => parseBankStatementCsv("date,amount,description\n2026-12-21,5.5556,Deposit"), /decimal places/);
  assert.throws(() => parseBankStatementCsv("date;amount;description\n2026-12-21;1234,567;Deposit"), /decimal places/);
});

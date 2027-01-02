import assert from "node:assert/strict";
import test from "node:test";
import { branchDatasetNotification, getMobileLanguage, localizeReconciliationNote } from "../lib/mobile-language";

test("selects the first supported Accept-Language value", () => {
  assert.equal(getMobileLanguage(new Request("https://example.com", {
    headers: { "Accept-Language": "ar, en;q=0.7" },
  })), "ar");
  assert.equal(getMobileLanguage(new Request("https://example.com", {
    headers: { "Accept-Language": "fr-CA, ar;q=0.7" },
  })), "fr");
  assert.equal(getMobileLanguage(new Request("https://example.com")), "en");
});

test("localizes reconciliation notes and preserves English defaults", () => {
  const note = "Missing branch sales entry";
  assert.equal(localizeReconciliationNote(note, "ar"), "لم يتم تسجيل مبيعات الفرع");
  assert.equal(localizeReconciliationNote(note, "fr"), "Saisie des ventes de l’agence manquante");
  assert.equal(localizeReconciliationNote(note, "en"), note);
});

test("localizes new branch invoice and previous-payment push content", () => {
  assert.deepEqual(branchDatasetNotification("en", "Casablanca", "104", "branch"), {
    title: "New branch invoice",
    body: "Casablanca · Invoice #104",
  });
  assert.deepEqual(branchDatasetNotification("fr", "Casablanca", "104", "branch"), {
    title: "Nouvelle facture d’agence",
    body: "Casablanca · Facture n° 104",
  });
  assert.deepEqual(branchDatasetNotification("ar", "Casablanca", "104", "branch"), {
    title: "فاتورة جديدة من الفرع",
    body: "Casablanca · الفاتورة رقم 104",
  });
  assert.deepEqual(branchDatasetNotification("ar", "Casablanca", "104", "branch_old_balance"), {
    title: "تم تسجيل دفعة فاتورة سابقة",
    body: "Casablanca · الفاتورة السابقة رقم 104",
  });
});

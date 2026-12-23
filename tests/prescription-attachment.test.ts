import assert from "node:assert/strict";
import test from "node:test";
import { prescriptionAttachmentUrlSchema } from "../lib/prescription-attachment";

test("prescription attachment accepts an empty optional value without throwing", () => {
  assert.deepEqual(prescriptionAttachmentUrlSchema.safeParse(""), { success: true, data: "" });
});

test("prescription attachment accepts secure URLs and uploaded documents only", () => {
  assert.equal(prescriptionAttachmentUrlSchema.safeParse("https://example.com/prescription.pdf").success, true);
  assert.equal(prescriptionAttachmentUrlSchema.safeParse("/api/prescription-attachments/123e4567-e89b-42d3-a456-426614174000.pdf").success, true);
  assert.equal(prescriptionAttachmentUrlSchema.safeParse("http://example.com/prescription.pdf").success, false);
  assert.equal(prescriptionAttachmentUrlSchema.safeParse("not a url").success, false);
});

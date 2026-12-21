import assert from "node:assert/strict";
import test from "node:test";
import { detectProductImageExtension, isStoredProductImageUrl } from "../lib/product-images";

test("detects only supported image formats whose file signatures match their MIME type", () => {
  assert.equal(detectProductImageExtension("image/jpeg", Uint8Array.from([0xff, 0xd8, 0xff])), "jpg");
  assert.equal(detectProductImageExtension("image/png", Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "png");
  assert.equal(detectProductImageExtension("image/webp", Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), "webp");
  assert.equal(detectProductImageExtension("image/png", Uint8Array.from([0xff, 0xd8, 0xff])), null);
  assert.equal(detectProductImageExtension("image/svg+xml", new Uint8Array([0x3c, 0x73, 0x76, 0x67])), null);
});

test("accepts only safe, generated product-image URLs", () => {
  assert.equal(isStoredProductImageUrl("/api/product-images/123e4567-e89b-42d3-a456-426614174000.jpg"), true);
  assert.equal(isStoredProductImageUrl("/api/product-images/../../secret.jpg"), false);
  assert.equal(isStoredProductImageUrl("https://example.com/image.jpg"), false);
});

import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  detectProductImageExtension,
  getStoredProductImageFilename,
  isStoredProductImageUrl,
  PRODUCT_IMAGE_MAX_COUNT,
  PRODUCT_IMAGE_MAX_FILE_SIZE,
  PRODUCT_IMAGE_MAX_TOTAL_SIZE,
  PRODUCT_IMAGE_MIME_TYPES,
} from "@/lib/product-images";

const organizationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const supportedMimeTypes: ReadonlySet<string> = new Set(PRODUCT_IMAGE_MIME_TYPES);

export class ProductImageUploadError extends Error {}

function getOrganizationDirectory(organizationId: string) {
  if (!organizationIdPattern.test(organizationId)) throw new Error("Invalid organization identifier for product image storage.");
  const root = resolve(/*turbopackIgnore: true*/ process.env.PRODUCT_IMAGE_STORAGE_DIR?.trim() || join(process.cwd(), "data", "product-images"));
  return join(/*turbopackIgnore: true*/ root, organizationId);
}

export async function storeProductImages(organizationId: string, files: File[]) {
  if (files.length < 1 || files.length > PRODUCT_IMAGE_MAX_COUNT) {
    throw new ProductImageUploadError(`Choose between 1 and ${PRODUCT_IMAGE_MAX_COUNT} images.`);
  }
  const totalSize = files.reduce((total, file) => total + file.size, 0);
  if (totalSize > PRODUCT_IMAGE_MAX_TOTAL_SIZE) {
    throw new ProductImageUploadError("The total upload size cannot exceed 16 MB.");
  }

  const prepared = await Promise.all(files.map(async (file) => {
    if (!supportedMimeTypes.has(file.type)) {
      throw new ProductImageUploadError("Use JPEG, PNG, or WebP images only.");
    }
    if (!file.size || file.size > PRODUCT_IMAGE_MAX_FILE_SIZE) {
      throw new ProductImageUploadError("Each image must be smaller than 4 MB.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extension = detectProductImageExtension(file.type, bytes);
    if (!extension) throw new ProductImageUploadError("The file contents do not match a supported image format.");
    return { bytes, extension };
  }));

  const directory = getOrganizationDirectory(organizationId);
  await mkdir(/*turbopackIgnore: true*/ directory, { recursive: true });
  const imageUrls: string[] = [];
  try {
    for (const image of prepared) {
      const filename = `${randomUUID()}.${image.extension}`;
      await writeFile(join(/*turbopackIgnore: true*/ directory, filename), image.bytes, { flag: "wx", mode: 0o640 });
      imageUrls.push(`/api/product-images/${filename}`);
    }
  } catch (error) {
    for (const imageUrl of imageUrls) {
      const filename = getStoredProductImageFilename(imageUrl);
      if (filename) await rm(join(/*turbopackIgnore: true*/ directory, filename), { force: true });
    }
    throw error;
  }
  return imageUrls;
}

export async function readProductImage(organizationId: string, filename: string) {
  const imageUrl = `/api/product-images/${filename}`;
  if (!isStoredProductImageUrl(imageUrl)) return null;
  const extension = filename.split(".").pop();
  const contentType = extension === "jpg" ? "image/jpeg" : extension === "png" ? "image/png" : "image/webp";
  try {
    const bytes = await readFile(join(/*turbopackIgnore: true*/ getOrganizationDirectory(organizationId), filename));
    return { bytes: new Uint8Array(bytes), contentType };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

export async function deleteProductImages(organizationId: string, imageUrls: string[]) {
  const directory = getOrganizationDirectory(organizationId);
  for (const imageUrl of imageUrls) {
    const filename = getStoredProductImageFilename(imageUrl);
    if (filename) await rm(join(/*turbopackIgnore: true*/ directory, filename), { force: true });
  }
}

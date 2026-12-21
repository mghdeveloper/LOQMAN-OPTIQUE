import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const FINANCE_DOCUMENT_MAX_FILE_SIZE = 5 * 1024 * 1024;
export const FINANCE_DOCUMENT_MAX_FILES = 5;
export const FINANCE_DOCUMENT_MAX_ENTRY_FILES = 10;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const storedKeyPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/i;
const allowedTypes = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export class FinanceDocumentUploadError extends Error {}

function getOrganizationDirectory(organizationId: string) {
  if (!uuidPattern.test(organizationId)) throw new Error("Invalid organization identifier for finance document storage.");
  const root = resolve(/*turbopackIgnore: true*/ process.env.FINANCE_DOCUMENT_STORAGE_DIR?.trim() || join(process.cwd(), "data", "finance-documents"));
  return join(/*turbopackIgnore: true*/ root, organizationId);
}

function detectExtension(mediaType: string, bytes: Uint8Array) {
  if (mediaType === "application/pdf" && bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return "pdf";
  if (mediaType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (mediaType === "image/png" && bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) return "png";
  if (mediaType === "image/webp" && bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

export function sanitizeFinanceDocumentName(name: string) {
  return name.replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "finance-document";
}

export async function storeFinanceDocument(organizationId: string, file: File) {
  if (file.size < 1 || file.size > FINANCE_DOCUMENT_MAX_FILE_SIZE) {
    throw new FinanceDocumentUploadError("Each document must be smaller than 5 MB.");
  }
  if (!allowedTypes.has(file.type)) {
    throw new FinanceDocumentUploadError("Use PDF, JPEG, PNG, or WebP documents only.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = detectExtension(file.type, bytes);
  if (!extension) throw new FinanceDocumentUploadError("The file contents do not match the selected document type.");

  const storageKey = `${randomUUID()}.${extension}`;
  const directory = getOrganizationDirectory(organizationId);
  await mkdir(/*turbopackIgnore: true*/ directory, { recursive: true });
  await writeFile(join(/*turbopackIgnore: true*/ directory, storageKey), bytes, { flag: "wx", mode: 0o640 });
  return {
    storageKey,
    originalName: sanitizeFinanceDocumentName(file.name),
    mediaType: file.type,
    byteSize: bytes.byteLength,
  };
}

export async function readFinanceDocument(organizationId: string, storageKey: string) {
  if (!storedKeyPattern.test(storageKey)) return null;
  try {
    const bytes = await readFile(join(/*turbopackIgnore: true*/ getOrganizationDirectory(organizationId), storageKey));
    return new Uint8Array(bytes);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

export async function removeFinanceDocument(organizationId: string, storageKey: string) {
  if (!storedKeyPattern.test(storageKey)) throw new Error("Invalid finance document storage key.");
  await rm(join(/*turbopackIgnore: true*/ getOrganizationDirectory(organizationId), storageKey), { force: true });
}

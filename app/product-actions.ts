"use server";

import { randomBytes } from "node:crypto";
import { ProductMasterDataKind, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { deleteProductImages, readProductImage } from "@/lib/product-image-storage";
import { getStoredProductImageFilename, isStoredProductImageUrl } from "@/lib/product-images";
import { getProductFields, PRODUCT_MASTER_KINDS, PRODUCT_TYPES, validateProductAttributes } from "@/lib/product-catalog";

const optionalUuid = z.union([z.uuid(), z.literal("")]).optional();
const productImageUrlSchema = z.string().max(2048).refine((value) => {
  if (isStoredProductImageUrl(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Use HTTPS image URLs or upload an image.");
const productInputSchema = z.object({
  id: optionalUuid,
  name: z.string().trim().min(2).max(160),
  nameAr: z.string().trim().max(160).optional(),
  nameFr: z.string().trim().max(160).optional(),
  sku: z.string().trim().min(2).max(50).transform((value) => value.toUpperCase()),
  barcode: z.string().trim().max(80).optional(),
  productType: z.enum(["UNCLASSIFIED", ...PRODUCT_TYPES.map(({ code }) => code)]),
  lensSourcingType: z.enum(["FINISHED_STOCK", "SEMI_FINISHED", "CUSTOM_MADE"]).or(z.literal("")),
  lensProcessingFee: z.union([z.literal(""), z.coerce.number().finite().min(0).max(999999999)]),
  lensProcessingCost: z.union([z.literal(""), z.coerce.number().finite().min(0).max(999999999)]),
  categoryId: optionalUuid,
  brandId: optionalUuid,
  manufacturerId: optionalUuid,
  supplierId: optionalUuid,
  model: z.string().trim().max(100).optional(),
  description: z.string().trim().max(1000).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  purchaseCost: z.coerce.number().finite().min(0).max(999999999),
  retailPrice: z.coerce.number().finite().min(0).max(999999999),
  wholesalePrice: z.union([z.coerce.number().finite().min(0).max(999999999), z.literal("")]).optional(),
  minimumPrice: z.union([z.coerce.number().finite().min(0).max(999999999), z.literal("")]).optional(),
  taxRate: z.coerce.number().finite().min(0).max(100),
  imageUrls: z.array(productImageUrlSchema).max(5),
  attributes: z.record(z.string(), z.string()),
  componentFrameProductId: optionalUuid,
  componentFrameCost: z.string().max(20).optional(),
  componentLensCost: z.string().max(20).optional(),
});

export type SaveProductInput = z.input<typeof productInputSchema>;

const allFields = new Map(
  PRODUCT_TYPES.flatMap(({ code }) => getProductFields(code).map((field) => [`${code}:${field.key}`, field] as const)),
);

function isValuePresent(value: string | undefined) {
  return value !== undefined && value.trim() !== "";
}

export async function saveProductAction(input: SaveProductInput) {
  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the product details." };
  const data = parsed.data;
  if (!(data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE") && data.retailPrice <= 0) {
    return { error: "Enter a retail price greater than zero for fixed price products." };
  }
  if (data.productType === "OPHTHALMIC_LENS" && !data.lensSourcingType) return { error: "Select a lens fulfillment source for this family." };
  const user = await requirePermission("manage_products");
  await requirePermission("manage_prices");
  for (const imageUrl of data.imageUrls) {
    const filename = getStoredProductImageFilename(imageUrl);
    if (filename && !(await readProductImage(user.organizationId, filename))) {
      return { error: "One or more uploaded product images are missing. Upload them again before saving." };
    }
  }
  const prisma = getPrisma();
  const organization = await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } });
  if (!organization) return { error: "Organization not found." };

  const attributeValidation = validateProductAttributes(
    data.productType,
    data.attributes,
    data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE" ? ["lensType"] : [],
  );
  if ("error" in attributeValidation) return { error: attributeValidation.error };
  const { optionIds, numberValues, booleanValues } = attributeValidation;

  const existingProduct = data.id
    ? await prisma.product.findFirst({
      where: { id: data.id, organizationId: user.organizationId },
      select: {
        categoryId: true,
        brandId: true,
        supplierId: true,
        manufacturerMasterDataId: true,
        images: true,
        attributes: { select: { masterDataId: true } },
      },
    })
    : null;
  if (data.id && !existingProduct) return { error: "Product not found in your organization." };
  const existingMasterIds = new Set([
    existingProduct?.manufacturerMasterDataId,
    ...(existingProduct?.attributes.map((attribute) => attribute.masterDataId) ?? []),
  ].filter((id): id is string => Boolean(id)));

  if (data.brandId) {
    const brand = await prisma.brand.findFirst({
      where: { id: data.brandId, organizationId: user.organizationId, OR: [{ isActive: true }, ...(data.brandId === existingProduct?.brandId ? [{ id: data.brandId }] : [])] },
      select: { id: true },
    });
    if (!brand) return { error: "Choose an active brand in this organization." };
  }
  if (data.categoryId) {
    const category = await prisma.productCategory.findFirst({
      where: { id: data.categoryId, organizationId: user.organizationId, OR: [{ isActive: true }, ...(data.categoryId === existingProduct?.categoryId ? [{ id: data.categoryId }] : [])] },
      select: { id: true },
    });
    if (!category) return { error: "Choose an active category in this organization." };
  }

  if (data.supplierId) {
    const supplier = await prisma.supplier.findFirst({
      where: { id: data.supplierId, organizationId: user.organizationId, OR: [{ status: "ACTIVE" }, ...(data.supplierId === existingProduct?.supplierId ? [{ id: data.supplierId }] : [])] },
      select: { id: true },
    });
    if (!supplier) return { error: "Choose an active supplier in this organization." };
  }

  const requiredOptionIds = [...optionIds.entries()];
  if (data.manufacturerId) requiredOptionIds.push([data.manufacturerId, "MANUFACTURER"]);
  const uniqueOptionIds = new Map(requiredOptionIds);
  if (uniqueOptionIds.size) {
    const options = await prisma.productMasterData.findMany({
      where: {
        id: { in: [...uniqueOptionIds.keys()] },
        organizationId: user.organizationId,
        OR: [{ isActive: true }, { id: { in: [...existingMasterIds] } }],
      },
      select: { id: true, kind: true },
    });
    if (options.length !== uniqueOptionIds.size || options.some((option) => uniqueOptionIds.get(option.id) !== option.kind)) {
      return { error: "One or more selected catalog values are inactive or belong to another field." };
    }
  }

  if (data.componentFrameProductId) {
    const frame = await prisma.product.findFirst({
      where: { id: data.componentFrameProductId, organizationId: user.organizationId, status: "ACTIVE", productType: { in: ["OPTICAL_FRAME", "SUNGLASSES"] } },
      select: { id: true },
    });
    if (data.productType !== "COMPLETE_PRESCRIPTION_GLASSES" || !frame) return { error: "Choose an active frame in this organization for the complete eyewear bundle." };
  }

  const inventoryTracked = data.productType !== "OPTICAL_SERVICE" &&
    !(data.productType === "OPHTHALMIC_LENS" && data.attributes.madeToOrder === "true") &&
    !(data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE") &&
    data.productType !== "COMPLETE_PRESCRIPTION_GLASSES";
  for (const [label, raw] of [["frame component cost", data.componentFrameCost], ["lens component cost", data.componentLensCost]] as const) {
    if (raw && (!Number.isFinite(Number(raw)) || Number(raw) < 0 || Number(raw) > 999999999)) return { error: `Enter a valid ${label}.` };
  }
  const purchaseCost = data.productType === "OPTICAL_SERVICE"
    ? new Prisma.Decimal(data.purchaseCost || 0)
    : data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE"
      ? new Prisma.Decimal(0)
      : new Prisma.Decimal(data.purchaseCost);

  try {
    const productId = await prisma.$transaction(async (tx) => {
      const productData = {
        organizationId: user.organizationId,
        name: data.name,
        nameAr: data.nameAr || null,
        nameFr: data.nameFr || null,
        sku: data.sku,
        barcode: data.barcode || null,
        productType: data.productType,
        productKind: data.productType === "OPTICAL_SERVICE" ? "SERVICE" : data.productType === "COMPLETE_PRESCRIPTION_GLASSES" ? "BUNDLE" : "PHYSICAL",
        inventoryTracked,
        currencyCode: organization.baseCurrencyCode,
        lensSourcingType: data.productType === "OPHTHALMIC_LENS" ? data.lensSourcingType || null : null,
        lensProcessingFee: data.lensProcessingFee === "" ? null : new Prisma.Decimal(data.lensProcessingFee),
        lensProcessingCost: data.lensProcessingCost === "" ? null : new Prisma.Decimal(data.lensProcessingCost),
        supplierId: data.supplierId || null,
        manufacturerMasterDataId: data.manufacturerId || null,
        manufacturer: null as string | null,
        countryOfOrigin: null as string | null,
        warranty: null as string | null,
        model: data.model || null,
        description: data.description || null,
        images: data.imageUrls.length ? data.imageUrls : Prisma.JsonNull,
        categoryId: data.categoryId || null,
        brandId: data.brandId || null,
        purchaseCost,
        retailPrice: data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE" ? new Prisma.Decimal(0) : new Prisma.Decimal(data.retailPrice),
        wholesalePrice: data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE" || data.wholesalePrice === "" || data.wholesalePrice === undefined ? null : new Prisma.Decimal(data.wholesalePrice),
        minimumPrice: data.productType === "OPHTHALMIC_LENS" && data.lensSourcingType === "CUSTOM_MADE" || data.minimumPrice === "" || data.minimumPrice === undefined ? null : new Prisma.Decimal(data.minimumPrice),
        taxRate: new Prisma.Decimal(data.taxRate),
        status: data.status,
      };
      const manufacturer = data.manufacturerId
        ? await tx.productMasterData.findFirst({ where: { id: data.manufacturerId, organizationId: user.organizationId }, select: { name: true } })
        : null;
      productData.manufacturer = manufacturer?.name ?? null;
      const countryId = data.attributes.countryOfOrigin;
      const warrantyId = data.attributes.warranty;
      const [country, warranty] = await Promise.all([
        countryId ? tx.productMasterData.findFirst({ where: { id: countryId, organizationId: user.organizationId }, select: { name: true } }) : null,
        warrantyId ? tx.productMasterData.findFirst({ where: { id: warrantyId, organizationId: user.organizationId }, select: { name: true } }) : null,
      ]);
      productData.countryOfOrigin = country?.name ?? null;
      productData.warranty = warranty?.name ?? data.attributes.warrantyConditions ?? null;

      let productId = data.id || "";
      if (productId) {
        const existing = await tx.product.findFirst({
          where: { id: productId, organizationId: user.organizationId },
          select: { id: true },
        });
        if (!existing) throw new Error("Product not found in your organization.");
        if (!inventoryTracked) {
          const stock = await tx.inventoryBalance.aggregate({ where: { productId, onHand: { gt: 0 } }, _sum: { onHand: true } });
          if ((stock._sum.onHand ?? 0) > 0) throw new Error("This product has stock on hand. Resolve its inventory before changing it to a non-stock product.");
        }
        await tx.product.update({ where: { id: productId }, data: productData });
      } else {
        const product = await tx.product.create({ data: productData, select: { id: true } });
        productId = product.id;
      }

      for (const [key, rawValue] of Object.entries(data.attributes)) {
        if (!isValuePresent(rawValue)) continue;
        const field = [...allFields.entries()].find(([, candidate]) => candidate.key === key)?.[1];
        if (!field) continue;
        const attribute = {
          textValue: field.control === "text" ? rawValue.trim() : null,
          numberValue: field.control === "number" ? new Prisma.Decimal(numberValues[key]) : null,
          booleanValue: field.control === "boolean" ? booleanValues[key] : null,
          masterDataId: field.control === "master" ? rawValue : null,
        };
        await tx.productAttribute.upsert({
          where: { productId_key: { productId, key } },
          create: { productId, key, ...attribute },
          update: attribute,
        });
      }

      if (data.productType === "COMPLETE_PRESCRIPTION_GLASSES") {
        await tx.productComponent.upsert({
          where: { productId_role: { productId, role: "FRAME" } },
          create: { productId, role: "FRAME", componentProductId: data.componentFrameProductId || null, costOverride: data.componentFrameCost ? new Prisma.Decimal(data.componentFrameCost) : null },
          update: { componentProductId: data.componentFrameProductId || null, costOverride: data.componentFrameCost ? new Prisma.Decimal(data.componentFrameCost) : null },
        });
        await tx.productComponent.upsert({
          where: { productId_role: { productId, role: "LENS" } },
          create: { productId, role: "LENS", costOverride: data.componentLensCost ? new Prisma.Decimal(data.componentLensCost) : null },
          update: { componentProductId: null, costOverride: data.componentLensCost ? new Prisma.Decimal(data.componentLensCost) : null },
        });
      }

      if (!data.id && inventoryTracked) {
        const warehouses = await tx.warehouse.findMany({
          where: {
            branch: {
              organizationId: user.organizationId,
              onboardingStatus: { notIn: ["SUSPENDED", "CLOSED"] },
            },
            status: "ACTIVE",
          },
          select: { id: true, branchId: true },
        });
        await tx.inventoryBalance.createMany({
          data: warehouses.map(({ id, branchId }) => ({ branchId, productId, warehouseId: id })),
          skipDuplicates: true,
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: data.id ? "product.updated" : "product.created",
          entity: "Product",
          entityId: productId,
          metadata: { productType: data.productType, inventoryTracked },
        },
      });
      return productId;
    });
    const previousImageUrls = Array.isArray(existingProduct?.images)
      ? existingProduct.images.filter((image): image is string => typeof image === "string")
      : [];
    const removedImageUrls = previousImageUrls.filter((imageUrl) =>
      isStoredProductImageUrl(imageUrl) && !data.imageUrls.includes(imageUrl),
    );
    let cleanupWarning = false;
    try {
      await deleteProductImages(user.organizationId, removedImageUrls);
    } catch (error) {
      console.error("Could not remove replaced product images.", error);
      cleanupWarning = true;
    }
    revalidatePath("/products");
    revalidatePath("/pos");
    return {
      success: "Product saved.",
      ...(cleanupWarning ? { warning: "Product saved, but some removed image files could not be deleted." } : {}),
      productId,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "SKU, barcode, or product identifiers already exist. Check the catalog and try again." };
    }
    if (error instanceof Error && (error.message.startsWith("Product not found") || error.message.startsWith("This product has stock"))) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function generateProductSkuAction(input: { scope: "product" | "variant"; productId?: string }) {
  const parsed = z.object({
    scope: z.enum(["product", "variant"]),
    productId: optionalUuid,
  }).safeParse(input);
  if (!parsed.success) return { error: "Could not generate an unused SKU. Please try again." };
  if (parsed.data.scope === "variant" && !parsed.data.productId) {
    return { error: "Choose a product before generating a variant SKU." };
  }

  const user = await requirePermission("manage_products");
  const prisma = getPrisma();
  if (parsed.data.scope === "variant") {
    const parentProduct = await prisma.product.findFirst({
      where: {
        id: parsed.data.productId,
        organizationId: user.organizationId,
        status: "ACTIVE",
        inventoryTracked: true,
      },
      select: { id: true },
    });
    if (!parentProduct) return { error: "Active parent product not found." };
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const prefix = parsed.data.scope === "variant" ? "LOQV" : "LOQ";
    const sku = `${prefix}-${randomBytes(8).toString("hex").toUpperCase()}`;
    const [existingProduct, existingVariant] = await Promise.all([
      prisma.product.findFirst({
        where: { organizationId: user.organizationId, sku },
        select: { id: true },
      }),
      prisma.productVariant.findFirst({ where: { sku }, select: { id: true } }),
    ]);
    if (!existingProduct && !existingVariant) return { sku };
  }

  return { error: "Could not generate an unused SKU. Please try again." };
}

const masterInputSchema = z.object({
  target: z.enum(["category", "brand", "option"]),
  kind: z.enum(PRODUCT_MASTER_KINDS).optional(),
  name: z.string().trim().min(1).max(100),
  nameAr: z.string().trim().max(100).optional(),
  nameFr: z.string().trim().max(100).optional(),
  description: z.string().trim().max(400).optional(),
});

export async function createProductMasterValueAction(input: z.input<typeof masterInputSchema>) {
  const parsed = masterInputSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter a valid catalog value." };
  if (parsed.data.target === "option" && !parsed.data.kind) return { error: "Choose a catalog field for this value." };
  if (parsed.data.target !== "option" && parsed.data.kind) return { error: "Product categories and brands do not use an attribute type." };
  const user = await requirePermission("manage_products");
  const prisma = getPrisma();
  const normalizedName = parsed.data.name.toLocaleLowerCase("en").trim();

  if (parsed.data.target === "category") {
    const duplicate = await prisma.productCategory.findFirst({
      where: { organizationId: user.organizationId, name: { equals: parsed.data.name, mode: "insensitive" } },
      select: { id: true },
    });
    if (duplicate) return { error: "A category with this name already exists." };
    let record;
    try {
      record = await prisma.productCategory.create({
        data: { organizationId: user.organizationId, name: parsed.data.name, nameAr: parsed.data.nameAr || null, nameFr: parsed.data.nameFr || null, createdById: user.id },
        select: { id: true, name: true, nameAr: true, nameFr: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A category with this name already exists." };
      throw error;
    }
    await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "product_category.created", entity: "ProductCategory", entityId: record.id } });
    revalidatePath("/products");
    return { success: "Category added.", target: "category" as const, record };
  }

  if (parsed.data.target === "brand") {
    const duplicate = await prisma.brand.findFirst({
      where: { organizationId: user.organizationId, name: { equals: parsed.data.name, mode: "insensitive" } },
      select: { id: true },
    });
    if (duplicate) return { error: "A brand with this name already exists." };
    let record;
    try {
      record = await prisma.brand.create({
        data: { organizationId: user.organizationId, name: parsed.data.name, nameAr: parsed.data.nameAr || null, nameFr: parsed.data.nameFr || null, createdById: user.id },
        select: { id: true, name: true, nameAr: true, nameFr: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A brand with this name already exists." };
      throw error;
    }
    await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "product_brand.created", entity: "Brand", entityId: record.id } });
    revalidatePath("/products");
    return { success: "Brand added.", target: "brand" as const, record };
  }

  const kind = parsed.data.kind as ProductMasterDataKind;
  const record = await prisma.productMasterData.create({
    data: {
      organizationId: user.organizationId,
      kind,
      name: parsed.data.name,
      normalizedName,
      nameAr: parsed.data.nameAr || null,
      nameFr: parsed.data.nameFr || null,
      description: parsed.data.description || null,
      createdById: user.id,
    },
    select: { id: true, kind: true, name: true, nameAr: true, nameFr: true },
  }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  });
  if (!record) return { error: "This value already exists for the selected field." };
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "product_master_data.created", entity: "ProductMasterData", entityId: record.id, metadata: { kind: record.kind } } });
  revalidatePath("/products");
  return { success: "Catalog value added.", target: "option" as const, record };
}

export async function updateProductMasterValueAction(input: {
  target: "category" | "brand" | "option";
  id: string;
  name: string;
  nameAr?: string;
  nameFr?: string;
  description?: string;
}) {
  const parsed = z.object({
    target: z.enum(["category", "brand", "option"]),
    id: z.uuid(),
    name: z.string().trim().min(1).max(100),
    nameAr: z.string().trim().max(100).optional(),
    nameFr: z.string().trim().max(100).optional(),
    description: z.string().trim().max(400).optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter a valid catalog value." };
  const user = await requirePermission("manage_products");
  const prisma = getPrisma();
  const normalizedName = parsed.data.name.toLocaleLowerCase("en").trim();

  try {
    if (parsed.data.target === "category") {
      const duplicate = await prisma.productCategory.findFirst({ where: { organizationId: user.organizationId, id: { not: parsed.data.id }, name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } });
      if (duplicate) return { error: "A category with this name already exists." };
      const changed = await prisma.productCategory.updateMany({
        where: { id: parsed.data.id, organizationId: user.organizationId },
        data: { name: parsed.data.name, nameAr: parsed.data.nameAr || null, nameFr: parsed.data.nameFr || null },
      });
      if (!changed.count) return { error: "Category not found in your organization." };
    } else if (parsed.data.target === "brand") {
      const duplicate = await prisma.brand.findFirst({ where: { organizationId: user.organizationId, id: { not: parsed.data.id }, name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } });
      if (duplicate) return { error: "A brand with this name already exists." };
      const changed = await prisma.brand.updateMany({
        where: { id: parsed.data.id, organizationId: user.organizationId },
        data: { name: parsed.data.name, nameAr: parsed.data.nameAr || null, nameFr: parsed.data.nameFr || null },
      });
      if (!changed.count) return { error: "Brand not found in your organization." };
    } else {
      const existing = await prisma.productMasterData.findFirst({ where: { id: parsed.data.id, organizationId: user.organizationId }, select: { kind: true } });
      if (!existing) return { error: "Catalog value not found in your organization." };
      const duplicate = await prisma.productMasterData.findFirst({
        where: { organizationId: user.organizationId, id: { not: parsed.data.id }, normalizedName, kind: existing.kind },
        select: { id: true },
      });
      if (duplicate) return { error: "A catalog value with this name already exists." };
      await prisma.productMasterData.update({
        where: { id: parsed.data.id },
        data: { name: parsed.data.name, normalizedName, nameAr: parsed.data.nameAr || null, nameFr: parsed.data.nameFr || null, description: parsed.data.description || null },
      });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A catalog value with this name already exists." };
    throw error;
  }
  await prisma.auditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      action: "product_master_data.updated",
      entity: parsed.data.target === "category" ? "ProductCategory" : parsed.data.target === "brand" ? "Brand" : "ProductMasterData",
      entityId: parsed.data.id,
      metadata: { target: parsed.data.target },
    },
  });
  revalidatePath("/products");
  return { success: "Catalog value updated." };
}

export async function changeProductMasterValueStatusAction(input: {
  target: "category" | "brand" | "option";
  id: string;
  isActive: boolean;
}) {
  const parsed = z.object({
    target: z.enum(["category", "brand", "option"]),
    id: z.uuid(),
    isActive: z.boolean(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Invalid catalog status change." };
  const user = await requirePermission("manage_products");
  const prisma = getPrisma();
  if (parsed.data.target === "category") {
    const changed = await prisma.productCategory.updateMany({ where: { id: parsed.data.id, organizationId: user.organizationId }, data: { isActive: parsed.data.isActive } });
    if (!changed.count) return { error: "Category not found in your organization." };
  } else if (parsed.data.target === "brand") {
    const changed = await prisma.brand.updateMany({ where: { id: parsed.data.id, organizationId: user.organizationId }, data: { isActive: parsed.data.isActive } });
    if (!changed.count) return { error: "Brand not found in your organization." };
  } else {
    const changed = await prisma.productMasterData.updateMany({ where: { id: parsed.data.id, organizationId: user.organizationId }, data: { isActive: parsed.data.isActive } });
    if (!changed.count) return { error: "Catalog value not found in your organization." };
  }
  await prisma.auditLog.create({
    data: {
      organizationId: user.organizationId,
      actorId: user.id,
      action: parsed.data.isActive ? "product_master_data.activated" : "product_master_data.archived",
      entity: parsed.data.target === "category" ? "ProductCategory" : parsed.data.target === "brand" ? "Brand" : "ProductMasterData",
      entityId: parsed.data.id,
      metadata: { target: parsed.data.target },
    },
  });
  revalidatePath("/products");
  return { success: parsed.data.isActive ? "Catalog value activated." : "Catalog value archived." };
}

import { z } from "zod";

export const opticalOrderLineSchema = z.object({
  productId: z.uuid().optional(),
  variantId: z.uuid().optional(),
  customProductType: z.enum([
    "UNCLASSIFIED",
    "OPTICAL_FRAME",
    "OPHTHALMIC_LENS",
    "SUNGLASSES",
    "COMPLETE_PRESCRIPTION_GLASSES",
    "CONTACT_LENSES",
    "OPTICAL_ACCESSORY",
    "OPTICAL_SERVICE",
  ]).optional(),
  description: z.string().trim().min(2).max(160),
  quantity: z.number().int().min(1).max(100),
  unitPrice: z.string().max(12).regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  manualPriceOverride: z.boolean().optional(),
}).strict().superRefine((item, context) => {
  const hasCatalogProduct = Boolean(item.productId);
  if (hasCatalogProduct && item.customProductType) {
    context.addIssue({ code: "custom", path: ["customProductType"], message: "Choose either a catalog product or an unregistered product type." });
  }
  if (!hasCatalogProduct && !item.customProductType) {
    context.addIssue({ code: "custom", path: ["customProductType"], message: "Select an unregistered product type." });
  }
  if (!hasCatalogProduct && (!item.unitPrice || Number(item.unitPrice) <= 0 || Number(item.unitPrice) > 999999999)) {
    context.addIssue({ code: "custom", path: ["unitPrice"], message: "Enter a valid pre-tax selling price." });
  }
  if (item.manualPriceOverride && (!item.unitPrice || Number(item.unitPrice) <= 0)) {
    context.addIssue({ code: "custom", path: ["unitPrice"], message: "Enter a manual override price." });
  }
  if (item.variantId && !hasCatalogProduct) {
    context.addIssue({ code: "custom", path: ["variantId"], message: "A variant must belong to a catalog product." });
  }
  if (!hasCatalogProduct && item.manualPriceOverride) {
    context.addIssue({ code: "custom", path: ["manualPriceOverride"], message: "Unregistered product lines cannot override catalog prices." });
  }
});

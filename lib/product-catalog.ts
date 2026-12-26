import type { ProductMasterDataKind, ProductType } from "@prisma/client";

export type ProductField = {
  key: string;
  label: string;
  control: "text" | "number" | "boolean" | "master";
  masterKind?: ProductMasterDataKind;
  required?: boolean;
  step?: string;
};

export const PRODUCT_TYPES: { code: ProductType; label: string; description: string }[] = [
  { code: "OPTICAL_FRAME", label: "Optical Frame", description: "Standalone optical frames and frame variants." },
  { code: "OPHTHALMIC_LENS", label: "Ophthalmic Lens", description: "Ready-made or custom prescription lenses." },
  { code: "SUNGLASSES", label: "Sunglasses", description: "Fashion and protective sunglasses." },
  { code: "COMPLETE_PRESCRIPTION_GLASSES", label: "Complete Prescription Glasses", description: "Frame and lens assembly or order configuration." },
  { code: "CONTACT_LENSES", label: "Contact Lenses", description: "Prescription contact lenses tracked by batch and expiry." },
  { code: "OPTICAL_ACCESSORY", label: "Optical Accessories", description: "Cases, cleaners, cords and other accessories." },
  { code: "OPTICAL_SERVICE", label: "Optical Services", description: "Services that do not create physical stock." },
];

const master = (key: string, label: string, masterKind: ProductMasterDataKind, required = false): ProductField =>
  ({ key, label, control: "master", masterKind, required });
const text = (key: string, label: string, required = false): ProductField =>
  ({ key, label, control: "text", required });
const number = (key: string, label: string, required = false, step = "0.01"): ProductField =>
  ({ key, label, control: "number", required, step });
const boolean = (key: string, label: string): ProductField => ({ key, label, control: "boolean" });

const frameFields: ProductField[] = [
  master("frameShape", "Frame shape", "FRAME_SHAPE"),
  master("frameMaterial", "Frame material", "FRAME_MATERIAL"),
  master("frameColor", "Frame color", "FRAME_COLOR"),
  master("frameSize", "Frame size", "FRAME_SIZE"),
  number("eyeSize", "Eye size (mm)", false, "1"),
  number("bridgeSize", "Bridge size (mm)", false, "1"),
  number("templeLength", "Temple length (mm)", false, "1"),
  master("genderStyle", "Gender / style", "GENDER_STYLE"),
  master("rimType", "Rim type", "RIM_TYPE"),
  master("frameCollection", "Frame collection", "FRAME_COLLECTION"),
  number("frameWeight", "Frame weight (g)"),
];

const lensFields: ProductField[] = [
  master("lensType", "Lens type", "LENS_TYPE", true),
  master("lensMaterial", "Lens material", "LENS_MATERIAL"),
  master("lensIndex", "Refractive index", "LENS_INDEX"),
  master("lensDesign", "Lens design", "LENS_DESIGN"),
  master("lensCoating", "Lens coating", "LENS_COATING"),
  boolean("antiReflective", "Anti-reflective treatment"),
  boolean("blueLightFilter", "Blue-light filter"),
  boolean("uvProtection", "UV protection"),
  boolean("photochromic", "Photochromic"),
  master("lensColor", "Tint / lens color", "LENS_COLOR"),
  master("lensDiameter", "Lens diameter", "LENS_DIAMETER"),
  text("lensFamily", "Lens family"),
  boolean("madeToOrder", "Made to order (no physical stock)"),
  number("sphMin", "SPH minimum", false, "0.25"),
  number("sphMax", "SPH maximum", false, "0.25"),
  number("cylMin", "CYL minimum", false, "0.25"),
  number("cylMax", "CYL maximum", false, "0.25"),
  number("addMin", "ADD minimum", false, "0.25"),
  number("addMax", "ADD maximum", false, "0.25"),
];

export function getProductFields(type: ProductType): ProductField[] {
  let fields: ProductField[];
  switch (type) {
    case "OPTICAL_FRAME":
      fields = [...frameFields, master("countryOfOrigin", "Country of origin", "COUNTRY"), master("warranty", "Warranty", "WARRANTY")];
      break;
    case "OPHTHALMIC_LENS":
      fields = lensFields;
      break;
    case "SUNGLASSES":
      fields = [
        ...frameFields.slice(0, 4),
        master("lensColor", "Lens color", "LENS_COLOR"),
        master("lensMaterial", "Lens material", "LENS_MATERIAL"),
        master("uvCategory", "UV protection category", "UV_CATEGORY"),
        boolean("polarized", "Polarized"),
        boolean("sunglassesPhotochromic", "Photochromic"),
        master("lensTechnology", "Lens technology", "LENS_TECHNOLOGY"),
        master("countryOfOrigin", "Country of origin", "COUNTRY"),
        master("warranty", "Warranty", "WARRANTY"),
      ];
      break;
    case "COMPLETE_PRESCRIPTION_GLASSES":
      fields = [
        ...frameFields.slice(0, 4).map((field) => ({ ...field, key: `complete${field.key[0].toUpperCase()}${field.key.slice(1)}`, label: `Frame ${field.label.toLocaleLowerCase()}` })),
        ...lensFields.filter((field) => ["lensType", "lensMaterial", "lensIndex", "lensCoating", "antiReflective", "blueLightFilter", "photochromic"].includes(field.key))
          .map((field) => ({ ...field, key: `complete${field.key[0].toUpperCase()}${field.key.slice(1)}`, label: `Lens ${field.label.toLocaleLowerCase()}` })),
        number("assemblyCost", "Assembly cost"),
        text("warrantyConditions", "Warranty conditions"),
      ];
      break;
    case "CONTACT_LENSES":
      fields = [
        master("contactLensType", "Contact lens type", "CONTACT_LENS_TYPE", true),
        master("lensMaterial", "Lens material", "LENS_MATERIAL"),
        number("baseCurve", "Base curve (BC)", true, "0.1"),
        number("diameter", "Diameter (DIA)", true, "0.1"),
        number("sph", "SPH", true, "0.25"),
        number("cyl", "CYL", false, "0.25"),
        number("axis", "AXIS", false, "1"),
        master("replacementSchedule", "Replacement schedule", "REPLACEMENT_SCHEDULE"),
        number("packQuantity", "Pack quantity", true, "1"),
      ];
      break;
    case "OPTICAL_ACCESSORY":
      fields = [
        master("accessoryType", "Accessory type", "ACCESSORY_TYPE"),
        master("frameMaterial", "Material", "FRAME_MATERIAL"),
        master("frameColor", "Color", "FRAME_COLOR"),
        master("productSize", "Size", "PRODUCT_SIZE"),
      ];
      break;
    case "OPTICAL_SERVICE":
      fields = [
        master("serviceCategory", "Service category", "SERVICE_CATEGORY"),
        number("durationMinutes", "Duration (minutes)", false, "1"),
        number("standardServiceCost", "Standard service cost"),
      ];
      break;
    default:
      fields = [];
  }
  return [
    ...fields,
    master("taxConfiguration", "Tax configuration", "TAX_CONFIGURATION"),
    master("pricingPolicy", "Pricing policy", "PRICING_POLICY"),
  ];
}

export const PRODUCT_MASTER_KINDS: ProductMasterDataKind[] = [
  "MANUFACTURER", "FRAME_SHAPE", "FRAME_MATERIAL", "FRAME_COLOR", "FRAME_SIZE", "RIM_TYPE", "FRAME_COLLECTION",
  "GENDER_STYLE", "LENS_TYPE", "LENS_MATERIAL", "LENS_INDEX", "LENS_DESIGN", "LENS_COATING", "LENS_COLOR",
  "LENS_DIAMETER", "UV_CATEGORY", "LENS_TECHNOLOGY", "CONTACT_LENS_TYPE", "REPLACEMENT_SCHEDULE", "ACCESSORY_TYPE",
  "PRODUCT_SIZE", "COUNTRY", "WARRANTY", "SERVICE_CATEGORY", "CURRENCY", "TAX_CONFIGURATION", "PRICING_POLICY",
];

export function validateProductAttributes(type: ProductType, attributes: Record<string, string>, skipRequiredKeys: readonly string[] = []) {
  if (type === "UNCLASSIFIED") return { error: "Select a product type before saving this product." } as const;
  const knownFields = new Map<string, ProductField>();
  for (const productType of PRODUCT_TYPES) {
    for (const field of getProductFields(productType.code)) {
      if (!knownFields.has(field.key)) knownFields.set(field.key, field);
    }
  }
  const allowedKeys = new Set(knownFields.keys());
  const activeKeys = new Set(getProductFields(type).map((field) => field.key));
  if (Object.keys(attributes).length > 100 || Object.keys(attributes).some((key) => !allowedKeys.has(key) || !activeKeys.has(key))) {
    return { error: "The product contains an unsupported attribute." } as const;
  }

  const skippedRequiredKeys = new Set(skipRequiredKeys);
  for (const field of getProductFields(type)) {
    if (field.required && !skippedRequiredKeys.has(field.key) && !attributes[field.key]?.trim()) return { error: `${field.label} is required for this product type.` } as const;
  }

  const optionIds = new Map<string, ProductMasterDataKind>();
  const numberValues: Record<string, number> = {};
  const booleanValues: Record<string, boolean> = {};
  for (const [key, raw] of Object.entries(attributes)) {
    const value = raw.trim();
    if (!value) continue;
    const field = knownFields.get(key);
    if (!field) return { error: "The product contains an unsupported attribute." } as const;
    if (field.control === "master") {
      if (!field.masterKind || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
        return { error: `Select a valid ${field.label.toLocaleLowerCase()}.` } as const;
      }
      optionIds.set(value, field.masterKind);
    } else if (field.control === "number") {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999999) return { error: `Enter a valid ${field.label.toLocaleLowerCase()}.` } as const;
      numberValues[key] = parsed;
    } else if (field.control === "boolean") {
      if (value !== "true" && value !== "false") return { error: `Choose a valid value for ${field.label.toLocaleLowerCase()}.` } as const;
      booleanValues[key] = value === "true";
    } else if (value.length > 200) {
      return { error: `${field.label} must be 200 characters or fewer.` } as const;
    }
  }
  return { optionIds, numberValues, booleanValues } as const;
}

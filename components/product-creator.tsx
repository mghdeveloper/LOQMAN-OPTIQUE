"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Check, ChevronDown, ImagePlus, Plus, Save, Search, UploadCloud, X } from "lucide-react";
import { createProductMasterValueAction, saveProductAction } from "@/app/product-actions";
import { useI18n } from "@/components/language-provider";
import { SkuInput } from "@/components/sku-input";
import { SearchableSelect } from "@/components/searchable-select";
import { getProductFields, PRODUCT_TYPES, type ProductField } from "@/lib/product-catalog";
import {
  isStoredProductImageUrl,
  PRODUCT_IMAGE_MAX_COUNT,
  PRODUCT_IMAGE_MAX_FILE_SIZE,
  PRODUCT_IMAGE_MIME_TYPES,
} from "@/lib/product-images";
import type { ProductMasterDataKind, ProductType } from "@prisma/client";

type Choice = { id: string; name: string; nameAr?: string | null; nameFr?: string | null; kind?: ProductMasterDataKind; isActive?: boolean };
type ProductChoice = { id: string; name: string; sku: string; productType: ProductType };
type AttributeInput = Record<string, string>;
type PendingProductImage = { file: File; previewUrl: string };
type ProductRecord = {
  id: string;
  name: string;
  nameAr: string | null;
  nameFr: string | null;
  sku: string;
  barcode: string | null;
  productType: ProductType;
  lensSourcingType: "FINISHED_STOCK" | "SEMI_FINISHED" | "CUSTOM_MADE" | null;
  lensProcessingFee: string;
  lensProcessingCost: string;
  categoryId: string | null;
  brandId: string | null;
  manufacturerId: string | null;
  supplierId: string | null;
  model: string | null;
  description: string | null;
  status: "ACTIVE" | "INACTIVE";
  purchaseCost: string;
  retailPrice: string;
  wholesalePrice: string;
  minimumPrice: string;
  taxRate: string;
  currencyCode: string;
  images: string[];
  componentFrameProductId: string;
  componentFrameCost: string;
  componentLensCost: string;
  attributes: AttributeInput;
};

function uploadProductImages(files: File[], onProgress: (progress: number) => void) {
  return new Promise<string[]>((resolve, reject) => {
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file, file.name));
    const request = new XMLHttpRequest();
    request.open("POST", "/api/product-images");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => {
      let payload: unknown;
      try {
        payload = JSON.parse(request.responseText);
      } catch {
        reject(new Error("Image upload failed. Please try again."));
        return;
      }
      if (!payload || typeof payload !== "object") {
        reject(new Error("Image upload failed. Please try again."));
        return;
      }
      const response = payload as { imageUrls?: unknown; error?: unknown };
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(typeof response.error === "string" ? response.error : "Image upload failed. Please try again."));
        return;
      }
      if (!Array.isArray(response.imageUrls) || !response.imageUrls.every((url) => typeof url === "string")) {
        reject(new Error("The image upload response was invalid."));
        return;
      }
      resolve(response.imageUrls);
    };
    request.onerror = () => reject(new Error("Image upload failed. Please check your connection and try again."));
    request.onabort = () => reject(new Error("Image upload was cancelled."));
    request.send(formData);
  });
}

async function deleteUploadedProductImages(imageUrls: string[]) {
  const uploadedImages = imageUrls.filter(isStoredProductImageUrl);
  if (!uploadedImages.length) return;
  const response = await fetch("/api/product-images", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageUrls: uploadedImages }),
  });
  if (!response.ok) throw new Error("Uploaded images could not be removed from storage.");
}

function CatalogPicker({ label, value, choices, required, onChange, onAddNew }: {
  label: string;
  value: string;
  choices: Choice[];
  required?: boolean;
  onChange: (id: string) => void;
  onAddNew: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = choices.find((choice) => choice.id === value);
  const filtered = choices.filter((choice) => choice.isActive !== false && `${choice.name} ${choice.nameAr ?? ""} ${choice.nameFr ?? ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 8);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [open]);

  return <div ref={rootRef} className="field product-picker">
    <label>{label}{required ? " *" : ""}</label>
    <div className="product-picker-input">
      <Search size={14}/>
      <input value={open ? query : selected?.name ?? ""} placeholder={`Search ${label.toLocaleLowerCase()}...`} required={required && !value} onFocus={() => { setOpen(true); setQuery(""); }} onChange={(event) => { setQuery(event.target.value); setOpen(true); if (value) onChange(""); }} aria-label={label}/>
      {value && <button type="button" className="icon-button" aria-label={`Clear ${label}`} onClick={() => { onChange(""); setQuery(""); setOpen(false); }}><X size={13}/></button>}
      <ChevronDown size={14}/>
    </div>
    {open && <div className="product-picker-menu">
      {filtered.map((choice) => <button type="button" key={choice.id} onClick={() => { onChange(choice.id); setQuery(""); setOpen(false); }}><span>{choice.name}</span><small>{[choice.nameAr, choice.nameFr].filter(Boolean).join(" · ")}</small></button>)}
      {!filtered.length && <span className="product-picker-empty">No matching values.</span>}
      {query.trim() && <button type="button" className="product-picker-add" onClick={() => { onAddNew(query.trim()); setOpen(false); }}><Plus size={13}/>Add “{query.trim()}”</button>}
    </div>}
  </div>;
}

function ProductField({ field, value, choices, onChange, onAddNew }: {
  field: ProductField;
  value: string;
  choices: Choice[];
  onChange: (key: string, value: string) => void;
  onAddNew: (kind: ProductMasterDataKind, name: string) => void;
}) {
  if (field.control === "master" && field.masterKind) {
    return <CatalogPicker label={field.label} value={value ?? ""} choices={choices.filter((choice) => choice.kind === field.masterKind)} required={field.required} onChange={(id) => onChange(field.key, id)} onAddNew={(name) => onAddNew(field.masterKind!, name)}/>;
  }
  if (field.control === "boolean") {
    return <label className="product-toggle"><input type="checkbox" checked={value === "true"} onChange={(event) => onChange(field.key, String(event.target.checked))}/><span>{field.label}</span></label>;
  }
  return <div className="field">
    <label htmlFor={`product-${field.key}`}>{field.label}{field.required ? " *" : ""}</label>
    <input id={`product-${field.key}`} name={`attribute-${field.key}`} type={field.control} step={field.step} min={field.control === "number" ? "0" : undefined} required={field.required && !value} value={value ?? ""} onChange={(event) => onChange(field.key, event.target.value)} />
  </div>;
}

export function ProductCreator({ categories, brands, options, suppliers, products, baseCurrencyCode, initialProduct, onClose }: {
  categories: Choice[];
  brands: Choice[];
  options: Choice[];
  suppliers: Choice[];
  products: ProductChoice[];
  baseCurrencyCode: string;
  initialProduct?: ProductRecord;
  onClose?: () => void;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState(Boolean(initialProduct));
  const [type, setType] = useState<ProductType>(initialProduct?.productType ?? "OPTICAL_FRAME");
  const [lensSource, setLensSource] = useState(initialProduct?.lensSourcingType ?? "");
  const [attributes, setAttributes] = useState<AttributeInput>(() => {
    const activeKeys = new Set(getProductFields(initialProduct?.productType ?? "OPTICAL_FRAME").map(({ key }) => key));
    return Object.fromEntries(Object.entries(initialProduct?.attributes ?? {}).filter(([key]) => activeKeys.has(key)));
  });
  const [categoryChoices, setCategoryChoices] = useState(categories);
  const [brandChoices, setBrandChoices] = useState(brands);
  const [masterChoices, setMasterChoices] = useState(options);
  const [categoryId, setCategoryId] = useState(initialProduct?.categoryId ?? "");
  const [brandId, setBrandId] = useState(initialProduct?.brandId ?? "");
  const [manufacturerId, setManufacturerId] = useState(initialProduct?.manufacturerId ?? "");
  const [supplierId, setSupplierId] = useState(initialProduct?.supplierId ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [imageUrls, setImageUrls] = useState(initialProduct?.images ?? []);
  const [pendingImages, setPendingImages] = useState<PendingProductImage[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isDraggingImages, setIsDraggingImages] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const previewUrls = useRef(new Set<string>());
  const [masterModal, setMasterModal] = useState<{ target: "category" | "brand" | "option"; kind?: ProductMasterDataKind; name: string; apply: (choice: Choice) => void } | null>(null);
  const fields = useMemo(() => getProductFields(type), [type]);
  const pricingFields = fields.filter((field) => ["currency", "taxConfiguration", "pricingPolicy"].includes(field.key));
  const specificationFields = fields.filter((field) => !["currency", "taxConfiguration", "pricingPolicy"].includes(field.key));

  useEffect(() => () => {
    for (const previewUrl of previewUrls.current) URL.revokeObjectURL(previewUrl);
  }, []);

  function clearPendingImages() {
    for (const previewUrl of previewUrls.current) URL.revokeObjectURL(previewUrl);
    previewUrls.current.clear();
    setPendingImages([]);
    setUploadProgress(null);
  }

  function closeProductForm() {
    if (busy) return;
    clearPendingImages();
    setImageUrls(initialProduct?.images ?? []);
    setOpen(false);
    onClose?.();
  }

  function addImageFiles(fileList: FileList | File[]) {
    const availableSlots = PRODUCT_IMAGE_MAX_COUNT - imageUrls.length - pendingImages.length;
    if (availableSlots <= 0) {
      setFailed(true);
      setMessage("You can add up to five product images.");
      return;
    }
    const candidates = Array.from(fileList);
    const accepted = candidates.filter((file) =>
      PRODUCT_IMAGE_MIME_TYPES.some((mimeType) => mimeType === file.type) &&
      file.size > 0 &&
      file.size <= PRODUCT_IMAGE_MAX_FILE_SIZE,
    );
    const rejectedCount = candidates.length - accepted.length;
    const selected = accepted.slice(0, availableSlots);
    if (!selected.length) {
      setFailed(true);
      setMessage("Use JPEG, PNG, or WebP images up to 4 MB each.");
      return;
    }
    const pending = selected.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      previewUrls.current.add(previewUrl);
      return { file, previewUrl };
    });
    setPendingImages((current) => [...current, ...pending]);
    setFailed(rejectedCount > 0 || accepted.length > availableSlots);
    setMessage(rejectedCount > 0
      ? "Some files were skipped. Use JPEG, PNG, or WebP images up to 4 MB each."
      : accepted.length > availableSlots
        ? "You can add up to five product images."
        : "");
  }

  function removePendingImage(previewUrl: string) {
    URL.revokeObjectURL(previewUrl);
    previewUrls.current.delete(previewUrl);
    setPendingImages((current) => current.filter((image) => image.previewUrl !== previewUrl));
  }

  async function cleanupUploadedImages(imageUrlsToRemove: string[]) {
    try {
      await deleteUploadedProductImages(imageUrlsToRemove);
      return true;
    } catch (error) {
      console.error("Could not clean up uploaded product images.", error);
      return false;
    }
  }

  function changeType(next: ProductType) {
    if (next === type) return;
    const nextKeys = new Set(getProductFields(next).map(({ key }) => key));
    const incompatible = Object.entries(attributes).filter(([key, value]) => value !== "" && !nextKeys.has(key));
    if (incompatible.length && !window.confirm("Changing type will hide and clear incompatible technical values from this form. Existing saved product history remains intact. Continue?")) return;
    setAttributes((current) => Object.fromEntries(Object.entries(current).filter(([key]) => nextKeys.has(key))));
    setType(next);
  }

  async function addMasterValue() {
    if (!masterModal) return;
    setBusy(true);
    setMessage("");
    try {
      const form = document.getElementById("product-master-form") as HTMLFormElement | null;
      const values = form ? new FormData(form) : new FormData();
      const result = await createProductMasterValueAction({
        target: masterModal.target,
        ...(masterModal.kind ? { kind: masterModal.kind } : {}),
        name: masterModal.name,
        nameAr: String(values.get("nameAr") ?? ""),
        nameFr: String(values.get("nameFr") ?? ""),
        description: String(values.get("description") ?? ""),
      });
      if ("error" in result && result.error) {
        setFailed(true);
        setMessage(result.error);
        return;
      }
      if (result.record && result.target === "category") {
        const choice = result.record;
        setCategoryChoices((current) => [...current, choice]);
        setCategoryId(choice.id);
        masterModal.apply(choice);
      } else if (result.record && result.target === "brand") {
        const choice = result.record;
        setBrandChoices((current) => [...current, choice]);
        setBrandId(choice.id);
        masterModal.apply(choice);
      } else if (result.record && result.target === "option") {
        const choice = result.record;
        setMasterChoices((current) => [...current, choice]);
        masterModal.apply(choice);
      }
      setMasterModal(null);
      setFailed(false);
      setMessage(result.success ?? "Catalog value added.");
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not add the catalog value.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(formData: FormData) {
    if (type === "UNCLASSIFIED") {
      setFailed(true);
      setMessage("Select a product type before saving this product.");
      return;
    }
    setBusy(true);
    setMessage("");
    const rawAttributes = Object.fromEntries([...formData.entries()]
      .filter(([key]) => key.startsWith("attribute-"))
      .map(([key, value]) => [key.slice("attribute-".length), String(value)]));
    const submittedAttributes = type === "OPHTHALMIC_LENS" && lensSource === "CUSTOM_MADE" ? {} : { ...attributes, ...rawAttributes };
    const rawLensSource = String(formData.get("lensSourcingType") ?? "");
    const lensSourcingType = (["", "FINISHED_STOCK", "SEMI_FINISHED", "CUSTOM_MADE"] as const).find((value) => value === rawLensSource) ?? "";
    let uploadedImageUrls: string[] = [];
    try {
      if (pendingImages.length) {
        setUploadProgress(0);
        uploadedImageUrls = await uploadProductImages(pendingImages.map(({ file }) => file), setUploadProgress);
        setUploadProgress(100);
      }
      const submittedImageUrls = [...imageUrls, ...uploadedImageUrls];
      const result = await saveProductAction({
        ...(initialProduct ? { id: initialProduct.id } : {}),
        name: String(formData.get("name") ?? ""),
        nameAr: String(formData.get("nameAr") ?? ""),
        nameFr: String(formData.get("nameFr") ?? ""),
        sku: String(formData.get("sku") ?? ""),
        barcode: String(formData.get("barcode") ?? ""),
        productType: type,
        lensSourcingType,
        lensProcessingFee: String(formData.get("lensProcessingFee") ?? ""),
        lensProcessingCost: String(formData.get("lensProcessingCost") ?? ""),
        categoryId,
        brandId,
        manufacturerId,
        supplierId,
        model: String(formData.get("model") ?? ""),
        description: String(formData.get("description") ?? ""),
        status: String(formData.get("status") ?? "ACTIVE") as "ACTIVE" | "INACTIVE",
        purchaseCost: lensSource === "CUSTOM_MADE" && type === "OPHTHALMIC_LENS" ? "0" : String(formData.get("purchaseCost") ?? "0"),
        retailPrice: lensSource === "CUSTOM_MADE" && type === "OPHTHALMIC_LENS" ? "0" : String(formData.get("retailPrice") ?? "0"),
        wholesalePrice: lensSource === "CUSTOM_MADE" && type === "OPHTHALMIC_LENS" ? "" : String(formData.get("wholesalePrice") ?? ""),
        minimumPrice: lensSource === "CUSTOM_MADE" && type === "OPHTHALMIC_LENS" ? "" : String(formData.get("minimumPrice") ?? ""),
        taxRate: String(formData.get("taxRate") ?? "20"),
        imageUrls: submittedImageUrls,
        attributes: submittedAttributes,
        componentFrameProductId: String(formData.get("componentFrameProductId") ?? ""),
        componentFrameCost: String(formData.get("componentFrameCost") ?? ""),
        componentLensCost: String(formData.get("componentLensCost") ?? ""),
      });
      if (!("success" in result)) {
        const cleanedUp = await cleanupUploadedImages(uploadedImageUrls);
        setFailed(true);
        const resultError = "error" in result ? result.error ?? "Could not save the product." : "Could not save the product.";
        setMessage(cleanedUp ? resultError : `${resultError} Uploaded images could not be removed from storage.`);
      } else {
        clearPendingImages();
        setImageUrls(submittedImageUrls);
        setFailed(Boolean(result.warning));
        setUploadProgress(null);
        setMessage(result.warning ?? result.success ?? "Product saved.");
        router.refresh();
        if (!result.warning) {
          window.setTimeout(() => {
            setOpen(false);
            onClose?.();
          }, 500);
        }
      }
    } catch (error) {
      const cleanedUp = await cleanupUploadedImages(uploadedImageUrls);
      setFailed(true);
      setUploadProgress(null);
      const errorMessage = error instanceof Error ? error.message : "Could not save the product.";
      setMessage(cleanedUp ? errorMessage : `${errorMessage} Uploaded images could not be removed from storage.`);
    } finally {
      setBusy(false);
    }
  }

  if (!open && !initialProduct) return <button className="primary-button action-button" type="button" onClick={() => setOpen(true)}><Plus size={16}/>Add product</button>;
  if (!open) return null;

  const makerOptions = masterChoices.filter((choice) => choice.kind === "MANUFACTURER");
  return <>
    <div className="record-creator-overlay">
      <section className="record-creator-panel product-creator-panel" role="dialog" aria-modal="true" aria-labelledby="product-create-title">
        <div className="record-creator-heading">
          <div><button type="button" className="secondary-button action-button" onClick={closeProductForm} disabled={busy}>Back to products</button><span className="record-creator-kicker">{initialProduct ? "EDIT PRODUCT" : "NEW PRODUCT"}</span><h2 id="product-create-title">{initialProduct ? "Edit product" : "Add product details"}</h2><p>Choose the product type first. Existing inventory and historical records remain unchanged.</p></div>
          <button type="button" className="icon-button" aria-label="Close product form" onClick={closeProductForm} disabled={busy}><X size={17}/></button>
        </div>
        <form action={submit}>
          <section className="product-form-section">
            <div className="product-section-title"><span>1</span><div><h3>Product type</h3><p>Controls technical fields and inventory behavior.</p></div></div>
            <div className="product-type-grid">{PRODUCT_TYPES.map((item) => <button key={item.code} type="button" className={`product-type-card ${type === item.code ? "selected" : ""}`} onClick={() => changeType(item.code)}><strong>{item.label}</strong><span>{item.description}</span></button>)}</div>
            <div className="product-type-current"><Check size={14}/>{PRODUCT_TYPES.find((item) => item.code === type)?.label ?? "Select a type to classify this legacy product"}</div>
          </section>
          {type === "OPHTHALMIC_LENS" && <section className="product-form-section">
            <div className="product-section-title"><span>3</span><div><h3>Lens fulfillment source</h3><p>Choose only a supply path supported by the configured supplier and stock.</p></div></div>
            <div className="record-creator-fields product-form-grid">
              <div className="field"><label htmlFor="lens-sourcing-type">{t("Sourcing model")} *</label><SearchableSelect ariaLabel={t("Sourcing model")} name="lensSourcingType" required value={lensSource} onChange={(value) => { setLensSource(value); if (value === "CUSTOM_MADE") setAttributes({}); }} placeholder={t("Select sourcing model")} options={[{ value: "FINISHED_STOCK", label: t("Finished stock lenses") }, { value: "SEMI_FINISHED", label: t("Semi-finished blanks (laboratory processing)") }, { value: "CUSTOM_MADE", label: t("Custom made by supplier / laboratory") }]}/></div>
              {lensSource !== "CUSTOM_MADE" && <><div className="field"><label htmlFor="lens-processing-fee">Customer processing charge ({baseCurrencyCode})</label><input id="lens-processing-fee" name="lensProcessingFee" type="number" step="0.01" min="0" defaultValue={initialProduct?.lensProcessingFee ?? ""}/></div>
              <div className="field"><label htmlFor="lens-processing-cost">Expected internal processing cost ({baseCurrencyCode})</label><input id="lens-processing-cost" name="lensProcessingCost" type="number" step="0.01" min="0" defaultValue={initialProduct?.lensProcessingCost ?? ""}/></div></>}
              {lensSource === "CUSTOM_MADE" && <p className="form-hint">{t("Made on demand lenses do not have fixed specifications or a fixed price. The POS uses the prescription and lens characteristics with the active pricing rules.")}</p>}
            </div>
          </section>}
          <section className="product-form-section">
            <div className="product-section-title"><span>2</span><div><h3>General information</h3><p>Common product identity and classification.</p></div></div>
            <div className="record-creator-fields product-form-grid">
              <div className="field"><label htmlFor="product-name">Product name *</label><input id="product-name" name="name" required maxLength={160} defaultValue={initialProduct?.name}/></div>
              <div className="field"><label htmlFor="product-name-ar">Arabic product name</label><input id="product-name-ar" name="nameAr" maxLength={160} defaultValue={initialProduct?.nameAr ?? ""}/></div>
              <div className="field"><label htmlFor="product-name-fr">French product name</label><input id="product-name-fr" name="nameFr" maxLength={160} defaultValue={initialProduct?.nameFr ?? ""}/></div>
              <div className="field"><label htmlFor="product-sku">SKU *</label><SkuInput id="product-sku" defaultValue={initialProduct?.sku ?? ""}/></div>
              <div className="field"><label htmlFor="product-barcode">Barcode</label><input id="product-barcode" name="barcode" maxLength={80} defaultValue={initialProduct?.barcode ?? ""}/></div>
              <CatalogPicker label="Product category (optional)" value={categoryId} choices={categoryChoices} onChange={setCategoryId} onAddNew={(name) => setMasterModal({ target: "category", name, apply: (choice) => setCategoryId(choice.id) })}/>
              <CatalogPicker label="Brand" value={brandId} choices={brandChoices} onChange={setBrandId} onAddNew={(name) => setMasterModal({ target: "brand", name, apply: (choice) => setBrandId(choice.id) })}/>
              <CatalogPicker label="Manufacturer" value={manufacturerId} choices={makerOptions} onChange={setManufacturerId} onAddNew={(name) => setMasterModal({ target: "option", kind: "MANUFACTURER", name, apply: (choice) => setManufacturerId(choice.id) })}/>
              <div className="field"><label htmlFor="product-model">Model</label><input id="product-model" name="model" maxLength={100} defaultValue={initialProduct?.model ?? ""}/></div>
              <div className="field"><label htmlFor="product-supplier">Supplier</label><SearchableSelect ariaLabel="Supplier" searchPlaceholder="Search suppliers" value={supplierId} options={[{ value: "", label: "No supplier assigned" }, ...suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))]} onChange={setSupplierId}/></div>
              <div className="field"><label htmlFor="product-status">Product status</label><SearchableSelect ariaLabel="Product status" name="status" defaultValue={initialProduct?.status ?? "ACTIVE"} options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }]}/></div>
              <div className="field field-span"><label htmlFor="product-description">Description</label><textarea id="product-description" name="description" maxLength={1000} defaultValue={initialProduct?.description ?? ""}/></div>
            </div>
          </section>
          {type === "COMPLETE_PRESCRIPTION_GLASSES" && <section className="product-form-section">
            <div className="product-section-title"><span>3</span><div><h3>Frame component</h3><p>Link an existing frame without duplicating its stock, or define the frame attributes below.</p></div></div>
            <div className="field"><label htmlFor="component-frame-product">Existing frame product (optional)</label><SearchableSelect ariaLabel="Existing frame product" searchPlaceholder="Search frame products" name="componentFrameProductId" defaultValue={initialProduct?.componentFrameProductId ?? ""} placeholder="Configure a new frame component" options={[{ value: "", label: "Configure a new frame component" }, ...products.filter((product) => product.productType === "OPTICAL_FRAME" || product.productType === "SUNGLASSES").map((product) => ({ value: product.id, label: `${product.sku} · ${product.name}` }))]}/></div>
          </section>}
          {type === "COMPLETE_PRESCRIPTION_GLASSES" ? <>
            <section className="product-form-section">
              <div className="product-section-title"><span>4</span><div><h3>Frame configuration</h3><p>Define a configurable frame component; an existing frame link does not create duplicate inventory.</p></div></div>
              <div className="record-creator-fields product-form-grid">{specificationFields.filter((field) => field.key.startsWith("completeFrame")).map((field) => <ProductField key={field.key} field={field} value={attributes[field.key] ?? ""} choices={masterChoices} onChange={(key, value) => setAttributes((current) => ({ ...current, [key]: value }))} onAddNew={(kind, name) => setMasterModal({ target: "option", kind, name, apply: (choice) => setAttributes((current) => ({ ...current, [field.key]: choice.id })) })}/>)}</div>
              <div className="record-creator-fields product-form-grid"><div className="field"><label htmlFor="component-frame-cost">Frame component cost</label><input id="component-frame-cost" name="componentFrameCost" type="number" step="0.01" min="0" defaultValue={initialProduct?.componentFrameCost ?? ""}/></div></div>
            </section>
            <section className="product-form-section">
              <div className="product-section-title"><span>5</span><div><h3>Lens configuration</h3><p>Lens options are stored separately from frame attributes.</p></div></div>
              <div className="record-creator-fields product-form-grid">{specificationFields.filter((field) => field.key.startsWith("completeLens")).map((field) => <ProductField key={field.key} field={field} value={attributes[field.key] ?? ""} choices={masterChoices} onChange={(key, value) => setAttributes((current) => ({ ...current, [key]: value }))} onAddNew={(kind, name) => setMasterModal({ target: "option", kind, name, apply: (choice) => setAttributes((current) => ({ ...current, [field.key]: choice.id })) })}/>)}</div>
              <div className="record-creator-fields product-form-grid"><div className="field"><label htmlFor="component-lens-cost">Lens component cost</label><input id="component-lens-cost" name="componentLensCost" type="number" step="0.01" min="0" defaultValue={initialProduct?.componentLensCost ?? ""}/></div></div>
            </section>
            <section className="product-form-section">
              <div className="product-section-title"><span>6</span><div><h3>Complete product configuration</h3><p>Combined pricing and warranty for this frame-and-lens configuration.</p></div></div>
              <div className="record-creator-fields product-form-grid">{specificationFields.filter((field) => !field.key.startsWith("completeFrame") && !field.key.startsWith("completeLens")).map((field) => <ProductField key={field.key} field={field} value={attributes[field.key] ?? ""} choices={masterChoices} onChange={(key, value) => setAttributes((current) => ({ ...current, [key]: value }))} onAddNew={(kind, name) => setMasterModal({ target: "option", kind, name, apply: (choice) => setAttributes((current) => ({ ...current, [field.key]: choice.id })) })}/>)}</div>
            </section>
          </> : type === "OPHTHALMIC_LENS" && lensSource === "CUSTOM_MADE" ? <p className="form-hint">{t("Made on demand lens characteristics are captured for each order in POS.")}</p> : <section className="product-form-section">
            <div className="product-section-title"><span>3</span><div><h3>Product specifications</h3><p>Only fields for the selected type are shown.</p></div></div>
            <div className="record-creator-fields product-form-grid">
              {specificationFields.map((field) => <ProductField key={field.key} field={field} value={attributes[field.key] ?? ""} choices={masterChoices} onChange={(key, value) => setAttributes((current) => ({ ...current, [key]: value }))} onAddNew={(kind, name) => setMasterModal({ target: "option", kind, name, apply: (choice) => setAttributes((current) => ({ ...current, [field.key]: choice.id })) })}/>)}
            </div>
          </section>}
          <section className="product-form-section">
            <div className="product-section-title"><span>{type === "COMPLETE_PRESCRIPTION_GLASSES" ? "7" : "4"}</span><div><h3>Supplier and pricing</h3><p>Reference cost does not overwrite historical inventory acquisition cost.</p></div></div>
            <div className="record-creator-fields product-form-grid">
              <div className="field"><label htmlFor="product-currency">Currency</label><input id="product-currency" value={baseCurrencyCode} readOnly aria-readonly="true"/></div>
              {type === "OPHTHALMIC_LENS" && lensSource === "CUSTOM_MADE" ? <p className="form-hint">{t("No fixed retail price or reference cost is stored for made on demand lenses. Configure the pricing variables in the lens pricing matrix.")}</p> : <>
                <div className="field"><label htmlFor="product-purchase-cost">Reference purchase cost ({baseCurrencyCode})</label><input id="product-purchase-cost" name="purchaseCost" type="number" step="0.01" min="0" defaultValue={initialProduct?.purchaseCost ?? "0"}/></div>
                <div className="field"><label htmlFor="product-retail-price">Retail selling price ({baseCurrencyCode}) *</label><input id="product-retail-price" name="retailPrice" type="number" step="0.01" min="0.01" required defaultValue={initialProduct?.retailPrice}/></div>
                <div className="field"><label htmlFor="product-wholesale-price">Wholesale selling price ({baseCurrencyCode})</label><input id="product-wholesale-price" name="wholesalePrice" type="number" step="0.01" min="0" defaultValue={initialProduct?.wholesalePrice ?? ""}/></div>
                <div className="field"><label htmlFor="product-minimum-price">Minimum permitted price ({baseCurrencyCode})</label><input id="product-minimum-price" name="minimumPrice" type="number" step="0.01" min="0" defaultValue={initialProduct?.minimumPrice ?? ""}/></div>
              </>}
              <div className="field"><label htmlFor="product-tax-rate">Tax rate (%)</label><input id="product-tax-rate" name="taxRate" type="number" step="0.01" min="0" max="100" defaultValue={initialProduct?.taxRate ?? "20"}/></div>
              {pricingFields.map((field) => <ProductField key={field.key} field={field} value={attributes[field.key] ?? ""} choices={masterChoices} onChange={(key, value) => setAttributes((current) => ({ ...current, [key]: value }))} onAddNew={(kind, name) => setMasterModal({ target: "option", kind, name, apply: (choice) => setAttributes((current) => ({ ...current, [field.key]: choice.id })) })}/>)}
            </div>
          </section>
          <section className="product-form-section">
            <div className="product-section-title"><span>{type === "COMPLETE_PRESCRIPTION_GLASSES" ? "6" : "5"}</span><div><h3>Product images (optional)</h3><p>Add clear product photos to help staff identify items.</p></div></div>
            <div
              className={`product-image-dropzone${isDraggingImages ? " is-dragging" : ""}`}
              onDragEnter={(event) => { event.preventDefault(); setIsDraggingImages(true); }}
              onDragOver={(event) => { event.preventDefault(); setIsDraggingImages(true); }}
              onDragLeave={(event) => {
                event.preventDefault();
                const relatedTarget = event.relatedTarget;
                if (!(relatedTarget instanceof Node) || !event.currentTarget.contains(relatedTarget)) setIsDraggingImages(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDraggingImages(false);
                if (!busy) addImageFiles(event.dataTransfer.files);
              }}
            >
              <input
                ref={imageInputRef}
                className="product-image-file-input"
                type="file"
                accept={PRODUCT_IMAGE_MIME_TYPES.join(",")}
                multiple
                aria-label="Choose product images"
                disabled={busy || imageUrls.length + pendingImages.length >= PRODUCT_IMAGE_MAX_COUNT}
                onChange={(event) => {
                  if (event.currentTarget.files) addImageFiles(event.currentTarget.files);
                  event.currentTarget.value = "";
                }}
              />
              <UploadCloud size={26}/>
              <strong>{t("Drag and drop product images here")}</strong>
              <span>{t("or")}</span>
              <button
                type="button"
                className="secondary-button action-button"
                disabled={busy || imageUrls.length + pendingImages.length >= PRODUCT_IMAGE_MAX_COUNT}
                onClick={() => imageInputRef.current?.click()}
              ><ImagePlus size={15}/>{t("Choose images")}</button>
              <small>{t("JPEG, PNG or WebP · 4 MB max per image · 16 MB total · up to 5 images")}</small>
            </div>
            <div className="product-image-list">
              {imageUrls.map((imageUrl, index) => (
                <div className="product-image-preview-card" key={imageUrl}>
                  <Image src={imageUrl} alt={`Product image ${index + 1}`} width={104} height={104} unoptimized/>
                  <button type="button" className="product-image-remove" aria-label="Remove image" title="Remove image" disabled={busy} onClick={() => setImageUrls((current) => current.filter((url) => url !== imageUrl))}><X size={14}/></button>
                </div>
              ))}
              {pendingImages.map(({ file, previewUrl }) => (
                <div className="product-image-preview-card" key={previewUrl}>
                  <Image src={previewUrl} alt={file.name} width={104} height={104} unoptimized/>
                  <button type="button" className="product-image-remove" aria-label="Remove image" title="Remove image" disabled={busy} onClick={() => removePendingImage(previewUrl)}><X size={14}/></button>
                  <small title={file.name}>{file.name}</small>
                </div>
              ))}
            </div>
            <div className="product-image-footer">
              <small>{imageUrls.length + pendingImages.length} / {PRODUCT_IMAGE_MAX_COUNT} {t("images selected")}</small>
              {uploadProgress !== null && <div className="product-image-upload-progress">
                <span>{uploadProgress === 100 ? t("Upload complete") : `${t("Uploading images")} · ${uploadProgress}%`}</span>
                <div className="product-image-progress-track" role="progressbar" aria-label="Image upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress}><span style={{ width: `${uploadProgress}%` }}/></div>
              </div>}
            </div>
          </section>
          {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
          <div className="record-creator-actions"><button type="button" className="secondary-button" onClick={closeProductForm} disabled={busy}>Cancel</button><button type="submit" className="primary-button action-button" disabled={busy}>{busy ? (uploadProgress !== null && uploadProgress < 100 ? `${t("Uploading")} ${uploadProgress}%` : "Saving...") : <><Save size={15}/>{initialProduct ? "Save changes" : "Create product"}</>}</button></div>
        </form>
      </section>
    </div>
    {masterModal && <div className="modal-backdrop" role="presentation"><section className="modal-card product-master-modal" role="dialog" aria-modal="true" aria-labelledby="master-modal-title">
      <div className="modal-head"><div><h2 id="master-modal-title">Add catalog value</h2><p>{masterModal.kind?.replaceAll("_", " ").toLocaleLowerCase() ?? masterModal.target} · {masterModal.name}</p></div><button className="icon-button" type="button" onClick={() => setMasterModal(null)} aria-label="Close"><X size={16}/></button></div>
      <form id="product-master-form" onSubmit={(event) => { event.preventDefault(); void addMasterValue(); }}>
        <div className="field"><label htmlFor="master-name">Name</label><input id="master-name" value={masterModal.name} readOnly/></div>
        <div className="field"><label htmlFor="master-name-ar">Arabic name</label><input id="master-name-ar" name="nameAr" maxLength={100}/></div>
        <div className="field"><label htmlFor="master-name-fr">French name</label><input id="master-name-fr" name="nameFr" maxLength={100}/></div>
        {masterModal.target === "option" && <div className="field"><label htmlFor="master-description">Description</label><textarea id="master-description" name="description" maxLength={400}/></div>}
        {message && failed && <p className="form-error" role="alert">{message}</p>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setMasterModal(null)}>Cancel</button><button type="submit" className="primary-button action-button" disabled={busy}><Plus size={14}/>{busy ? "Adding..." : "Add and select"}</button></div>
      </form>
    </section></div>}
  </>;
}

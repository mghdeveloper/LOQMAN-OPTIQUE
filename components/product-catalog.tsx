"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Archive, Barcode, ChevronDown, ChevronUp, Layers3, Plus, Printer, X, Search } from "lucide-react";
import { archiveProductAction, createProductVariantAction, generateProductBarcodeAction } from "@/app/actions";
import { SkuInput } from "@/components/sku-input";
import { ProductCreator } from "@/components/product-creator";
import { SearchableSelect } from "@/components/searchable-select";
import { LensPricingManager, type LensPricingRuleRow, type LensPricingVersionRow } from "@/components/lens-pricing-manager";
import { LocalizedText } from "@/components/language-provider";
import { getProductFields, PRODUCT_TYPES } from "@/lib/product-catalog";
import type { ProductMasterDataKind, ProductType } from "@prisma/client";

type Variant = { id: string; sku: string; barcode: string | null; color: string | null; size: string | null; sph: string | null; cyl: string | null; axis: number | null; addPower: string | null; baseCurve: string | null; diameter: string | null; packQuantity: number | null; lensEyeSide: string | null; stockUnit: string; unitsPerStockUnit: number; rightSph: string | null; rightCyl: string | null; rightAxis: number | null; rightAddPower: string | null; leftSph: string | null; leftCyl: string | null; leftAxis: number | null; leftAddPower: string | null; manufacturerParameters: unknown; status: string; retailPrice: string | null; purchaseCost: string | null; onHand: number };
type ProductAttribute = { key: string; textValue: string | null; numberValue: string | null; booleanValue: boolean | null; masterDataId: string | null; masterName: string | null };
type Product = {
  id: string; sku: string; barcode: string | null; images: string[]; name: string; nameAr: string | null; nameFr: string | null;
  category: string; categoryId: string; brand: string; brandId: string | null; manufacturerId: string | null; supplierId: string | null;
  manufacturer: string; supplier: string; model: string | null; description: string | null; productType: ProductType; inventoryTracked: boolean; attributes: ProductAttribute[];
  lensSourcingType: "FINISHED_STOCK" | "SEMI_FINISHED" | "CUSTOM_MADE" | null; lensProcessingFee: string | null; lensProcessingCost: string | null;
  retailPrice: string; purchaseCost: string; wholesalePrice: string | null; minimumPrice: string | null; taxRate: string; currencyCode: string;
  status: string; onHand: number; variants: Variant[]; componentFrameProductId: string; componentFrameName: string | null; componentFrameCost: string; componentLensCost: string;
};
const money = (value: string | number, currency = "MAD") => new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));
const displayAttribute = (attribute: ProductAttribute) => attribute.masterName ?? attribute.textValue ?? attribute.numberValue ?? (attribute.booleanValue === null ? "" : attribute.booleanValue ? "Yes" : "No");

export function ProductCatalog({ products, canManage, canManagePrices, canViewCosts, baseCurrencyCode, categories, brands, options, suppliers, lensPricingRules, lensPricingVersions }: {
  products: Product[];
  canManage: boolean;
  canManagePrices: boolean;
  canViewCosts: boolean;
  baseCurrencyCode: string;
  categories: { id: string; name: string; nameAr?: string | null; nameFr?: string | null; isActive?: boolean }[];
  brands: { id: string; name: string; nameAr?: string | null; nameFr?: string | null; isActive?: boolean }[];
  options: { id: string; kind: ProductMasterDataKind; name: string; nameAr: string | null; nameFr: string | null; isActive?: boolean }[];
  suppliers: { id: string; name: string }[];
  lensPricingRules: LensPricingRuleRow[];
  lensPricingVersions: LensPricingVersionRow[];
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [addingVariant, setAddingVariant] = useState<Product | null>(null);
  const [typeFilter, setTypeFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [manufacturerFilter, setManufacturerFilter] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");
  const [printTarget, setPrintTarget] = useState<{ sku: string; name: string; barcode: string; price: string; currencyCode: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  const visibleProducts = products.filter((product) => {
    const madeToOrderLens = product.productType === "OPHTHALMIC_LENS" && product.lensSourcingType === "CUSTOM_MADE";
    return (!typeFilter || product.productType === typeFilter) &&
      (!categoryFilter || product.categoryId === categoryFilter) &&
      (!brandFilter || product.brandId === brandFilter) &&
      (!manufacturerFilter || product.manufacturerId === manufacturerFilter) &&
      (!supplierFilter || product.supplierId === supplierFilter) &&
      (!availabilityFilter || (availabilityFilter === "tracked"
        ? product.inventoryTracked && !madeToOrderLens
        : availabilityFilter === "available"
          ? product.inventoryTracked && !madeToOrderLens && product.onHand > 0
          : availabilityFilter === "out"
            ? product.inventoryTracked && !madeToOrderLens && product.onHand === 0
            : !product.inventoryTracked || madeToOrderLens)) &&
      (!statusFilter || product.status === statusFilter) &&
      (!query || `${product.name} ${product.sku} ${product.barcode ?? ""} ${product.brand} ${product.category} ${product.manufacturer} ${product.supplier}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  });
  const productChoices = products.map(({ id, name, sku, productType }) => ({ id, name, sku, productType }));
  const editingRecord = editing ? {
    id: editing.id,
    name: editing.name,
    nameAr: editing.nameAr,
    nameFr: editing.nameFr,
    sku: editing.sku,
    barcode: editing.barcode,
    productType: editing.productType,
    lensSourcingType: editing.lensSourcingType,
    lensProcessingFee: editing.lensProcessingFee ?? "",
    lensProcessingCost: editing.lensProcessingCost ?? "",
    categoryId: editing.categoryId,
    brandId: editing.brandId,
    manufacturerId: editing.manufacturerId,
    supplierId: editing.supplierId,
    model: editing.model,
    description: editing.description,
    status: editing.status === "ACTIVE" ? "ACTIVE" as const : "INACTIVE" as const,
    purchaseCost: editing.purchaseCost,
    retailPrice: editing.retailPrice,
    wholesalePrice: editing.wholesalePrice ?? "",
    minimumPrice: editing.minimumPrice ?? "",
    taxRate: editing.taxRate,
    currencyCode: editing.currencyCode,
    images: editing.images,
    componentFrameProductId: editing.componentFrameProductId,
    componentFrameCost: editing.componentFrameCost,
    componentLensCost: editing.componentLensCost,
    attributes: Object.fromEntries(editing.attributes.map((attribute) => [
      attribute.key,
      attribute.masterDataId ?? attribute.textValue ?? attribute.numberValue ?? (attribute.booleanValue === null ? "" : String(attribute.booleanValue)),
    ])),
  } : undefined;

  async function archive(productId: string) {
    if (!window.confirm("Archive this product? Historical sales and stock movements will be preserved.")) return;
    setBusy(productId); setMessage("");
    try {
      const result = await archiveProductAction(productId);
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    } finally { setBusy(""); }
  }

  async function createVariant(formData: FormData) {
    if (!addingVariant) return;
    setBusy("variant"); setMessage("");
    try {
      const result = await createProductVariantAction({
        productId: addingVariant.id,
        sku: String(formData.get("sku") ?? ""),
        barcode: String(formData.get("barcode") ?? ""),
        color: String(formData.get("color") ?? ""),
        size: String(formData.get("size") ?? ""),
        sph: String(formData.get("sph") ?? ""),
        cyl: String(formData.get("cyl") ?? ""),
        axis: String(formData.get("axis") ?? ""),
        addPower: String(formData.get("addPower") ?? ""),
        baseCurve: String(formData.get("baseCurve") ?? ""),
        diameter: String(formData.get("diameter") ?? ""),
        packQuantity: String(formData.get("packQuantity") ?? ""),
        lensEyeSide: String(formData.get("lensEyeSide") ?? ""),
        stockUnit: String(formData.get("stockUnit") ?? ""),
        unitsPerStockUnit: String(formData.get("unitsPerStockUnit") ?? ""),
        rightSph: String(formData.get("rightSph") ?? ""),
        rightCyl: String(formData.get("rightCyl") ?? ""),
        rightAxis: String(formData.get("rightAxis") ?? ""),
        rightAddPower: String(formData.get("rightAddPower") ?? ""),
        leftSph: String(formData.get("leftSph") ?? ""),
        leftCyl: String(formData.get("leftCyl") ?? ""),
        leftAxis: String(formData.get("leftAxis") ?? ""),
        leftAddPower: String(formData.get("leftAddPower") ?? ""),
        manufacturerParameters: String(formData.get("manufacturerParameters") ?? ""),
        retailPrice: String(formData.get("retailPrice") ?? ""),
        purchaseCost: String(formData.get("purchaseCost") ?? ""),
      });
      setFailed(Boolean(result.error)); setMessage(result.error ?? result.success ?? "");
      if (result.success) { setAddingVariant(null); router.refresh(); }
    } finally { setBusy(""); }
  }

  async function printOrGenerate(product: Product, variant?: Variant) {
    const sku = variant?.sku ?? product.sku;
    const barcode = variant?.barcode ?? product.barcode;
    if (barcode) {
      setPrintTarget({ sku, name: product.name, barcode, price: variant?.retailPrice ?? product.retailPrice, currencyCode: product.currencyCode });
      return;
    }
    const key = variant?.id ?? product.id;
    setBusy(`barcode-${key}`); setMessage("");
    try {
      const result = await generateProductBarcodeAction({ productId: product.id, ...(variant ? { variantId: variant.id } : {}) });
      setFailed(Boolean(result.error));
      setMessage(result.error ?? `Barcode generated for ${sku}.`);
      if (result.barcode) {
        setPrintTarget({ sku, name: product.name, barcode: result.barcode, price: variant?.retailPrice ?? product.retailPrice, currencyCode: product.currencyCode });
        router.refresh();
      }
    } finally { setBusy(""); }
  }

  return <div className="catalog-content">
    {message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}
    {products.length > 0 && <div className="product-catalog-filters">
      <label className="product-catalog-search"><Search size={15}/><input aria-label="Search products" placeholder="Search name, SKU, barcode, brand..." value={query} onChange={(event) => setQuery(event.target.value)}/></label>
      <SearchableSelect ariaLabel="Filter by product type" value={typeFilter} options={[{ value: "", label: "All types" }, ...PRODUCT_TYPES.map((type) => ({ value: type.code, label: type.label })), { value: "UNCLASSIFIED", label: "Needs classification" }]} onChange={setTypeFilter}/>
      <SearchableSelect ariaLabel="Filter by category" searchPlaceholder="Search categories" value={categoryFilter} options={[{ value: "", label: "All categories" }, ...categories.filter((category) => category.isActive !== false).map((category) => ({ value: category.id, label: category.name }))]} onChange={setCategoryFilter}/>
      <SearchableSelect ariaLabel="Filter by brand" searchPlaceholder="Search brands" value={brandFilter} options={[{ value: "", label: "All brands" }, ...brands.filter((brand) => brand.isActive !== false).map((brand) => ({ value: brand.id, label: brand.name }))]} onChange={setBrandFilter}/>
      <SearchableSelect ariaLabel="Filter by manufacturer" searchPlaceholder="Search manufacturers" value={manufacturerFilter} options={[{ value: "", label: "All manufacturers" }, ...options.filter((option) => option.kind === "MANUFACTURER" && option.isActive !== false).map((option) => ({ value: option.id, label: option.name }))]} onChange={setManufacturerFilter}/>
      <SearchableSelect ariaLabel="Filter by supplier" searchPlaceholder="Search suppliers" value={supplierFilter} options={[{ value: "", label: "All suppliers" }, ...suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))]} onChange={setSupplierFilter}/>
      <SearchableSelect ariaLabel="Filter by stock availability" value={availabilityFilter} options={[{ value: "", label: "All availability" }, { value: "available", label: "In stock" }, { value: "out", label: "Out of stock" }, { value: "not-tracked", label: "Not stock tracked" }]} onChange={setAvailabilityFilter}/>
      <SearchableSelect ariaLabel="Filter by status" value={statusFilter} options={[{ value: "", label: "All statuses" }, { value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Archived" }]} onChange={setStatusFilter}/>
    </div>}
    {!products.length ? <div className="empty-state">No products in the catalog. Add your first product to start managing optical inventory.</div> :
      visibleProducts.length ? <div className="catalog-list">{visibleProducts.map((product) => <article className={`catalog-card ${product.status !== "ACTIVE" ? "archived" : ""}`} key={product.id}>
        <div className="catalog-main">
          {product.images[0] ? <Image className="catalog-product-image" src={product.images[0]} alt={product.name} width={42} height={42} unoptimized/> : <div className="catalog-mark"><Barcode size={17}/></div>}
          <div className="catalog-identity"><strong>{product.name}</strong><span>{product.sku}{product.barcode ? ` · ${product.barcode}` : ""}</span><small>{PRODUCT_TYPES.find((type) => type.code === product.productType)?.label ?? "Needs classification"} · {product.category} · {product.brand}</small></div>
          <div className="catalog-prices"><span>{product.lensSourcingType === "CUSTOM_MADE" ? "PRICE METHOD" : "RETAIL PRICE"}</span><strong>{product.lensSourcingType === "CUSTOM_MADE" ? "Calculated at order" : money(product.retailPrice, product.currencyCode)}</strong>{canViewCosts && product.lensSourcingType !== "CUSTOM_MADE" && <small>Reference cost {money(product.purchaseCost, product.currencyCode)}</small>}</div>
          <div className="catalog-stock">
            <span>{product.productType === "OPHTHALMIC_LENS" && product.lensSourcingType === "CUSTOM_MADE" ? <LocalizedText>FULFILLMENT</LocalizedText> : <LocalizedText>BASE STOCK</LocalizedText>}</span>
            <strong>{product.productType === "OPHTHALMIC_LENS" && product.lensSourcingType === "CUSTOM_MADE" ? <LocalizedText>Made to order</LocalizedText> : product.onHand}</strong>
            <small>{product.productType === "OPHTHALMIC_LENS" && product.lensSourcingType === "CUSTOM_MADE" ? <LocalizedText>Stock is not used for this lens.</LocalizedText> : <>{product.variants.length} <LocalizedText>variants</LocalizedText></>}</small>
          </div>
          <span className={`status ${product.status === "ACTIVE" ? "active" : "neutral"}`}>{product.status}</span>
          <div className="catalog-actions">{canManage && product.status === "ACTIVE" && product.lensSourcingType !== "CUSTOM_MADE" && <button className="secondary-button catalog-action" type="button" disabled={busy === `barcode-${product.id}`} onClick={() => printOrGenerate(product)}><Printer size={13}/>{busy === `barcode-${product.id}` ? "Generating..." : product.barcode ? "Print label" : "Generate barcode"}</button>}{canManage && canManagePrices && product.status === "ACTIVE" && product.lensSourcingType !== "CUSTOM_MADE" && <button className="secondary-button catalog-action" type="button" onClick={() => setAddingVariant(product)}><Plus size={13}/>Variant</button>}{canManage && canManagePrices && <button className="secondary-button catalog-action" type="button" onClick={() => setEditing(product)}>Edit</button>}<button className="icon-button catalog-expand" aria-label={`${expanded === product.id ? "Hide" : "Show"} details for ${product.name}`} onClick={() => setExpanded(expanded === product.id ? null : product.id)}>{expanded === product.id ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}</button></div>
        </div>
        {expanded === product.id && <div className="variant-list">
          <div className="product-technical-details">{(product.lensSourcingType === "CUSTOM_MADE" ? [] : getProductFields(product.productType)).map((field) => {
            const value = displayAttribute(product.attributes.find((attribute) => attribute.key === field.key) ?? { key: field.key, textValue: null, numberValue: null, booleanValue: null, masterDataId: null, masterName: null });
            return value ? <div key={field.key}><span>{field.label}</span><strong>{value}</strong></div> : null;
          })}{product.productType === "COMPLETE_PRESCRIPTION_GLASSES" && product.componentFrameProductId && <div><span>Linked frame inventory</span><strong>{product.componentFrameName ?? "Existing frame product"}</strong></div>}{product.model && <div><span>Model</span><strong>{product.model}</strong></div>}{product.manufacturer !== "—" && <div><span>Manufacturer</span><strong>{product.manufacturer}</strong></div>}{product.supplier !== "—" && <div><span>Supplier</span><strong>{product.supplier}</strong></div>}          {canViewCosts && product.productType === "COMPLETE_PRESCRIPTION_GLASSES" && <><div><span>Frame component cost</span><strong>{money(product.componentFrameCost || 0, product.currencyCode)}</strong></div><div><span>Lens component cost</span><strong>{money(product.componentLensCost || 0, product.currencyCode)}</strong></div></>}</div>
          {canManagePrices && product.status === "ACTIVE" && product.productType === "OPHTHALMIC_LENS" && <LensPricingManager
            rules={lensPricingRules}
            versions={lensPricingVersions}
            suppliers={suppliers}
            lensProducts={[{ id: product.id, label: `${product.sku} · ${product.name}` }]}
            baseCurrencyCode={baseCurrencyCode}
            canManage={canManagePrices}
            lockedProductId={product.id}
            lockedSupplierId={product.supplierId}
          />}
          {product.variants.length ? product.variants.map((variant) => <div className="variant-row" key={variant.id}><Layers3 size={15}/><strong>{variant.sku}</strong><span>{variant.color ?? "Color not set"} · {variant.size ?? "Size not set"}{variant.sph ? ` · SPH ${variant.sph}` : ""}{variant.cyl ? ` · CYL ${variant.cyl}` : ""}{variant.axis ? ` × ${variant.axis}` : ""}{variant.baseCurve ? ` · BC ${variant.baseCurve}` : ""}{variant.diameter ? ` · DIA ${variant.diameter}` : ""}</span><span>{variant.barcode ?? "No barcode"}</span><span>{product.productType === "OPHTHALMIC_LENS" && product.lensSourcingType === "CUSTOM_MADE" ? <LocalizedText>Made to order</LocalizedText> : <>{variant.onHand} <LocalizedText>on hand</LocalizedText></>}</span><span>{variant.retailPrice ? money(variant.retailPrice, product.currencyCode) : money(product.retailPrice, product.currencyCode)}</span><span className={`status ${variant.status === "ACTIVE" ? "active" : "neutral"}`}>{variant.status}</span>{canManage && variant.status === "ACTIVE" && <button type="button" className="secondary-button catalog-action" disabled={busy === `barcode-${variant.id}`} onClick={() => printOrGenerate(product, variant)}><Printer size={12}/>{variant.barcode ? "Print" : "Generate"}</button>}</div>) : null}
          {!product.variants.length && <div className="empty-state">No variants configured.</div>}
        </div>}
        {canManage && product.status === "ACTIVE" && <button className="catalog-archive" disabled={busy === product.id} onClick={() => archive(product.id)}><Archive size={12}/>{busy === product.id ? "Archiving..." : "Archive product"}</button>}
      </article>)}</div> : <div className="empty-state">No products match the selected filters.</div>}
    {addingVariant && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setAddingVariant(null); }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="variant-title"><div className="modal-head"><div><h2 id="variant-title">Add product variant</h2><p>{addingVariant.name} · each variant receives stock balances at active warehouses.</p></div><button className="icon-button" aria-label="Close dialog" onClick={() => setAddingVariant(null)}><X size={17}/></button></div><form action={createVariant}><div className="modal-fields">
      <div className="field"><label htmlFor="variant-sku">Variant SKU</label><SkuInput id="variant-sku" productId={addingVariant.id} placeholder="FRAME-BLK-M"/></div>
      <div className="field"><label htmlFor="variant-barcode">Barcode</label><input id="variant-barcode" name="barcode" maxLength={80}/></div>
      <div className="field"><label htmlFor="variant-color">Color</label><input id="variant-color" name="color" maxLength={60}/></div>
      <div className="field"><label htmlFor="variant-size">Size</label><input id="variant-size" name="size" maxLength={40}/></div>
      {(addingVariant.productType === "OPHTHALMIC_LENS" || addingVariant.productType === "CONTACT_LENSES") && <>
        <div className="field"><label htmlFor="variant-sph">SPH</label><input id="variant-sph" name="sph" type="number" step="0.25"/></div>
        <div className="field"><label htmlFor="variant-cyl">CYL</label><input id="variant-cyl" name="cyl" type="number" step="0.25"/></div>
        <div className="field"><label htmlFor="variant-axis">AXIS</label><input id="variant-axis" name="axis" type="number" min="0" max="180" step="1"/></div>
        <div className="field"><label htmlFor="variant-add">ADD</label><input id="variant-add" name="addPower" type="number" step="0.25"/></div>
        {addingVariant.productType === "OPHTHALMIC_LENS" && <>
          <div className="field"><label htmlFor="variant-eye-side">Stocked eye side</label><SearchableSelect ariaLabel="Stocked eye side" name="lensEyeSide" required placeholder="Select eye side" options={[{ value: "RIGHT", label: "Right eye (OD)" }, { value: "LEFT", label: "Left eye (OS)" }, { value: "PAIR", label: "Pair, with independent OD and OS values" }]}/></div>
          <div className="field"><label htmlFor="variant-stock-unit">Stock unit</label><SearchableSelect ariaLabel="Stock unit" name="stockUnit" defaultValue="LENS" options={[{ value: "LENS", label: "Individual lens" }, { value: "PAIR", label: "Pair" }, { value: "PACK", label: "Pack" }]}/></div>
          <div className="field"><label htmlFor="variant-units">Lens units per stock unit</label><input id="variant-units" name="unitsPerStockUnit" type="number" min="1" step="1" required defaultValue="1"/></div>
          <div className="field"><label htmlFor="variant-right-sph">OD SPH (pair stock)</label><input id="variant-right-sph" name="rightSph" type="number" step="0.25"/></div>
          <div className="field"><label htmlFor="variant-right-cyl">OD CYL (pair stock)</label><input id="variant-right-cyl" name="rightCyl" type="number" step="0.25"/></div>
          <div className="field"><label htmlFor="variant-right-axis">OD AXIS (pair stock)</label><input id="variant-right-axis" name="rightAxis" type="number" min="0" max="180" step="1"/></div>
          <div className="field"><label htmlFor="variant-right-add">OD ADD (pair stock)</label><input id="variant-right-add" name="rightAddPower" type="number" step="0.25"/></div>
          <div className="field"><label htmlFor="variant-left-sph">OS SPH (pair stock)</label><input id="variant-left-sph" name="leftSph" type="number" step="0.25"/></div>
          <div className="field"><label htmlFor="variant-left-cyl">OS CYL (pair stock)</label><input id="variant-left-cyl" name="leftCyl" type="number" step="0.25"/></div>
          <div className="field"><label htmlFor="variant-left-axis">OS AXIS (pair stock)</label><input id="variant-left-axis" name="leftAxis" type="number" min="0" max="180" step="1"/></div>
          <div className="field"><label htmlFor="variant-left-add">OS ADD (pair stock)</label><input id="variant-left-add" name="leftAddPower" type="number" step="0.25"/></div>
          <div className="field field-span"><label htmlFor="variant-manufacturer-parameters">Manufacturer-specific parameters (JSON)</label><textarea id="variant-manufacturer-parameters" name="manufacturerParameters" maxLength={1000} placeholder='{"diameterMm": 70}'/></div>
        </>}
      </>}
      {addingVariant.productType === "CONTACT_LENSES" && <>
        <div className="field"><label htmlFor="variant-bc">Base curve (BC)</label><input id="variant-bc" name="baseCurve" required type="number" min="0.1" step="0.1"/></div>
        <div className="field"><label htmlFor="variant-dia">Diameter (DIA)</label><input id="variant-dia" name="diameter" required type="number" min="0.1" step="0.1"/></div>
        <div className="field"><label htmlFor="variant-pack">Pack quantity</label><input id="variant-pack" name="packQuantity" required type="number" min="1" step="1"/></div>
      </>}
      <div className="field"><label htmlFor="variant-retail">Retail price ({baseCurrencyCode})</label><input id="variant-retail" name="retailPrice" type="number" min="0" step="0.01" required defaultValue={addingVariant.retailPrice}/></div>
      <div className="field"><label htmlFor="variant-cost">Purchase cost ({baseCurrencyCode})</label><input id="variant-cost" name="purchaseCost" type="number" min="0" step="0.01" required defaultValue={addingVariant.purchaseCost}/></div>
    </div>{message && <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{message}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setAddingVariant(null)}>Cancel</button><button type="submit" className="primary-button action-button" disabled={busy === "variant"}>{busy === "variant" ? "Creating..." : "Create variant"}</button></div></form></section></div>}
    {editing && <ProductCreator categories={categories} brands={brands} options={options} suppliers={suppliers} products={productChoices} baseCurrencyCode={baseCurrencyCode} initialProduct={editingRecord} onClose={() => setEditing(null)}/>}
    {printTarget && <div className="modal-backdrop barcode-print-backdrop"><section className="barcode-print-modal" role="dialog" aria-modal="true" aria-labelledby="barcode-title"><div className="barcode-print-toolbar"><div><h2 id="barcode-title">Barcode label</h2><p>Print one label or use your browser&apos;s print dialog.</p></div><button className="icon-button" aria-label="Close barcode preview" onClick={() => setPrintTarget(null)}><X size={16}/></button></div><div className="barcode-label"><strong>{printTarget.name}</strong><span>{printTarget.sku}</span><Image src={`/api/barcodes/${encodeURIComponent(printTarget.barcode)}`} alt={`Barcode ${printTarget.barcode}`} width={320} height={95} unoptimized/><code>{printTarget.barcode}</code><b>{money(printTarget.price, printTarget.currencyCode)}</b></div><div className="modal-actions"><button className="secondary-button" onClick={() => setPrintTarget(null)}>Close</button><button className="primary-button action-button" onClick={() => window.print()}><Printer size={14}/>Print label</button></div></section></div>}
  </div>;
}

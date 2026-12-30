"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Save, X } from "lucide-react";
import { createRecordAction } from "@/app/actions";
import { SearchableSelect } from "@/components/searchable-select";
import { DEFAULT_COUNTRIES, DEFAULT_CURRENCIES } from "@/lib/reference-data";

type CreateField = { name: string; label: string; type?: string; required?: boolean; step?: string; placeholder?: string; multiline?: boolean; defaultValue?: string; options?: { value: string; label: string }[] };

const fieldSets: Record<string, CreateField[]> = {
  branches: [
    { name: "name", label: "Branch name", required: true, placeholder: "Casablanca Centre" },
    { name: "code", label: "Branch code", required: true, placeholder: "CASA-CENTRE" },
    { name: "city", label: "City", required: true, placeholder: "Casablanca" },
    { name: "countryCode", label: "Country code", required: true, defaultValue: "MA", options: ["MA", "FR", "ES", "DZ", "TN", "BE", "DE", "IT", "GB", "US", "CN", "TR"].map((code) => ({ value: code, label: code })) },
    { name: "address", label: "Street address", placeholder: "Street, building and district" },
    { name: "phone", label: "Branch phone", placeholder: "+212..." },
    { name: "email", label: "Branch email", type: "email", placeholder: "branch@loqmanoptique.ma" },
    { name: "registrationNumber", label: "Commercial registration", placeholder: "Optional registration number" },
    { name: "currencyCode", label: "Branch currency", required: true, placeholder: "MAD" },
    { name: "openedAt", label: "Opening date", type: "date" },
  ],
  products: [
    { name: "name", label: "Product name", required: true, placeholder: "Optical frame model" },
    { name: "nameAr", label: "Arabic product name", placeholder: "Optional Arabic name" },
    { name: "nameFr", label: "French product name", placeholder: "Optional French name" },
    { name: "sku", label: "SKU", required: true, placeholder: "FRM-001" },
    { name: "barcode", label: "Barcode", placeholder: "EAN / UPC (optional)" },
    { name: "category", label: "Category", required: true, placeholder: "Optical Frames" },
    { name: "brand", label: "Brand", placeholder: "Brand name (optional)" },
    { name: "manufacturer", label: "Manufacturer", placeholder: "Manufacturer (optional)" },
    { name: "model", label: "Model", placeholder: "Model number (optional)" },
    { name: "description", label: "Description", placeholder: "Product description (optional)" },
    { name: "purchaseCost", label: "Purchase cost (MAD)", type: "number", step: "0.01", required: true, placeholder: "0.00" },
    { name: "retailPrice", label: "Retail price (MAD)", type: "number", step: "0.01", required: true, placeholder: "0.00" },
    { name: "wholesalePrice", label: "Wholesale price (MAD)", type: "number", step: "0.01", placeholder: "Optional" },
    { name: "minimumPrice", label: "Minimum sale price (MAD)", type: "number", step: "0.01", placeholder: "Optional" },
    { name: "taxRate", label: "Tax rate (%)", type: "number", step: "0.01", required: true, placeholder: "20" },
    { name: "shape", label: "Frame shape", placeholder: "Round, aviator..." },
    { name: "frameMaterial", label: "Frame material", placeholder: "Acetate, titanium..." },
    { name: "color", label: "Color", placeholder: "Black, gold..." },
    { name: "size", label: "Size", placeholder: "Lens-bridge-temple" },
    { name: "lensType", label: "Lens type", placeholder: "Single vision, progressive..." },
    { name: "lensMaterial", label: "Lens material", placeholder: "Material (optional)" },
    { name: "lensIndex", label: "Lens index", placeholder: "1.5, 1.6..." },
    { name: "coatings", label: "Lens coatings", placeholder: "Anti-reflective, blue light..." },
  ],
  customers: [
    { name: "fullName", label: "Customer name", required: true, placeholder: "Full name" },
    { name: "phone", label: "Phone", required: true, placeholder: "+212..." },
    { name: "email", label: "Email", type: "email", placeholder: "name@email.com (optional)" },
    { name: "address", label: "Address", placeholder: "Street and building (optional)" },
    { name: "city", label: "City", placeholder: "City (optional)" },
    { name: "countryCode", label: "Country code", placeholder: "MA", defaultValue: "MA" },
    { name: "dateOfBirth", label: "Date of birth", type: "date" },
    { name: "preferredLanguage", label: "Preferred language", placeholder: "ar, fr, en...", defaultValue: "ar" },
    { name: "notes", label: "Customer notes", multiline: true, placeholder: "Optional internal notes" },
  ],
  suppliers: [
    { name: "name", label: "Supplier name", required: true, placeholder: "Supplier company" },
    { name: "legalName", label: "Legal name", placeholder: "Registered legal entity" },
    { name: "contactName", label: "Account contact", placeholder: "Primary contact person" },
    { name: "countryCode", label: "Country", required: true, defaultValue: "MA", options: DEFAULT_COUNTRIES.map((c) => ({ value: c.code, label: `${c.name} (${c.code})` })) },
    { name: "city", label: "City", placeholder: "City" },
    { name: "address", label: "Address", placeholder: "Street address" },
    { name: "email", label: "Email", type: "email", placeholder: "contact@supplier.com (optional)" },
    { name: "phoneDialCode", label: "Dial code", defaultValue: "+212", options: DEFAULT_COUNTRIES.map((c) => ({ value: c.dialCode, label: `${c.dialCode} (${c.name})` })) },
    { name: "phone", label: "Phone", placeholder: "6XXXXXXXX (optional)" },
    { name: "website", label: "Website", placeholder: "https://supplier.example" },
    { name: "registrationNumber", label: "Commercial registration", placeholder: "Optional" },
    { name: "taxNumber", label: "Tax number", placeholder: "Optional" },
    { name: "currencyCode", label: "Settlement currency", required: true, defaultValue: "MAD", options: DEFAULT_CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })) },
    { name: "paymentTermsDays", label: "Payment terms (days, optional)", type: "number", required: false, placeholder: "Leave empty if no fixed terms" },
    { name: "leadTimeDays", label: "Typical lead time (days)", type: "number", placeholder: "Optional" },
    { name: "qualityRating", label: "Product quality (1-5)", type: "number", placeholder: "Optional", step: "1" },
    { name: "deliveryRating", label: "Delivery reliability (1-5)", type: "number", placeholder: "Optional", step: "1" },
    { name: "priceRating", label: "Price competitiveness (1-5)", type: "number", placeholder: "Optional", step: "1" },
    { name: "notes", label: "Internal notes", placeholder: "Supplier notes" },
  ],
};

const moduleLabels: Record<string, string> = { branches: "branch", products: "product", customers: "customer", suppliers: "supplier" };

export function RecordCreator({ moduleName }: { moduleName: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [customOptions, setCustomOptions] = useState<Record<string, { value: string; label: string }[]>>({});
  const [addingCustomFor, setAddingCustomFor] = useState<string | null>(null);
  const [customValue, setCustomValue] = useState("");
  const router = useRouter();
  const fields = fieldSets[moduleName];
  if (!fields) return null;

  function closeForm() {
    if (busy) return;
    setOpen(false);
    setMessage("");
    setFieldErrors({});
  }

  function clearFieldError(name: string) {
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  async function submit(formData: FormData) {
    setBusy(true);
    setMessage("");
    const values = Object.fromEntries([...formData.entries()].map(([key, value]) => [key, String(value)]));
    try {
      const result = await createRecordAction(moduleName, values);
      if (result.error) {
        setIsError(true);
        setMessage(result.error);
        setFieldErrors(result.fieldErrors ?? {});
      } else {
        setIsError(false);
        setMessage(result.success ?? "Record created.");
        setFieldErrors({});
        router.refresh();
        window.setTimeout(() => { setOpen(false); }, 700);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="primary-button action-button" onClick={() => { setOpen(true); setMessage(""); setIsError(false); setFieldErrors({}); }}>
        <Plus size={16}/> Add {moduleLabels[moduleName]}
      </button>
      {open && <div className="record-creator-overlay">
        <section className="record-creator-panel" role="dialog" aria-modal="true" aria-labelledby="create-title">
          <div className="record-creator-heading">
            <div><button type="button" className="secondary-button action-button" onClick={closeForm} disabled={busy}><ArrowLeft size={15}/>Back to {moduleName}</button><span className="record-creator-kicker">NEW {moduleLabels[moduleName].toLocaleUpperCase()}</span><h2 id="create-title">Add {moduleLabels[moduleName]} details</h2><p>Complete the relevant information below. Changes are saved to the organization database.</p></div>
            <button type="button" className="icon-button" aria-label="Close form" onClick={closeForm} disabled={busy}><X size={17}/></button>
          </div>
          <form action={submit}>
            <div className={`record-creator-fields ${moduleName === "products" ? "product-create-fields" : ""}`}>
              {fields.map((field) => <div className="field" key={field.name}>
                <label htmlFor={`new-${field.name}`}>{field.label}</label>
                {(() => {
                  const fieldError = fieldErrors[field.name];
                  const describedBy = fieldError ? `new-${field.name}-error` : undefined;
                  return field.options
                    ? <>
                        <SearchableSelect
                          ariaLabel={field.label}
                          name={field.name}
                          required={field.required}
                          defaultValue={customOptions[field.name]?.at(-1)?.value ?? field.defaultValue}
                          options={[...field.options, ...(customOptions[field.name] ?? [])]}
                          invalid={Boolean(fieldError)}
                          onChange={() => clearFieldError(field.name)}
                        />
                        {["countryCode", "phoneDialCode", "currencyCode"].includes(field.name) && (
                          addingCustomFor === field.name
                            ? <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                                <input
                                  type="text"
                                  value={customValue}
                                  maxLength={field.name === "phoneDialCode" ? 8 : 5}
                                  placeholder={field.name === "phoneDialCode" ? "+358" : field.name === "countryCode" ? "FI" : "SEK"}
                                  onChange={(e) => setCustomValue(e.target.value)}
                                />
                                <button type="button" className="secondary-button" onClick={() => {
                                  const cleaned = customValue.trim().toUpperCase();
                                  if (!cleaned) return;
                                  setCustomOptions((prev) => ({
                                    ...prev,
                                    [field.name]: [...(prev[field.name] ?? []), { value: cleaned, label: `${cleaned} (Custom)` }],
                                  }));
                                  setCustomValue("");
                                  setAddingCustomFor(null);
                                }}>Add</button>
                                <button type="button" className="text-button" onClick={() => { setCustomValue(""); setAddingCustomFor(null); }}>Cancel</button>
                              </div>
                            : <button type="button" className="text-button" style={{ fontSize: 12, marginTop: 2 }} onClick={() => setAddingCustomFor(field.name)}>+ Add new</button>
                        )}
                      </>
                    : field.multiline
                      ? <textarea id={`new-${field.name}`} name={field.name} required={field.required} placeholder={field.placeholder} defaultValue={field.defaultValue} aria-invalid={Boolean(fieldError)} aria-describedby={describedBy} onChange={() => clearFieldError(field.name)}/>
                      : <input id={`new-${field.name}`} name={field.name} type={field.type ?? "text"} step={field.step} required={field.required} placeholder={field.placeholder} defaultValue={field.defaultValue} aria-invalid={Boolean(fieldError)} aria-describedby={describedBy} onChange={() => clearFieldError(field.name)}/>;
                })()}
                {fieldErrors[field.name] && <small className="field-error" id={`new-${field.name}-error`}>{fieldErrors[field.name]}</small>}
              </div>)}
            </div>
            {message && <p className={isError ? "form-error" : "form-success"} role={isError ? "alert" : "status"}>{message}</p>}
            <div className="record-creator-actions"><button type="button" className="secondary-button" onClick={closeForm} disabled={busy}>Cancel</button><button type="submit" className="primary-button action-button" disabled={busy}>{busy ? "Saving..." : <><Save size={15}/>Save {moduleLabels[moduleName]}</>}</button></div>
          </form>
        </section>
      </div>}
    </>
  );
}

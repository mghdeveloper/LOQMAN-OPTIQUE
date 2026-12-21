"use client";

import { useState } from "react";
import { Dices } from "lucide-react";
import { generateProductSkuAction } from "@/app/product-actions";
import { useI18n } from "@/components/language-provider";

export function SkuInput({ id, productId, defaultValue = "", placeholder }: {
  id: string;
  productId?: string;
  defaultValue?: string;
  placeholder?: string;
}) {
  const { t } = useI18n();
  const [sku, setSku] = useState(defaultValue);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  async function generateSku() {
    setGenerating(true);
    setError("");
    try {
      const result = await generateProductSkuAction({
        scope: productId ? "variant" : "product",
        ...(productId ? { productId } : {}),
      });
      if (typeof result.sku === "string") setSku(result.sku);
      else setError(result.error ?? "Could not generate an unused SKU. Please try again.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate an unused SKU. Please try again.");
    } finally {
      setGenerating(false);
    }
  }

  return <div className="sku-input-control">
    <input
      id={id}
      name="sku"
      value={sku}
      onChange={(event) => setSku(event.target.value)}
      required
      minLength={2}
      maxLength={50}
      placeholder={placeholder}
      autoComplete="off"
      disabled={generating}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? `${id}-error` : undefined}
    />
    <button
      type="button"
      className="sku-generate-button"
      aria-label={t("Generate a unique SKU")}
      title={t(generating ? "Generating SKU..." : "Generate a unique SKU")}
      disabled={generating}
      onClick={() => void generateSku()}
    ><Dices size={16}/></button>
    {error && <small id={`${id}-error`} className="sku-input-error" role="alert">{t(error)}</small>}
  </div>;
}

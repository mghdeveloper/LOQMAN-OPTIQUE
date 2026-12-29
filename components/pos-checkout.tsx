"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Eye, Minus, Plus, Printer, ShoppingBag, Trash2, UserRound, X } from "lucide-react";
import { checkoutSaleAction } from "@/app/actions";
import { createCustomerForPosAction } from "@/app/optical-sales-actions";
import { PosLensOrderForm } from "@/components/pos-lens-order-form";
import { SearchableSelect } from "@/components/searchable-select";
import { useI18n } from "@/components/language-provider";
import { validateMarketingCouponAction } from "@/app/operations-actions";

type BranchOption = { id: string; name: string; paymentMethods: string[] };
type PosBankAccount = { id: string; branchId: string | null; name: string; accountLastFour: string | null; currencyCode: string };
type ProductOption = {
  id: string; variantId?: string; sku: string; barcode?: string | null; image?: string | null; name: string; retailPrice: string; taxRate: string; inventoryTracked: boolean;
  inventory: { branchId: string; onHand: number; reserved: number; available?: number }[];
};
type CustomerOption = { id: string; fullName: string; customerNumber: string; phone: string };
type CartLine = { productId: string; variantId?: string; quantity: number };
type ManualProductType = "OPTICAL_FRAME" | "SUNGLASSES" | "OPTICAL_ACCESSORY";
type ManualCartLine = { key: string; name: string; productType: ManualProductType; quantity: number; unitPrice: string };
type Receipt = { saleId: string; number: string; date: string; branch: string; customer: string; hasPendingCatalogLink: boolean; items: { name: string; sku: string; quantity: number; subtotal: string; tax: string }[]; subtotal: string; tax: string; total: string; paid: string; balance: string };
type OpticalLensFamilyOption = { id: string; sku: string; name: string; manufacturer: string | null; supplierId: string | null; lensSourcingType: string | null; retailPrice: string; taxRate: string; processingFee: string | null; specifications: { key: string; value: string }[] };
type OpticalFrameOption = { id: string; sku: string; name: string; retailPrice: string; variants: { id: string; sku: string; retailPrice: string | null }[] };
type PrescriptionOption = { id: string; customerId: string; label: string };
type LensPricingOption = { category: string; code: string; label: string; supplierId: string | null; productId: string | null; priority: number };

const lineKey = (item: { productId: string; variantId?: string }) => `${item.productId}:${item.variantId ?? "base"}`;
const defaultPaymentMethods = ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"];
const allowedMethods = (branch?: BranchOption) => branch?.paymentMethods.length ? branch.paymentMethods : defaultPaymentMethods;

function minorUnits(value: string) {
  const [whole = "0", fraction = ""] = value.split(".");
  const normalized = fraction.padEnd(2, "0").slice(0, 2);
  return BigInt(whole || "0") * 100n + BigInt(normalized || "0");
}

function basisPoints(value: string) {
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2) || "0");
}

function amountLabel(cents: bigint, currencyCode: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency: currencyCode, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(cents) / 100);
}

export function PosCheckout({ branches, products, customers, currencyCode, lensFamilies, prescriptions, frames, bankAccounts, lensPricingRules, canCreateOpticalOrder, canEditPrescriptions, canOverridePrices, canUseUnregisteredLens }: {
  branches: BranchOption[];
  products: ProductOption[];
  customers: CustomerOption[];
  currencyCode: string;
  lensFamilies: OpticalLensFamilyOption[];
  prescriptions: PrescriptionOption[];
  frames: OpticalFrameOption[];
  bankAccounts: PosBankAccount[];
  lensPricingRules: LensPricingOption[];
  canCreateOpticalOrder: boolean;
  canEditPrescriptions: boolean;
  canOverridePrices: boolean;
  canUseUnregisteredLens: boolean;
}) {
  const { t } = useI18n();
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [quickCustomer, setQuickCustomer] = useState(false);
  const [opticalOrderOpen, setOpticalOrderOpen] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [manualLines, setManualLines] = useState<ManualCartLine[]>([]);
  const [manualItemOpen, setManualItemOpen] = useState(false);
  const [manualItemName, setManualItemName] = useState("");
  const [manualItemType, setManualItemType] = useState<ManualProductType>("OPTICAL_FRAME");
  const [manualItemQuantity, setManualItemQuantity] = useState("1");
  const [manualItemPrice, setManualItemPrice] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(allowedMethods(branches[0])[0] ?? "CASH");
  const [bankAccountId, setBankAccountId] = useState("");
  const [fullPayment, setFullPayment] = useState(true);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [splitMode, setSplitMode] = useState(false);
  const [splitPayments, setSplitPayments] = useState<{ method: string; amount: string; bankAccountId: string }[]>([{ method: allowedMethods(branches[0])[0] ?? "CASH", amount: "", bankAccountId: "" }]);
  const [couponCode, setCouponCode] = useState("");
  const [couponQuote, setCouponQuote] = useState<{ code: string; subtotalCents: bigint; discountCents: bigint } | null>(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [filter, setFilter] = useState("");
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);
  const [busy, setBusy] = useState(false);
  const idempotencyKey = useRef(crypto.randomUUID());
  const router = useRouter();
  const branchPaymentMethods = allowedMethods(branches.find((branch) => branch.id === branchId));
  const paymentLabels: Record<string, string> = { CASH: "Cash", CARD: "Bank card", BANK_TRANSFER: "Bank transfer", DIGITAL: "Digital payment" };

  const availableProducts = useMemo(() => products.filter((product) =>
    product.name.toLowerCase().includes(filter.toLowerCase()) ||
    product.sku.toLowerCase().includes(filter.toLowerCase()) ||
    (product.barcode ?? "").toLowerCase().includes(filter.toLowerCase()),
  ), [filter, products]);
  const matchingCustomers = useMemo(() => customers.filter((customer) => [customer.fullName, customer.customerNumber, customer.phone].some((value) => value.toLocaleLowerCase().includes(customerQuery.trim().toLocaleLowerCase()))).slice(0, 8), [customerQuery, customers]);
  const cartDetails = cart.flatMap((line) => {
    const product = products.find((candidate) => candidate.id === line.productId && candidate.variantId === line.variantId);
    if (!product) return [];
    const stock = product.inventory.find((item) => item.branchId === branchId);
    const available = product.inventoryTracked ? stock?.available ?? Math.max(0, (stock?.onHand ?? 0) - (stock?.reserved ?? 0)) : Number.MAX_SAFE_INTEGER;
    const lineSubtotal = minorUnits(product.retailPrice) * BigInt(line.quantity);
    const taxRate = basisPoints(product.taxRate);
    return [{ product, quantity: line.quantity, available, lineSubtotal, taxRate }];
  });
  const allCartDetails = [
    ...cartDetails.map((line) => ({
      kind: "catalog" as const,
      key: lineKey({ productId: line.product.id, variantId: line.product.variantId }),
      product: line.product,
      manual: null,
      quantity: line.quantity,
      available: line.available,
      lineSubtotal: line.lineSubtotal,
      taxRate: line.taxRate,
    })),
    ...manualLines.map((manual) => ({
      kind: "manual" as const,
      key: manual.key,
      product: null,
      manual,
      quantity: manual.quantity,
      available: 1000,
      lineSubtotal: minorUnits(manual.unitPrice) * BigInt(manual.quantity),
      taxRate: basisPoints("20"),
    })),
  ];
  const grossSubtotalCents = allCartDetails.reduce((sum, line) => sum + line.lineSubtotal, 0n);
  const couponDiscountCents = couponQuote && couponQuote.code === couponCode.trim().toUpperCase() && couponQuote.subtotalCents === grossSubtotalCents
    ? couponQuote.discountCents
    : 0n;
  const pricedCartDetails = allCartDetails.map((line, index) => {
    const discountBefore = allCartDetails.slice(0, index).reduce((sum, prior) => {
      return grossSubtotalCents === 0n ? sum : sum + (couponDiscountCents * prior.lineSubtotal + grossSubtotalCents / 2n) / grossSubtotalCents;
    }, 0n);
    const discount = index === allCartDetails.length - 1
      ? couponDiscountCents - discountBefore
      : grossSubtotalCents === 0n
        ? 0n
        : (couponDiscountCents * line.lineSubtotal + grossSubtotalCents / 2n) / grossSubtotalCents;
    const lineTax = ((line.lineSubtotal - discount) * line.taxRate + 5000n) / 10000n;
    return { ...line, lineDiscount: discount, lineTax };
  });
  const subtotalCents = grossSubtotalCents - couponDiscountCents;
  const taxCents = pricedCartDetails.reduce((sum, line) => sum + line.lineTax, 0n);
  const totalCents = subtotalCents + taxCents;
  const splitCents = splitPayments.reduce((sum, payment) => sum + (payment.amount ? minorUnits(payment.amount) : 0n), 0n);
  const paymentCents = splitMode ? splitCents : fullPayment ? totalCents : paymentAmount ? minorUnits(paymentAmount) : 0n;

  function addProduct(product: ProductOption) {
    const stock = product.inventory.find((item) => item.branchId === branchId);
    const available = product.inventoryTracked ? stock?.available ?? Math.max(0, (stock?.onHand ?? 0) - (stock?.reserved ?? 0)) : Number.MAX_SAFE_INTEGER;
    if (available < 1) return;
    setCart((current) => {
      const line = current.find((item) => lineKey(item) === lineKey({ productId: product.id, variantId: product.variantId }));
      if (line) return current.map((item) => lineKey(item) === lineKey(line) ? { ...item, quantity: Math.min(item.quantity + 1, available) } : item);
      return [...current, { productId: product.id, ...(product.variantId ? { variantId: product.variantId } : {}), quantity: 1 }];
    });
  }

  function addManualProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = Number(manualItemQuantity);
    const unitPrice = Number(manualItemPrice);
    if (!manualItemName.trim() || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000 || !Number.isFinite(unitPrice) || unitPrice <= 0) return;
    setManualLines((current) => [...current, {
      key: crypto.randomUUID(),
      name: manualItemName.trim(),
      productType: manualItemType,
      quantity,
      unitPrice: unitPrice.toFixed(2),
    }]);
    setManualItemName("");
    setManualItemQuantity("1");
    setManualItemPrice("");
    setManualItemOpen(false);
  }

  async function submitSale() {
    setBusy(true);
    setMessage("");
    try {
      const customer = customers.find((entry) => entry.id === customerId);
      const result = await checkoutSaleAction({
        branchId,
        customerId,
        ...(couponDiscountCents > 0n ? { couponCode: couponCode.trim().toUpperCase() } : {}),
        items: cart.map(({ productId, variantId, quantity }) => ({ productId, ...(variantId ? { variantId } : {}), quantity })),
        customItems: manualLines.map(({ name, productType, quantity, unitPrice }) => ({ description: name, productType, quantity, unitPrice })),
        paymentMethod,
        bankAccountId,
        paymentAmount: `${paymentCents / 100n}.${String(paymentCents % 100n).padStart(2, "0")}`,
        dueAt: !splitMode && !fullPayment && dueAt ? dueAt : "",
        ...(splitMode ? { splitPayments: splitPayments.map((payment) => ({ method: payment.method, amount: payment.amount || "0", bankAccountId: payment.bankAccountId })) } : {}),
        idempotencyKey: idempotencyKey.current,
      });
      if (result.error) {
        setMessageError(true);
        setMessage(t(result.error));
      } else {
        setMessageError(false);
        setMessage(result.success ?? "Sale recorded.");
        setReceipt({
          saleId: result.saleId ?? "",
          number: result.saleNumber ?? "Processed sale",
          date: new Date().toISOString(),
          branch: branches.find((branch) => branch.id === branchId)?.name ?? "Branch",
          customer: customer?.fullName ?? "Walk-in customer",
          hasPendingCatalogLink: manualLines.length > 0,
          items: pricedCartDetails.map(({ product, manual, quantity, lineSubtotal, lineTax, lineDiscount }) => ({ name: product?.name ?? manual?.name ?? t("Unregistered product"), sku: product?.sku ?? t("To be linked"), quantity, subtotal: amountLabel(lineSubtotal - lineDiscount, currencyCode), tax: amountLabel(lineTax, currencyCode) })),
          subtotal: amountLabel(subtotalCents, currencyCode),
          tax: amountLabel(taxCents, currencyCode),
          total: amountLabel(totalCents, currencyCode),
          paid: amountLabel(paymentCents, currencyCode),
          balance: amountLabel(totalCents - paymentCents, currencyCode),
        });
        setCart([]);
        setManualLines([]);
        setCustomerId("");
        setCustomerQuery("");
        setCouponCode("");
        setCouponQuote(null);
        setCouponMessage("");
        setSplitPayments([{ method: "CASH", amount: "", bankAccountId: "" }]);
        idempotencyKey.current = crypto.randomUUID();
        router.refresh();
      }

    } catch (error) {
      setMessageError(true);
      setMessage(error instanceof Error ? error.message : "The sale could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function applyCoupon() {
    if (!couponCode.trim() || grossSubtotalCents === 0n) return;
    setCouponBusy(true);
    setCouponMessage("");
    try {
      const result = await validateMarketingCouponAction({
        code: couponCode,
        branchId,
        subtotal: `${grossSubtotalCents / 100n}.${String(grossSubtotalCents % 100n).padStart(2, "0")}`,
      });
      if (result.error) {
        setCouponQuote(null);
        setCouponMessage(result.error);
      } else {
        const discountCents = minorUnits(result.discountAmount ?? "0");
        setCouponCode(result.code ?? couponCode.trim().toUpperCase());
        setCouponQuote({ code: result.code ?? couponCode.trim().toUpperCase(), subtotalCents: grossSubtotalCents, discountCents });
        setCouponMessage(`Discount ${amountLabel(discountCents, currencyCode)} applied.`);
      }
    } catch (error) {
      setCouponQuote(null);
      setCouponMessage(error instanceof Error ? error.message : "Could not validate this coupon.");
    } finally {
      setCouponBusy(false);
    }
  }

  if (!branches.length) return <div className="empty-state">No branch access is configured for this user.</div>;
  return (
    <div className="pos-layout">
      <section className="pos-products">
        <div className="pos-toolbar"><input aria-label="Search POS products" placeholder="Search name, SKU or scan barcode..." value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const value = filter.trim().toLowerCase();
          const exact = products.find((product) => product.barcode?.toLowerCase() === value || product.sku.toLowerCase() === value);
          if (exact) { addProduct(exact); setFilter(""); }
        }}/><SearchableSelect ariaLabel="Sales branch" value={branchId} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} onChange={(nextBranchId) => {
          const methods = allowedMethods(branches.find((branch) => branch.id === nextBranchId));
          setBranchId(nextBranchId);
          setCart([]);
          setManualLines([]);
          setCouponQuote(null);
          setCouponMessage("");
          setPaymentMethod(methods[0] ?? "CASH");
          setBankAccountId("");
          setSplitPayments([{ method: methods[0] ?? "CASH", amount: "", bankAccountId: "" }]);
        }}/></div>
        <div className="pos-product-grid">
          {availableProducts.map((product) => {
            const stock = product.inventory.find((item) => item.branchId === branchId);
            const available = product.inventoryTracked ? stock?.available ?? Math.max(0, (stock?.onHand ?? 0) - (stock?.reserved ?? 0)) : Number.MAX_SAFE_INTEGER;
            return <button type="button" className={`pos-product ${available < 1 ? "out-of-stock" : ""}`} key={lineKey({ productId: product.id, variantId: product.variantId })} disabled={available < 1} onClick={() => addProduct(product)}>
              {product.image ? <Image className="pos-product-image" src={product.image} alt="" width={54} height={54} unoptimized/> : <span className="pos-product-mark"><ShoppingBag size={19}/></span>}<strong>{product.name}</strong><small>{product.sku}{product.barcode ? ` · ${product.barcode}` : ""} · {product.inventoryTracked ? `${available} available` : "Service · no stock tracking"}</small><b>{amountLabel(minorUnits(product.retailPrice), currencyCode)}</b>
            </button>;
          })}
          {availableProducts.length === 0 && <div className="empty-state">No matching products found.</div>}
        </div>
      </section>
      <aside className="pos-cart panel">
        <div className="panel-head"><div className="panel-title">Current sale</div><span className="status neutral">{cart.length + manualLines.length} lines</span></div>
        {canCreateOpticalOrder && <button type="button" className="secondary-button action-button pos-optical-order-button" onClick={() => setOpticalOrderOpen(true)}><Eye size={14}/>Prescription lens order</button>}
        <button type="button" className="secondary-button action-button pos-manual-product-button" onClick={() => setManualItemOpen((current) => !current)}><Plus size={14}/>{t("Add unregistered frame or accessory")}</button>
        {manualItemOpen && <form className="pos-quick-customer pos-manual-product-form" onSubmit={addManualProduct}>
          <label>{t("Product name")}<input required minLength={2} maxLength={150} value={manualItemName} onChange={(event) => setManualItemName(event.target.value)} placeholder={t("Describe the frame or accessory")}/></label>
          <label>{t("Product type")}<SearchableSelect ariaLabel={t("Unregistered product type")} value={manualItemType} options={[
            { value: "OPTICAL_FRAME", label: t("Optical frame") },
            { value: "SUNGLASSES", label: t("Sunglasses") },
            { value: "OPTICAL_ACCESSORY", label: t("Optical accessory") },
          ]} onChange={(value) => {
            if (value === "OPTICAL_FRAME" || value === "SUNGLASSES" || value === "OPTICAL_ACCESSORY") setManualItemType(value);
          }}/></label>
          <div className="pos-manual-price-fields">
            <label>{t("Quantity")}<input required type="number" min="1" max="1000" step="1" value={manualItemQuantity} onChange={(event) => setManualItemQuantity(event.target.value)}/></label>
            <label>{t("Unit selling price before tax")} ({currencyCode})<input required type="number" min="0.01" max="999999999" step="0.01" value={manualItemPrice} onChange={(event) => setManualItemPrice(event.target.value)}/></label>
          </div>
          <small>{t("Standard product tax of 20% applies. The item will be marked pending until linked to the catalog.")}</small>
          <button className="secondary-button action-button" type="submit"><Plus size={13}/>{t("Add to sale")}</button>
        </form>}
        <div className="field pos-customer-field"><label htmlFor="pos-customer">Customer</label><div className="pos-customer-search"><UserRound size={15}/><input id="pos-customer" value={customerQuery} onChange={(event) => {
          const value = event.target.value;
          setCustomerQuery(value);
          const match = customers.find((customer) => [customer.fullName, customer.customerNumber, customer.phone].some((field) => field.toLocaleLowerCase() === value.trim().toLocaleLowerCase()));
          setCustomerId(match?.id ?? "");
        }} placeholder="Search name, phone or customer number"/>{customerId && <button type="button" className="icon-button" aria-label="Clear selected customer" onClick={() => { setCustomerId(""); setCustomerQuery(""); }}><X size={14}/></button>}</div>
          {customerQuery && !customerId && matchingCustomers.length > 0 && <div className="pos-customer-results">{matchingCustomers.map((customer) => <button type="button" key={customer.id} onClick={() => { setCustomerId(customer.id); setCustomerQuery(customer.fullName); }}><strong>{customer.fullName}</strong><span>{customer.phone} · {customer.customerNumber}</span></button>)}</div>}
          {!customerId && <button type="button" className="text-button" onClick={() => setQuickCustomer(!quickCustomer)}><Plus size={13}/>New customer</button>}
        </div>
        {quickCustomer && <form className="pos-quick-customer" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setBusy(true);
          try {
            const result = await createCustomerForPosAction({ branchId, fullName: String(form.get("fullName") ?? ""), phone: String(form.get("phone") ?? ""), email: String(form.get("email") ?? "") });
            if (result.error) { setMessageError(true); setMessage(result.error); }
            else if (result.customer) { setCustomerId(result.customer.id); setCustomerQuery(result.customer.fullName); setQuickCustomer(false); setMessageError(false); setMessage(result.success ?? "Customer added."); router.refresh(); }
          } finally { setBusy(false); }
        }}><input name="fullName" required minLength={2} placeholder="Customer name"/><input name="phone" required minLength={5} placeholder="Phone"/><input name="email" type="email" placeholder="Email (optional)"/><button className="secondary-button action-button" disabled={busy}>{busy ? "Saving..." : "Add customer"}</button></form>}
        <div className="cart-lines">
          {pricedCartDetails.map((line) => {
            const name = line.product?.name ?? line.manual?.name ?? "Unregistered product";
            const price = line.product?.retailPrice ?? line.manual?.unitPrice ?? "0";
            return <div className="cart-line" key={line.key}>
              <div className="cart-line-copy"><strong>{name}</strong><span>{amountLabel(minorUnits(price), currencyCode)} {t("each")}</span>{line.manual && <small>{t("Pending catalog link")} · {t(line.manual.productType === "OPTICAL_FRAME" ? "Optical frame" : line.manual.productType === "SUNGLASSES" ? "Sunglasses" : "Optical accessory")}</small>}</div>
              <div className="quantity-control"><button type="button" aria-label={`Decrease ${name}`} onClick={() => line.manual
                ? setManualLines((current) => current.flatMap((item) => item.key !== line.key ? [item] : item.quantity > 1 ? [{ ...item, quantity: item.quantity - 1 }] : []))
                : setCart((current) => current.flatMap((item) => lineKey(item) !== line.key ? [item] : item.quantity > 1 ? [{ ...item, quantity: item.quantity - 1 }] : []))}><Minus size={13}/></button>
                <span>{line.quantity}</span><button type="button" aria-label={`Increase ${name}`} disabled={line.quantity >= line.available} onClick={() => line.manual
                  ? setManualLines((current) => current.map((item) => item.key === line.key ? { ...item, quantity: item.quantity + 1 } : item))
                  : line.product && addProduct(line.product)}><Plus size={13}/></button></div>
              <strong className="cart-line-total">{amountLabel(line.lineSubtotal - line.lineDiscount, currencyCode)}</strong>
              <button type="button" className="remove-line" aria-label={`Remove ${name}`} onClick={() => line.manual
                ? setManualLines((current) => current.filter((item) => item.key !== line.key))
                : setCart((current) => current.filter((item) => lineKey(item) !== line.key))}><Trash2 size={14}/></button>
            </div>;
          })}
          {!cart.length && !manualLines.length && <div className="cart-empty"><ShoppingBag size={22}/><span>{t("Choose an in-stock product or add an unregistered frame/accessory.")}</span></div>}
        </div>
        <div className="pos-coupon-row">
          <label htmlFor="pos-coupon">Promotion code</label>
          <div><input id="pos-coupon" value={couponCode} onChange={(event) => { setCouponCode(event.target.value.toUpperCase()); setCouponQuote(null); setCouponMessage(""); }} placeholder="Enter coupon code"/><button type="button" className="secondary-button" disabled={couponBusy || !couponCode.trim() || grossSubtotalCents === 0n} onClick={() => void applyCoupon()}>{couponBusy ? "Checking..." : "Apply"}</button></div>
          {couponMessage && <small className={couponQuote && couponDiscountCents > 0n ? "form-success" : "form-error"} role="status">{couponMessage}</small>}
        </div>
        <div className="totals"><div><span>Subtotal</span><strong>{amountLabel(grossSubtotalCents, currencyCode)}</strong></div>{couponDiscountCents > 0n && <div><span>Promotion discount</span><strong>−{amountLabel(couponDiscountCents, currencyCode)}</strong></div>}<div><span>Tax</span><strong>{amountLabel(taxCents, currencyCode)}</strong></div><div className="grand-total"><span>Total</span><strong>{amountLabel(totalCents, currencyCode)}</strong></div></div>
        <label className="check-row"><input type="checkbox" checked={splitMode} onChange={(event) => { setSplitMode(event.target.checked); setPaymentAmount(""); setDueAt(""); setFullPayment(true); }}/> Split payment</label>
        {splitMode ? <div className="pos-split-payments">{splitPayments.map((payment, index) => <div key={index}><SearchableSelect ariaLabel={`Payment ${index + 1} method`} value={payment.method} options={branchPaymentMethods.map((method) => ({ value: method, label: paymentLabels[method] ?? method }))} onChange={(value) => setSplitPayments((current) => current.map((item, row) => row === index ? { ...item, method: value, bankAccountId: "" } : item))}/>{payment.method !== "CASH" && <select aria-label={`Payment ${index + 1} bank account`} value={payment.bankAccountId} onChange={(event) => setSplitPayments((current) => current.map((item, row) => row === index ? { ...item, bankAccountId: event.target.value } : item))}><option value="">Not linked</option>{bankAccounts.filter((account) => account.currencyCode === currencyCode).map((account) => <option value={account.id} key={account.id}>{account.name}{account.accountLastFour ? ` · •••• ${account.accountLastFour}` : ""}</option>)}</select>}<input aria-label={`Payment ${index + 1} amount`} type="number" min="0" max={Number(totalCents) / 100} step="0.01" value={payment.amount} onChange={(event) => setSplitPayments((current) => current.map((item, row) => row === index ? { ...item, amount: event.target.value } : item))} placeholder="Amount"/><button type="button" className="remove-line" aria-label="Remove payment" disabled={splitPayments.length === 1} onClick={() => setSplitPayments((current) => current.filter((_, row) => row !== index))}><Trash2 size={13}/></button></div>)}<button type="button" className="text-button" disabled={splitPayments.length >= 4} onClick={() => setSplitPayments((current) => [...current, { method: branchPaymentMethods.find((method) => !current.some((item) => item.method === method)) ?? branchPaymentMethods[0] ?? "CASH", amount: "", bankAccountId: "" }])}><Plus size={13}/>Add payment method</button><div className="split-total"><span>Payment total</span><strong>{amountLabel(splitCents, currencyCode)}</strong></div></div> : <>
          <div className="field"><label htmlFor="payment-method">Payment method</label><SearchableSelect ariaLabel="Payment method" value={paymentMethod} options={branchPaymentMethods.map((method) => ({ value: method, label: paymentLabels[method] ?? method }))} onChange={(value) => { setPaymentMethod(value); setBankAccountId(""); }}/></div>
          {paymentMethod !== "CASH" && <div className="field"><label htmlFor="pos-bank-account">Bank account</label><select id="pos-bank-account" value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}><option value="">Not linked</option>{bankAccounts.filter((account) => account.currencyCode === currencyCode).map((account) => <option value={account.id} key={account.id}>{account.name}{account.accountLastFour ? ` · •••• ${account.accountLastFour}` : ""}</option>)}</select></div>}
          <label className="check-row"><input type="checkbox" checked={fullPayment} onChange={(event) => setFullPayment(event.target.checked)}/> Pay full amount now</label>
          {!fullPayment && <><div className="field"><label htmlFor="payment-amount">Payment amount (MAD)</label><input id="payment-amount" type="number" step="0.01" min="0" max={Number(totalCents) / 100} value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} placeholder="0.00"/></div><div className="field"><label htmlFor="invoice-due-date">Due date</label><input id="invoice-due-date" type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)}/></div></>}
        </>}
        {message && <p className={messageError ? "form-error" : "form-success"} role={messageError ? "alert" : "status"}>{message}</p>}
        <button className="primary-button action-button checkout-button" disabled={busy || (cart.length === 0 && manualLines.length === 0)} onClick={submitSale}>{busy ? "Processing securely..." : `Complete sale · ${amountLabel(totalCents, currencyCode)}`}</button>
        <p className="pos-footnote">Stock and payment records are committed together. Duplicate submissions are protected.</p>
      </aside>
      {receipt && <section className="pos-receipt-panel">
        <div className="panel-head"><div className="panel-title">Sale receipt · {receipt.number}</div><div className="invoice-detail-actions">
          {receipt.saleId && <Link className="secondary-button action-button" href={`/invoices/${receipt.saleId}`}>View invoice</Link>}
          <button className="primary-button action-button" onClick={() => window.print()}><Printer size={15}/>Print invoice</button>
        </div></div>
        {receipt.hasPendingCatalogLink && <p className="notice" role="status">{t("A catalog-link follow-up task was created for these items. Open the invoice to link them after registration.")}</p>}
        <div className="pos-receipt-print active"><h1>LOQMAN OPTIQUE</h1><p>SALES INVOICE · {receipt.number}</p><div className="receipt-meta"><span>Branch <strong>{receipt.branch}</strong></span><span>Customer <strong>{receipt.customer}</strong></span><span>Date <strong>{new Date(receipt.date).toLocaleString()}</strong></span></div><table><thead><tr><th>Product / SKU</th><th>Qty</th><th>Subtotal</th><th>Tax</th></tr></thead><tbody>{receipt.items.map((item, index) => <tr key={`${receipt.number}-${index}`}><td>{item.name}<small>{item.sku}</small></td><td>{item.quantity}</td><td>{item.subtotal}</td><td>{item.tax}</td></tr>)}</tbody></table><div className="receipt-totals"><span>Subtotal <strong>{receipt.subtotal}</strong></span><span>Tax <strong>{receipt.tax}</strong></span><span>Total <strong>{receipt.total}</strong></span><span>Paid <strong>{receipt.paid}</strong></span><span>Balance <strong>{receipt.balance}</strong></span></div><p>Thank you for choosing LOQMAN OPTIQUE.</p></div>
      </section>}
      {opticalOrderOpen && <PosLensOrderForm
        branches={branches}
        customers={customers}
        prescriptions={prescriptions}
        lensFamilies={lensFamilies}
        frames={frames}
        bankAccounts={bankAccounts}
        pricingRules={lensPricingRules}
        canEditPrescriptions={canEditPrescriptions}
        canOverridePrices={canOverridePrices}
        canUseUnregisteredLens={canUseUnregisteredLens}
        currencyCode={currencyCode}
        onClose={() => setOpticalOrderOpen(false)}
      />}
    </div>
  );
}

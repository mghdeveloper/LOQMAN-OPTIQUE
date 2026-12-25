export type CountryReference = { code: string; name: string; dialCode: string };
export type CurrencyReference = { code: string; name: string };

export const DEFAULT_COUNTRIES: CountryReference[] = [
  { code: "MA", name: "Morocco", dialCode: "+212" },
  { code: "FR", name: "France", dialCode: "+33" },
  { code: "ES", name: "Spain", dialCode: "+34" },
  { code: "IT", name: "Italy", dialCode: "+39" },
  { code: "DE", name: "Germany", dialCode: "+49" },
  { code: "BE", name: "Belgium", dialCode: "+32" },
  { code: "NL", name: "Netherlands", dialCode: "+31" },
  { code: "CH", name: "Switzerland", dialCode: "+41" },
  { code: "GB", name: "United Kingdom", dialCode: "+44" },
  { code: "US", name: "United States", dialCode: "+1" },
  { code: "CN", name: "China", dialCode: "+86" },
  { code: "JP", name: "Japan", dialCode: "+81" },
  { code: "KR", name: "South Korea", dialCode: "+82" },
  { code: "TR", name: "Turkey", dialCode: "+90" },
  { code: "AE", name: "United Arab Emirates", dialCode: "+971" },
  { code: "SA", name: "Saudi Arabia", dialCode: "+966" },
  { code: "TN", name: "Tunisia", dialCode: "+216" },
  { code: "DZ", name: "Algeria", dialCode: "+213" },
  { code: "EG", name: "Egypt", dialCode: "+20" },
  { code: "PT", name: "Portugal", dialCode: "+351" },
  { code: "PL", name: "Poland", dialCode: "+48" },
  { code: "IN", name: "India", dialCode: "+91" },
];

export const DEFAULT_CURRENCIES: CurrencyReference[] = [
  { code: "MAD", name: "Moroccan Dirham" },
  { code: "EUR", name: "Euro" },
  { code: "USD", name: "US Dollar" },
  { code: "GBP", name: "British Pound" },
  { code: "CHF", name: "Swiss Franc" },
  { code: "CNY", name: "Chinese Yuan" },
  { code: "JPY", name: "Japanese Yen" },
  { code: "TRY", name: "Turkish Lira" },
  { code: "AED", name: "UAE Dirham" },
  { code: "SAR", name: "Saudi Riyal" },
  { code: "TND", name: "Tunisian Dinar" },
  { code: "DZD", name: "Algerian Dinar" },
];

export const INVENTORY_ADJUSTMENT_REASONS = [
  { code: "OPENING_STOCK", label: "Opening stock (first-time stock)" },
  { code: "FROM_SUPPLIER", label: "Received from supplier (direct)" },
  { code: "LINKED_PURCHASE_ORDER", label: "Link to a completed purchase order" },
  { code: "COUNT_CORRECTION", label: "Physical inventory count correction" },
  { code: "RETURN_TO_STOCK", label: "Customer return back to stock" },
  { code: "DAMAGE", label: "Damaged / broken item" },
  { code: "LOSS", label: "Lost / missing item" },
  { code: "OTHER", label: "Other (specify)" },
] as const;

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Landmark, Save, ShieldCheck } from "lucide-react";
import { updateInsuranceTaxSettingsAction } from "@/app/settings-actions";
import { LocalizedText, useI18n } from "@/components/language-provider";

export function SystemSettingsWorkspace({
  organizationName,
  organizationCode,
  baseCurrencyCode,
  mainHubBranchName,
  mainHubBranchId,
  insuranceTaxEnabled,
  insuranceTaxAmount,
  insuranceTaxLabel,
  totalInsuranceTaxRecorded,
  insuredOrdersCount,
}: {
  organizationName: string;
  organizationCode: string;
  baseCurrencyCode: string;
  mainHubBranchName: string | null;
  mainHubBranchId: string | null;
  insuranceTaxEnabled: boolean;
  insuranceTaxAmount: string;
  insuranceTaxLabel: string;
  totalInsuranceTaxRecorded: string;
  insuredOrdersCount: number;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(insuranceTaxEnabled);
  const [amount, setAmount] = useState(insuranceTaxAmount);
  const [label, setLabel] = useState(insuranceTaxLabel);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await updateInsuranceTaxSettingsAction({
        insuranceTaxEnabled: enabled,
        insuranceTaxAmount: amount,
        insuranceTaxLabel: label,
      });
      setIsError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "Saved.");
      if (!result.error) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return <div className="system-settings-workspace" style={{ display: "grid", gap: 18 }}>
    <section className="my-workspace-metrics" aria-label={t("Organization summary")}>
      <article>
        <span><Building2 size={16}/><LocalizedText>Organization</LocalizedText></span>
        <strong>{organizationName}</strong>
        <small>{organizationCode} · {baseCurrencyCode}</small>
      </article>
      <article>
        <span><ShieldCheck size={16}/><LocalizedText>Main branch hub</LocalizedText></span>
        <strong>{mainHubBranchName ?? t("Not set")}</strong>
        <small>{mainHubBranchId ? <Link href={`/branches/${mainHubBranchId}`} className="text-button"><LocalizedText>Open branch settings</LocalizedText></Link> : <Link href="/branches" className="text-button"><LocalizedText>Choose main hub</LocalizedText></Link>}</small>
      </article>
      <article>
        <span><Landmark size={16}/><LocalizedText>Insurance tax accrued</LocalizedText></span>
        <strong>{Number(totalInsuranceTaxRecorded).toFixed(2)} {baseCurrencyCode}</strong>
        <small>{insuredOrdersCount} <LocalizedText>insured orders</LocalizedText> · <Link href="/finance" className="text-button"><LocalizedText>Open Finance</LocalizedText></Link></small>
      </article>
    </section>

    <section className="panel" style={{ padding: 20 }}>
      <div className="panel-head">
        <div>
          <span className="eyebrow"><LocalizedText>FINANCE & COMPLIANCE</LocalizedText></span>
          <h2 className="panel-title"><LocalizedText>Automatic insurance state tax</LocalizedText></h2>
        </div>
      </div>
      <p style={{ color: "#567087", marginBottom: 16 }}>
        <LocalizedText>When an optical order uses external company insurance (e.g., MaCNSS, CNOPS, Wafa Assurance), the system automatically records this mandatory fee owed to the state as an approved Finance expense (category INSURANCE_TAX) deducted from earnings. Internal store warranty (product replacement/refund) does not trigger this tax.</LocalizedText>
      </p>
      {message && <p className={isError ? "form-error" : "form-success"} role={isError ? "alert" : "status"}>{t(message)}</p>}
      <form onSubmit={save} className="management-form" style={{ maxWidth: 640 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)}/>
          <strong><LocalizedText>Automatically apply state tax on insured optical orders</LocalizedText></strong>
        </label>
        <label>
          <LocalizedText>Tax amount per insured order</LocalizedText> ({baseCurrencyCode})
          <input
            type="number"
            min="0"
            max="100000"
            step="0.01"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label>
          <LocalizedText>Finance entry label</LocalizedText>
          <input
            type="text"
            minLength={2}
            maxLength={120}
            required
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Insurance state tax"
          />
        </label>
        <button type="submit" className="primary-button action-button" disabled={busy}>
          <Save size={15}/>{busy ? t("Saving...") : t("Save insurance tax settings")}
        </button>
      </form>
    </section>
  </div>;
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, DollarSign, Plus } from "lucide-react";
import {
  approvePayrollRunAction,
  createPayrollRunAction,
  payPayrollRunAction,
  updatePayrollEntryAction,
} from "@/app/erp-fixes-actions";
import { SearchableSelect } from "@/components/searchable-select";

export type PayrollEntryRow = {
  id: string;
  employeeId: string;
  employeeName: string;
  baseSalary: string;
  bonusAmount: string;
  commissionAmount: string;
  deductionAmount: string;
  netPay: string;
  notes: string;
};

export type PayrollRunRow = {
  id: string;
  label: string;
  branchId: string | null;
  branchName: string;
  periodStart: string;
  periodEnd: string;
  currencyCode: string;
  totalGross: string;
  totalNet: string;
  status: string;
  notes: string;
  entries: PayrollEntryRow[];
};

export function PayrollWorkspace({
  runs,
  branches,
  baseCurrencyCode,
  canManage,
}: {
  runs: PayrollRunRow[];
  branches: { id: string; name: string }[];
  baseCurrencyCode: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState(runs[0]?.id ?? "");

  async function runAction<T>(
    action: (input: T) => Promise<{ error?: string; success?: string }>,
    input: T,
    closeCreate = false,
  ) {
    setBusy(true);
    setNotice("");
    try {
      const result = await action(input);
      setFailed(Boolean(result.error));
      setNotice(result.error ?? result.success ?? "Saved.");
      if (!result.error) {
        if (closeCreate) setCreating(false);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const fmt = (value: string, currency = baseCurrencyCode) =>
    `${new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} ${currency}`;

  return (
    <section className="management-table-panel">
      <div className="management-section-heading">
        <div>
          <span className="eyebrow">AUDITED PAYROLL &amp; COMMISSIONS</span>
          <h2>Staff salaries, bonuses &amp; commission runs</h2>
        </div>
        {canManage && (
          <button
            type="button"
            className="primary-button action-button"
            onClick={() => setCreating((open) => !open)}
          >
            <Plus size={15} /> New payroll run
          </button>
        )}
      </div>
      <p className="helper-text">
        Manage staff pay outside personal HR profiles. Draft runs pull base salaries and unsettled commission adjustments (including refund reversals). Approve and mark paid to record an audited accounting expense.
      </p>
      {notice && (
        <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>
          {notice}
        </p>
      )}
      {creating && canManage && (
        <form
          className="management-form finance-entry-form"
          onSubmit={(event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget);
            void runAction(
              createPayrollRunAction,
              {
                label: String(f.get("label") ?? ""),
                periodStart: String(f.get("periodStart") ?? ""),
                periodEnd: String(f.get("periodEnd") ?? ""),
                branchId: String(f.get("branchId") ?? ""),
                notes: String(f.get("notes") ?? ""),
              },
              true,
            );
          }}
        >
          <h3>Create draft payroll run</h3>
          <label>
            Run label
            <input name="label" required minLength={2} maxLength={120} placeholder="December 2026 Payroll" />
          </label>
          <label>
            Branch scope
            <SearchableSelect
              ariaLabel="Payroll branch scope"
              name="branchId"
              defaultValue=""
              options={[{ value: "", label: "All accessible branches" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
            />
          </label>
          <label>
            Period start
            <input name="periodStart" type="date" required />
          </label>
          <label>
            Period end
            <input name="periodEnd" type="date" required />
          </label>
          <label className="wide-field">
            Notes (optional)
            <input name="notes" maxLength={500} placeholder="Monthly salaries & settled commissions" />
          </label>
          <div className="wide-field finance-form-actions">
            <button type="button" className="secondary-button" onClick={() => setCreating(false)}>Cancel</button>
            <button className="primary-button action-button" disabled={busy}>Create draft run</button>
          </div>
        </form>
      )}
      {!runs.length && (
        <div className="empty-inline">No payroll runs recorded yet.</div>
      )}
      {runs.map((run) => {
        const isOpen = expandedRunId === run.id;
        return (
          <div key={run.id} style={{ border: "1px solid var(--border-color, #e2e8f0)", borderRadius: 10, padding: 14, marginTop: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div>
                <strong>{run.label}</strong>{" "}
                <span className={`period-status ${run.status.toLowerCase()}`}>{run.status}</span>
                <div style={{ fontSize: 12, color: "var(--muted-text, #64748b)" }}>
                  {run.branchName} · {run.periodStart.slice(0, 10)} → {run.periodEnd.slice(0, 10)} · {run.entries.length} staff · Net: {fmt(run.totalNet, run.currencyCode)}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button type="button" className="secondary-button" onClick={() => setExpandedRunId(isOpen ? "" : run.id)}>
                  {isOpen ? "Hide entries" : "View entries"}
                </button>
                {canManage && run.status === "DRAFT" && (
                  <button
                    type="button"
                    className="primary-button action-button"
                    disabled={busy}
                    onClick={() => void runAction(approvePayrollRunAction, run.id)}
                  >
                    <Check size={14} /> Approve
                  </button>
                )}
                {canManage && run.status === "APPROVED" && (
                  <button
                    type="button"
                    className="primary-button action-button"
                    disabled={busy}
                    onClick={() => void runAction(payPayrollRunAction, run.id)}
                  >
                    <DollarSign size={14} /> Mark paid
                  </button>
                )}
              </div>
            </div>
            {isOpen && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Base salary</th>
                      <th>Bonus</th>
                      <th>Commission</th>
                      <th>Deductions</th>
                      <th>Net pay</th>
                      {canManage && run.status === "DRAFT" && <th>Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {run.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{entry.employeeName}</td>
                        <td>{fmt(entry.baseSalary, run.currencyCode)}</td>
                        <td>{fmt(entry.bonusAmount, run.currencyCode)}</td>
                        <td>{fmt(entry.commissionAmount, run.currencyCode)}</td>
                        <td>{fmt(entry.deductionAmount, run.currencyCode)}</td>
                        <td><strong>{fmt(entry.netPay, run.currencyCode)}</strong></td>
                        {canManage && run.status === "DRAFT" && (
                          <td>
                            <details>
                              <summary className="text-button">Adjust</summary>
                              <form
                                style={{ display: "grid", gap: 6, minWidth: 200, paddingTop: 6 }}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  const f = new FormData(event.currentTarget);
                                  void runAction(updatePayrollEntryAction, {
                                    entryId: entry.id,
                                    baseSalary: String(f.get("baseSalary") ?? entry.baseSalary),
                                    bonusAmount: String(f.get("bonusAmount") ?? entry.bonusAmount),
                                    commissionAmount: String(f.get("commissionAmount") ?? entry.commissionAmount),
                                    deductionAmount: String(f.get("deductionAmount") ?? entry.deductionAmount),
                                    notes: String(f.get("notes") ?? ""),
                                  });
                                }}
                              >
                                <label>Base <input name="baseSalary" type="number" step="0.01" min="0" defaultValue={entry.baseSalary} /></label>
                                <label>Bonus <input name="bonusAmount" type="number" step="0.01" min="0" defaultValue={entry.bonusAmount} /></label>
                                <label>Commission <input name="commissionAmount" type="number" step="0.01" defaultValue={entry.commissionAmount} /></label>
                                <label>Deduction <input name="deductionAmount" type="number" step="0.01" min="0" defaultValue={entry.deductionAmount} /></label>
                                <label>Note <input name="notes" maxLength={300} defaultValue={entry.notes} /></label>
                                <button className="primary-button" disabled={busy}>Save</button>
                              </form>
                            </details>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

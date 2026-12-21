"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeDollarSign, Check, CircleDollarSign, Megaphone, PackageCheck, Plus, Send, Truck, Workflow } from "lucide-react";
import {
  adjustLoyaltyPointsAction,
  createBudgetAction,
  createCommissionPayoutAction,
  createCampaignAction,
  createMarketingCouponAction,
  createSalesTargetAction,
  createShipmentAction,
  createSupportTicketAction,
  createWorkflowRequestAction,
  createWorkflowRuleAction,
  recordBudgetSpendAction,
  reviewWorkflowRequestAction,
  reviewCommissionPayoutAction,
  payCommissionPayoutAction,
  updateCampaignStatusAction,
  updateShipmentStatusAction,
  updateSupportTicketAction,
  addSupportTicketMessageAction,
} from "@/app/operations-actions";
import { SearchableSelect } from "@/components/searchable-select";

type Branch = { id: string; name: string };
type Employee = { id: string; branchId: string; name: string };
type Customer = { id: string; name: string; phone: string; loyaltyPoints: number };
type Budget = { id: string; title: string; department: string; branchId: string; branch: string; startsAt: string; endsAt: string; amount: string; actual: string; status: string };
type Target = { id: string; title: string; branchId: string; branch: string; employeeId: string | null; employee: string; startsAt: string; endsAt: string; revenueTarget: string; salesCountTarget: number; commissionRate: string; actualRevenue: string; actualSales: number };
type CommissionPayout = { id: string; targetId: string; branch: string; employee: string; amount: string; salesRevenue: string; salesCount: number; status: string };
type Campaign = { id: string; name: string; description: string; channel: string; audienceSegment: string; budget: string; startsAt: string; endsAt: string; status: string };
type Coupon = { id: string; campaignId: string | null; campaign: string; code: string; discountType: string; discountValue: string; redeemed: number; usageLimit: number | null; startsAt: string; endsAt: string; status: string };
type LoyaltyEntry = { id: string; customer: string; customerId: string; phone: string; points: number; balance: number; type: string; description: string; createdAt: string };
type Shipment = { id: string; branchId: string; branch: string; carrier: string; trackingNumber: string; reference: string; recipient: string; destination: string; cost: string; status: string; expectedAt: string | null; createdAt: string; events: { id: string; status: string; note: string; actor: string; createdAt: string }[] };
type WorkflowRule = { id: string; name: string; entityType: string; threshold: string; permission: string; branch: string };
type WorkflowRequest = { id: string; branchId: string | null; entityType: string; title: string; amount: string; permission: string; status: string; requester: string; requestedAt: string; decisionNote: string | null };
type TicketMessage = { id: string; author: string; message: string; isInternal: boolean; createdAt: string };
type Ticket = { id: string; branchId: string; branch: string; number: string; customerId: string | null; customer: string; subject: string; description: string; category: string; priority: string; status: string; assignedToId: string | null; assignee: string; satisfaction: number | null; resolution: string | null; createdAt: string; messages: TicketMessage[] };

function money(value: string | number) {
  return `${Number(value).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
}

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString();
}

export function OperationsWorkspace({
  module,
  branches,
  employees,
  customers,
  budgets = [],
  targets = [],
  payouts = [],
  campaigns = [],
  coupons = [],
  loyaltyEntries = [],
  shipments = [],
  workflowRules = [],
  workflowRequests = [],
  tickets = [],
  canManage = false,
  canSpend = false,
  manageableApprovals = [],
  canApproveCommissions = false,
  canPayCommissions = false,
}: {
  module: string;
  branches: Branch[];
  employees: Employee[];
  customers: Customer[];
  budgets?: Budget[];
  targets?: Target[];
  payouts?: CommissionPayout[];
  campaigns?: Campaign[];
  coupons?: Coupon[];
  loyaltyEntries?: LoyaltyEntry[];
  shipments?: Shipment[];
  workflowRules?: WorkflowRule[];
  workflowRequests?: WorkflowRequest[];
  tickets?: Ticket[];
  canManage?: boolean;
  canSpend?: boolean;
  manageableApprovals?: string[];
  canApproveCommissions?: boolean;
  canPayCommissions?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<{ error?: string; success?: string }>) {
    setBusy(true);
    setFeedback("");
    try {
      const result = await action();
      setFailed(Boolean(result.error));
      setFeedback(result.error ?? result.success ?? "");
      if (!result.error) router.refresh();
    } catch (error) {
      setFailed(true);
      setFeedback(error instanceof Error ? error.message : "The operation failed.");
    } finally {
      setBusy(false);
    }
  }

  function feedbackNode() {
    return feedback ? <p className={failed ? "form-error" : "form-success"} role={failed ? "alert" : "status"}>{feedback}</p> : null;
  }

  if (module === "budgets") return <div className="operations-workspace">
    {canManage && <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void run(() => createBudgetAction({
        branchId: String(data.get("branchId") ?? ""), title: String(data.get("title") ?? ""),
        department: String(data.get("department") ?? ""), periodStart: String(data.get("periodStart") ?? ""),
        periodEnd: String(data.get("periodEnd") ?? ""), amount: String(data.get("amount") ?? ""),
      }));
    }}>
      <h2><BadgeDollarSign size={17}/>Create branch budget</h2>
      <SearchableSelect ariaLabel="Budget branch" name="branchId" placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/>
      <input name="title" required minLength={2} maxLength={120} placeholder="Budget name"/>
      <input name="department" maxLength={80} placeholder="Department (optional)"/>
      <label>Starts<input name="periodStart" type="date" required/></label>
      <label>Ends<input name="periodEnd" type="date" required/></label>
      <label>Planned amount (MAD)<input name="amount" type="number" min="0.01" step="0.01" required/></label>
      <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Submit budget</button>
      {feedbackNode()}
    </form>}
    <div className="operations-summary"><article><span>Budgets in scope</span><strong>{budgets.length}</strong></article><article><span>Pending approval</span><strong>{budgets.filter((row) => row.status === "PENDING_APPROVAL").length}</strong></article><article><span>Approved planned total</span><strong>{money(budgets.filter((row) => row.status === "APPROVED").reduce((sum, row) => sum + Number(row.amount), 0))}</strong></article></div>
    <div className="operations-record-list">{budgets.map((row) => {
      const variance = Number(row.amount) - Number(row.actual);
      return <article className="operations-record budget-record" key={row.id}><div><strong>{row.title}</strong><span>{row.branch}{row.department ? ` · ${row.department}` : ""} · {dateLabel(row.startsAt)} – {dateLabel(row.endsAt)}</span><small>Planned {money(row.amount)} · Actual {money(row.actual)} · Remaining {money(variance)}</small></div><div><span className={`status ${row.status === "APPROVED" ? "active" : row.status === "PENDING_APPROVAL" ? "pending" : "neutral"}`}>{row.status.replaceAll("_", " ")}</span>{canSpend && row.status === "APPROVED" && <form className="budget-spend-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        void run(() => recordBudgetSpendAction({
          budgetId: row.id, category: String(data.get("category") ?? ""),
          description: String(data.get("description") ?? ""), amount: String(data.get("amount") ?? ""),
        }));
      }}><input name="category" required minLength={2} maxLength={80} placeholder="Expense category"/><input name="description" required minLength={3} maxLength={250} placeholder="Purpose"/><input name="amount" type="number" min="0.01" step="0.01" required placeholder="Amount"/><button className="secondary-button compact" disabled={busy}>Record spend</button></form>}</div></article>;
    })}{budgets.length === 0 && <div className="empty-state">No budgets have been created in your branch scope.</div>}</div>
    <p className="module-info">Actuals are calculated from recorded finance expense entries in the budget period. Draft or pending budgets are not treated as approved spending authority.</p>
  </div>;

  if (module === "targets-commissions") return <div className="operations-workspace">
    {canManage && <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void run(() => createSalesTargetAction({
        branchId: String(data.get("branchId") ?? ""), employeeId: String(data.get("employeeId") ?? ""),
        title: String(data.get("title") ?? ""), periodStart: String(data.get("periodStart") ?? ""),
        periodEnd: String(data.get("periodEnd") ?? ""), revenueTarget: String(data.get("revenueTarget") ?? ""),
        salesCountTarget: String(data.get("salesCountTarget") ?? "0"), commissionRate: String(data.get("commissionRate") ?? "0"),
      }));
    }}>
      <h2><CircleDollarSign size={17}/>Set a sales target and commission rate</h2>
      <SearchableSelect ariaLabel="Target branch" name="branchId" placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/>
      <SearchableSelect ariaLabel="Target employee, optional" name="employeeId" placeholder="Branch-wide target" options={[{ value: "", label: "Branch-wide target" }, ...employees.map((employee) => ({ value: employee.id, label: `${employee.name} · ${employee.branchId}` }))]}/>
      <input name="title" required minLength={2} maxLength={120} placeholder="Target name"/>
      <label>Starts<input name="periodStart" type="date" required/></label><label>Ends<input name="periodEnd" type="date" required/></label>
      <label>Revenue target (MAD)<input name="revenueTarget" type="number" min="0" step="0.01" required/></label>
      <label>Sale count<input name="salesCountTarget" type="number" min="0" step="1" defaultValue="0"/></label>
      <label>Commission rate (%)<input name="commissionRate" type="number" min="0" max="100" step="0.01" defaultValue="0"/></label>
      <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Save target</button>{feedbackNode()}
    </form>}
    <div className="operations-summary"><article><span>Active targets</span><strong>{targets.filter((target) => new Date(target.endsAt) >= new Date()).length}</strong></article><article><span>Revenue target total</span><strong>{money(targets.reduce((sum, target) => sum + Number(target.revenueTarget), 0))}</strong></article><article><span>Estimated commissions accrued</span><strong>{money(targets.reduce((sum, target) => sum + Number(target.actualRevenue) * Number(target.commissionRate) / 100, 0))}</strong></article></div>
    <div className="operations-record-list">{targets.map((target) => {
      const revenue = Number(target.actualRevenue);
      const goal = Number(target.revenueTarget);
      const percentage = goal > 0 ? Math.min(100, Math.round((revenue / goal) * 100)) : 0;
      return <article className="operations-record target-record" key={target.id}><div><strong>{target.title}</strong><span>{target.branch} · {target.employee} · {dateLabel(target.startsAt)} – {dateLabel(target.endsAt)}</span><small>{money(target.actualRevenue)} / {money(target.revenueTarget)} · {target.actualSales} / {target.salesCountTarget} sales · {target.commissionRate}% commission · accrued {money(revenue * Number(target.commissionRate) / 100)}</small><div className="target-progress"><i style={{ width: `${percentage}%` }}/></div></div><div className="operations-inline-actions"><strong>{percentage}%</strong>{canManage && target.employeeId && Number(target.commissionRate) > 0 && !payouts.some((payout) => payout.targetId === target.id) && <button type="button" className="secondary-button compact" disabled={busy} onClick={() => void run(() => createCommissionPayoutAction(target.id))}>Generate payout</button>}</div></article>;
    })}{targets.length === 0 && <div className="empty-state">Create a target to start tracking branch and employee performance.</div>}</div>
    <h2 className="operations-section-heading">Commission payouts</h2>
    <div className="operations-record-list">{payouts.map((payout) => <article className="operations-record" key={payout.id}><div><strong>{payout.employee} · {money(payout.amount)}</strong><span>{payout.branch} · {payout.salesCount} sales · revenue {money(payout.salesRevenue)}</span></div><div className="operations-inline-actions"><span className={`status ${payout.status === "PAID" ? "active" : payout.status === "PENDING_APPROVAL" ? "pending" : "neutral"}`}>{payout.status.replaceAll("_", " ")}</span>{payout.status === "PENDING_APPROVAL" && canApproveCommissions && <><button type="button" className="secondary-button compact" disabled={busy} onClick={() => void run(() => reviewCommissionPayoutAction({ payoutId: payout.id, decision: "APPROVED" }))}>Approve</button><button type="button" className="danger-button compact" disabled={busy} onClick={() => void run(() => reviewCommissionPayoutAction({ payoutId: payout.id, decision: "REJECTED" }))}>Reject</button></>}{payout.status === "APPROVED" && canPayCommissions && <button type="button" className="primary-button compact" disabled={busy} onClick={() => void run(() => payCommissionPayoutAction(payout.id))}>Pay</button>}</div></article>)}{payouts.length === 0 && <div className="empty-state">No commission payouts generated.</div>}</div>
    <p className="module-info">Revenue attainment is derived from completed POS sales. Commission amounts are accrued estimates from the configured rate; they do not represent payroll approval or payment.</p>
  </div>;

  if (module === "marketing-loyalty") return <div className="operations-workspace">
    {canManage && <div className="operations-form-grid">
      <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        void run(() => createCampaignAction({
          name: String(data.get("name") ?? ""), description: String(data.get("description") ?? ""),
          channel: String(data.get("channel") ?? "IN_STORE"), audienceSegment: String(data.get("audienceSegment") ?? "ALL_CUSTOMERS"),
          budgetAmount: String(data.get("budgetAmount") ?? "0"),
          startsAt: String(data.get("startsAt") ?? ""), endsAt: String(data.get("endsAt") ?? ""),
        }));
      }}>
        <h2><Megaphone size={17}/>Create campaign</h2><input name="name" required minLength={2} maxLength={120} placeholder="Campaign name"/>
        <textarea name="description" maxLength={1000} placeholder="Campaign objective or audience"/>
        <SearchableSelect ariaLabel="Campaign channel" name="channel" options={["IN_STORE", "EMAIL", "SMS", "SOCIAL", "MULTI_CHANNEL"].map((value) => ({ value, label: value.replaceAll("_", " ") }))}/>
        <SearchableSelect ariaLabel="Campaign customer segment" name="audienceSegment" options={["ALL_CUSTOMERS", "NEW_CUSTOMERS", "RETURNING_CUSTOMERS", "LOYAL_CUSTOMERS"].map((value) => ({ value, label: value.replaceAll("_", " ") }))}/>
        <label>Budget (MAD)<input name="budgetAmount" type="number" min="0" step="0.01" defaultValue="0"/></label>
        <label>Starts<input name="startsAt" type="datetime-local" required/></label><label>Ends<input name="endsAt" type="datetime-local" required/></label>
        <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Save campaign</button>
      </form>
      <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        void run(() => createMarketingCouponAction({
          campaignId: String(data.get("campaignId") ?? ""), code: String(data.get("code") ?? ""),
          discountType: String(data.get("discountType") ?? "PERCENT"), discountValue: String(data.get("discountValue") ?? ""),
          usageLimit: String(data.get("usageLimit") ?? ""), startsAt: String(data.get("couponStartsAt") ?? ""),
          endsAt: String(data.get("couponEndsAt") ?? ""),
        }));
      }}>
        <h2><PackageCheck size={17}/>Create POS coupon</h2>
        <SearchableSelect ariaLabel="Coupon campaign" name="campaignId" options={[{ value: "", label: "No linked campaign" }, ...campaigns.map((campaign) => ({ value: campaign.id, label: campaign.name }))]}/>
        <input name="code" required minLength={3} maxLength={30} placeholder="Coupon code"/>
        <SearchableSelect ariaLabel="Discount type" name="discountType" options={[{ value: "PERCENT", label: "Percentage" }, { value: "FIXED", label: "Fixed amount" }]}/>
        <label>Discount value<input name="discountValue" type="number" min="0.01" step="0.01" required/></label>
        <label>Maximum redemptions<input name="usageLimit" type="number" min="1" step="1" placeholder="Unlimited"/></label>
        <label>Starts<input name="couponStartsAt" type="datetime-local" required/></label><label>Ends<input name="couponEndsAt" type="datetime-local" required/></label>
        <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Create coupon</button>
      </form>
    </div>}
    {feedbackNode()}
    <h2 className="operations-section-heading">Campaigns</h2>
    <div className="operations-record-list">{campaigns.map((campaign) => <article className="operations-record" key={campaign.id}><div><strong>{campaign.name}</strong><span>{campaign.channel.replaceAll("_", " ")} · {campaign.audienceSegment.replaceAll("_", " ")} · {dateLabel(campaign.startsAt)} – {dateLabel(campaign.endsAt)}</span><small>{campaign.description || "No campaign description"} · budget {money(campaign.budget)}</small></div><div className="operations-inline-actions"><span className={`status ${campaign.status === "ACTIVE" ? "active" : "neutral"}`}>{campaign.status}</span>{canManage && <SearchableSelect ariaLabel={`Status for ${campaign.name}`} value={campaign.status} options={["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"].map((value) => ({ value, label: value }))} onChange={(status) => void run(() => updateCampaignStatusAction({ campaignId: campaign.id, status }))}/>}</div></article>)}{campaigns.length === 0 && <div className="empty-state">No campaigns yet.</div>}</div>
    <h2 className="operations-section-heading">Coupon performance</h2>
    <div className="operations-record-list">{coupons.map((coupon) => <article className="operations-record" key={coupon.id}><div><strong>{coupon.code}</strong><span>{coupon.campaign || "Standalone coupon"} · {coupon.discountType === "PERCENT" ? `${coupon.discountValue}% off` : `${money(coupon.discountValue)} off`}</span><small>{coupon.redeemed} redeemed{coupon.usageLimit === null ? "" : ` of ${coupon.usageLimit}`} · valid {dateLabel(coupon.startsAt)} – {dateLabel(coupon.endsAt)}</small></div><span className={`status ${coupon.status === "ACTIVE" ? "active" : "neutral"}`}>{coupon.status}</span></article>)}{coupons.length === 0 && <div className="empty-state">Create a coupon to make an offer available at POS.</div>}</div>
    {canManage && <form className="operations-form loyalty-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void run(() => adjustLoyaltyPointsAction({
        customerId: String(data.get("customerId") ?? ""), branchId: String(data.get("loyaltyBranchId") ?? ""),
        points: String(data.get("points") ?? ""), type: String(data.get("type") ?? "EARN"),
        description: String(data.get("description") ?? ""),
      }));
    }}>
      <h2><CircleDollarSign size={17}/>Record loyalty points</h2>
      <SearchableSelect ariaLabel="Loyalty customer" name="customerId" placeholder="Select customer" searchPlaceholder="Search customers" options={customers.map((customer) => ({ value: customer.id, label: `${customer.name} · ${customer.phone} · ${customer.loyaltyPoints} points` }))}/>
      <SearchableSelect ariaLabel="Loyalty branch" name="loyaltyBranchId" placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/>
      <SearchableSelect ariaLabel="Points action" name="type" options={[{ value: "EARN", label: "Award points" }, { value: "REDEEM", label: "Redeem points" }, { value: "ADJUSTMENT", label: "Manual adjustment" }]}/>
      <label>Points<input name="points" type="number" min="1" step="1" required/></label><input name="description" required minLength={3} maxLength={250} placeholder="Reason or sale reference"/>
      <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Record points</button>
    </form>}
    <h2 className="operations-section-heading">Recent loyalty ledger</h2>
    <div className="operations-record-list">{loyaltyEntries.map((entry) => <article className="operations-record" key={entry.id}><div><strong>{entry.customer}</strong><span>{entry.type} · {entry.description} · {new Date(entry.createdAt).toLocaleString()}</span></div><strong className={entry.points < 0 ? "negative-value" : "positive-value"}>{entry.points > 0 ? "+" : ""}{entry.points} · {entry.balance} balance</strong></article>)}{loyaltyEntries.length === 0 && <div className="empty-state">Loyalty activity will appear here.</div>}</div>
  </div>;

  if (module === "logistics") return <div className="operations-workspace">
    {canManage && <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void run(() => createShipmentAction({
        branchId: String(data.get("branchId") ?? ""), carrier: String(data.get("carrier") ?? ""),
        trackingNumber: String(data.get("trackingNumber") ?? ""), referenceType: String(data.get("referenceType") ?? ""),
        referenceId: String(data.get("referenceId") ?? ""), recipientName: String(data.get("recipientName") ?? ""),
        recipientPhone: String(data.get("recipientPhone") ?? ""), destination: String(data.get("destination") ?? ""),
        transportCost: String(data.get("transportCost") ?? "0"), expectedAt: String(data.get("expectedAt") ?? ""),
        notes: String(data.get("notes") ?? ""),
      }));
    }}>
      <h2><Truck size={17}/>Register shipment</h2>
      <SearchableSelect ariaLabel="Shipment branch" name="branchId" placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/>
      <input name="carrier" required minLength={2} maxLength={100} placeholder="Carrier"/>
      <input name="trackingNumber" maxLength={100} placeholder="Tracking number (optional)"/>
      <SearchableSelect ariaLabel="Shipment linked record type" name="referenceType" options={[{ value: "", label: "No linked record" }, { value: "SALE", label: "Customer sale" }, { value: "TRANSFER", label: "Stock transfer" }, { value: "PURCHASE_ORDER", label: "Purchase order" }]}/>
      <input name="referenceId" maxLength={100} placeholder="Linked record ID (optional)"/>
      <input name="recipientName" required minLength={2} maxLength={120} placeholder="Recipient"/>
      <input name="recipientPhone" maxLength={40} placeholder="Recipient phone"/>
      <input name="destination" required minLength={3} maxLength={500} placeholder="Delivery address"/>
      <label>Transport cost (MAD)<input name="transportCost" type="number" min="0" step="0.01" defaultValue="0"/></label>
      <label>Expected delivery<input name="expectedAt" type="date"/></label>
      <textarea name="notes" maxLength={1000} placeholder="Delivery instructions"/>
      <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Save shipment</button>{feedbackNode()}
    </form>}
    <div className="operations-summary"><article><span>Shipments</span><strong>{shipments.length}</strong></article><article><span>In transit</span><strong>{shipments.filter((row) => ["DISPATCHED", "IN_TRANSIT"].includes(row.status)).length}</strong></article><article><span>Transport cost</span><strong>{money(shipments.reduce((sum, row) => sum + Number(row.cost), 0))}</strong></article></div>
    <div className="operations-record-list">{shipments.map((shipment) => <article className="operations-record" key={shipment.id}><div><strong>{shipment.carrier} · {shipment.recipient}</strong><span>{shipment.branch} · {shipment.destination}{shipment.trackingNumber ? ` · ${shipment.trackingNumber}` : ""}</span><small>{shipment.reference || "No linked order"} · cost {money(shipment.cost)}{shipment.expectedAt ? ` · ETA ${dateLabel(shipment.expectedAt)}` : ""} · created {dateLabel(shipment.createdAt)}</small>{shipment.events.length > 0 && <div className="shipment-events">{shipment.events.map((event) => <span key={event.id}><b>{event.status.replaceAll("_", " ")}</b> · {event.actor} · {new Date(event.createdAt).toLocaleString()}{event.note ? ` · ${event.note}` : ""}</span>)}</div>}</div><div className="operations-inline-actions"><span className={`status ${shipment.status === "DELIVERED" ? "active" : "pending"}`}>{shipment.status.replaceAll("_", " ")}</span>{canManage && <SearchableSelect ariaLabel={`Shipment ${shipment.id} status`} value={shipment.status} options={["PREPARING", "DISPATCHED", "IN_TRANSIT", "DELIVERED", "FAILED", "RETURNED"].map((value) => ({ value, label: value }))} onChange={(status) => void run(() => updateShipmentStatusAction({ shipmentId: shipment.id, status, trackingNumber: shipment.trackingNumber, notes: "" }))}/>}</div></article>)}{shipments.length === 0 && <div className="empty-state">No shipments have been registered.</div>}</div>
  </div>;

  if (module === "workflow-center") return <div className="operations-workspace">
    {canManage && <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void run(() => createWorkflowRuleAction({
        name: String(data.get("ruleName") ?? ""), entityType: String(data.get("entityType") ?? ""),
        thresholdAmount: String(data.get("thresholdAmount") ?? "0"), approverPermission: String(data.get("approverPermission") ?? ""),
        branchId: String(data.get("ruleBranchId") ?? ""),
      }));
    }}>
      <h2><Workflow size={17}/>Configure approval threshold</h2>
      <input name="ruleName" required minLength={2} maxLength={120} placeholder="Rule name"/>
      <SearchableSelect ariaLabel="Workflow record type" name="entityType" options={["BUDGET", "BUDGET_SPEND", "PURCHASE_ORDER", "STOCK_TRANSFER", "FINANCE_ENTRY", "FINANCIAL_TRANSFER", "CASH_SESSION_CLOSE", "EXPENSE", "OTHER"].map((value) => ({ value, label: value.replaceAll("_", " ") }))}/>
      <label>Approval threshold (MAD)<input name="thresholdAmount" type="number" min="0" step="0.01" required/></label>
      <SearchableSelect ariaLabel="Approver permission" name="approverPermission" options={[{ value: "approve_budgets", label: "Budget approver" }, { value: "approve_purchase_orders", label: "Purchase order approver" }, { value: "approve_stock_transfers", label: "Stock transfer approver" }, { value: "approve_finance_entries", label: "Finance approver" }]}/>
      <SearchableSelect ariaLabel="Rule branch scope" name="ruleBranchId" options={[{ value: "", label: "All branches" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]}/>
      <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Save rule</button>{feedbackNode()}
    </form>}
    {canManage && <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void run(() => createWorkflowRequestAction({
        branchId: String(data.get("requestBranchId") ?? ""), entityType: String(data.get("requestType") ?? ""),
        title: String(data.get("requestTitle") ?? ""), amount: String(data.get("requestAmount") ?? "0"),
        approverPermission: String(data.get("requestApprover") ?? ""),
      }));
    }}>
      <h2><Send size={17}/>Submit approval request</h2>
      <SearchableSelect ariaLabel="Approval branch" name="requestBranchId" options={[{ value: "", label: "Organization-wide" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))]}/>
      <SearchableSelect ariaLabel="Approval type" name="requestType" options={["BUDGET", "BUDGET_SPEND", "PURCHASE_ORDER", "STOCK_TRANSFER", "FINANCE_ENTRY", "FINANCIAL_TRANSFER", "CASH_SESSION_CLOSE", "EXPENSE", "OTHER"].map((value) => ({ value, label: value.replaceAll("_", " ") }))}/>
      <input name="requestTitle" required minLength={3} maxLength={160} placeholder="Request summary"/>
      <label>Amount (MAD)<input name="requestAmount" type="number" min="0" step="0.01" defaultValue="0"/></label>
      <SearchableSelect ariaLabel="Required approval capability" name="requestApprover" options={[{ value: "approve_budgets", label: "Budget approver" }, { value: "approve_purchase_orders", label: "Purchase order approver" }, { value: "approve_stock_transfers", label: "Stock transfer approver" }, { value: "approve_finance_entries", label: "Finance approver" }]}/>
      <button className="secondary-button action-button" disabled={busy}><Send size={14}/>Submit request</button>
    </form>}
    {feedbackNode()}
    <h2 className="operations-section-heading">Rules</h2>
    <div className="operations-record-list">{workflowRules.map((rule) => <article className="operations-record" key={rule.id}><div><strong>{rule.name}</strong><span>{rule.entityType.replaceAll("_", " ")} · {rule.branch || "All branches"} · requires approval at/above {money(rule.threshold)}</span></div><span className="status active">{rule.permission.replaceAll("_", " ")}</span></article>)}{workflowRules.length === 0 && <div className="empty-state">No configurable rules yet. Unconfigured budgets are routed to budget approvers by default.</div>}</div>
    <h2 className="operations-section-heading">Approval queue</h2>
    <div className="operations-record-list">{workflowRequests.map((request) => <article className="operations-record" key={request.id}><div><strong>{request.title}</strong><span>{request.entityType.replaceAll("_", " ")} · {request.requester} · {request.branchId ? branches.find((branch) => branch.id === request.branchId)?.name ?? "Branch" : "Organization"} · {dateLabel(request.requestedAt)}</span><small>{money(request.amount)}{request.decisionNote ? ` · ${request.decisionNote}` : ""}</small></div><div className="operations-inline-actions"><span className={`status ${request.status === "APPROVED" ? "active" : request.status === "PENDING" ? "pending" : "neutral"}`}>{request.status}</span>{request.status === "PENDING" && manageableApprovals.includes(request.permission) && <><button type="button" className="secondary-button compact" aria-label="Approve request" disabled={busy} onClick={() => void run(() => reviewWorkflowRequestAction({ requestId: request.id, decision: "APPROVED", note: "" }))}><Check size={13}/></button><button type="button" className="danger-button compact" aria-label="Reject request" disabled={busy} onClick={() => void run(() => reviewWorkflowRequestAction({ requestId: request.id, decision: "REJECTED", note: "" }))}>Reject</button></>}</div></article>)}{workflowRequests.length === 0 && <div className="empty-state">No approval requests in this scope.</div>}</div>
  </div>;

  if (module === "customer-support") return <div className="operations-workspace">
    {canManage && <form className="operations-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void run(() => createSupportTicketAction({
        branchId: String(data.get("ticketBranchId") ?? ""), customerId: String(data.get("ticketCustomerId") ?? ""),
        subject: String(data.get("subject") ?? ""), description: String(data.get("description") ?? ""),
        category: String(data.get("category") ?? "OTHER"), priority: String(data.get("priority") ?? "NORMAL"),
      }));
    }}>
      <h2><Send size={17}/>Open support ticket</h2>
      <SearchableSelect ariaLabel="Ticket branch" name="ticketBranchId" placeholder="Select branch" options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}/>
      <SearchableSelect ariaLabel="Ticket customer" name="ticketCustomerId" placeholder="Walk-in / unknown" searchPlaceholder="Search customers" options={[{ value: "", label: "No linked customer" }, ...customers.map((customer) => ({ value: customer.id, label: `${customer.name} · ${customer.phone}` }))]}/>
      <input name="subject" required minLength={3} maxLength={160} placeholder="Issue summary"/>
      <textarea name="description" required minLength={5} maxLength={4000} placeholder="Describe the issue and expected follow-up"/>
      <SearchableSelect ariaLabel="Ticket category" name="category" options={["COMPLAINT", "PRODUCT", "DELIVERY", "PAYMENT", "SERVICE", "OTHER"].map((value) => ({ value, label: value }))}/>
      <SearchableSelect ariaLabel="Ticket priority" name="priority" options={["LOW", "NORMAL", "HIGH", "URGENT"].map((value) => ({ value, label: value }))}/>
      <button className="primary-button action-button" disabled={busy}><Plus size={14}/>Create ticket</button>{feedbackNode()}
    </form>}
    <div className="operations-summary"><article><span>Open tickets</span><strong>{tickets.filter((ticket) => !["RESOLVED", "CLOSED"].includes(ticket.status)).length}</strong></article><article><span>Urgent</span><strong>{tickets.filter((ticket) => ticket.priority === "URGENT" && !["RESOLVED", "CLOSED"].includes(ticket.status)).length}</strong></article><article><span>Tickets in scope</span><strong>{tickets.length}</strong></article></div>
    <div className="operations-record-list">{tickets.map((ticket) => <SupportTicketCard key={ticket.id} ticket={ticket} employees={employees.filter((employee) => employee.branchId === ticket.branchId)} canManage={canManage} busy={busy} run={run}/ >)}{tickets.length === 0 && <div className="empty-state">No support tickets in this branch scope.</div>}</div>
  </div>;

  return <div className="empty-state">This operations page is not available.</div>;
}

function SupportTicketCard({ ticket, employees, canManage, busy, run }: {
  ticket: Ticket; employees: Employee[]; canManage: boolean; busy: boolean;
  run: (action: () => Promise<{ error?: string; success?: string }>) => Promise<void>;
}) {
  const [reply, setReply] = useState("");
  const [status, setStatus] = useState(ticket.status);
  const [assignee, setAssignee] = useState(ticket.assignedToId ?? "");
  const [resolution, setResolution] = useState(ticket.resolution ?? "");
  const [satisfaction, setSatisfaction] = useState(ticket.satisfaction?.toString() ?? "");
  return <article className="operations-record ticket-record">
    <div className="ticket-heading"><div><strong>{ticket.number} · {ticket.subject}</strong><span>{ticket.branch} · {ticket.customer} · {ticket.category} · opened {dateLabel(ticket.createdAt)}</span></div><span className={`status ${ticket.priority === "URGENT" ? "pending" : "neutral"}`}>{ticket.priority}</span></div>
    <p className="ticket-description">{ticket.description}</p>
    {canManage && <div className="ticket-controls">
      <SearchableSelect ariaLabel={`Ticket ${ticket.number} status`} value={status} options={["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "RESOLVED", "CLOSED"].map((value) => ({ value, label: value.replaceAll("_", " ") }))} onChange={setStatus}/>
      <SearchableSelect ariaLabel={`Ticket ${ticket.number} assignee`} value={assignee} options={[{ value: "", label: "Unassigned" }, ...employees.map((employee) => ({ value: employee.id, label: employee.name }))]} onChange={setAssignee}/>
      <input aria-label="Ticket resolution" value={resolution} onChange={(event) => setResolution(event.target.value)} placeholder="Resolution note"/>
      <SearchableSelect ariaLabel={`Ticket ${ticket.number} satisfaction`} value={satisfaction} options={[{ value: "", label: "No rating" }, ...[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} / 5` }))]} onChange={setSatisfaction}/>
      <button type="button" className="secondary-button compact" disabled={busy} onClick={() => void run(() => updateSupportTicketAction({ ticketId: ticket.id, status, assignedToId: assignee, resolution, satisfaction }))}>Save updates</button>
    </div>}
    {ticket.messages.length > 0 && <div className="ticket-messages">{ticket.messages.map((message) => <p key={message.id}><strong>{message.author}{message.isInternal ? " · internal" : ""}</strong><span>{message.message}</span><small>{new Date(message.createdAt).toLocaleString()}</small></p>)}</div>}
    {canManage && <form className="ticket-reply" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const message = reply;
      void run(() => addSupportTicketMessageAction({ ticketId: ticket.id, message, isInternal: true }).then((result) => {
        if (!result.error) setReply("");
        return result;
      }));
    }}><input value={reply} onChange={(event) => setReply(event.target.value)} required maxLength={4000} placeholder="Add internal follow-up"/><button className="secondary-button compact" disabled={busy}><Send size={13}/>Reply</button></form>}
  </article>;
}

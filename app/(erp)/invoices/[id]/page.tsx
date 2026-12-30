import { notFound } from "next/navigation";
import { Prisma } from "@prisma/client";
import { InvoiceDetailWorkspace } from "@/components/invoice-detail-workspace";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { getInvoicePaymentStatus } from "@/lib/invoice-status";
import { getInvoiceCostSummary } from "@/lib/invoice-cost";

export const instant = false;

export default async function InvoiceDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("view_sales");
  const prisma = getPrisma();
  const canManageCredit = user.roles.includes("Super Administrator") || user.permissions.has("manage_customer_credit");
  const sale = await prisma.sale.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
    },
    include: {
      branch: { select: { name: true, address: true, phone: true, operationalConfig: { select: { paymentMethods: true } } } },
      customer: { select: { id: true, fullName: true, phone: true, email: true, address: true, city: true } },
      items: {
        include: {
          product: { select: { name: true, sku: true, productType: true } },
          variant: { select: { sku: true } },
        },
        orderBy: { id: "asc" },
      },
      payments: {
        include: {
          recordedBy: { select: { fullName: true } },
          reversalRecord: { select: { id: true, reason: true, createdAt: true } },
          creditAllocation: { select: { id: true, creditId: true, amount: true } },
        },
        orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
      },
      returns: { select: { number: true, status: true, refundAmount: true, createdAt: true, reason: true, creditNote: { select: { number: true } } }, orderBy: { createdAt: "desc" } },
      opticalOrder: { select: { id: true, number: true, status: true, expectedAt: true } },
    },
  });
  if (!sale) notFound();

  const bankAccounts = user.roles.includes("Super Administrator") || user.permissions.has("collect_invoice_payments") || user.permissions.has("manage_payments")
    ? await prisma.bankAccount.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          currencyCode: sale.currencyCode,
          OR: [{ branchId: null }, { branchId: sale.branchId }],
        },
        select: { id: true, name: true, bankName: true, accountLastFour: true, currencyCode: true },
        orderBy: { name: "asc" },
      })
    : [];
  const credits = canManageCredit && sale.customerId
    ? await prisma.customerCredit.findMany({
        where: {
          organizationId: user.organizationId,
          customerId: sale.customerId,
          branchId: sale.branchId,
          currencyCode: sale.currencyCode,
          balance: { gt: 0 },
        },
        select: { id: true, amount: true, balance: true, method: true, reference: true, receivedAt: true },
        orderBy: { receivedAt: "asc" },
      })
    : [];
  const employee = sale.salesEmployeeId ? await prisma.employee.findFirst({
    where: { id: sale.salesEmployeeId, branch: { organizationId: user.organizationId } },
    include: { user: { select: { fullName: true } } },
  }) : null;
  const canRecordPayment = user.roles.includes("Super Administrator")
    || user.permissions.has("collect_invoice_payments")
    || user.permissions.has("manage_payments");
  const canViewCosts = user.roles.includes("Super Administrator")
    || user.permissions.has("view_finances")
    || user.permissions.has("manage_accounting");
  const canResolvePendingCosts = user.roles.includes("Super Administrator")
    || user.permissions.has("view_finances")
    || user.permissions.has("manage_prices")
    || user.permissions.has("manage_accounting");
  const costSummary = getInvoiceCostSummary({
    subtotal: sale.subtotal,
    recordedCost: sale.costAmount,
    manualCostTotal: sale.manualCostTotal,
    hasPendingItemCosts: sale.items.some((item) => item.isCustomPending),
  });
  const canLinkPendingProducts = user.roles.includes("Super Administrator")
    || user.permissions.has("manage_products")
    || user.permissions.has("manage_inventory")
    || user.permissions.has("manage_optical_workflow");
  const pendingCostSuppliers = canResolvePendingCosts
    ? await prisma.supplier.findMany({
        where: { organizationId: user.organizationId, status: "ACTIVE" },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const pendingLinkProducts = canLinkPendingProducts
    ? await prisma.product.findMany({
        where: {
          organizationId: user.organizationId,
          status: "ACTIVE",
          productType: { in: ["OPTICAL_FRAME", "SUNGLASSES", "OPTICAL_ACCESSORY"] },
        },
        select: { id: true, name: true, sku: true, productType: true },
        orderBy: { name: "asc" },
        take: 500,
      })
    : [];
  const canReassignAttribution = user.roles.includes("Super Administrator") || user.permissions.has("reassign_attribution");
  const attributionEmployees = canReassignAttribution
    ? await prisma.employee.findMany({
        where: { status: "ACTIVE", branch: { organizationId: user.organizationId } },
        select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
        orderBy: { employeeNumber: "asc" },
        take: 200,
      })
    : [];
  const paymentMethods = Array.isArray(sale.branch.operationalConfig?.paymentMethods)
    ? sale.branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
    : [];
  const paymentStatus = getInvoicePaymentStatus({
    status: sale.status,
    balance: sale.balanceAmount.toString(),
    paid: sale.paidAmount.toString(),
    dueAt: sale.dueAt?.toISOString() ?? null,
  });

  return <InvoiceDetailWorkspace
    canRecordPayment={canRecordPayment}
    canReversePayment={user.roles.includes("Super Administrator") || user.permissions.has("manage_payments")}
    canManageCredit={canManageCredit}
    canViewCosts={canViewCosts}
    canResolvePendingCosts={canResolvePendingCosts}
    canRecordInvoiceCost={canResolvePendingCosts}
    canLinkPendingProducts={canLinkPendingProducts}
    canReassignAttribution={canReassignAttribution}
    attributionEmployees={attributionEmployees.map((emp) => ({ id: emp.id, name: emp.user?.fullName ?? emp.fullName ?? emp.employeeNumber }))}
    suppliers={pendingCostSuppliers}
    catalogProducts={pendingLinkProducts}
    paymentMethods={paymentMethods}
    bankAccounts={bankAccounts}
    credits={credits.map((credit) => ({
      id: credit.id,
      amount: credit.amount.toString(),
      balance: credit.balance.toString(),
      method: credit.method,
      reference: credit.reference,
      receivedAt: credit.receivedAt.toISOString(),
    }))}
    invoice={{
      id: sale.id,
      number: sale.number,
      date: sale.createdAt.toISOString(),
      dueAt: sale.dueAt?.toISOString().slice(0, 10) ?? "",
      currencyCode: sale.currencyCode,
      status: ["CANCELLED", "VOID", "REFUNDED", "PARTIALLY_REFUNDED"].includes(sale.status) ? sale.status : "ISSUED",
      paymentStatus,
      fulfillmentStatus: sale.opticalOrder?.status ?? "NOT_TRACKED",
      branch: { name: sale.branch.name, address: sale.branch.address, phone: sale.branch.phone },
      employee: employee?.user?.fullName ?? employee?.fullName ?? "—",
      customer: sale.customer ? {
        name: sale.customer.fullName,
        id: sale.customer.id,
        phone: sale.customer.phone,
        email: sale.customer.email,
        address: sale.customer.address,
        city: sale.customer.city,
      } : null,
      subtotal: sale.items.reduce((sum, item) => sum.plus(item.unitPrice.mul(item.quantity)), new Prisma.Decimal(0)).toFixed(2),
      discount: sale.discountAmount.toString(),
      tax: sale.tax.toString(),
      total: sale.total.toString(),
      recordedCost: sale.costAmount.toString(),
      manualCostTotal: sale.manualCostTotal?.toString() ?? null,
      grossProfitEstimate: costSummary.grossProfit?.toString() ?? null,
      paid: sale.paidAmount.toString(),
      balance: sale.balanceAmount.toString(),
      items: sale.items.map((item) => {
        const pricingSnapshot = item.pricingSnapshot && typeof item.pricingSnapshot === "object" && !Array.isArray(item.pricingSnapshot)
          ? item.pricingSnapshot
          : null;
        const pendingProductType = typeof pricingSnapshot?.productType === "string" ? pricingSnapshot.productType : null;
        const specifications = Array.isArray(pricingSnapshot?.specifications)
          ? pricingSnapshot.specifications.flatMap((value) => value && typeof value === "object" && !Array.isArray(value)
              && typeof value.key === "string" && typeof value.value === "string"
            ? [{ key: value.key, value: value.value }]
            : [])
          : [];
        return {
          id: item.id,
          name: item.descriptionSnapshot ?? item.product?.name ?? "Custom service",
          sku: item.skuSnapshot ?? item.product?.sku ?? "",
          productType: item.product?.productType ?? pendingProductType ?? "OPTICAL_SERVICE",
          variantSku: item.variant?.sku ?? null,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toString(),
          discount: item.discountAmount.toString(),
          tax: item.taxAmount.toString(),
          total: item.unitPrice.mul(item.quantity).minus(item.discountAmount).plus(item.taxAmount).toFixed(2),
          cost: canViewCosts ? item.costSnapshot.toString() : null,
          isCustomPending: item.isCustomPending,
          pendingSupplierId: item.pendingSupplierId,
          pendingCategory: item.pendingCategory,
          productId: item.productId,
          pendingProductType,
          manufacturer: typeof pricingSnapshot?.manufacturer === "string" ? pricingSnapshot.manufacturer : null,
          specifications,
        };
      }),
      payments: sale.payments.map((payment) => ({
        id: payment.id,
        method: payment.method,
        amount: payment.amount.toString(),
        reference: payment.reference,
        notes: payment.notes,
        paidAt: payment.paidAt.toISOString(),
        recordedBy: payment.recordedBy?.fullName ?? "—",
        reversed: Boolean(payment.reversalRecord),
        reversalReason: payment.reversalRecord?.reason ?? null,
        creditAllocation: payment.creditAllocation ? { creditId: payment.creditAllocation.creditId, amount: payment.creditAllocation.amount.toString() } : null,
      })),
      returns: sale.returns.map((returnRecord) => ({
        number: returnRecord.number,
        creditNoteNumber: returnRecord.creditNote?.number ?? null,
        status: returnRecord.status,
        amount: returnRecord.refundAmount.toString(),
        createdAt: returnRecord.createdAt.toISOString(),
        reason: returnRecord.reason,
      })),
      opticalOrder: sale.opticalOrder ? {
        id: sale.opticalOrder.id,
        number: sale.opticalOrder.number,
        status: sale.opticalOrder.status,
        expectedAt: sale.opticalOrder.expectedAt?.toISOString() ?? null,
      } : null,
    }}
  />;
}

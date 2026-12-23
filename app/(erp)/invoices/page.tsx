import { FileText } from "lucide-react";
import { Prisma } from "@prisma/client";
import { InvoiceManagement } from "@/components/invoice-management";
import { LocalizedText } from "@/components/language-provider";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export const instant = false;

export default async function InvoicesPage() {
  const user = await requirePermission("view_sales");
  const prisma = getPrisma();
  const branchScope = user.scopeAllBranches ? {} : { id: { in: user.branchIds } };
  const saleScope = user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } };
  const [sales, branchRows] = await Promise.all([
    prisma.sale.findMany({
      where: { organizationId: user.organizationId, ...saleScope },
      include: {
        customer: { select: { fullName: true, phone: true } },
        branch: { select: { id: true, name: true } },
        items: { include: { product: { select: { name: true, sku: true, barcode: true } }, variant: { select: { sku: true, barcode: true } } } },
        payments: { select: { method: true } },
        opticalOrder: { select: { status: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.branch.findMany({
      where: { organizationId: user.organizationId, ...branchScope },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const employeeIds = [...new Set(sales.flatMap((sale) => sale.salesEmployeeId ? [sale.salesEmployeeId] : []))];
  const employees = employeeIds.length ? await prisma.employee.findMany({
    where: { id: { in: employeeIds }, branch: { organizationId: user.organizationId } },
    include: { user: { select: { fullName: true } } },
  }) : [];
  const employeeNames = new Map(employees.map((employee) => [employee.id, employee.user?.fullName ?? employee.fullName ?? "—"]));
  const invoiceRows = sales.map((sale) => ({
    id: sale.id,
    number: sale.number,
    customer: sale.customer?.fullName ?? "Walk-in customer",
    phone: sale.customer?.phone ?? "",
    branchId: sale.branchId,
    branch: sale.branch.name,
    employee: sale.salesEmployeeId ? employeeNames.get(sale.salesEmployeeId) ?? "—" : "—",
    date: sale.createdAt.toISOString(),
    dueAt: sale.dueAt?.toISOString().slice(0, 10) ?? "",
    itemCount: sale.items.reduce((count, item) => count + item.quantity, 0),
    subtotal: sale.items.reduce((sum, item) => sum.plus(item.unitPrice.mul(item.quantity)), new Prisma.Decimal(0)).toFixed(2),
    discount: sale.discountAmount.toString(),
    tax: sale.tax.toString(),
    total: sale.total.toString(),
    paid: sale.paidAmount.toString(),
    balance: sale.balanceAmount.toString(),
    currencyCode: sale.currencyCode,
    status: ["CANCELLED", "VOID", "REFUNDED", "PARTIALLY_REFUNDED"].includes(sale.status) ? sale.status : "ISSUED",
    fulfillmentStatus: sale.opticalOrder?.status ?? "NOT_TRACKED",
    methods: [...new Set(sale.payments.map((payment) => payment.method))],
    searchText: [
      ...sale.items.flatMap((item) => [
        item.descriptionSnapshot ?? item.product?.name ?? "",
        item.skuSnapshot ?? item.product?.sku ?? "",
        item.product?.barcode ?? "",
        item.variant?.sku ?? "",
        item.variant?.barcode ?? "",
      ]),
    ].join(" "),
  }));

  return <div className="workspace">
    <div className="page-heading">
      <div className="heading-title"><div className="heading-icon"><FileText size={20}/></div><div><h1><LocalizedText>Invoice management</LocalizedText></h1><p><LocalizedText>Search sales invoices, review balances and open the complete transaction history.</LocalizedText></p></div></div>
    </div>
    <section className="panel"><InvoiceManagement invoices={invoiceRows} branches={branchRows}/></section>
  </div>;
}

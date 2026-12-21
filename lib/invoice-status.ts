export function getInvoicePaymentStatus(invoice: {
  balance: number | string;
  paid: number | string;
  status: string;
  dueAt?: string | null;
}, today = new Date().toISOString().slice(0, 10)) {
  if (invoice.status === "REFUNDED" || invoice.status === "PARTIALLY_REFUNDED") return invoice.status;
  if (Number(invoice.balance) <= 0) return "PAID";
  if (invoice.dueAt && invoice.dueAt.slice(0, 10) < today) return "OVERDUE";
  if (Number(invoice.paid) > 0) return "PARTIALLY_PAID";
  return "UNPAID";
}

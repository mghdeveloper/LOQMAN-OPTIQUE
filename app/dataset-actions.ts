"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getPrisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { getDatasetToday } from "@/lib/dataset-date";
import { createPreferredInAppNotifications } from "@/lib/notification-policy";

const stations = {
  branch: "dataset_branch_entry",
  reception: "dataset_reception_entry",
  lens: "dataset_lens_entry",
  network: "dataset_network_entry",
  branch_old_balance: "dataset_branch_entry",
  network_old_balance: "dataset_network_entry",
} as const;

function optionalMoney(value: FormDataEntryValue | null) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter valid non-negative amounts.");
  return amount;
}

async function alertOwnersAboutFrameSale(input: {
  prisma: ReturnType<typeof getPrisma>;
  organizationId: string;
  branchId: string;
  branchName: string;
  dayText: string;
  invoiceNumber: string;
  entryId: string;
  frame: string | null;
}) {
  if (!input.frame) return;
  const owners = await input.prisma.user.findMany({
    where: {
      organizationId: input.organizationId,
      status: "ACTIVE",
      workspaceOnly: false,
      AND: [
        { OR: [
          { roles: { some: { role: { permissions: { some: { permission: { code: "dataset_view" } } } } } } },
          { permissionOverrides: { some: { granted: true, permission: { code: "dataset_view" } } } },
        ] },
        { OR: [
          { roles: { some: { role: { name: "Super Administrator" } } } },
          { roles: { some: { role: { permissions: { some: { permission: { code: "view_all_branches" } } } } } } },
          { permissionOverrides: { some: { granted: true, permission: { code: "view_all_branches" } } } },
          { branches: { some: { branchId: input.branchId } } },
        ] },
      ],
    },
    select: { id: true },
  });
  await createPreferredInAppNotifications(input.prisma, {
    organizationId: input.organizationId,
    branchId: input.branchId,
    userIds: owners.map((owner) => owner.id),
    type: "dataset.frame_sale_restock",
    title: "Frame sold: refill needed",
    message: `${input.frame} was recorded as sold at ${input.branchName} (invoice ${input.invoiceNumber}). Please arrange a refill.`,
    href: `/dataset/review?${new URLSearchParams({ day: input.dayText, branchId: input.branchId })}`,
    sourceId: `dataset-frame-sale:${input.entryId}:${input.frame.toLocaleLowerCase()}`,
  });
}

export async function saveDatasetEntry(formData: FormData) {
  const station = String(formData.get("station") ?? "") as keyof typeof stations;
  if (!(station in stations)) throw new Error("Unknown dataset station.");
  const user = await requirePermission(stations[station]);
  const branchId = String(formData.get("branchId") ?? "");
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) throw new Error("You do not have access to this branch.");
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId }, select: { id: true, name: true } });
  if (!branch) throw new Error("Choose a valid branch.");
  const invoiceNumber = String(formData.get("invoiceNumber") ?? "").trim();
  const dayText = getDatasetToday();
  const day = new Date(`${dayText}T00:00:00.000Z`);
  if (!invoiceNumber || !/^\d{4}-\d{2}-\d{2}$/.test(dayText) || Number.isNaN(day.getTime())) throw new Error("Date and invoice number are required.");

  const common = { organizationId: user.organizationId, branchId, enteredById: user.id, day, station, invoiceNumber };
  const destination = station === "branch" || station === "branch_old_balance" || station === "reception"
    ? "/dataset/branch"
    : station === "lens"
      ? "/dataset/lens"
      : "/dataset/network";
  const text = (key: string) => String(formData.get(key) ?? "").trim() || null;
  const amount = (key: string) => optionalMoney(formData.get(key));
  const itemSummary = station === "network" ? text("itemSummary") : null;
  const invoiceTotal = station === "network" ? amount("invoiceTotal") : null;
  const networkPaid = station === "network" ? amount("paidAmount") : null;
  const insuranceChoice = String(formData.get("hasInsurance") ?? "");
  if (station === "network" && (!itemSummary || invoiceTotal === null || networkPaid === null || !["yes", "no"].includes(insuranceChoice))) {
    throw new Error("Enter the invoice total, what was sold, the paid amount and an insurance yes/no answer.");
  }
  const oldBalancePaid = station === "branch_old_balance" || station === "network_old_balance" ? amount("oldBalancePaid") : null;
  if ((station === "branch_old_balance" || station === "network_old_balance") && oldBalancePaid === null) throw new Error("Enter the amount paid on the old invoice.");
  const duplicate = await prisma.datasetEntry.findFirst({ where: { organizationId: user.organizationId, branchId, station, invoiceNumber } });
  if (duplicate) redirect(`${destination}?${new URLSearchParams({ branchId, duplicate: "1", invoice: invoiceNumber })}`);
  const entry = await prisma.datasetEntry.create({ data: {
    ...common,
    customerName: station === "branch" ? text("customerName") : null,
    companyName: station === "lens" ? text("companyName") : null,
    itemSummary,
    invoiceTotal,
    hasInsurance: station === "network" ? insuranceChoice === "yes" : null,
    frame: station === "branch" ? text("frame") : null,
    glasses: station === "branch" ? text("glasses") : null,
    measurements: station === "branch" ? text("measurements") : null,
    frameCost: station === "reception" ? amount("frameCost") : null,
    mountingCost: station === "reception" ? amount("mountingCost") : null,
    glassesCost: station === "reception" || station === "lens" ? amount("glassesCost") : null,
    insuranceCost: station === "reception" ? amount("insuranceCost") : null,
    framePrice: null,
    glassesPrice: null,
    paidAmount: station === "branch" ? amount("paidAmount") : networkPaid,
    insurance: station === "network" ? amount("insurance") : null,
    oldBalancePaid,
  } });
  if (station === "branch") {
    await alertOwnersAboutFrameSale({ prisma, organizationId: user.organizationId, branchId, branchName: branch.name, dayText, invoiceNumber, entryId: entry.id, frame: entry.frame });
  }
  revalidatePath(destination);
  revalidatePath("/dataset/review");
  const query = new URLSearchParams({ day: dayText, branchId, saved: "1", invoice: invoiceNumber });
  redirect(`${destination}?${query.toString()}`);
}

export async function updateDatasetEntry(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const station = String(formData.get("station") ?? "") as keyof typeof stations;
  if (!id || !(station in stations)) throw new Error("Choose a valid dataset row.");
  const user = await requirePermission(stations[station]);
  const branchId = String(formData.get("branchId") ?? "");
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) throw new Error("You do not have access to this branch.");
  const prisma = getPrisma();
  const today = new Date(`${getDatasetToday()}T00:00:00.000Z`);
  const existing = await prisma.datasetEntry.findFirst({ where: { id, organizationId: user.organizationId, branchId, station, day: today } });
  if (!existing) throw new Error("Dataset row was not found in today's branch register.");
  const branch = station === "branch" ? await prisma.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId }, select: { name: true } }) : null;
  const invoiceNumber = String(formData.get("invoiceNumber") ?? "").trim();
  if (!invoiceNumber) throw new Error("Invoice number is required.");
  const text = (key: string) => String(formData.get(key) ?? "").trim() || null;
  const amount = (key: string) => optionalMoney(formData.get(key));
  const itemSummary = station === "network" ? text("itemSummary") : null;
  const invoiceTotal = station === "network" ? amount("invoiceTotal") : null;
  const networkPaid = station === "network" ? amount("paidAmount") : null;
  const insuranceChoice = String(formData.get("hasInsurance") ?? "");
  if (station === "network" && (!itemSummary || invoiceTotal === null || networkPaid === null || !["yes", "no"].includes(insuranceChoice))) throw new Error("Enter the invoice total, item description, paid amount and insurance answer.");
  const oldBalancePaid = station === "branch_old_balance" || station === "network_old_balance" ? amount("oldBalancePaid") : null;
  if ((station === "branch_old_balance" || station === "network_old_balance") && oldBalancePaid === null) throw new Error("Enter the amount paid on the old invoice.");
  const destination = station === "branch" || station === "branch_old_balance" || station === "reception" ? "/dataset/branch" : station === "lens" ? "/dataset/lens" : "/dataset/network";
  if (invoiceNumber !== existing.invoiceNumber) {
    const duplicate = await prisma.datasetEntry.findFirst({ where: { organizationId: user.organizationId, branchId, station, invoiceNumber, id: { not: id } } });
    if (duplicate) redirect(`${destination}?${new URLSearchParams({ branchId, duplicate: "1", invoice: invoiceNumber })}`);
  }
  const entry = await prisma.datasetEntry.update({ where: { id }, data: {
    invoiceNumber,
    customerName: station === "branch" ? text("customerName") : null,
    companyName: station === "lens" ? text("companyName") : null,
    itemSummary,
    invoiceTotal,
    hasInsurance: station === "network" ? insuranceChoice === "yes" : null,
    frame: station === "branch" ? text("frame") : null,
    glasses: station === "branch" ? text("glasses") : null,
    measurements: station === "branch" ? text("measurements") : null,
    frameCost: station === "reception" ? amount("frameCost") : null,
    mountingCost: station === "reception" ? amount("mountingCost") : null,
    glassesCost: station === "reception" || station === "lens" ? amount("glassesCost") : null,
    insuranceCost: station === "reception" ? amount("insuranceCost") : null,
    paidAmount: station === "branch" ? amount("paidAmount") : networkPaid,
    oldBalancePaid,
  } });
  if (station === "branch" && branch) {
    await alertOwnersAboutFrameSale({ prisma, organizationId: user.organizationId, branchId, branchName: branch.name, dayText: getDatasetToday(), invoiceNumber, entryId: entry.id, frame: entry.frame });
  }
  revalidatePath(destination);
  revalidatePath("/dataset/review");
  redirect(`${destination}?${new URLSearchParams({ branchId, updated: "1", invoice: invoiceNumber })}`);
}

export async function deleteDatasetEntry(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const station = String(formData.get("station") ?? "") as keyof typeof stations;
  if (!id || !(station in stations)) throw new Error("Choose a valid dataset row.");
  const user = await requirePermission(stations[station]);
  const branchId = String(formData.get("branchId") ?? "");
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) throw new Error("You do not have access to this branch.");
  const prisma = getPrisma();
  const existing = await prisma.datasetEntry.findFirst({ where: { id, organizationId: user.organizationId, branchId, station, day: new Date(`${getDatasetToday()}T00:00:00.000Z`) }, select: { invoiceNumber: true } });
  if (!existing) throw new Error("Dataset row was not found in today's branch register.");
  await prisma.datasetEntry.delete({ where: { id } });
  const destination = station === "branch" || station === "branch_old_balance" || station === "reception" ? "/dataset/branch" : station === "lens" ? "/dataset/lens" : "/dataset/network";
  revalidatePath(destination);
  revalidatePath("/dataset/review");
  redirect(`${destination}?${new URLSearchParams({ branchId, removed: "1", invoice: existing.invoiceNumber })}`);
}

export async function saveDatasetBranchExpense(formData: FormData) {
  const user = await requirePermission("dataset_branch_entry");
  const branchId = String(formData.get("branchId") ?? "");
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) throw new Error("You do not have access to this branch.");
  const expenseName = String(formData.get("expenseName") ?? "").trim();
  const rawAmount = optionalMoney(formData.get("amount"));
  if (!expenseName || rawAmount === null) throw new Error("Enter an expense name and amount.");
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId }, select: { id: true, name: true } });
  if (!branch) throw new Error("Choose a valid branch.");
  const day = new Date(`${getDatasetToday()}T00:00:00.000Z`);
  await prisma.datasetBranchExpense.create({ data: { organizationId: user.organizationId, branchId, enteredById: user.id, day, expenseName, amount: rawAmount } });
  revalidatePath("/dataset/branch");
  const query = new URLSearchParams({ branchId, expenseSaved: "1" });
  redirect(`/dataset/branch?${query.toString()}`);
}

export async function updateDatasetBranchExpense(formData: FormData) {
  const user = await requirePermission("dataset_branch_entry");
  const id = String(formData.get("id") ?? "");
  const branchId = String(formData.get("branchId") ?? "");
  const expenseName = String(formData.get("expenseName") ?? "").trim();
  const amount = optionalMoney(formData.get("amount"));
  if (!id || !expenseName || amount === null) throw new Error("Enter an expense name and amount.");
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) throw new Error("You do not have access to this branch.");
  const prisma = getPrisma();
  const day = new Date(`${getDatasetToday()}T00:00:00.000Z`);
  const existing = await prisma.datasetBranchExpense.findFirst({ where: { id, organizationId: user.organizationId, branchId, day }, select: { id: true } });
  if (!existing) throw new Error("Expense was not found in today's branch register.");
  await prisma.datasetBranchExpense.update({ where: { id }, data: { expenseName, amount } });
  revalidatePath("/dataset/branch");
  revalidatePath("/dataset/review");
  redirect(`/dataset/branch?${new URLSearchParams({ branchId, updated: "1" })}`);
}

export async function deleteDatasetBranchExpense(formData: FormData) {
  const user = await requirePermission("dataset_branch_entry");
  const id = String(formData.get("id") ?? "");
  const branchId = String(formData.get("branchId") ?? "");
  if (!id || (!user.scopeAllBranches && !user.branchIds.includes(branchId))) throw new Error("Choose an accessible branch expense.");
  const prisma = getPrisma();
  const day = new Date(`${getDatasetToday()}T00:00:00.000Z`);
  const existing = await prisma.datasetBranchExpense.findFirst({ where: { id, organizationId: user.organizationId, branchId, day }, select: { id: true } });
  if (!existing) throw new Error("Expense was not found in today's branch register.");
  await prisma.datasetBranchExpense.delete({ where: { id } });
  revalidatePath("/dataset/branch");
  revalidatePath("/dataset/review");
  redirect(`/dataset/branch?${new URLSearchParams({ branchId, removed: "1" })}`);
}

export async function saveDatasetCompanyStatement(formData: FormData) {
  const user = await requirePermission("dataset_view");
  const branchId = String(formData.get("branchId") ?? "");
  if (!user.scopeAllBranches && !user.branchIds.includes(branchId)) throw new Error("You do not have access to this branch.");
  const monthText = String(formData.get("month") ?? "");
  const companyName = String(formData.get("companyName") ?? "").trim();
  const requestedTotal = optionalMoney(formData.get("requestedTotal"));
  if (!/^\d{4}-\d{2}$/.test(monthText) || !companyName || requestedTotal === null) throw new Error("Month, company and requested amount are required.");
  const month = new Date(`${monthText}-01T00:00:00.000Z`);
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId }, select: { id: true } });
  if (!branch) throw new Error("Choose a valid branch.");
  await prisma.datasetCompanyStatement.upsert({
    where: { organizationId_branchId_month_companyName: { organizationId: user.organizationId, branchId, month, companyName } },
    create: { organizationId: user.organizationId, branchId, enteredById: user.id, month, companyName, requestedTotal, statementRef: String(formData.get("statementRef") ?? "").trim() || null, notes: String(formData.get("notes") ?? "").trim() || null },
    update: { enteredById: user.id, requestedTotal, statementRef: String(formData.get("statementRef") ?? "").trim() || null, notes: String(formData.get("notes") ?? "").trim() || null },
  });
  revalidatePath("/dataset/monthly");
}

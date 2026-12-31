"use server";

import { randomBytes, randomInt } from "node:crypto";
import { hash, compare } from "bcryptjs";
import { AccountRequestStatus, BranchOnboardingStatus, InventoryAdjustmentReason, JournalEntryStatus, Prisma, UserOnboardingStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSession, getCurrentUser, hashToken, requirePermission, requireUser } from "@/lib/auth";
import { getAccessibleLandingPath } from "@/lib/erp-navigation";
import { getPrisma } from "@/lib/prisma";
import { decrementInventoryWithBatches, loadSaleableBatchStock } from "@/lib/inventory-batches";
import { BRANCH_SETUP_STEPS, ORGANIZATION_SETUP_STEPS } from "@/lib/onboarding";
import { isBranchOperational } from "@/lib/onboarding-readiness";
import { recalculateOpticalWorkflowReadiness } from "@/lib/optical-workflow-engine";

type ActionState = { error?: string; success?: string; fieldErrors?: Record<string, string> };
type LoginState = { error?: string };

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
    password: String(formData.get("password") ?? ""),
  });
  if (!parsed.success) return { error: "Enter a valid work email and password." };

  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || user.status !== "ACTIVE" || !(await compare(parsed.data.password, user.passwordHash))) {
    return { error: "Email or password is incorrect, or the account is not activated." };
  }

  await createSession(user.id);
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "auth.login", entity: "User", entityId: user.id },
  });
  const sessionUser = await getCurrentUser();
  redirect(getAccessibleLandingPath(sessionUser?.permissions ?? new Set(), sessionUser?.roles ?? [], sessionUser?.workspaceOnly));
}

export async function logoutAction() {
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  const token = cookieStore.get("loqman_session")?.value;
  const user = await getCurrentUser();
  if (token) {
    await getPrisma().session.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  cookieStore.delete("loqman_session");
  if (user) await getPrisma().auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "auth.logout", entity: "User", entityId: user.id } });
  redirect("/login");
}

export async function globalSearchAction(query: string) {
  const user = await getCurrentUser();
  const needle = query.trim().slice(0, 80);
  if (!user || needle.length < 2) return [];
  const prisma = getPrisma();
  const results: { label: string; detail: string; href: string; kind: string }[] = [];

  if (user.permissions.has("view_customers") || user.roles.includes("Super Administrator")) {
    const customers = await prisma.customer.findMany({
      where: { organizationId: user.organizationId, OR: [{ fullName: { contains: needle, mode: "insensitive" } }, { phone: { contains: needle } }, { email: { contains: needle, mode: "insensitive" } }] },
      select: { id: true, fullName: true, phone: true }, take: 4,
    });
    results.push(...customers.map((item) => ({ label: item.fullName, detail: item.phone, href: "/customers", kind: "Customer" })));
  }
  if (user.permissions.has("view_products") || user.roles.includes("Super Administrator")) {
    const products = await prisma.product.findMany({
      where: { organizationId: user.organizationId, OR: [{ name: { contains: needle, mode: "insensitive" } }, { sku: { contains: needle, mode: "insensitive" } }, { barcode: { contains: needle } }] },
      select: { name: true, sku: true }, take: 4,
    });
    results.push(...products.map((item) => ({ label: item.name, detail: item.sku, href: "/products", kind: "Product" })));
  }
  if (user.permissions.has("view_suppliers") || user.roles.includes("Super Administrator")) {
    const suppliers = await prisma.supplier.findMany({
      where: { organizationId: user.organizationId, name: { contains: needle, mode: "insensitive" } },
      select: { name: true, countryCode: true }, take: 3,
    });
    results.push(...suppliers.map((item) => ({ label: item.name, detail: item.countryCode, href: "/suppliers", kind: "Supplier" })));
  }
  if (user.permissions.has("view_sales") || user.roles.includes("Super Administrator")) {
    const sales = await prisma.sale.findMany({
      where: { organizationId: user.organizationId, number: { contains: needle, mode: "insensitive" }, ...(user.scopeAllBranches ? {} : { branchId: { in: user.branchIds } }) },
      select: { id: true, number: true, total: true }, take: 3,
    });
    results.push(...sales.map((item) => ({ label: item.number, detail: `${item.total.toFixed(2)} MAD`, href: `/invoices/${item.id}`, kind: "Invoice" })));
  }
  return results.slice(0, 12);
}

const requestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(5).max(32),
  branchId: z.union([z.uuid(), z.literal("")]).optional().transform((value) => value || undefined),
  position: z.string().trim().max(100).optional().default(""),
  reason: z.string().trim().max(1500).optional().default(""),
});

export async function accountRequestAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = requestSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    branchId: formData.get("branchId"),
    position: formData.get("position"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { error: "Review the form and provide all required information." };

  const prisma = getPrisma();
  const organization = await prisma.organization.findFirst({ where: { status: "ACTIVE" } });
  if (!organization) return { error: "The workspace is not initialized yet. Ask the administrator to complete the first-admin setup." };

  const existingUser = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (existingUser) return { error: "This email already has an account. Contact your administrator." };

  const branch = parsed.data.branchId
    ? await prisma.branch.findFirst({
        where: { id: parsed.data.branchId, organizationId: organization.id, onboardingStatus: { notIn: [BranchOnboardingStatus.SUSPENDED, BranchOnboardingStatus.CLOSED] } },
        select: { id: true },
      })
    : null;
  if (parsed.data.branchId && !branch) return { error: "Choose a branch in this organization that is not closed or suspended." };

  const duplicate = await prisma.accountRequest.findFirst({
    where: { email: parsed.data.email, status: { in: [AccountRequestStatus.PENDING, AccountRequestStatus.UNDER_REVIEW, AccountRequestStatus.NEEDS_INFORMATION] } },
  });
  if (duplicate) return { error: "An account request for this email is already awaiting review." };

  await prisma.$transaction(async (tx) => {
    const request = await tx.accountRequest.create({
      data: {
        organizationId: organization.id,
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        requestedBranchId: branch?.id ?? null,
        requestedPosition: parsed.data.position,
        reason: parsed.data.reason,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: organization.id,
        action: "account_request.created",
        entity: "AccountRequest",
        entityId: request.id,
        branchId: branch?.id ?? null,
      },
    });
  });

  return { success: "Your request was submitted for administrator review." };
}

const createSchemas = {
  branches: z.object({
    name: z.string().trim().min(2).max(120),
    code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()),
    city: z.string().trim().min(2).max(100),
    countryCode: z.string().trim().length(2).transform((v) => v.toUpperCase()).default("MA"),
    address: z.string().trim().max(250).optional(),
    phone: z.string().trim().max(32).optional(),
    email: z.union([z.email().max(254), z.literal("")]).optional(),
    registrationNumber: z.string().trim().max(60).optional(),
    currencyCode: z.string().trim().length(3).transform((v) => v.toUpperCase()).default("MAD"),
    openedAt: z.union([z.iso.date(), z.literal("")]).optional(),
  }),
  customers: z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(5).max(32),
    email: z.union([z.email().max(254), z.literal("")]).optional(),
    address: z.string().trim().max(250).optional(),
    countryCode: z.union([z.string().trim().length(2).transform((value) => value.toUpperCase()), z.literal("")]).optional(),
    city: z.string().trim().max(100).optional(),
    dateOfBirth: z.union([z.iso.date(), z.literal("")]).optional(),
    preferredLanguage: z.union([z.string().trim().min(2).max(10), z.literal("")]).optional(),
    notes: z.string().trim().max(1000).optional(),
  }),
  suppliers: z.object({
    name: z.string().trim().min(2).max(160),
    legalName: z.string().trim().max(160).optional(),
    registrationNumber: z.string().trim().max(60).optional(),
    taxNumber: z.string().trim().max(60).optional(),
    countryCode: z.string().trim().min(2).max(3).transform((v) => v.toUpperCase()).default("MA"),
    city: z.string().trim().max(100).optional(),
    address: z.string().trim().max(250).optional(),
    email: z.union([z.email().max(254), z.literal("")]).optional(),
    phoneDialCode: z.string().trim().min(1).max(8).default("+212"),
    phone: z.string().trim().max(32).optional(),
    website: z.string().trim().max(200).optional(),
    contactName: z.string().trim().max(120).optional(),
    currencyCode: z.string().trim().min(3).max(5).transform((v) => v.toUpperCase()).default("MAD"),
    paymentTermsDays: z.union([z.coerce.number().int().min(0).max(365), z.literal("")]).optional(),
    leadTimeDays: z.union([z.coerce.number().int().min(0).max(365), z.literal("")]).optional(),
    qualityRating: z.union([z.coerce.number().int().min(1).max(5), z.literal("")]).optional(),
    deliveryRating: z.union([z.coerce.number().int().min(1).max(5), z.literal("")]).optional(),
    priceRating: z.union([z.coerce.number().int().min(1).max(5), z.literal("")]).optional(),
    notes: z.string().trim().max(1000).optional(),
  }),
};

const modulePermissions = {
  branches: "manage_branches",
  customers: "create_customers",
  suppliers: "manage_suppliers",
} as const;

function createFieldErrors(error: z.ZodError): Record<string, string> {
  return Object.fromEntries(error.issues.flatMap((issue) =>
    typeof issue.path[0] === "string" ? [[issue.path[0], issue.message]] : [],
  ));
}

type CreateInput =
  | { module: "branches"; data: z.infer<typeof createSchemas.branches> }
  | { module: "customers"; data: z.infer<typeof createSchemas.customers> }
  | { module: "suppliers"; data: z.infer<typeof createSchemas.suppliers> };

function parseCreateInput(moduleName: string, values: Record<string, string>): CreateInput | { error: string; fieldErrors?: Record<string, string> } {
  if (moduleName === "branches") {
    const result = createSchemas.branches.safeParse(values);
    return result.success ? { module: "branches", data: result.data } : { error: result.error.issues[0]?.message ?? "Check the form fields.", fieldErrors: createFieldErrors(result.error) };
  }
  if (moduleName === "customers") {
    const result = createSchemas.customers.safeParse(values);
    return result.success ? { module: "customers", data: result.data } : { error: result.error.issues[0]?.message ?? "Check the form fields.", fieldErrors: createFieldErrors(result.error) };
  }
  if (moduleName === "suppliers") {
    const result = createSchemas.suppliers.safeParse(values);
    return result.success ? { module: "suppliers", data: result.data } : { error: result.error.issues[0]?.message ?? "Check the form fields.", fieldErrors: createFieldErrors(result.error) };
  }
  return { error: "Creating records in this module is not available yet." };
}

export async function createRecordAction(moduleName: string, values: Record<string, string>): Promise<ActionState> {
  const parsed = parseCreateInput(moduleName, values);
  if ("error" in parsed) return parsed;
  const user = await requirePermission(modulePermissions[parsed.module]);

  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      if (parsed.module === "branches") {
        const data = parsed.data;
        const entity = await tx.legalEntity.findFirst({ where: { organizationId: user.organizationId }, select: { id: true } });
        if (!entity) throw new Error("Create a legal entity before adding branches.");
        const branch = await tx.branch.create({
          data: {
            organizationId: user.organizationId,
            entityId: entity.id,
            name: data.name,
            code: data.code,
            city: data.city,
            countryCode: data.countryCode,
            address: data.address || null,
            phone: data.phone || null,
            email: data.email || null,
            registrationNumber: data.registrationNumber || null,
            currencyCode: data.currencyCode,
            openedAt: data.openedAt ? new Date(`${data.openedAt}T00:00:00.000Z`) : null,
            status: "INACTIVE",
            onboardingStatus: BranchOnboardingStatus.DRAFT,
          },
        });
        const superAdministrators = await tx.user.findMany({
          where: { organizationId: user.organizationId, status: "ACTIVE", roles: { some: { role: { name: "Super Administrator" } } } },
          select: { id: true },
        });
        if (superAdministrators.length) {
          await tx.userBranchAccess.createMany({
            data: superAdministrators.map(({ id }) => ({ userId: id, branchId: branch.id })),
            skipDuplicates: true,
          });
        }
        await tx.organization.update({ where: { id: user.organizationId }, data: { setupMode: true } });
        const setup = await tx.organizationSetup.upsert({
          where: { organizationId: user.organizationId },
          create: { organizationId: user.organizationId },
          update: {},
          select: { id: true },
        });
        await tx.setupStep.createMany({
          data: BRANCH_SETUP_STEPS.map((step) => ({
            organizationSetupId: setup.id,
            organizationId: user.organizationId,
            branchId: branch.id,
            scopeKey: branch.id,
            key: step.key,
            title: step.title,
            requiredApproval: step.requiredApproval,
          })),
          skipDuplicates: true,
        });
        await tx.setupStep.createMany({
          data: ORGANIZATION_SETUP_STEPS.map((step) => ({
            organizationSetupId: setup.id,
            organizationId: user.organizationId,
            scopeKey: "organization",
            key: step.key,
            title: step.title,
            requiredApproval: step.requiredApproval,
          })),
          skipDuplicates: true,
        });
        const warehouse = await tx.warehouse.create({
          data: { branchId: branch.id, code: "MAIN", name: `${branch.name} Main Warehouse` },
        });
        const products = await tx.product.findMany({ where: { organizationId: user.organizationId, inventoryTracked: true }, select: { id: true } });
        await tx.inventoryBalance.createMany({
          data: products.map(({ id }) => ({ branchId: branch.id, productId: id, warehouseId: warehouse.id })),
        });
        const variants = await tx.productVariant.findMany({
          where: { product: { organizationId: user.organizationId, inventoryTracked: true }, status: "ACTIVE" },
          select: { id: true, productId: true },
        });
        await tx.inventoryBalance.createMany({
          data: variants.map(({ id: variantId, productId }) => ({ branchId: branch.id, productId, variantId, warehouseId: warehouse.id })),
        });
        await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "branch.created", entity: "Branch", entityId: branch.id } });
      } else if (parsed.module === "customers") {
        const data = parsed.data;
        const employee = await tx.employee.findFirst({
          where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId, status: "ACTIVE" } },
          select: { id: true, branchId: true },
        });
        const registeredBranchId = employee?.branchId ?? (user.scopeAllBranches
          ? (await tx.branch.findFirst({ where: { organizationId: user.organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true } }))?.id ?? null
          : user.branchIds[0] ?? null);
        const customer = await tx.customer.create({
          data: {
            organizationId: user.organizationId,
            customerNumber: `CUS-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
            fullName: data.fullName,
            phone: data.phone,
            email: data.email || null,
            address: data.address || null,
            countryCode: data.countryCode || "MA",
            city: data.city || null,
            dateOfBirth: data.dateOfBirth ? new Date(`${data.dateOfBirth}T00:00:00.000Z`) : null,
            preferredLanguage: data.preferredLanguage || "ar",
            notes: data.notes || null,
            registeredBranchId,
            assignedEmployeeId: employee?.id ?? null,
            createdById: user.id,
          },
        });
        await tx.customerTimelineEvent.create({
          data: { organizationId: user.organizationId, customerId: customer.id, branchId: registeredBranchId, actorId: user.id, type: "REGISTERED", title: "Customer registered" },
        });
        await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "customer.created", entity: "Customer", entityId: customer.id } });
      } else {
        const data = parsed.data;
        const supplier = await tx.supplier.create({
          data: {
            organizationId: user.organizationId,
            name: data.name,
            legalName: data.legalName || null,
            registrationNumber: data.registrationNumber || null,
            taxNumber: data.taxNumber || null,
            countryCode: data.countryCode,
            city: data.city || null,
            address: data.address || null,
            email: data.email || null,
            phoneDialCode: data.phoneDialCode || "+212",
            phone: data.phone || null,
            website: data.website || null,
            contactName: data.contactName || null,
            currencyCode: data.currencyCode,
            paymentTermsDays: data.paymentTermsDays === "" || data.paymentTermsDays === undefined ? null : data.paymentTermsDays,
            leadTimeDays: data.leadTimeDays === "" ? null : data.leadTimeDays,
            qualityRating: data.qualityRating === "" ? null : data.qualityRating,
            deliveryRating: data.deliveryRating === "" ? null : data.deliveryRating,
            priceRating: data.priceRating === "" ? null : data.priceRating,
            notes: data.notes || null,
          },
        });
        await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "supplier.created", entity: "Supplier", entityId: supplier.id } });
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "That code or record already exists. Choose a unique value." };
    }
    if (error instanceof Error && error.message === "Create a legal entity before adding branches.") {
      return { error: error.message };
    }
    throw error;
  }

  revalidatePath(`/${parsed.module}`);
  revalidatePath("/dashboard");
  return { success: "Record created successfully." };
}

export async function updateBranchAction(branchId: string, input: {
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  status: "ACTIVE" | "INACTIVE";
  isMainHub?: boolean;
  singleStaffManagerCashier?: boolean;
  managerId: string;
  deputyManagerId: string;
}) {
  const user = await requirePermission("manage_branches");
  const parsed = z.object({
    name: z.string().trim().min(2).max(120),
    city: z.string().trim().min(2).max(100),
    address: z.string().trim().max(250),
    phone: z.string().trim().max(32),
    email: z.union([z.email().max(254), z.literal("")]),
    status: z.enum(["ACTIVE", "INACTIVE"]),
    isMainHub: z.boolean().optional(),
    singleStaffManagerCashier: z.boolean().optional(),
    managerId: z.union([z.uuid(), z.literal("")]),
    deputyManagerId: z.union([z.uuid(), z.literal("")]),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review branch details." };
  if (parsed.data.managerId && parsed.data.managerId === parsed.data.deputyManagerId) return { error: "Choose different employees for manager and deputy." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId }, select: { id: true, code: true, onboardingStatus: true } });
  if (!branch) return { error: "Branch not found in your organization." };
  if (parsed.data.status === "ACTIVE" && branch.onboardingStatus !== BranchOnboardingStatus.ACTIVE) {
    return { error: "A branch can only be activated through its approved onboarding readiness workflow." };
  }
  const managerIds = [parsed.data.managerId, parsed.data.deputyManagerId].filter(Boolean);
  if (managerIds.length) {
    const activeEmployees = await prisma.employee.findMany({
      where: { id: { in: managerIds }, branchId: branch.id, status: "ACTIVE" },
      select: { id: true },
    });
    if (activeEmployees.length !== managerIds.length) return { error: "Branch manager and deputy must be active employees of this branch." };
  }
  await prisma.$transaction(async (tx) => {
    if (parsed.data.isMainHub === true) {
      await tx.branch.updateMany({
        where: { organizationId: user.organizationId, id: { not: branch.id }, isMainHub: true },
        data: { isMainHub: false },
      });
    }
    await tx.branch.update({
      where: { id: branch.id },
      data: {
        name: parsed.data.name,
        city: parsed.data.city,
        address: parsed.data.address || null,
        phone: parsed.data.phone || null,
        email: parsed.data.email || null,
        status: parsed.data.status,
        ...(parsed.data.isMainHub !== undefined ? { isMainHub: parsed.data.isMainHub } : {}),
        ...(parsed.data.singleStaffManagerCashier !== undefined ? { singleStaffManagerCashier: parsed.data.singleStaffManagerCashier } : {}),
        managerId: parsed.data.managerId || null,
        deputyManagerId: parsed.data.deputyManagerId || null,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "branch.updated",
        entity: "Branch",
        entityId: branch.id,
        metadata: {
          status: parsed.data.status,
          ...(parsed.data.isMainHub !== undefined ? { isMainHub: parsed.data.isMainHub } : {}),
          ...(parsed.data.singleStaffManagerCashier !== undefined ? { singleStaffManagerCashier: parsed.data.singleStaffManagerCashier } : {}),
          managerId: parsed.data.managerId || null,
          deputyManagerId: parsed.data.deputyManagerId || null,
        },
      },
    });
  });
  revalidatePath("/branches");
  revalidatePath(`/branches/${branch.id}`);
  return { success: `${branch.code} updated.` };
}

export async function updateBranchOperatingSettingsAction(branchId: string, input: {
  cashRegisterName: string;
  paymentMethods: string[];
  invoicePrefix: string;
  taxRate: string;
  applyToExistingProducts?: boolean;
}) {
  const user = await requirePermission("manage_branches");
  const parsed = z.object({
    branchId: z.uuid(),
    cashRegisterName: z.string().trim().min(2, "Enter a cash register name (at least 2 characters).").max(100),
    paymentMethods: z.array(z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"])).min(1, "Select at least one payment method.").max(4),
    invoicePrefix: z.string().trim().min(2, "Enter an invoice prefix between 2 and 20 characters.").max(20).transform((value) => value.toUpperCase()),
    taxRate: z.string().trim().regex(/^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/, "Enter a valid tax rate from 0 to 100 (up to 2 decimal places)."),
    applyToExistingProducts: z.boolean().optional(),
  }).safeParse({ branchId, ...input });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the branch operating and tax settings." };
  if (new Set(parsed.data.paymentMethods).size !== parsed.data.paymentMethods.length) {
    return { error: "Choose each payment method only once." };
  }
  const taxRate = Number(parsed.data.taxRate);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    return { error: "Tax rate must be between 0 and 100." };
  }
  const applyToExistingProducts = Boolean(parsed.data.applyToExistingProducts);
  if (
    applyToExistingProducts &&
    !user.roles.includes("Super Administrator") &&
    !user.permissions.has("manage_products") &&
    !user.permissions.has("manage_company_settings")
  ) {
    return { error: "Product or company settings permission is required to update tax rate on all products." };
  }

  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: {
      id: parsed.data.branchId,
      organizationId: user.organizationId,
      ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
    },
    select: {
      id: true,
      code: true,
      onboardingStatus: true,
      taxSettings: true,
      operationalConfig: { select: { cashRegisterName: true, paymentMethods: true, invoicePrefix: true } },
    },
  });
  if (!branch) return { error: "Branch not found in your organization." };
  if (branch.onboardingStatus === BranchOnboardingStatus.CLOSED) {
    return { error: "Operating and tax settings cannot be changed for a closed branch." };
  }

  const previousTaxRate =
    typeof branch.taxSettings === "object" &&
    branch.taxSettings !== null &&
    !Array.isArray(branch.taxSettings) &&
    typeof (branch.taxSettings as { standardRate?: unknown }).standardRate === "number"
      ? (branch.taxSettings as { standardRate: number }).standardRate
      : null;

  let updatedProductsCount = 0;
  await prisma.$transaction(async (tx) => {
    await tx.branch.update({
      where: { id: branch.id },
      data: { taxSettings: { enabled: true, standardRate: taxRate } },
    });
    await tx.branchOperationalConfig.upsert({
      where: { branchId: branch.id },
      create: {
        branchId: branch.id,
        cashRegisterName: parsed.data.cashRegisterName,
        paymentMethods: parsed.data.paymentMethods,
        invoicePrefix: parsed.data.invoicePrefix,
        taxConfiguredAt: new Date(),
        updatedById: user.id,
      },
      update: {
        cashRegisterName: parsed.data.cashRegisterName,
        paymentMethods: parsed.data.paymentMethods,
        invoicePrefix: parsed.data.invoicePrefix,
        taxConfiguredAt: new Date(),
        updatedById: user.id,
      },
    });
    if (applyToExistingProducts) {
      const updated = await tx.product.updateMany({
        where: { organizationId: user.organizationId },
        data: { taxRate: new Prisma.Decimal(taxRate).toDecimalPlaces(2) },
      });
      updatedProductsCount = updated.count;
    }
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "branch.operating_settings_updated",
        entity: "Branch",
        entityId: branch.id,
        branchId: branch.id,
        metadata: {
          previousTaxRate,
          taxRate,
          cashRegisterName: parsed.data.cashRegisterName,
          invoicePrefix: parsed.data.invoicePrefix,
          paymentMethods: parsed.data.paymentMethods,
          applyToExistingProducts,
          updatedProductsCount,
        },
      },
    });
  });

  revalidatePath("/branches");
  revalidatePath(`/branches/${branch.id}`);
  revalidatePath("/setup");
  revalidatePath("/pos");
  revalidatePath("/my-workspace");
  if (applyToExistingProducts) revalidatePath("/products");
  return {
    success: applyToExistingProducts
      ? `${branch.code} operating & tax settings saved (${taxRate}%). Updated tax rate on ${updatedProductsCount} products.`
      : `${branch.code} operating & tax settings saved (${taxRate}%).`,
  };
}

export async function createWarehouseAction(input: { branchId: string; code: string; name: string; address: string }) {
  const user = await requireUser();
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("manage_warehouses") && !user.permissions.has("manage_branches")) {
    return { error: "You do not have permission to manage warehouses." };
  }
  const parsed = z.object({
    branchId: z.uuid(),
    code: z.string().trim().min(2).max(20).transform((value) => value.toUpperCase()),
    name: z.string().trim().min(2).max(120),
    address: z.string().trim().max(250),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the warehouse details." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({
        where: {
          id: parsed.data.branchId,
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
        },
        select: { id: true },
      });
      if (!branch) throw new Error("Branch not found in your organization.");
      const warehouse = await tx.warehouse.create({
        data: { branchId: branch.id, code: parsed.data.code, name: parsed.data.name, address: parsed.data.address || null },
      });
      const products = await tx.product.findMany({ where: { organizationId: user.organizationId, inventoryTracked: true }, select: { id: true } });
      await tx.inventoryBalance.createMany({
        data: products.map(({ id }) => ({ branchId: branch.id, warehouseId: warehouse.id, productId: id })),
        skipDuplicates: true,
      });
      const variants = await tx.productVariant.findMany({
        where: { product: { organizationId: user.organizationId, inventoryTracked: true }, status: "ACTIVE" },
        select: { id: true, productId: true },
      });
      await tx.inventoryBalance.createMany({
        data: variants.map(({ id: variantId, productId }) => ({ branchId: branch.id, warehouseId: warehouse.id, productId, variantId })),
        skipDuplicates: true,
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "warehouse.created", entity: "Warehouse", entityId: warehouse.id, branchId: branch.id },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A warehouse with this code already exists at the branch." };
    if (error instanceof Error && error.message === "Branch not found in your organization.") return { error: error.message };
    throw error;
  }
  revalidatePath(`/branches/${parsed.data.branchId}`);
  revalidatePath("/inventory");
  revalidatePath("/warehouses");
  return { success: "Warehouse created." };
}

export async function archiveProductAction(productId: string) {
  const user = await requirePermission("manage_products");
  const parsed = z.uuid().safeParse(productId);
  if (!parsed.success) return { error: "Invalid product ID." };
  const prisma = getPrisma();
  const product = await prisma.product.findFirst({
    where: { id: parsed.data, organizationId: user.organizationId, status: "ACTIVE" },
    select: { id: true, sku: true },
  });
  if (!product) return { error: "Active product not found." };
  await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id: product.id }, data: { status: "INACTIVE" } });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "product.archived", entity: "Product", entityId: product.id, metadata: { sku: product.sku } },
    });
  });
  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/pos");
  return { success: `${product.sku} is archived and preserved for historical records.` };
}

export async function createProductVariantAction(input: {
  productId: string;
  sku: string;
  barcode: string;
  color: string;
  size: string;
  sph?: string;
  cyl?: string;
  axis?: string;
  addPower?: string;
  baseCurve?: string;
  diameter?: string;
  packQuantity?: string;
  lensEyeSide?: string;
  stockUnit?: string;
  unitsPerStockUnit?: string;
  rightSph?: string;
  rightCyl?: string;
  rightAxis?: string;
  rightAddPower?: string;
  leftSph?: string;
  leftCyl?: string;
  leftAxis?: string;
  leftAddPower?: string;
  manufacturerParameters?: string;
  retailPrice: string;
  purchaseCost: string;
}) {
  const user = await requirePermission("manage_products");
  await requirePermission("manage_prices");
  const parsed = z.object({
    productId: z.uuid(),
    sku: z.string().trim().min(2).max(50).transform((value) => value.toUpperCase()),
    barcode: z.string().trim().max(80),
    color: z.string().trim().max(60),
    size: z.string().trim().max(40),
    sph: z.union([z.literal(""), z.string().regex(/^-?\d+(?:\.\d{1,2})?$/)]).optional(),
    cyl: z.union([z.literal(""), z.string().regex(/^-?\d+(?:\.\d{1,2})?$/)]).optional(),
    axis: z.union([z.literal(""), z.string().regex(/^\d{1,3}$/)]).optional(),
    addPower: z.union([z.literal(""), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).optional(),
    baseCurve: z.union([z.literal(""), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).optional(),
    diameter: z.union([z.literal(""), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).optional(),
    packQuantity: z.union([z.literal(""), z.string().regex(/^\d+$/)]).optional(),
    lensEyeSide: z.enum(["RIGHT", "LEFT", "PAIR"]).or(z.literal("")).optional(),
    stockUnit: z.enum(["LENS", "PAIR", "PACK"]).or(z.literal("")).optional(),
    unitsPerStockUnit: z.union([z.literal(""), z.string().regex(/^\d+$/)]).optional(),
    rightSph: z.union([z.literal(""), z.string().regex(/^-?\d+(?:\.\d{1,2})?$/)]).optional(),
    rightCyl: z.union([z.literal(""), z.string().regex(/^-?\d+(?:\.\d{1,2})?$/)]).optional(),
    rightAxis: z.union([z.literal(""), z.string().regex(/^\d{1,3}$/)]).optional(),
    rightAddPower: z.union([z.literal(""), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).optional(),
    leftSph: z.union([z.literal(""), z.string().regex(/^-?\d+(?:\.\d{1,2})?$/)]).optional(),
    leftCyl: z.union([z.literal(""), z.string().regex(/^-?\d+(?:\.\d{1,2})?$/)]).optional(),
    leftAxis: z.union([z.literal(""), z.string().regex(/^\d{1,3}$/)]).optional(),
    leftAddPower: z.union([z.literal(""), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).optional(),
    manufacturerParameters: z.string().trim().max(1000).optional(),
    retailPrice: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    purchaseCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review variant details." };
  const prisma = getPrisma();
  const product = await prisma.product.findFirst({ where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE", inventoryTracked: true }, select: { id: true, sku: true, productType: true, lensSourcingType: true } });
  if (!product) return { error: "Active parent product not found." };
  if (parsed.data.axis && Number(parsed.data.axis) > 180) return { error: "Axis must be between 0 and 180 degrees." };
  if ([parsed.data.rightAxis, parsed.data.leftAxis].some((axis) => axis && Number(axis) > 180)) return { error: "Lens axis must be between 0 and 180 degrees." };
  if (product.productType === "CONTACT_LENSES" && (!parsed.data.sph || !parsed.data.baseCurve || !parsed.data.diameter || !parsed.data.packQuantity)) {
    return { error: "Contact lens variants require SPH, BC, diameter and pack quantity." };
  }
  for (const [label, raw] of [["base curve", parsed.data.baseCurve], ["diameter", parsed.data.diameter], ["pack quantity", parsed.data.packQuantity]] as const) {
    if (raw && Number(raw) <= 0) return { error: `${label} must be greater than zero.` };
  }
  const lensEyeSide = parsed.data.lensEyeSide || null;
  const stockUnit = parsed.data.stockUnit || "LENS";
  const unitsPerStockUnit = Number(parsed.data.unitsPerStockUnit || (stockUnit === "PAIR" ? "2" : "1"));
  if (unitsPerStockUnit < 1 || !Number.isSafeInteger(unitsPerStockUnit)) return { error: "Units per stock item must be a positive whole number." };
  if ((stockUnit === "PAIR" && unitsPerStockUnit !== 2) || (stockUnit === "LENS" && unitsPerStockUnit !== 1)) return { error: "Individual lenses must use one unit and pairs must use two units." };
  if (product.productType === "OPHTHALMIC_LENS") {
    if (!lensEyeSide) return { error: "Choose whether this stock variant is for the right eye, left eye, or a separately specified pair." };
    if ((stockUnit === "PAIR") !== (lensEyeSide === "PAIR")) return { error: "Pair stock must contain separate right- and left-eye specifications." };
    if (product.lensSourcingType !== "SEMI_FINISHED") {
      const needsPairSpecs = lensEyeSide === "PAIR" && (!parsed.data.rightSph || !parsed.data.rightCyl || !parsed.data.leftSph || !parsed.data.leftCyl);
      const needsSingleEyeSpecs = lensEyeSide !== "PAIR" && (!parsed.data.sph || !parsed.data.cyl);
      if (needsPairSpecs || needsSingleEyeSpecs) return { error: "Finished lens stock requires exact SPH and CYL specifications for each stocked eye." };
      if (lensEyeSide === "PAIR" && ((parsed.data.rightCyl && Number(parsed.data.rightCyl) !== 0 && !parsed.data.rightAxis) || (parsed.data.leftCyl && Number(parsed.data.leftCyl) !== 0 && !parsed.data.leftAxis))) {
        return { error: "Enter the axis for each paired lens with non-zero CYL." };
      }
      if (lensEyeSide !== "PAIR" && parsed.data.cyl && Number(parsed.data.cyl) !== 0 && !parsed.data.axis) return { error: "Enter the axis for a lens with non-zero CYL." };
    }
  }
  let manufacturerParameters: Prisma.InputJsonValue | typeof Prisma.JsonNull = Prisma.JsonNull;
  if (parsed.data.manufacturerParameters?.trim()) {
    try {
      const value: unknown = JSON.parse(parsed.data.manufacturerParameters);
      if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "Manufacturer-specific parameters must be a JSON object." };
      manufacturerParameters = value as Prisma.InputJsonValue;
    } catch {
      return { error: "Manufacturer-specific parameters must be valid JSON." };
    }
  }
  try {
    await prisma.$transaction(async (tx) => {
      const variant = await tx.productVariant.create({
        data: {
          productId: product.id,
          sku: parsed.data.sku,
          barcode: parsed.data.barcode || null,
          color: parsed.data.color || null,
          size: parsed.data.size || null,
          sph: parsed.data.sph ? new Prisma.Decimal(parsed.data.sph) : null,
          cyl: parsed.data.cyl ? new Prisma.Decimal(parsed.data.cyl) : null,
          axis: parsed.data.axis ? Number(parsed.data.axis) : null,
          addPower: parsed.data.addPower ? new Prisma.Decimal(parsed.data.addPower) : null,
          baseCurve: parsed.data.baseCurve ? new Prisma.Decimal(parsed.data.baseCurve) : null,
          diameter: parsed.data.diameter ? new Prisma.Decimal(parsed.data.diameter) : null,
          packQuantity: parsed.data.packQuantity ? Number(parsed.data.packQuantity) : null,
          lensEyeSide,
          stockUnit,
          unitsPerStockUnit,
          rightSph: parsed.data.rightSph ? new Prisma.Decimal(parsed.data.rightSph) : null,
          rightCyl: parsed.data.rightCyl ? new Prisma.Decimal(parsed.data.rightCyl) : null,
          rightAxis: parsed.data.rightAxis ? Number(parsed.data.rightAxis) : null,
          rightAddPower: parsed.data.rightAddPower ? new Prisma.Decimal(parsed.data.rightAddPower) : null,
          leftSph: parsed.data.leftSph ? new Prisma.Decimal(parsed.data.leftSph) : null,
          leftCyl: parsed.data.leftCyl ? new Prisma.Decimal(parsed.data.leftCyl) : null,
          leftAxis: parsed.data.leftAxis ? Number(parsed.data.leftAxis) : null,
          leftAddPower: parsed.data.leftAddPower ? new Prisma.Decimal(parsed.data.leftAddPower) : null,
          manufacturerParameters,
          retailPrice: new Prisma.Decimal(parsed.data.retailPrice),
          purchaseCost: new Prisma.Decimal(parsed.data.purchaseCost),
        },
      });
      const warehouses = await tx.warehouse.findMany({
        where: {
          branch: {
            organizationId: user.organizationId,
            onboardingStatus: { notIn: [BranchOnboardingStatus.SUSPENDED, BranchOnboardingStatus.CLOSED] },
          },
          status: "ACTIVE",
        },
        select: { id: true, branchId: true },
      });
      await tx.inventoryBalance.createMany({
        data: warehouses.map(({ id, branchId }) => ({ branchId, warehouseId: id, productId: product.id, variantId: variant.id })),
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "product_variant.created", entity: "ProductVariant", entityId: variant.id, metadata: { parentSku: product.sku } },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "This SKU or barcode is already in use." };
    throw error;
  }
  revalidatePath("/products");
  revalidatePath("/inventory");
  return { success: `Variant ${parsed.data.sku} created with independent branch stock.` };
}

export async function generateProductBarcodeAction(input: { productId: string; variantId?: string }) {
  const user = await requirePermission("manage_products");
  const parsed = z.object({ productId: z.uuid(), variantId: z.uuid().optional() }).safeParse(input);
  if (!parsed.success) return { error: "Select a valid product or variant." };
  const prisma = getPrisma();
  const product = await prisma.product.findFirst({
    where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE" },
    select: { id: true, sku: true, barcode: true },
  });
  if (!product) return { error: "Active product not found." };
  const variant = parsed.data.variantId
    ? await prisma.productVariant.findFirst({ where: { id: parsed.data.variantId, productId: product.id, status: "ACTIVE" }, select: { id: true, sku: true, barcode: true } })
    : null;
  if (parsed.data.variantId && !variant) return { error: "Active product variant not found." };
  if (variant?.barcode || (!parsed.data.variantId && product.barcode)) return { error: "This product already has a barcode." };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const body = `200${randomInt(0, 1_000_000_000).toString().padStart(9, "0")}`;
    const checksum = body.split("").reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    const barcode = `${body}${(10 - (checksum % 10)) % 10}`;
    const [existingProduct, existingVariant] = await Promise.all([
      prisma.product.findFirst({ where: { organizationId: user.organizationId, barcode }, select: { id: true } }),
      prisma.productVariant.findUnique({ where: { barcode }, select: { id: true } }),
    ]);
    if (existingProduct || existingVariant) continue;
    try {
      await prisma.$transaction(async (tx) => {
        if (variant) await tx.productVariant.update({ where: { id: variant.id }, data: { barcode } });
        else await tx.product.update({ where: { id: product.id }, data: { barcode } });
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "product.barcode_generated",
            entity: variant ? "ProductVariant" : "Product",
            entityId: variant?.id ?? product.id,
            metadata: { barcode, sku: variant?.sku ?? product.sku },
          },
        });
      });
      revalidatePath("/products");
      revalidatePath("/pos");
      return { success: barcode, barcode };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
  }
  return { error: "Could not reserve a unique barcode. Try again." };
}

const adjustmentSchema = z.object({
  branchId: z.uuid(),
  warehouseId: z.uuid(),
  productId: z.uuid(),
  variantId: z.uuid().optional(),
  quantity: z.number().int().min(-100000).max(100000).refine((value) => value !== 0),
  reason: z.string().trim().min(4).max(300),
  reasonCode: z.nativeEnum(InventoryAdjustmentReason).optional(),
  sourceSupplierId: z.union([z.uuid(), z.literal("")]).optional(),
  sourcePurchaseOrderId: z.union([z.uuid(), z.literal("")]).optional(),
  sourcePurchaseOrderItemId: z.union([z.uuid(), z.literal("")]).optional(),
});

export async function adjustInventoryAction(input: {
  branchId: string;
  warehouseId: string;
  productId: string;
  variantId?: string;
  quantity: number;
  reason: string;
  reasonCode?: InventoryAdjustmentReason;
  sourceSupplierId?: string;
  sourcePurchaseOrderId?: string;
  sourcePurchaseOrderItemId?: string;
}) {
  const user = await requirePermission("manage_inventory");
  await requirePermission("adjust_inventory");
  const parsed = adjustmentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the inventory adjustment." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: {
      id: parsed.data.branchId,
      organizationId: user.organizationId,
      status: { in: ["ACTIVE", "INACTIVE"] },
      onboardingStatus: { notIn: [BranchOnboardingStatus.SUSPENDED, BranchOnboardingStatus.CLOSED] },
      ...(user.scopeAllBranches ? {} : { userAccess: { some: { userId: user.id } } }),
    },
    select: { id: true },
  });
  if (!branch) return { error: "You do not have permission to change stock at this branch." };
  const branchRecord = await prisma.branch.findUnique({ where: { id: branch.id }, select: { status: true, onboardingStatus: true } });
  const isSetupBranch = branchRecord?.onboardingStatus === BranchOnboardingStatus.DRAFT || branchRecord?.onboardingStatus === BranchOnboardingStatus.SETUP_IN_PROGRESS;
  if (branchRecord?.status !== "ACTIVE" && (parsed.data.quantity < 1 || !isSetupBranch)) {
    return { error: "Only positive opening-stock adjustments are allowed before branch activation." };
  }
  const warehouse = await prisma.warehouse.findFirst({
    where: { id: parsed.data.warehouseId, branchId: branch.id, status: "ACTIVE" },
    select: { id: true },
  });
  if (!warehouse) return { error: "Choose an active warehouse in the selected branch." };
  const product = await prisma.product.findFirst({
    where: { id: parsed.data.productId, organizationId: user.organizationId, status: "ACTIVE" },
    select: { id: true, sku: true, inventoryTracked: true },
  });
  if (!product) return { error: "Choose an active product in this organization." };
  if (!product.inventoryTracked) return { error: "This product does not use physical inventory." };
  if (parsed.data.variantId) {
    const variant = await prisma.productVariant.findFirst({
      where: { id: parsed.data.variantId, productId: product.id, status: "ACTIVE" },
      select: { id: true },
    });
    if (!variant) return { error: "Choose an active variant belonging to this product." };
  }

  if (parsed.data.reasonCode === "LINKED_PURCHASE_ORDER" && !parsed.data.sourcePurchaseOrderId) {
    return { error: "Select the completed purchase order to link with this stock movement." };
  }
  if (parsed.data.sourceSupplierId) {
    const supplier = await prisma.supplier.findFirst({
      where: { id: parsed.data.sourceSupplierId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!supplier) return { error: "Choose a valid supplier in this organization." };
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (parsed.data.sourcePurchaseOrderId) {
        const po = await tx.purchaseOrder.findFirst({
          where: { id: parsed.data.sourcePurchaseOrderId, organizationId: user.organizationId },
          select: { id: true, number: true, status: true, items: { select: { id: true, productId: true, variantId: true, quantityReceived: true } } },
        });
        if (!po) throw new Error("Selected purchase order was not found in this organization.");
        if (!["RECEIVED", "PARTIALLY_RECEIVED", "COMPLETED"].includes(po.status)) {
          throw new Error("Only received or completed purchase orders can be linked to stock-in.");
        }
        const alreadyLinked = await tx.inventoryMovement.findFirst({
          where: {
            sourcePurchaseOrderId: po.id,
            ...(parsed.data.sourcePurchaseOrderItemId
              ? { sourcePurchaseOrderItemId: parsed.data.sourcePurchaseOrderItemId }
              : { balance: { productId: product.id, variantId: parsed.data.variantId ?? null } }),
          },
          select: { id: true },
        });
        if (alreadyLinked) {
          throw new Error(`Purchase order ${po.number} was already added to stock for this item. Duplicate stock-in is blocked.`);
        }
        const alreadyReceivedByPo = po.items.some((item) =>
          item.productId === product.id &&
          (item.variantId ?? null) === (parsed.data.variantId ?? null) &&
          item.quantityReceived > 0,
        );
        if (alreadyReceivedByPo && parsed.data.quantity > 0) {
          throw new Error(`Purchase order ${po.number} has already received this item into stock through receiving. Duplicate stock-in is blocked.`);
        }
      }
      const current = await tx.inventoryBalance.findFirst({
        where: { branchId: branch.id, warehouseId: warehouse.id, productId: product.id, variantId: parsed.data.variantId ?? null },
        select: { id: true, onHand: true, reserved: true, version: true },
      });
      if (!current) throw new Error("No inventory balance exists. Re-save the product or contact the administrator.");
      const next = current.onHand + parsed.data.quantity;
      if (next < 0) throw new Error("The adjustment would make stock negative.");
      if (next < current.reserved) throw new Error("The adjustment would consume stock reserved for orders.");
      if (parsed.data.quantity < 0) {
        const tracked = await tx.inventoryBatch.aggregate({
          where: { inventoryBalanceId: current.id, status: "ACTIVE" },
          _sum: { quantityRemaining: true },
        });
        if (next < (tracked._sum.quantityRemaining ?? 0)) throw new Error("Reduce tracked lots through expiry write-off or inventory count workflows.");
      }
      const changed = await tx.inventoryBalance.updateMany({
        where: {
          id: current.id,
          version: current.version,
          ...(parsed.data.quantity < 0 ? { onHand: { gte: Math.abs(parsed.data.quantity) } } : {}),
        },
        data: { onHand: next, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new Error("Stock changed during this adjustment. Refresh and retry.");
      await tx.inventoryMovement.create({
        data: {
          balanceId: current.id,
          quantity: parsed.data.quantity,
          previous: current.onHand,
          next,
          type: "ADJUSTMENT",
          reason: parsed.data.reason,
          reasonCode: parsed.data.reasonCode ?? null,
          sourceSupplierId: parsed.data.sourceSupplierId || null,
          sourcePurchaseOrderId: parsed.data.sourcePurchaseOrderId || null,
          sourcePurchaseOrderItemId: parsed.data.sourcePurchaseOrderItemId || null,
          actorId: user.id,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "inventory.adjusted",
          entity: "InventoryBalance",
          entityId: current.id,
          branchId: branch.id,
          metadata: {
            productId: product.id,
            variantId: parsed.data.variantId ?? null,
            quantity: parsed.data.quantity,
            reasonCode: parsed.data.reasonCode ?? null,
            sourcePurchaseOrderId: parsed.data.sourcePurchaseOrderId ?? null,
          },
        },
      });
      if (branchRecord?.status !== "ACTIVE") {
        await tx.branch.update({ where: { id: branch.id }, data: { onboardingStatus: BranchOnboardingStatus.SETUP_IN_PROGRESS } });
      }
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Stock changed during this adjustment. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("No inventory balance") ||
      error.message.startsWith("The adjustment") ||
      error.message.startsWith("Stock changed") ||
      error.message.startsWith("Reduce tracked lots")
    )) return { error: error.message };
    throw error;
  }

  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/pos");
  revalidatePath(`/branches/${branch.id}`);
  return { success: `Stock updated for ${product.sku}.` };
}

const transferRequestSchema = z.object({
  sourceBranchId: z.uuid(),
  destinationBranchId: z.uuid(),
  reason: z.string().trim().min(4).max(300),
  expectedAt: z.union([z.iso.date(), z.literal("")]).optional(),
  items: z.array(z.object({ productId: z.uuid(), variantId: z.uuid().optional(), quantity: z.number().int().min(1).max(100000) })).min(1).max(50),
}).superRefine((request, context) => {
  if (request.sourceBranchId === request.destinationBranchId) {
    context.addIssue({ code: "custom", message: "Choose two different branches." });
  }
  const keys = request.items.map((item) => `${item.productId}:${item.variantId ?? "base"}`);
  if (new Set(keys).size !== request.items.length) {
    context.addIssue({ code: "custom", message: "A product or variant can only appear once per transfer." });
  }
});

export async function createStockTransferAction(input: {
  sourceBranchId: string;
  destinationBranchId: string;
  reason: string;
  expectedAt: string;
  items: { productId: string; variantId?: string; quantity: number }[];
}) {
  const user = await requirePermission("transfer_inventory");
  const parsed = transferRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the transfer details." };
  const prisma = getPrisma();
  const branches = await prisma.branch.findMany({
    where: {
      id: { in: [parsed.data.sourceBranchId, parsed.data.destinationBranchId] },
      organizationId: user.organizationId,
      status: "ACTIVE",
      ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
    },
    select: { id: true },
  });
  if (branches.length !== 2) return { error: "You need access to both active branches to request this transfer." };
  const productIds = [...new Set(parsed.data.items.map(({ productId }) => productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, organizationId: user.organizationId, status: "ACTIVE", inventoryTracked: true },
    select: { id: true, variants: { where: { status: "ACTIVE" }, select: { id: true } } },
  });
  if (products.length !== productIds.length) return { error: "One or more products are not available in this organization." };
  const allowedVariants = new Set(products.flatMap((product) => product.variants.map((variant) => variant.id)));
  if (parsed.data.items.some((item) => item.variantId && !allowedVariants.has(item.variantId))) return { error: "One or more variants are inactive or do not belong to their product." };

  const number = `TR-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  await prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.create({
      data: {
        organizationId: user.organizationId,
        number,
        sourceBranchId: parsed.data.sourceBranchId,
        destinationBranchId: parsed.data.destinationBranchId,
        requestedBy: user.id,
        reason: parsed.data.reason,
        expectedAt: parsed.data.expectedAt ? new Date(`${parsed.data.expectedAt}T00:00:00.000Z`) : null,
        status: "PENDING_APPROVAL",
        items: { create: parsed.data.items.map(({ productId, variantId, quantity }) => ({ productId, variantId: variantId ?? null, quantityRequested: quantity })) },
      },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "stock_transfer.requested", entity: "StockTransfer", entityId: transfer.id, branchId: transfer.sourceBranchId },
    });
  });
  revalidatePath("/transfers");
  return { success: `Transfer ${number} submitted for approval.` };
}

export async function transitionStockTransferAction(input: {
  transferId: string;
  transition: "approve" | "reject" | "dispatch" | "receive";
  receivedItems?: { itemId: string; quantity: number }[];
}) {
  const user = await requirePermission("transfer_inventory");
  const parsed = z.object({
    transferId: z.uuid(),
    transition: z.enum(["approve", "reject", "dispatch", "receive"]),
    receivedItems: z.array(z.object({ itemId: z.uuid(), quantity: z.number().int().min(0).max(100000) })).optional(),
  }).safeParse(input);
  if (!parsed.success) return { error: "Invalid transfer action." };
  if (parsed.data.transition === "approve" || parsed.data.transition === "reject") {
    await requirePermission("approve_stock_transfers");
  }
  const prisma = getPrisma();
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: {
          id: parsed.data.transferId,
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { OR: [{ sourceBranchId: { in: user.branchIds } }, { destinationBranchId: { in: user.branchIds } }] } : {}),
        },
        include: { items: { include: { product: { select: { sku: true } }, variant: { select: { sku: true } }, batchAllocations: true } } },
      });
      if (!transfer) throw new Error("Transfer not found in your organization or branch access.");
      if (!user.scopeAllBranches) {
        const requiredBranchId = parsed.data.transition === "receive" ? transfer.destinationBranchId : transfer.sourceBranchId;
        if (!user.branchIds.includes(requiredBranchId)) throw new Error("You do not have access to the branch required for this transfer action.");
      }

      if (parsed.data.transition === "approve" || parsed.data.transition === "reject") {
        if (transfer.status !== "PENDING_APPROVAL") throw new Error("Only pending transfers can be approved or rejected.");
        const status = parsed.data.transition === "approve" ? "APPROVED" : "REJECTED";
        const changed = await tx.stockTransfer.updateMany({
          where: { id: transfer.id, status: "PENDING_APPROVAL" },
          data: { status, approvedBy: user.id },
        });
        if (changed.count !== 1) throw new Error("Transfer changed while processing. Refresh and retry.");
        await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: parsed.data.transition === "approve" ? "stock_transfer.approved" : "stock_transfer.rejected", entity: "StockTransfer", entityId: transfer.id, branchId: transfer.sourceBranchId } });
        return { number: transfer.number, status };
      }

      if (parsed.data.transition === "dispatch") {
        if (transfer.status !== "APPROVED" && transfer.status !== "PREPARING") throw new Error("Only approved transfers can be dispatched.");
        for (const item of transfer.items) {
          const sku = item.variant?.sku ?? item.product.sku;
          let remaining = item.quantityRequested;
          const balances = await tx.inventoryBalance.findMany({
            where: { branchId: transfer.sourceBranchId, productId: item.productId, variantId: item.variantId ?? null },
            orderBy: { warehouseId: "asc" },
            select: { id: true, warehouseId: true, onHand: true, reserved: true, version: true },
          });
          const batchStocks = await Promise.all(balances.map((balance) => loadSaleableBatchStock(tx, balance)));
          if (batchStocks.reduce((sum, stock) => sum + stock.availableQuantity, 0) < remaining) {
            throw new Error(`Not enough unreserved, unexpired source stock for ${sku}.`);
          }
          for (const [index, balance] of balances.entries()) {
            if (!remaining) break;
            const batchStock = batchStocks[index];
            const quantity = Math.min(batchStock.availableQuantity, remaining);
            if (!quantity) continue;
            const allocations = await decrementInventoryWithBatches(tx, {
              balance,
              quantity,
              type: "TRANSFER_OUT",
              reason: transfer.reason,
              reference: transfer.number,
              actorId: user.id,
              batches: batchStock.batches,
              untrackedQuantity: batchStock.untrackedQuantity,
            });
            if (allocations.length) {
              await tx.stockTransferBatchAllocation.createMany({
                data: allocations.map((allocation) => ({
                  transferItemId: item.id,
                  lotNumber: allocation.lotNumber,
                  expiryDate: allocation.expiryDate,
                  unitCost: allocation.unitCost,
                  quantityDispatched: allocation.quantity,
                })),
              });
            }
            remaining -= quantity;
          }
          await tx.stockTransferItem.update({
            where: { id: item.id },
            data: { quantityDispatched: item.quantityRequested },
          });
        }
        const changed = await tx.stockTransfer.updateMany({
          where: { id: transfer.id, status: transfer.status },
          data: { status: "DISPATCHED", dispatchedBy: user.id, dispatchedAt: new Date() },
        });
        if (changed.count !== 1) throw new Error("Transfer changed during dispatch. Refresh and retry.");
        await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "stock_transfer.dispatched", entity: "StockTransfer", entityId: transfer.id, branchId: transfer.sourceBranchId } });
        return { number: transfer.number, status: "DISPATCHED" };
      }

      if (!["DISPATCHED", "PARTIALLY_RECEIVED"].includes(transfer.status)) throw new Error("Only dispatched transfers can be received.");
      const receivedInputs = parsed.data.receivedItems ?? [];
      const receivedByItem = new Map(receivedInputs.map((item) => [item.itemId, item.quantity]));
      if (receivedInputs.some((input) => !transfer.items.some((item) => item.id === input.itemId))) throw new Error("Receipt contains an item from another transfer.");
      let allReceived = true;
      for (const item of transfer.items) {
        const remaining = item.quantityDispatched - item.quantityReceived;
        const quantity = receivedByItem.get(item.id) ?? remaining;
        if (!Number.isInteger(quantity) || quantity < 0 || quantity > remaining) {
          throw new Error(`Received quantity for ${item.variant?.sku ?? item.product.sku} must be between 0 and ${remaining}.`);
        }
        if (quantity < remaining) allReceived = false;
        if (quantity > 0) {
          const warehouses = await tx.warehouse.findMany({
            where: { branchId: transfer.destinationBranchId, status: "ACTIVE" },
            orderBy: [{ code: "asc" }],
            take: 1,
          });
          const warehouse = warehouses[0];
          if (!warehouse) throw new Error("Destination branch needs an active warehouse before receipt.");
          let balance = await tx.inventoryBalance.findFirst({
            where: { branchId: transfer.destinationBranchId, productId: item.productId, variantId: item.variantId ?? null, warehouseId: warehouse.id },
            select: { id: true, onHand: true, version: true },
          });
          if (!balance) {
            balance = await tx.inventoryBalance.create({
              data: { branchId: transfer.destinationBranchId, productId: item.productId, variantId: item.variantId ?? null, warehouseId: warehouse.id },
              select: { id: true, onHand: true, version: true },
            });
          }
          const changed = await tx.inventoryBalance.updateMany({
            where: { id: balance.id, version: balance.version },
            data: { onHand: { increment: quantity }, version: { increment: 1 } },
          });
          if (changed.count !== 1) throw new Error(`Inventory changed while receiving ${item.variant?.sku ?? item.product.sku}.`);
          let quantityToReceive = quantity;
          let previous = balance.onHand;
          for (const allocation of item.batchAllocations) {
            const outstanding = allocation.quantityDispatched - allocation.quantityReceived;
            const received = Math.min(outstanding, quantityToReceive);
            if (!received) continue;
            const batch = await tx.inventoryBatch.create({
              data: {
                organizationId: user.organizationId,
                branchId: transfer.destinationBranchId,
                warehouseId: warehouse.id,
                inventoryBalanceId: balance.id,
                productId: item.productId,
                variantId: item.variantId,
                lotNumber: allocation.lotNumber,
                expiryDate: allocation.expiryDate,
                quantityReceived: received,
                quantityRemaining: received,
                unitCost: allocation.unitCost,
              },
            });
            await tx.inventoryMovement.create({
              data: { balanceId: balance.id, batchId: batch.id, quantity: received, previous, next: previous + received, type: "TRANSFER_IN", reason: transfer.reason, reference: transfer.number, actorId: user.id },
            });
            await tx.stockTransferBatchAllocation.update({ where: { id: allocation.id }, data: { quantityReceived: { increment: received } } });
            quantityToReceive -= received;
            previous += received;
          }
          if (quantityToReceive > 0) {
            await tx.inventoryMovement.create({
              data: { balanceId: balance.id, quantity: quantityToReceive, previous, next: previous + quantityToReceive, type: "TRANSFER_IN", reason: transfer.reason, reference: transfer.number, actorId: user.id },
            });
          }
          await tx.stockTransferItem.update({ where: { id: item.id }, data: { quantityReceived: { increment: quantity } } });
        }
      }
      const status = allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED";
      const changed = await tx.stockTransfer.updateMany({
        where: { id: transfer.id, status: transfer.status },
        data: { status, receivedBy: user.id, receivedAt: allReceived ? new Date() : null },
      });
      if (changed.count !== 1) throw new Error("Transfer changed during receipt. Refresh and retry.");
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "stock_transfer.received", entity: "StockTransfer", entityId: transfer.id, branchId: transfer.destinationBranchId } });
      return { number: transfer.number, status };
    }, { isolationLevel: "Serializable" });
    revalidatePath("/transfers");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    return { success: `Transfer ${updated.number} is now ${updated.status.toLowerCase().replaceAll("_", " ")}.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Concurrent stock change detected. Refresh and retry." };
    if (error instanceof Error && (
      error.message.startsWith("Transfer ") || error.message.startsWith("Only ") ||
      error.message.startsWith("You do not have access to the branch required") ||
      error.message.startsWith("Not enough source") || error.message.startsWith("Stock changed") ||
      error.message.startsWith("Not enough unreserved") || error.message.startsWith("Tracked lot quantities") ||
      error.message.startsWith("Not enough unexpired") || error.message.startsWith("Batch stock changed") ||
      error.message.startsWith("Receipt contains an item") ||
      error.message.startsWith("Received quantity") || error.message.startsWith("Destination branch") ||
      error.message.startsWith("Inventory changed")
    )) return { error: error.message };
    throw error;
  }
}

const purchaseRequestSchema = z.object({
  supplierId: z.uuid(),
  branchId: z.uuid(),
  expectedAt: z.union([z.iso.date(), z.literal("")]).optional(),
  notes: z.string().trim().max(1000).optional(),
  currencyCode: z.string().trim().length(3).transform((value) => value.toUpperCase()).optional(),
  exchangeRate: z.string().regex(/^\d+(?:\.\d{1,8})?$/).optional(),
  freightCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  insuranceCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  customsCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  otherCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  discountAmount: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  items: z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(100000), supplierUnitCost: z.string().regex(/^\d+(?:\.\d{1,2})?$/).optional() })).min(1).max(100),
}).superRefine((request, context) => {
  if (new Set(request.items.map((item) => item.productId)).size !== request.items.length) {
    context.addIssue({ code: "custom", message: "A product can only appear once in a purchase order." });
  }
});

export async function createPurchaseOrderAction(input: {
  supplierId: string;
  branchId: string;
  expectedAt: string;
  notes: string;
  currencyCode?: string;
  exchangeRate?: string;
  freightCost?: string;
  insuranceCost?: string;
  customsCost?: string;
  otherCost?: string;
  discountAmount?: string;
  items: { productId: string; quantity: number; supplierUnitCost?: string }[];
}) {
  const user = await requirePermission("view_purchasing");
  await requirePermission("create_purchase_orders");
  if (user.workspaceOnly) return { error: "Workspace-only accounts can only manage purchase requests linked to an assigned optical workflow step." };
  const parsed = purchaseRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the purchase request." };
  const prisma = getPrisma();
  const [supplier, branch, products] = await Promise.all([
    prisma.supplier.findFirst({ where: { id: parsed.data.supplierId, organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, currencyCode: true } }),
    prisma.branch.findFirst({
      where: { id: parsed.data.branchId, organizationId: user.organizationId, status: "ACTIVE", ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}) },
      select: { id: true },
    }),
    prisma.product.findMany({
      where: { id: { in: parsed.data.items.map((item) => item.productId) }, organizationId: user.organizationId, status: "ACTIVE", inventoryTracked: true },
      select: { id: true, purchaseCost: true, taxRate: true },
    }),
  ]);
  if (!supplier) return { error: "Select an active supplier in this organization." };
  if (!branch) return { error: "You do not have access to the selected branch." };
  if (products.length !== parsed.data.items.length) return { error: "One or more products are unavailable." };

  const productMap = new Map(products.map((product) => [product.id, product]));
  const currencyCode = parsed.data.currencyCode ?? supplier.currencyCode;
  const exchangeRate = parsed.data.exchangeRate ? new Prisma.Decimal(parsed.data.exchangeRate) : new Prisma.Decimal(1);
  if (!exchangeRate.greaterThan(0)) throw new Error("Exchange rate must be greater than zero.");
  const freightCost = new Prisma.Decimal(parsed.data.freightCost ?? "0");
  const insuranceCost = new Prisma.Decimal(parsed.data.insuranceCost ?? "0");
  const customsCost = new Prisma.Decimal(parsed.data.customsCost ?? "0");
  const otherCost = new Prisma.Decimal(parsed.data.otherCost ?? "0");
  const discountAmount = new Prisma.Decimal(parsed.data.discountAmount ?? "0");
  const eligibleCost = freightCost.plus(insuranceCost).plus(customsCost).plus(otherCost);
  const totalQuantity = parsed.data.items.reduce((sum, item) => sum + item.quantity, 0);
  const lines = parsed.data.items.map((item) => {
    const product = productMap.get(item.productId);
    if (!product) throw new Error("Validated purchase product was not found.");
    const supplierUnitCost = item.supplierUnitCost ? new Prisma.Decimal(item.supplierUnitCost) : product.purchaseCost;
    const originalAmount = supplierUnitCost.mul(item.quantity);
    const net = originalAmount.mul(exchangeRate).toDecimalPlaces(2);
    const landedUnitCost = supplierUnitCost.plus(
      eligibleCost.minus(discountAmount).div(totalQuantity).mul(exchangeRate)
    ).toDecimalPlaces(2);
    const tax = net.mul(product.taxRate).div(100).toDecimalPlaces(2);
    return { item, product, supplierUnitCost, originalAmount, landedUnitCost, net, tax };
  });
  const total = lines.reduce((sum, line) => sum.plus(line.net).plus(line.tax), new Prisma.Decimal(0)).toDecimalPlaces(2);
  const number = `PO-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const order = await prisma.$transaction(async (tx) => {
    const created = await tx.purchaseOrder.create({
      data: {
        organizationId: user.organizationId,
        number,
        supplierId: supplier.id,
        branchId: branch.id,
        total,
        currencyCode,
        exchangeRate,
        freightCost,
        insuranceCost,
        customsCost,
        otherCost,
        discountAmount,
        status: "PENDING_APPROVAL",
        expectedAt: parsed.data.expectedAt ? new Date(`${parsed.data.expectedAt}T00:00:00.000Z`) : null,
        notes: parsed.data.notes || null,
        items: {
          create: lines.map(({ item, product, supplierUnitCost, originalAmount, landedUnitCost }) => ({
            productId: product.id,
            quantityOrdered: item.quantity,
            unitCost: landedUnitCost,
            supplierUnitCost,
            landedUnitCost,
            originalCurrencyAmount: originalAmount,
            taxRate: product.taxRate,
          })),
        },
      },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "purchase_order.requested", entity: "PurchaseOrder", entityId: created.id, branchId: branch.id },
    });
    return created;
  });
  revalidatePath("/purchasing");
  return { success: `Purchase order ${order.number} submitted for approval.` };
}

export async function reviewPurchaseOrderAction(orderId: string, decision: "approve" | "reject") {
  const user = await requirePermission("approve_purchase_orders");
  if (user.workspaceOnly) return { error: "Purchase order approval is managed from the purchasing workspace, not My Workspace." };
  const parsed = z.object({ orderId: z.uuid(), decision: z.enum(["approve", "reject"]) }).safeParse({ orderId, decision });
  if (!parsed.success) return { error: "Invalid purchase decision." };
  const prisma = getPrisma();
  const order = await prisma.purchaseOrder.findFirst({
    where: {
      id: parsed.data.orderId,
      organizationId: user.organizationId,
      status: "PENDING_APPROVAL",
      ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
    },
    select: {
      id: true,
      branchId: true,
      number: true,
      lensProcurementRequirements: { select: { id: true, opticalOrderId: true, quoteSubmittedById: true } },
      opticalFrameProcurements: { select: { id: true, opticalOrderId: true, createdById: true } },
    },
  });
  if (!order) return { error: "This purchase order is no longer awaiting approval or is outside your branch access." };
  if (parsed.data.decision === "approve" && order.lensProcurementRequirements.some((requirement) => requirement.quoteSubmittedById === user.id)) {
    return { error: "The person who submitted the custom-lens quote cannot approve its purchase order." };
  }
  if (parsed.data.decision === "approve" && order.opticalFrameProcurements.some((request) => request.createdById === user.id)) {
    return { error: "The person who requested the frame procurement cannot approve its purchase order." };
  }
  const status = parsed.data.decision === "approve" ? "APPROVED" : "CANCELLED";
  let changed: boolean;
  try {
    changed = await prisma.$transaction(async (tx) => {
      const result = await tx.purchaseOrder.updateMany({ where: { id: order.id, status: "PENDING_APPROVAL" }, data: { status } });
      if (result.count !== 1) return false;
      if (order.lensProcurementRequirements.length) {
        const requirements = await tx.lensProcurementRequirement.updateMany({
          where: { purchaseOrderId: order.id, status: "APPROVED" },
          data: parsed.data.decision === "approve"
            ? { status: "ORDERED" }
            : { status: "OPEN", purchaseOrderId: null },
        });
        if (requirements.count !== order.lensProcurementRequirements.length) throw new Error("Linked lens requirements changed during purchase-order review.");
      }
      if (order.opticalFrameProcurements.length) {
        const requests = await tx.opticalFrameProcurementRequest.updateMany({
          where: {
            id: { in: order.opticalFrameProcurements.map((request) => request.id) },
            status: "PENDING_APPROVAL",
          },
          data: { status: parsed.data.decision === "approve" ? "ORDERED" : "REJECTED" },
        });
        if (requests.count !== order.opticalFrameProcurements.length) throw new Error("Linked frame procurement requests changed during purchase-order review.");
      }
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: `purchase_order.${parsed.data.decision}d`, entity: "PurchaseOrder", entityId: order.id, branchId: order.branchId },
      });
      for (const opticalOrderId of new Set([
        ...order.lensProcurementRequirements.map(({ opticalOrderId }) => opticalOrderId),
        ...order.opticalFrameProcurements.map(({ opticalOrderId }) => opticalOrderId),
      ])) {
        await recalculateOpticalWorkflowReadiness(tx, opticalOrderId, ["PURCHASE_ORDER:LENS_PROCUREMENT_REQUIREMENTS", "PURCHASE_ORDER:FRAME_PROCUREMENT"]);
      }
      return true;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The purchase order changed concurrently. Refresh and retry." };
    if (error instanceof Error && (error.message.startsWith("Linked lens requirements changed") || error.message.startsWith("Linked frame procurement requests changed"))) return { error: error.message };
    throw error;
  }
  if (!changed) return { error: "The order changed while you were reviewing it. Refresh and retry." };
  revalidatePath("/purchasing");
  return { success: `Purchase order ${order.number} ${parsed.data.decision === "approve" ? "approved" : "rejected"}.` };
}

export async function receivePurchaseOrderAction(input: { orderId: string; items: { itemId: string; quantity: number; rejectedQuantity?: number; damagedQuantity?: number; lotNumber?: string; expiryDate?: string }[] }) {
  const user = await requirePermission("receive_goods");
  const parsed = z.object({
    orderId: z.uuid(),
    items: z.array(z.object({
      itemId: z.uuid(),
      quantity: z.number().int().min(0).max(100000),
      rejectedQuantity: z.number().int().min(0).max(100000).optional(),
      damagedQuantity: z.number().int().min(0).max(100000).optional(),
      lotNumber: z.string().trim().max(80).optional(),
      expiryDate: z.union([z.iso.date(), z.literal("")]).optional(),
    })).min(1).max(100),
  }).superRefine((request, context) => {
    if (new Set(request.items.map((item) => item.itemId)).size !== request.items.length) context.addIssue({ code: "custom", message: "Each purchase order line can only appear once per receipt." });
    for (const [index, item] of request.items.entries()) {
      if (item.expiryDate && !item.lotNumber) context.addIssue({ code: "custom", message: "Enter a lot number when recording an expiry date.", path: ["items", index, "lotNumber"] });
      if (item.expiryDate && item.expiryDate <= new Date().toISOString().slice(0, 10)) context.addIssue({ code: "custom", message: "Received stock must not already be expired.", path: ["items", index, "expiryDate"] });
    }
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Enter valid quantities received." };
  const prisma = getPrisma();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findFirst({
        where: {
          id: parsed.data.orderId,
          organizationId: user.organizationId,
          status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] },
          ...(!user.scopeAllBranches ? { branchId: { in: user.branchIds } } : {}),
        },
        include: {
          items: { include: { product: { select: { sku: true, productType: true } } } },
          lensProcurementRequirements: { select: { id: true } },
          opticalFrameProcurements: { select: { id: true, opticalOrderId: true, productId: true, variantId: true, purchaseOrderItemId: true, quantity: true, status: true } },
        },
      });
      if (!order) throw new Error("Purchase order is not approved or is outside your branch access.");
      const baseCurrency = await tx.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } });
      if (order.lensProcurementRequirements.length) throw new Error("Custom lenses must be received through the specification-verification workflow.");
      if (user.workspaceOnly) {
        const employee = await tx.employee.findFirst({
          where: { userId: user.id, status: "ACTIVE", branchId: order.branchId },
          select: { id: true },
        });
        if (!employee || !order.opticalFrameProcurements.length) throw new Error("Workspace-only accounts can receive only frames linked to an assigned optical order.");
        const assignedFrameStages = await tx.opticalOrderWorkflowStage.findMany({
          where: {
            orderId: { in: order.opticalFrameProcurements.map(({ opticalOrderId }) => opticalOrderId) },
            assignedEmployeeId: employee.id,
            code: "FRAME_REQUEST",
          },
          select: { orderId: true },
        });
        const assignedOrderIds = new Set(assignedFrameStages.map(({ orderId }) => orderId));
        const assignedProcurements = order.opticalFrameProcurements.filter((request) =>
          assignedOrderIds.has(request.opticalOrderId) && request.purchaseOrderItemId && request.status === "ORDERED"
        );
        const allowedItems = new Map(assignedProcurements.map((request) => [request.purchaseOrderItemId!, request]));
        if (!assignedProcurements.length || parsed.data.items.some((item) => !allowedItems.has(item.itemId))) {
          throw new Error("Receive only frame purchase-order lines linked to a frame step assigned to your employee profile.");
        }
        for (const receipt of parsed.data.items) {
          const purchaseOrderItem = order.items.find((item) => item.id === receipt.itemId);
          const procurement = allowedItems.get(receipt.itemId);
          if (!purchaseOrderItem || !procurement ||
            purchaseOrderItem.productId !== procurement.productId || purchaseOrderItem.variantId !== procurement.variantId ||
            purchaseOrderItem.quantityReceived + receipt.quantity > procurement.quantity ||
            purchaseOrderItem.quantityRejected + (receipt.rejectedQuantity ?? 0) > procurement.quantity ||
            purchaseOrderItem.quantityDamaged + (receipt.damagedQuantity ?? 0) > procurement.quantity) {
            throw new Error("Frame receipt quantities cannot exceed the quantity requested for the assigned optical order.");
          }
        }
      }
      const warehouse = await tx.warehouse.findFirst({ where: { branchId: order.branchId, status: "ACTIVE" }, orderBy: { code: "asc" } });
      if (!warehouse) throw new Error("Create an active branch warehouse before receiving purchases.");
      const inputById = new Map(parsed.data.items.map((item) => [item.itemId, item]));
      if (parsed.data.items.some((item) => !order.items.some((orderItem) => orderItem.id === item.itemId))) throw new Error("Receipt contains a line from another purchase order.");
      let allReceived = true;
      let payable = new Prisma.Decimal(0);
      for (const item of order.items) {
        const remaining = item.quantityOrdered - item.quantityReceived - item.quantityRejected - item.quantityDamaged;
        const receipt = inputById.get(item.id);
        const quantity = receipt?.quantity ?? 0;
        const rejectedQuantity = receipt?.rejectedQuantity ?? 0;
        const damagedQuantity = receipt?.damagedQuantity ?? 0;
        if (item.product.productType === "CONTACT_LENSES" && quantity > 0 && (!receipt?.lotNumber || !receipt.expiryDate)) {
          throw new Error(`Contact lens receipt for ${item.product.sku} requires a lot number and expiry date.`);
        }
        if (quantity + rejectedQuantity + damagedQuantity > remaining) throw new Error(`Received, rejected and damaged quantities for ${item.product.sku} exceed the outstanding quantity ${remaining}.`);
        if (quantity + rejectedQuantity + damagedQuantity < remaining) allReceived = false;
        if (quantity === 0 && rejectedQuantity === 0 && damagedQuantity === 0) continue;

        let balance = await tx.inventoryBalance.findFirst({
          where: { branchId: order.branchId, productId: item.productId, warehouseId: warehouse.id, variantId: item.variantId },
          select: { id: true, onHand: true, version: true, currentCost: true, totalValue: true },
        });
        if (!balance) {
          balance = await tx.inventoryBalance.create({
            data: { branchId: order.branchId, productId: item.productId, variantId: item.variantId, warehouseId: warehouse.id },
            select: { id: true, onHand: true, version: true, currentCost: true, totalValue: true },
          });
        }
        const existingValue = balance.onHand > 0 && balance.currentCost.greaterThan(0)
          ? balance.currentCost.mul(balance.onHand)
          : balance.totalValue;
        const receiptValue = item.unitCost.mul(quantity);
        const newQuantity = balance.onHand + quantity;
        const newAverage = newQuantity > 0
          ? existingValue.plus(receiptValue).div(newQuantity).toDecimalPlaces(2)
          : new Prisma.Decimal(0);
        const changed = await tx.inventoryBalance.updateMany({
          where: { id: balance.id, version: balance.version },
          data: {
            onHand: { increment: quantity },
            currentCost: newAverage,
            totalValue: existingValue.plus(receiptValue).toDecimalPlaces(2),
            version: { increment: 1 },
          },
        });
        if (changed.count !== 1) throw new Error(`Inventory changed while receiving ${item.product.sku}.`);
        const lotNumber = receipt?.lotNumber?.trim();
        const expiryDate = receipt?.expiryDate ? new Date(`${receipt.expiryDate}T00:00:00.000Z`) : null;
        const batch = lotNumber ? await tx.inventoryBatch.create({
          data: {
            organizationId: user.organizationId,
            branchId: order.branchId,
            warehouseId: warehouse.id,
            inventoryBalanceId: balance.id,
            productId: item.productId,
            variantId: item.variantId,
            lotNumber,
            expiryDate,
            quantityReceived: quantity,
            quantityRemaining: quantity,
            unitCost: item.unitCost,
          },
          select: { id: true },
        }) : null;
        await tx.inventoryMovement.create({
          data: { balanceId: balance.id, batchId: batch?.id, quantity, previous: balance.onHand, next: balance.onHand + quantity, type: "PURCHASE_RECEIPT", reference: order.number, reason: lotNumber ? `Purchase receipt · lot ${lotNumber}` : "Purchase order receipt", actorId: user.id, unitCost: item.unitCost, totalCost: item.unitCost.mul(quantity) },
        });
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: {
            quantityReceived: { increment: quantity },
            quantityRejected: { increment: rejectedQuantity },
            quantityDamaged: { increment: damagedQuantity },
          },
        });
        const linkedFrameProcurement = order.opticalFrameProcurements.find((request) => request.purchaseOrderItemId === item.id && request.status === "ORDERED");
        if (linkedFrameProcurement && quantity > 0) {
          const receivedAfter = item.quantityReceived + quantity;
          const supplierUnitCost = item.supplierUnitCost.greaterThan(0) ? item.supplierUnitCost : item.unitCost.div(order.exchangeRate);
          const originalAmount = supplierUnitCost.mul(quantity).toDecimalPlaces(2);
          const baseAmount = item.unitCost.mul(quantity).toDecimalPlaces(2);
          await tx.opticalOrderCostRecord.create({ data: {
            organizationId: user.organizationId, branchId: order.branchId, orderId: linkedFrameProcurement.opticalOrderId,
            supplierId: order.supplierId, createdById: user.id, category: "FRAME", direction: "COST",
            sourceType: "PURCHASE_RECEIPT", sourceId: `${item.id}:${receivedAfter}`, originalAmount,
            currencyCode: order.currencyCode, exchangeRate: order.exchangeRate, baseAmount,
            baseCurrencyCode: baseCurrency.baseCurrencyCode, occurredAt: new Date(),
            description: `Received ${quantity} frame(s) against ${order.number}; cumulative quantity ${receivedAfter}.`,
            metadata: { purchaseOrderId: order.id, purchaseOrderItemId: item.id, procurementId: linkedFrameProcurement.id, receivedQuantity: quantity },
          } });
        }
        for (const procurement of order.opticalFrameProcurements.filter((request) =>
          request.purchaseOrderItemId === item.id && request.status === "ORDERED"
        )) {
          const receivedAfter = item.quantityReceived + quantity;
          const rejectedAfter = item.quantityRejected + rejectedQuantity;
          const damagedAfter = item.quantityDamaged + damagedQuantity;
          const fullyAccounted = receivedAfter + rejectedAfter + damagedAfter >= procurement.quantity;
          const nextFrameStatus = receivedAfter >= procurement.quantity
            ? "RECEIVED"
            : fullyAccounted
              ? "REJECTED"
              : "ORDERED";
          if (nextFrameStatus !== "ORDERED") {
            const updatedFrame = await tx.opticalFrameProcurementRequest.updateMany({
              where: { id: procurement.id, status: "ORDERED" },
              data: {
                status: nextFrameStatus,
                ...(nextFrameStatus === "RECEIVED" ? { receivedAt: new Date() } : {}),
              },
            });
            if (updatedFrame.count !== 1) throw new Error("Frame procurement changed during receipt. Refresh and retry.");
            await tx.auditLog.create({
              data: {
                organizationId: user.organizationId,
                actorId: user.id,
                action: `optical_frame_procurement.${nextFrameStatus.toLowerCase()}`,
                entity: "OpticalFrameProcurementRequest",
                entityId: procurement.id,
                branchId: order.branchId,
                metadata: { purchaseOrderId: order.id, purchaseOrderItemId: item.id, received: receivedAfter, rejected: rejectedAfter, damaged: damagedAfter },
              },
            });
          }
        }
        const lineNet = item.unitCost.mul(quantity);
        payable = payable.plus(lineNet).plus(lineNet.mul(item.taxRate).div(100).toDecimalPlaces(2));
      }
      const status = allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED";
      await tx.purchaseOrder.update({ where: { id: order.id }, data: { status } });
      if (payable.greaterThan(0)) {
        await tx.supplier.update({ where: { id: order.supplierId }, data: { balance: { increment: payable } } });
        await tx.supplierLedgerEntry.create({
          data: {
            organizationId: user.organizationId,
            supplierId: order.supplierId,
            branchId: order.branchId,
            purchaseOrderId: order.id,
            type: "PURCHASE_RECEIPT",
            reference: order.number,
            description: `Received goods against ${order.number}`,
            amount: payable.toDecimalPlaces(2),
          },
        });
      }
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "purchase_order.received", entity: "PurchaseOrder", entityId: order.id, branchId: order.branchId, metadata: { payable: payable.toFixed(2), status } },
      });
      for (const opticalOrderId of new Set(order.opticalFrameProcurements.map(({ opticalOrderId }) => opticalOrderId))) {
        await recalculateOpticalWorkflowReadiness(tx, opticalOrderId, ["PURCHASE_ORDER:FRAME_PROCUREMENT", "INVENTORY:FRAME_RESERVATION"]);
      }
      return { number: order.number, status };
    }, { isolationLevel: "Serializable" });
    revalidatePath("/purchasing");
    revalidatePath("/inventory");
    revalidatePath("/orders");
    revalidatePath("/suppliers");
    revalidatePath("/dashboard");
    return { success: `${result.number} received. Status: ${result.status.toLowerCase().replaceAll("_", " ")}.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Inventory changed concurrently. Refresh and retry the receipt." };
    if (error instanceof Error && (
      error.message.startsWith("Purchase order is not") ||
      error.message.startsWith("Create an active branch") ||
      error.message.startsWith("Custom lenses must be received") ||
      error.message.startsWith("Workspace-only accounts can receive") ||
      error.message.startsWith("Receive only frame purchase-order lines") ||
      error.message.startsWith("Frame receipt quantities") ||
      error.message.startsWith("Frame procurement changed") ||
      error.message.startsWith("Contact lens receipt") ||
      error.message.startsWith("Received quantity") ||
      error.message.startsWith("Receipt contains") ||
      error.message.startsWith("Inventory changed")
    )) return { error: error.message };
    throw error;
  }
}

const checkoutSchema = z.object({
  branchId: z.uuid(),
  customerId: z.union([z.uuid(), z.literal("")]),
  couponCode: z.string().trim().max(30).optional().default("").transform((value) => value.toUpperCase()),
  items: z.array(z.object({ productId: z.uuid(), variantId: z.uuid().optional(), quantity: z.number().int().min(1).max(1000) })).max(100).default([]),
  customItems: z.array(z.object({
    description: z.string().trim().min(2).max(150),
    productType: z.enum(["OPTICAL_FRAME", "SUNGLASSES", "OPTICAL_ACCESSORY"]),
    quantity: z.number().int().min(1).max(1000),
    unitPrice: z.string().max(12).regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/)
      .transform((value) => new Prisma.Decimal(value))
      .refine((value) => value.greaterThan(0) && value.lessThanOrEqualTo(999999999)),
  })).max(30).default([]),
  paymentMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
  paymentAmount: z.string().max(12).regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/).transform((value) => new Prisma.Decimal(value)).refine((value) => value.greaterThanOrEqualTo(0) && value.lessThanOrEqualTo(999999999)),
  bankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
  dueAt: z.union([z.iso.date(), z.literal("")]).optional(),
  splitPayments: z.array(z.object({
    method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"]),
    amount: z.string().max(12).regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/).transform((value) => new Prisma.Decimal(value)).refine((value) => value.greaterThanOrEqualTo(0) && value.lessThanOrEqualTo(999999999)),
    bankAccountId: z.union([z.uuid(), z.literal("")]).optional(),
  })).max(4).optional(),
  idempotencyKey: z.uuid(),
}).superRefine((data, context) => {
  if (!data.items.length && !data.customItems.length) {
    context.addIssue({ code: "custom", message: "Add at least one product before completing the sale." });
  }
  const itemKeys = data.items.map((item) => `${item.productId}:${item.variantId ?? "base"}`);
  if (new Set(itemKeys).size !== itemKeys.length) {
    context.addIssue({ code: "custom", message: "Remove duplicate product or variant lines before checkout." });
  }
});

export async function checkoutSaleAction(input: {
  branchId: string;
  customerId: string;
  couponCode?: string;
  items: { productId: string; variantId?: string; quantity: number }[];
  customItems?: { description: string; productType: "OPTICAL_FRAME" | "SUNGLASSES" | "OPTICAL_ACCESSORY"; quantity: number; unitPrice: string }[];
  paymentMethod: string;
  paymentAmount: string;
  bankAccountId?: string;
  dueAt?: string;
  splitPayments?: { method: string; amount: string; bankAccountId?: string }[];
  idempotencyKey: string;
}) {
  const user = await requirePermission("create_sales");
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the checkout details." };
  const prisma = getPrisma();
  const existing = await prisma.sale.findUnique({ where: { idempotencyKey: parsed.data.idempotencyKey } });
  if (existing) {
    if (existing.organizationId !== user.organizationId) return { error: "This checkout key is not available." };
    return { success: `Sale ${existing.number} was already processed.`, saleId: existing.id, saleNumber: existing.number, total: existing.total.toString() };
  }

  const paymentEntries = parsed.data.splitPayments?.length
    ? parsed.data.splitPayments.map((payment) => ({ method: payment.method, amount: payment.amount.toDecimalPlaces(2), bankAccountId: payment.bankAccountId || "" }))
    : [{ method: parsed.data.paymentMethod, amount: parsed.data.paymentAmount.toDecimalPlaces(2), bankAccountId: parsed.data.bankAccountId || "" }];
  const paymentAmount = paymentEntries.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0)).toDecimalPlaces(2);
  let number = `SALE-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
  let total = new Prisma.Decimal(0);
  let saleId = "";

  try {
    await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.findUnique({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } });
      if (!organization) throw new Error("Organization not found for this sale.");
      const branch = await tx.branch.findFirst({
        where: {
          id: parsed.data.branchId,
          organizationId: user.organizationId,
          ...(user.scopeAllBranches ? {} : { userAccess: { some: { userId: user.id } } }),
        },
        select: { id: true, status: true, onboardingStatus: true, operationalConfig: { select: { paymentMethods: true, invoicePrefix: true } } },
      });
      if (!branch) throw new Error("You do not have permission to sell from this branch.");
      if (!isBranchOperational(branch.status, branch.onboardingStatus)) {
        throw new Error("Branch onboarding is not approved for POS sales.");
      }
      const configuredMethods = branch.operationalConfig?.paymentMethods;
      if (Array.isArray(configuredMethods)) {
        const allowedMethods = new Set(configuredMethods.filter((method): method is string => typeof method === "string"));
        if (paymentEntries.some((payment) => !allowedMethods.has(payment.method))) throw new Error("A selected payment method is not enabled at this branch.");
      }
      for (const payment of paymentEntries) {
        if (payment.method === "CASH" && payment.bankAccountId) throw new Error("Choose a bank account only for bank and digital payments.");
        if (payment.method !== "CASH" && payment.bankAccountId) {
          const bank = await tx.bankAccount.findFirst({
            where: {
              id: payment.bankAccountId,
              organizationId: user.organizationId,
              isActive: true,
              currencyCode: organization.baseCurrencyCode,
              OR: [{ branchId: null }, { branchId: branch.id }],
            },
            select: { id: true },
          });
          if (!bank) throw new Error("Select an active bank account for this branch and sale currency.");
        }
      }
      number = `${branch.operationalConfig?.invoicePrefix || "SALE"}-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;

      if (parsed.data.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: parsed.data.customerId, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { OR: [
            { registeredBranchId: { in: user.branchIds } },
            { sales: { some: { branchId: { in: user.branchIds } } } },
            { opticalOrders: { some: { branchId: { in: user.branchIds } } } },
          ] } : {}) },
          select: { id: true },
        });
        if (!customer) throw new Error("The selected customer does not belong to this organization.");
      }

      const products = await tx.product.findMany({
        where: { id: { in: parsed.data.items.map((item) => item.productId) }, organizationId: user.organizationId, status: "ACTIVE" },
        select: { id: true, sku: true, name: true, retailPrice: true, purchaseCost: true, taxRate: true, productType: true, inventoryTracked: true, variants: { where: { status: "ACTIVE" }, select: { id: true, sku: true, retailPrice: true, purchaseCost: true } } },
      });
      if (products.length !== parsed.data.items.length) throw new Error("One or more selected products are unavailable.");
      if (products.some((product) => product.productType === "COMPLETE_PRESCRIPTION_GLASSES")) {
        throw new Error("Complete prescription glasses must be sold through a customer optical order.");
      }
      if (products.some((product) => !product.inventoryTracked && product.productType !== "OPTICAL_SERVICE")) {
        throw new Error("Made-to-order products must be sold through a customer optical order.");
      }
      for (const customItem of parsed.data.customItems) {
        const existingCatalogProduct = await tx.product.findFirst({
          where: {
            organizationId: user.organizationId,
            status: "ACTIVE",
            productType: customItem.productType,
            name: { equals: customItem.description, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (existingCatalogProduct) {
          throw new Error("This product is already registered. Select it from the catalog so inventory is checked and deducted.");
        }
      }

      const productById = new Map(products.map((product) => [product.id, product]));
      const variantById = new Map(products.flatMap((product) => product.variants.map((variant) => [variant.id, { ...variant, productId: product.id }] as const)));
      const catalogLineItems = parsed.data.items.map((item) => {
        const product = productById.get(item.productId);
        if (!product) throw new Error("One or more selected products are unavailable.");
        const variant = item.variantId ? variantById.get(item.variantId) : undefined;
        if (item.variantId && (!variant || variant.productId !== product.id)) throw new Error("One or more selected variants are unavailable.");
        const unitPrice = variant?.retailPrice ?? product.retailPrice;
        return { kind: "CATALOG" as const, item, product, variant, quantity: item.quantity, unitPrice, taxRate: product.taxRate };
      });
      const customLineItems = parsed.data.customItems.map((item) => ({
        kind: "UNREGISTERED" as const,
        customItem: item,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: new Prisma.Decimal(20),
      }));
      const grossLineItems = [...catalogLineItems, ...customLineItems];
      const grossSubtotal = grossLineItems.reduce((sum, line) => sum.plus(line.unitPrice.mul(line.quantity)), new Prisma.Decimal(0));
      let appliedCoupon: { id: string; discountAmount: Prisma.Decimal; usageLimit: number | null } | null = null;
      if (parsed.data.couponCode) {
        const now = new Date();
        const coupon = await tx.marketingCoupon.findFirst({
          where: {
            organizationId: user.organizationId, code: parsed.data.couponCode, status: "ACTIVE",
            startsAt: { lte: now }, endsAt: { gte: now },
          },
        });
        if (!coupon) throw new Error("Coupon is invalid, expired or inactive.");
        if (coupon.usageLimit !== null && coupon.redeemedCount >= coupon.usageLimit) throw new Error("Coupon redemption limit has been reached.");
        if (coupon.campaignId) {
          const campaign = await tx.marketingCampaign.findFirst({
            where: { id: coupon.campaignId, organizationId: user.organizationId, status: "ACTIVE", startsAt: { lte: now }, endsAt: { gte: now } },
            select: { id: true },
          });
          if (!campaign) throw new Error("The coupon campaign is not active.");
        }
        const discountAmount = coupon.discountType === "PERCENT"
          ? grossSubtotal.mul(coupon.discountValue).div(100).toDecimalPlaces(2)
          : Prisma.Decimal.min(grossSubtotal, coupon.discountValue);
        appliedCoupon = { id: coupon.id, discountAmount, usageLimit: coupon.usageLimit };
      }
      const subtotal = grossSubtotal.minus(appliedCoupon?.discountAmount ?? new Prisma.Decimal(0)).toDecimalPlaces(2);
      let remainingDiscount = appliedCoupon?.discountAmount ?? new Prisma.Decimal(0);
      const lineItems = grossLineItems.map((line, index) => {
        const grossLineAmount = line.unitPrice.mul(line.quantity);
        const discountAmount = index === grossLineItems.length - 1
          ? remainingDiscount
          : grossSubtotal.isZero()
            ? new Prisma.Decimal(0)
            : (appliedCoupon?.discountAmount ?? new Prisma.Decimal(0)).mul(grossLineAmount).div(grossSubtotal).toDecimalPlaces(2);
        remainingDiscount = remainingDiscount.minus(discountAmount);
        const taxAmount = grossLineAmount.minus(discountAmount).mul(line.taxRate).div(100).toDecimalPlaces(2);
        return { ...line, discountAmount, taxAmount };
      });
      const tax = lineItems.reduce((sum, line) => sum.plus(line.taxAmount), new Prisma.Decimal(0));
      total = subtotal.plus(tax).toDecimalPlaces(2);
      if (paymentAmount.greaterThan(total)) throw new Error("Payment cannot exceed the sale total.");
      const status = paymentAmount.equals(total) ? "COMPLETED" : paymentAmount.isZero() ? "UNPAID" : "PARTIALLY_PAID";
      const balanceAmount = total.minus(paymentAmount).toDecimalPlaces(2);
      const dueAt = balanceAmount.greaterThan(0) && parsed.data.dueAt
        ? new Date(`${parsed.data.dueAt}T00:00:00.000Z`)
        : null;
      const salesEmployee = await tx.employee.findFirst({
        where: { userId: user.id, branchId: branch.id, status: "ACTIVE" },
        select: { id: true },
      });

      const sale = await tx.sale.create({
        data: {
          organizationId: user.organizationId,
          branchId: branch.id,
          salesEmployeeId: salesEmployee?.id ?? null,
          customerId: parsed.data.customerId || null,
          discountAmount: appliedCoupon?.discountAmount ?? new Prisma.Decimal(0),
          number,
          idempotencyKey: parsed.data.idempotencyKey,
          subtotal,
          tax,
          total,
          paidAmount: paymentAmount,
          balanceAmount,
          costAmount: new Prisma.Decimal(0),
          currencyCode: organization.baseCurrencyCode,
          exchangeRate: new Prisma.Decimal(1),
          status,
          dueAt,
          items: {
            create: lineItems.map((line) => line.kind === "UNREGISTERED" ? ({
              productId: null,
              variantId: null,
              descriptionSnapshot: line.customItem.description,
              skuSnapshot: null,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              taxAmount: line.taxAmount,
              originalUnitPrice: line.unitPrice,
              discountAmount: line.discountAmount,
              unitCostSnapshot: new Prisma.Decimal(0),
              costSnapshot: new Prisma.Decimal(0),
              isCustomPending: true,
              pendingCategory: "UNREGISTERED_PRODUCT",
              pricingSnapshot: {
                source: "POS_UNREGISTERED_PRODUCT",
                productType: line.customItem.productType,
                taxRate: line.taxRate.toString(),
                unitSellingPriceBeforeTax: line.unitPrice.toFixed(2),
              },
            }) : ({
              productId: line.product.id,
              variantId: line.variant?.id ?? null,
              descriptionSnapshot: line.product.name,
              skuSnapshot: line.variant?.sku ?? line.product.sku,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              taxAmount: line.taxAmount,
              originalUnitPrice: line.unitPrice,
              discountAmount: line.discountAmount,
              unitCostSnapshot: line.product.inventoryTracked ? line.variant?.purchaseCost ?? line.product.purchaseCost : new Prisma.Decimal(0),
              costSnapshot: line.product.inventoryTracked ? (line.variant?.purchaseCost ?? line.product.purchaseCost).mul(line.quantity) : new Prisma.Decimal(0),
            })),
          },
        },
      });
      saleId = sale.id;
      if (appliedCoupon) {
        const couponUpdate = await tx.marketingCoupon.updateMany({
          where: {
            id: appliedCoupon.id, organizationId: user.organizationId, status: "ACTIVE",
            startsAt: { lte: new Date() }, endsAt: { gte: new Date() },
            ...(appliedCoupon.usageLimit !== null ? { redeemedCount: { lt: appliedCoupon.usageLimit } } : {}),
          },
          data: { redeemedCount: { increment: 1 } },
        });
        if (couponUpdate.count !== 1) throw new Error("Coupon was redeemed by another sale. Refresh and retry.");
        await tx.marketingCouponRedemption.create({
          data: {
            organizationId: user.organizationId, couponId: appliedCoupon.id, saleId: sale.id,
            customerId: sale.customerId, branchId: branch.id, discountAmount: appliedCoupon.discountAmount,
            redeemedById: user.id,
          },
        });
      }

      let saleCost = new Prisma.Decimal(0);
      for (const line of lineItems) {
        if (line.kind === "UNREGISTERED") continue;
        const { item, product, variant } = line;
        if (!product.inventoryTracked) {
          await tx.saleItem.updateMany({
            where: { saleId: sale.id, productId: product.id, variantId: variant?.id ?? null },
            data: { unitCostSnapshot: new Prisma.Decimal(0), costSnapshot: new Prisma.Decimal(0) },
          });
          continue;
        }
        let lineCost = new Prisma.Decimal(0);
        const balances = await tx.inventoryBalance.findMany({
          where: { branchId: branch.id, productId: product.id, variantId: variant?.id ?? null },
          select: { id: true, onHand: true, reserved: true, version: true, currentCost: true },
        });
        const batchStocks = await Promise.all(balances.map((balance) => loadSaleableBatchStock(tx, balance)));
        const availableTotal = batchStocks.reduce((sum, stock) => sum + stock.availableQuantity, 0);
        if (availableTotal < item.quantity) {
          throw new Error(`Not enough unreserved, unexpired stock for ${variant?.sku ?? product.sku}.`);
        }
        let remaining = item.quantity;
        for (const [index, balance] of balances.entries()) {
          if (remaining === 0) break;
          const batchStock = batchStocks[index];
          const deduction = Math.min(batchStock.availableQuantity, remaining);
          if (deduction === 0) continue;
          const allocations = await decrementInventoryWithBatches(tx, {
            balance,
            quantity: deduction,
            type: "SALE",
            reason: "Point of sale checkout",
            reference: sale.number,
            actorId: user.id,
            batches: batchStock.batches,
            untrackedQuantity: batchStock.untrackedQuantity,
          });
          lineCost = lineCost.plus(allocations.reduce((sum, allocation) => sum.plus(allocation.unitCost.mul(allocation.quantity)), new Prisma.Decimal(0)));
          if (batchStock.untrackedQuantity > 0) {
            const untrackedCost = balance.currentCost.greaterThan(0)
              ? balance.currentCost
              : (variant?.purchaseCost ?? product.purchaseCost);
            lineCost = lineCost.plus(untrackedCost.mul(Math.min(batchStock.untrackedQuantity, deduction)));
          }
          remaining -= deduction;
        }
        if (remaining !== 0) throw new Error(`Not enough unreserved, unexpired stock for ${variant?.sku ?? product.sku}.`);
        const unitCost = lineCost.div(item.quantity).toDecimalPlaces(2);
        await tx.saleItem.updateMany({
          where: { saleId: sale.id, productId: product.id, variantId: variant?.id ?? null },
          data: { unitCostSnapshot: unitCost, costSnapshot: lineCost.toDecimalPlaces(2) },
        });
        saleCost = saleCost.plus(lineCost);
      }
      await tx.sale.update({ where: { id: sale.id }, data: { costAmount: saleCost.toDecimalPlaces(2) } });
      if (parsed.data.customItems.length) {
        const pendingItems = await tx.saleItem.findMany({
          where: { saleId: sale.id, pendingCategory: "UNREGISTERED_PRODUCT" },
          select: { id: true, descriptionSnapshot: true },
          orderBy: { id: "asc" },
        });
        const task = await tx.opticalTask.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            creatorId: user.id,
            title: "Link unregistered POS products to catalog",
            description: "Link each listed invoice item to its matching catalog product. Actual supplier costs remain pending until entered.",
            type: "POS_PRODUCT_CATALOG_LINK",
            priority: "HIGH",
            dueAt: new Date(Date.now() + 2 * 86400000),
            triggerReason: "Invoice contains unregistered catalog items.",
            triggerRecordId: sale.id,
            context: {
              saleId: sale.id,
              saleNumber: sale.number,
              saleItemIds: pendingItems.map((item) => item.id),
              descriptions: pendingItems.map((item) => item.descriptionSnapshot ?? ""),
            } as Prisma.InputJsonValue,
          },
          select: { id: true, status: true },
        });
        await tx.opticalTaskEvent.create({
          data: {
            organizationId: user.organizationId,
            branchId: branch.id,
            taskId: task.id,
            actorId: user.id,
            action: "POS_UNREGISTERED_PRODUCT_FOLLOW_UP_CREATED",
            toStatus: task.status,
            note: `Linked to invoice ${sale.number}; ${pendingItems.length} product item(s) need catalog linking.`,
            metadata: { saleId: sale.id, saleNumber: sale.number, saleItemIds: pendingItems.map((item) => item.id) },
          },
        });
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: "sale.unregistered_product_follow_up_created",
            entity: "OpticalTask",
            entityId: task.id,
            branchId: branch.id,
            metadata: { saleId: sale.id, saleNumber: sale.number, saleItemIds: pendingItems.map((item) => item.id) },
          },
        });
      }
      if (sale.customerId && balanceAmount.greaterThan(0)) {
        await tx.customer.updateMany({
          where: { id: sale.customerId, organizationId: user.organizationId },
          data: { balance: { increment: balanceAmount } },
        });
      }

      const payments = paymentEntries.filter((payment) => payment.amount.greaterThan(0));
      for (const [index, payment] of payments.entries()) {
        const reference = `PAY-${sale.number}-${index + 1}`;
        const record = await tx.salePayment.create({
          data: { saleId: sale.id, method: payment.method, amount: payment.amount, reference, recordedById: user.id, bankAccountId: payment.bankAccountId || null },
        });
        if (payment.bankAccountId) {
          await tx.bankTransaction.create({
            data: {
              organizationId: user.organizationId,
              branchId: branch.id,
              bankAccountId: payment.bankAccountId,
              actorId: user.id,
              salePaymentId: record.id,
              type: "POS_SALE_PAYMENT",
              amount: payment.amount,
              reference,
              description: `POS sale ${sale.number}`,
            },
          });
        }
      }
      const cashPayments = payments.filter((payment) => payment.method === "CASH");
      if (cashPayments.length) {
        const cashSession = await tx.cashSession.findFirst({
          where: { organizationId: user.organizationId, branchId: branch.id, status: "OPEN" },
          orderBy: { openedAt: "desc" },
          select: { id: true },
        });
        if (cashSession) await tx.cashMovement.createMany({
          data: cashPayments.map((payment, index) => ({
            sessionId: cashSession.id,
            actorId: user.id,
            type: "INCOME",
            amount: payment.amount,
            reference: `PAY-${sale.number}-${index + 1}`,
            description: `POS sale ${sale.number}`,
          })),
        });
      }

      const period = await tx.fiscalPeriod.findFirst({
        where: { organizationId: user.organizationId, status: "OPEN", startsAt: { lte: new Date() }, endsAt: { gte: new Date() } },
        select: { id: true },
      });
      if (period) {
        const accounts = await tx.account.findMany({
          where: { organizationId: user.organizationId, code: { in: ["1000", "1010", "1100", "1200", "2100", "4000", "5000"] }, isActive: true },
          select: { id: true, code: true },
        });
        const accountByCode = new Map(accounts.map((account) => [account.code, account.id]));
        const required = ["1000", "1010", "1100", "1200", "2100", "4000", "5000"];
        if (required.every((code) => accountByCode.has(code))) {
          const journalLines: { accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[] = [];
          const cashAmount = payments.filter((payment) => payment.method === "CASH").reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
          const bankAmount = payments.filter((payment) => payment.method !== "CASH").reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
          if (cashAmount.greaterThan(0)) journalLines.push({ accountId: accountByCode.get("1000")!, debit: cashAmount, credit: new Prisma.Decimal(0) });
          if (bankAmount.greaterThan(0)) journalLines.push({ accountId: accountByCode.get("1010")!, debit: bankAmount, credit: new Prisma.Decimal(0) });
          if (balanceAmount.greaterThan(0)) journalLines.push({ accountId: accountByCode.get("1100")!, debit: balanceAmount, credit: new Prisma.Decimal(0) });
          if (subtotal.greaterThan(0)) journalLines.push({ accountId: accountByCode.get("4000")!, debit: new Prisma.Decimal(0), credit: subtotal });
          if (tax.greaterThan(0)) journalLines.push({ accountId: accountByCode.get("2100")!, debit: new Prisma.Decimal(0), credit: tax });
          if (saleCost.greaterThan(0)) {
            journalLines.push({ accountId: accountByCode.get("5000")!, debit: saleCost, credit: new Prisma.Decimal(0) });
            journalLines.push({ accountId: accountByCode.get("1200")!, debit: new Prisma.Decimal(0), credit: saleCost });
          }
          await tx.journalEntry.create({
            data: {
              organizationId: user.organizationId,
              branchId: branch.id,
              periodId: period.id,
              createdById: user.id,
              number: `JE-${sale.number}`,
              entryDate: new Date(),
              description: `Automated POS sale ${sale.number}`,
              status: JournalEntryStatus.POSTED,
              postedById: user.id,
              postedAt: new Date(),
              sourceType: "SALE",
              sourceId: sale.id,
              lines: { create: journalLines.map((line) => ({ accountId: line.accountId, debit: line.debit, credit: line.credit })) },
            },
          });
        }
      }
      if (sale.customerId) {
        await tx.customerTimelineEvent.create({
          data: {
            organizationId: user.organizationId,
            customerId: sale.customerId,
            branchId: branch.id,
            actorId: user.id,
            type: "SALE",
            title: `Purchase ${sale.number}`,
            description: `${lineItems.length} line item${lineItems.length === 1 ? "" : "s"} · ${total.toFixed(2)} MAD.`,
          },
        });
      }
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "sale.created", entity: "Sale", entityId: sale.id, branchId: branch.id },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await prisma.sale.findUnique({ where: { idempotencyKey: parsed.data.idempotencyKey } });
      if (duplicate?.organizationId === user.organizationId) return { success: `Sale ${duplicate.number} was already processed.` };
      return { error: "This sale request was already processed." };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { error: "Inventory changed while saving. Please retry the checkout." };
    }
    if (error instanceof Error && (
      error.message.startsWith("Not enough stock") ||
      error.message.startsWith("Not enough unreserved") ||
      error.message.startsWith("Tracked lot quantities") ||
      error.message.startsWith("Not enough unexpired") ||
      error.message.startsWith("Batch stock changed") ||
      error.message.startsWith("Stock changed") ||
      error.message.startsWith("You do not have permission") ||
      error.message.startsWith("Branch onboarding") ||
      error.message.startsWith("A selected payment method") ||
      error.message.startsWith("Choose a bank account") ||
      error.message.startsWith("Select an active bank account") ||
      error.message.startsWith("The selected customer") ||
      error.message.startsWith("One or more selected products") ||
      error.message.startsWith("This product is already registered") ||
      error.message.startsWith("Payment cannot exceed") ||
      error.message.startsWith("Coupon") ||
      error.message.startsWith("The coupon")
    )) {
      return { error: error.message };
    }
    throw error;
  }

  revalidatePath("/pos");
  revalidatePath("/dashboard");
  revalidatePath("/inventory");
  revalidatePath("/customers");
  revalidatePath("/returns");
  return { success: `Sale ${number} completed. Total ${total.toFixed(2)} MAD.`, saleId, saleNumber: number, total: total.toFixed(2), discount: (parsed.data.couponCode ? await prisma.sale.findUnique({ where: { id: saleId }, select: { discountAmount: true } }) : null)?.discountAmount.toFixed(2) ?? "0.00" };
}

export async function reviewAccountRequestAction(input: {
  requestId: string;
  action: "start_review" | "request_information" | "approve" | "reject" | "expire" | "resend_activation" | "resend_password_setup";
  roleId?: string;
  branchId?: string;
  note?: string;
  activationMode?: "invite" | "activate_directly";
}) {
  const user = await requirePermission("approve_account_requests");
  const parsed = z.object({
    requestId: z.uuid(),
    action: z.enum(["start_review", "request_information", "approve", "reject", "expire", "resend_activation", "resend_password_setup"]),
    roleId: z.uuid().optional(),
    branchId: z.uuid().optional(),
    note: z.string().trim().max(2000).optional().default(""),
    activationMode: z.enum(["invite", "activate_directly"]).optional().default("invite"),
  }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid account request action." };
  if (["approve", "resend_activation", "resend_password_setup"].includes(parsed.data.action)) await requirePermission("invite_users");
  const prisma = getPrisma();
  const isResend = ["resend_activation", "resend_password_setup"].includes(parsed.data.action);
  const request = await prisma.accountRequest.findFirst({
    where: {
      id: parsed.data.requestId,
      organizationId: user.organizationId,
      ...(isResend
        ? { status: AccountRequestStatus.APPROVED }
        : { status: { in: [AccountRequestStatus.PENDING, AccountRequestStatus.UNDER_REVIEW, AccountRequestStatus.NEEDS_INFORMATION] } }),
      ...(!user.scopeAllBranches
        ? isResend
          ? { assignedBranchId: { in: user.branchIds } }
          : { OR: [{ requestedBranchId: { in: user.branchIds } }, { requestedBranchId: null }] }
        : {}),
    },
  });
  if (!request) return { error: "This request is already closed, outside your branch scope, or does not exist." };
  if (request.email === user.email) return { error: "You cannot review your own account request." };

  if (parsed.data.action === "resend_activation" || parsed.data.action === "resend_password_setup") {
    const account = await prisma.user.findFirst({
      where: { organizationId: user.organizationId, email: request.email },
      select: { id: true, status: true, onboardingStatus: true, emailVerifiedAt: true, passwordResetTokenHash: true },
    });
    if (!account) return { error: "The approved request has no linked user account." };
    const isActivation = parsed.data.action === "resend_activation";
    if (isActivation && (account.status !== "INACTIVE" || account.onboardingStatus !== UserOnboardingStatus.PENDING_ACCEPTANCE)) {
      return { error: "This account is no longer waiting for activation." };
    }
    if (!isActivation && (account.status !== "ACTIVE" || account.emailVerifiedAt || !account.passwordResetTokenHash)) {
      return { error: "This account is no longer waiting for initial password setup." };
    }

    const rawToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + (isActivation ? 48 : 1) * 60 * 60 * 1000);
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: isActivation
          ? { id: account.id, status: "INACTIVE", onboardingStatus: UserOnboardingStatus.PENDING_ACCEPTANCE }
          : { id: account.id, status: "ACTIVE", emailVerifiedAt: null, passwordResetTokenHash: { not: null } },
        data: isActivation
          ? { activationTokenHash: hashToken(rawToken), activationExpiresAt: expiresAt }
          : { passwordResetTokenHash: hashToken(rawToken), passwordResetExpiresAt: expiresAt },
      });
      if (!changed.count) return false;
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: isActivation ? "account.activation_link_reissued" : "account.password_setup_link_reissued",
          entity: "User",
          entityId: account.id,
          branchId: request.assignedBranchId,
        },
      });
      return true;
    });
    if (!updated) return { error: "The account status changed while the link was being issued. Refresh and try again." };
    revalidatePath("/account-requests");
    revalidatePath("/users");
    const path = isActivation ? "/activate" : "/reset-password";
    const link = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}${path}?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(request.email)}`;
    return isActivation
      ? { success: "Activation link reissued. It expires in 48 hours.", activationUrl: link }
      : { success: "Password setup link reissued. It expires in one hour.", passwordSetupUrl: link };
  }

  if (
    parsed.data.action === "start_review" ||
    parsed.data.action === "request_information" ||
    parsed.data.action === "reject" ||
    parsed.data.action === "expire"
  ) {
    if (parsed.data.action === "request_information" && parsed.data.note.length < 5) {
      return { error: "Add a clear note describing the information required." };
    }
    const responseToken = parsed.data.action === "request_information" ? randomBytes(32).toString("base64url") : null;
    const nextStatus = {
      start_review: AccountRequestStatus.UNDER_REVIEW,
      request_information: AccountRequestStatus.NEEDS_INFORMATION,
      reject: AccountRequestStatus.REJECTED,
      expire: AccountRequestStatus.EXPIRED,
    }[parsed.data.action];
    const changed = await prisma.$transaction(async (tx) => {
      const result = await tx.accountRequest.updateMany({
        where: {
          id: request.id,
          organizationId: user.organizationId,
          status: { in: [AccountRequestStatus.PENDING, AccountRequestStatus.UNDER_REVIEW, AccountRequestStatus.NEEDS_INFORMATION] },
        },
        data: {
          status: nextStatus,
          reviewedBy: user.id,
          reviewedAt: new Date(),
          reviewerNote: parsed.data.note || null,
          responseTokenHash: responseToken ? hashToken(responseToken) : null,
          responseExpiresAt: responseToken ? new Date(Date.now() + 48 * 60 * 60 * 1000) : null,
        },
      });
      if (result.count) {
        await tx.auditLog.create({
          data: {
            organizationId: user.organizationId,
            actorId: user.id,
            action: `account_request.${parsed.data.action}`,
            entity: "AccountRequest",
            entityId: request.id,
            branchId: request.requestedBranchId,
            metadata: { status: nextStatus, note: parsed.data.note || null },
          },
        });
      }
      return result;
    });
    if (!changed.count) return { error: "This request has already been updated by another reviewer." };
    revalidatePath("/account-requests");
    revalidatePath("/dashboard");
    const responseUrl = responseToken
      ? `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/account-request/respond?token=${encodeURIComponent(responseToken)}&email=${encodeURIComponent(request.email)}`
      : undefined;
    return { success: `Request ${nextStatus.toLowerCase().replaceAll("_", " ")}.`, responseUrl };
  }

  const roleId = parsed.data.roleId;
  if (!roleId) return { error: "Choose a role before approving the request." };
  const role = await prisma.role.findFirst({
    where: { id: roleId, organizationId: user.organizationId },
    include: { permissions: { include: { permission: { select: { code: true } } } } },
  });
  if (!role || role.name === "Super Administrator") return { error: "Select a valid non-administrator role for the new employee." };
  if (!user.roles.includes("Super Administrator") &&
      role.permissions.some(({ permission }) => !user.permissions.has(permission.code))) {
    return { error: "You cannot invite a user with permissions that you do not have yourself." };
  }

  const branchId = parsed.data.branchId ?? request.requestedBranchId;
  const branch = branchId
    ? await prisma.branch.findFirst({
        where: {
          id: branchId,
          organizationId: user.organizationId,
          ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
        },
        select: { id: true },
      })
    : null;
  if (!branch) return { error: "Choose an available branch before approving this request." };

  const activateDirectly = parsed.data.activationMode === "activate_directly";
  const rawToken = randomBytes(32).toString("base64url");
  const randomPasswordHash = await hash(randomBytes(32).toString("base64url"), 12);
  const linkExpiresAt = new Date(Date.now() + (activateDirectly ? 60 : 60 * 48) * 60 * 1000);
  const userStatus = activateDirectly ? "ACTIVE" : "INACTIVE";
  const onboardingStatus = activateDirectly ? UserOnboardingStatus.ACTIVE : UserOnboardingStatus.PENDING_ACCEPTANCE;
  const activationUrl = activateDirectly
      ? undefined
      : `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/activate?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(request.email)}`;
  const passwordSetupUrl = activateDirectly
      ? `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/reset-password?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(request.email)}`
      : undefined;

  try {
    const created = await prisma.$transaction(async (tx) => {
      const updatedRequest = await tx.accountRequest.updateMany({
        where: {
          id: request.id,
          organizationId: user.organizationId,
          status: { in: [AccountRequestStatus.PENDING, AccountRequestStatus.UNDER_REVIEW, AccountRequestStatus.NEEDS_INFORMATION] },
        },
        data: {
          status: AccountRequestStatus.APPROVED,
          reviewedBy: user.id,
          reviewedAt: new Date(),
          approvedAt: new Date(),
          reviewerNote: parsed.data.note || null,
          assignedRoleId: role.id,
          assignedBranchId: branch.id,
          responseTokenHash: null,
          responseExpiresAt: null,
        },
      });
      if (!updatedRequest.count) return false;
      const employeeNumber = `EMP-${Date.now()}-${randomBytes(2).toString("hex").toUpperCase()}`;
      const createdUser = await tx.user.create({
        data: {
          organizationId: user.organizationId,
          email: request.email,
          passwordHash: randomPasswordHash,
          fullName: request.fullName,
          phone: request.phone,
          status: userStatus,
          onboardingStatus,
          activationTokenHash: activateDirectly ? null : hashToken(rawToken),
          activationExpiresAt: activateDirectly ? null : linkExpiresAt,
          passwordResetTokenHash: activateDirectly ? hashToken(rawToken) : null,
          passwordResetExpiresAt: activateDirectly ? linkExpiresAt : null,
        },
      });
      await tx.userRole.create({ data: { userId: createdUser.id, roleId: role.id } });
      await tx.userBranchAccess.create({ data: { userId: createdUser.id, branchId: branch.id } });
      await tx.employee.create({
        data: {
          userId: createdUser.id,
          branchId: branch.id,
          employeeNumber,
          position: request.requestedPosition || role.name,
          status: userStatus,
          joiningDate: new Date(),
        },
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "account_request.approved", entity: "AccountRequest", entityId: request.id, branchId: branch.id, metadata: { assignedRoleId: role.id, assignedRole: role.name, assignedBranchId: branch.id, onboardingStatus, activationMode: parsed.data.activationMode } },
      });
      return true;
    });
    if (!created) return { error: "This request has already been updated by another reviewer." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "An account already exists for this email or employee number." };
    }
    throw error;
  }

  revalidatePath("/account-requests");
  revalidatePath("/users");
  revalidatePath("/dashboard");
  return activateDirectly
    ? { success: "Approved and activated. Share the one-time password setup link; it expires in one hour.", passwordSetupUrl }
    : { success: "Approved. Share the one-time activation link; it expires in 48 hours.", activationUrl };
}

export async function respondToAccountRequestAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z.object({
    token: z.string().min(20).max(100),
    email: z.email().max(254).transform((value) => value.toLowerCase()),
    response: z.string().trim().min(10).max(2000),
  }).safeParse({
    token: formData.get("token"),
    email: formData.get("email"),
    response: formData.get("response"),
  });
  if (!parsed.success) return { error: "Enter the requested information and use a valid response link." };
  const prisma = getPrisma();
  const request = await prisma.accountRequest.findFirst({
    where: {
      email: parsed.data.email,
      status: AccountRequestStatus.NEEDS_INFORMATION,
      responseTokenHash: hashToken(parsed.data.token),
      responseExpiresAt: { gt: new Date() },
    },
    select: { id: true, organizationId: true, requestedBranchId: true },
  });
  if (!request) return { error: "This response link is invalid, expired, or already used. Contact the administrator for a new one." };
  const submitted = await prisma.$transaction(async (tx) => {
    const changed = await tx.accountRequest.updateMany({
      where: {
        id: request.id,
        status: AccountRequestStatus.NEEDS_INFORMATION,
        responseTokenHash: hashToken(parsed.data.token),
        responseExpiresAt: { gt: new Date() },
      },
      data: {
        status: AccountRequestStatus.PENDING,
        applicantResponse: parsed.data.response,
        responseTokenHash: null,
        responseExpiresAt: null,
      },
    });
    if (!changed.count) return false;
    await tx.auditLog.create({
      data: {
        organizationId: request.organizationId,
        action: "account_request.information_submitted",
        entity: "AccountRequest",
        entityId: request.id,
        branchId: request.requestedBranchId,
      },
    });
    return true;
  });
  if (!submitted) return { error: "This response link has already been used or expired." };
  revalidatePath("/account-requests");
  return { success: "Your information was submitted to the administrator for review." };
}

const activateSchema = z.object({
  token: z.string().min(20).max(100),
  email: z.email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(200),
});

export async function activateAccountAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = activateSchema.safeParse({
    token: formData.get("token"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Use a valid activation link and a password of at least 12 characters." };
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || user.status !== "INACTIVE" || user.onboardingStatus !== UserOnboardingStatus.PENDING_ACCEPTANCE || !user.activationTokenHash || user.activationExpiresAt === null ||
      user.activationExpiresAt <= new Date() || user.activationTokenHash !== hashToken(parsed.data.token)) {
    return { error: "This activation link is invalid, expired, or already used. Contact your administrator." };
  }

  const passwordHash = await hash(parsed.data.password, 12);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, status: "ACTIVE", onboardingStatus: UserOnboardingStatus.ACTIVE, emailVerifiedAt: new Date(), activationTokenHash: null, activationExpiresAt: null },
    });
    await tx.employee.updateMany({ where: { userId: user.id }, data: { status: "ACTIVE" } });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "account.activated", entity: "User", entityId: user.id } });
  });
  revalidatePath("/account-requests");
  revalidatePath("/users");
  revalidatePath("/dashboard");
  redirect("/login");
}

import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

const createCustomerSchema = z.object({
  fullName: z.string().trim().min(2, "Customer full name must be at least 2 characters.").max(120),
  phone: z.string().trim().min(5, "Customer phone number is required.").max(32),
  email: z.union([z.email().max(254), z.literal("")]).optional().default(""),
  branchId: z.union([z.uuid(), z.literal("")]).optional().default(""),
});

function canViewCustomers(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return (
    user.roles.includes("Super Administrator") ||
    user.permissions.has("view_customers") ||
    user.permissions.has("create_sales") ||
    user.permissions.has("workflow_step_intake")
  );
}

function canCreateCustomers(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return (
    user.roles.includes("Super Administrator") ||
    user.permissions.has("create_customers") ||
    user.permissions.has("create_sales") ||
    user.permissions.has("workflow_step_intake")
  );
}

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canViewCustomers(user)) {
      return NextResponse.json({ error: "You do not have permission to view customers." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim() ?? "";

    const prisma = getPrisma();
    const employee = user.workspaceOnly
      ? await prisma.employee.findFirst({
          where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId, status: "ACTIVE" } },
          select: { branchId: true },
        })
      : null;
    if (user.workspaceOnly && !employee) {
      return NextResponse.json({ error: "An active employee profile linked to this account is required." }, { status: 409 });
    }

    const branchScope = user.workspaceOnly
      ? {
          OR: [
            { registeredBranchId: employee!.branchId },
            { sales: { some: { branchId: employee!.branchId } } },
            { opticalOrders: { some: { branchId: employee!.branchId } } },
          ],
        }
      : user.scopeAllBranches
      ? {}
      : {
          OR: [
            { registeredBranchId: { in: user.branchIds } },
            { sales: { some: { branchId: { in: user.branchIds } } } },
            { opticalOrders: { some: { branchId: { in: user.branchIds } } } },
          ],
        };

    const customers = await prisma.customer.findMany({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        ...branchScope,
        ...(query
          ? {
              AND: [
                {
                  OR: [
                    { fullName: { contains: query, mode: "insensitive" } },
                    { phone: { contains: query, mode: "insensitive" } },
                    { customerNumber: { contains: query, mode: "insensitive" } },
                  ],
                },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        customerNumber: true,
        fullName: true,
        phone: true,
        email: true,
        registeredBranchId: true,
      },
      orderBy: { fullName: "asc" },
      take: 50,
    });

    return NextResponse.json(customers);
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canCreateCustomers(user)) {
      return NextResponse.json({ error: "You do not have permission to create customers." }, { status: 403 });
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = createCustomerSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Review the customer details." },
        { status: 400 },
      );
    }

    const prisma = getPrisma();
    const employee = await prisma.employee.findFirst({
      where: {
        userId: user.id,
        status: "ACTIVE",
        branch: { organizationId: user.organizationId },
      },
      select: { id: true, branchId: true },
    });

    const requestedBranchId = user.workspaceOnly
      ? employee?.branchId ?? ""
      : parsed.data.branchId || employee?.branchId || user.branchIds[0] || "";
    let branch: { id: string } | null = null;
    if (requestedBranchId) {
      branch = await prisma.branch.findFirst({
        where: {
          id: requestedBranchId,
          organizationId: user.organizationId,
          status: "ACTIVE",
          ...(user.scopeAllBranches ? {} : { id: { in: user.branchIds } }),
        },
        select: { id: true },
      });
      if (!branch) {
        return NextResponse.json({ error: "Select an active branch within your access." }, { status: 403 });
      }
    }

    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          organizationId: user.organizationId,
          customerNumber: `CUS-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
          fullName: parsed.data.fullName,
          phone: parsed.data.phone,
          email: parsed.data.email || null,
          registeredBranchId: branch?.id ?? null,
          assignedEmployeeId: employee && branch && employee.branchId === branch.id ? employee.id : null,
          createdById: user.id,
          status: "ACTIVE",
        },
        select: {
          id: true,
          customerNumber: true,
          fullName: true,
          phone: true,
          email: true,
          registeredBranchId: true,
        },
      });

      await tx.customerTimelineEvent.create({
        data: {
          organizationId: user.organizationId,
          customerId: created.id,
          branchId: branch?.id ?? null,
          actorId: user.id,
          type: "REGISTERED",
          title: "Customer registered via API",
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "customer.created",
          entity: "Customer",
          entityId: created.id,
          branchId: branch?.id ?? null,
        },
      });

      return created;
    });

    return NextResponse.json(customer, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 },
    );
  }
}

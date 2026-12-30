import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

function canViewPrescriptions(user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return (
    user.roles.includes("Super Administrator") ||
    user.permissions.has("view_prescriptions") ||
    user.permissions.has("workflow_step_intake") ||
    user.permissions.has("workflow_step_forward_lens_specs") ||
    user.permissions.has("workflow_step_verify_lenses") ||
    user.permissions.has("workflow_step_supplier_lens_order")
  );
}

function formatEyeSummary(label: string, value: unknown): string {
  try {
    const eye = (typeof value === "string" ? JSON.parse(value) : value) as Record<string, unknown> | null;
    if (!eye || typeof eye !== "object" || Array.isArray(eye)) {
      return `${label}: SPH - CYL -`;
    }
    return `${label}: SPH ${eye.sph ?? "-"} CYL ${eye.cyl ?? "-"} AX ${eye.axis ?? "-"}`;
  } catch {
    return `${label}: SPH - CYL -`;
  }
}

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canViewPrescriptions(user)) {
      return NextResponse.json({ error: "You do not have permission to view prescriptions." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const customerId = searchParams.get("customerId")?.trim() ?? "";

    if (!customerId) {
      return NextResponse.json([]);
    }

    const parsedCustomerId = z.uuid().safeParse(customerId);
    if (!parsedCustomerId.success) {
      return NextResponse.json({ error: "Invalid customer ID." }, { status: 400 });
    }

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
    const todayUtc = new Date(new Date().toISOString().slice(0, 10));
    const prescriptions = await prisma.customerPrescription.findMany({
      where: {
        customerId: parsedCustomerId.data,
        status: "ACTIVE",
        customer: { organizationId: user.organizationId },
        ...(user.workspaceOnly
          ? { branchId: employee!.branchId }
          : user.scopeAllBranches
            ? {}
            : { branchId: { in: user.branchIds } }),
        OR: [{ expiresAt: null }, { expiresAt: { gte: todayUtc } }],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    if (prescriptions.length > 0) {
      await prisma.prescriptionAccessLog.createMany({
        data: prescriptions.map((p) => ({
          prescriptionId: p.id,
          actorId: user.id,
          action: "API_VIEWED",
        })),
      });
    }

    return NextResponse.json(
      prescriptions.map((p) => {
        const odSummary = formatEyeSummary("OD", p.od);
        const osSummary = formatEyeSummary("OS", p.os);

        return {
          id: p.id,
          customerId: p.customerId,
          label: `${odSummary} | ${osSummary} (PD: ${p.pd?.toString() ?? "-"})`,
          od: p.od,
          os: p.os,
          pd: p.pd?.toString() ?? null,
          date: p.date.toISOString(),
          expiresAt: p.expiresAt?.toISOString() ?? null,
          source: p.source,
        };
      }),
    );
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 },
    );
  }
}

import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const prisma = getPrisma();
    const employee = await prisma.employee.findFirst({
      where: { userId: user.id },
      include: { branch: { select: { name: true } }, department: { select: { name: true } } }
    });

    const orders = await prisma.opticalOrder.findMany({
      where: { organizationId: user.organizationId },
      include: {
        branch: { select: { name: true } },
        customer: { select: { fullName: true } },
        items: true,
        workflowStages: true,
        issues: true,
        labJob: true
      },
      orderBy: { createdAt: "desc" },
      take: 20
    });

    const notifications = await prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10
    });

    return NextResponse.json({
      employeeName: employee?.user?.fullName ?? user.fullName,
      employeePosition: employee?.position ?? "Employee",
      branchName: employee?.branch?.name ?? "Main Branch",
      orders: orders.map(ord => ({
        id: ord.id,
        number: ord.number,
        status: ord.status,
        total: ord.total.toString(),
        paidAmount: ord.paidAmount.toString(),
        expectedAt: ord.expectedAt?.toISOString().split("T")[0] ?? null,
        customer: ord.customer.fullName,
        branch: ord.branch.name,
        branchId: ord.branchId,
        completedSteps: ord.workflowStages.filter(s => s.status === "COMPLETED").length,
        totalSteps: ord.workflowStages.length || 7,
        balance: ord.total.minus(ord.paidAmount).toString(),
        items: ord.items.map(i => ({ id: i.id, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice.toString() })),
        workflowStages: ord.workflowStages.map(s => ({ id: s.id, code: s.code, label: s.label, status: s.status, sequence: s.sequence }))
      })),
      notifications: notifications.map(n => ({
        id: n.id,
        title: n.title,
        message: n.message,
        createdAt: n.createdAt.toISOString(),
        read: n.read
      }))
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message ?? "Internal server error" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const prisma = getPrisma();
    const products = await prisma.product.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE" },
      select: {
        id: true,
        sku: true,
        name: true,
        retailPrice: true,
        productType: true,
        images: true,
      },
      orderBy: { name: "asc" },
      take: 100,
    });

    return NextResponse.json(
      products.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        retailPrice: p.retailPrice.toString(),
        productType: p.productType,
        imageUrls: Array.isArray(p.images) ? p.images : [],
      })),
    );
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Internal server error" }, { status: 500 });
  }
}

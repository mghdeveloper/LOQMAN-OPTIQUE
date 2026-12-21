import { getCurrentUser } from "@/lib/auth";
import { readProductImage } from "@/lib/product-image-storage";

export async function GET(_request: Request, context: { params: Promise<{ filename: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("view_products")) {
    return new Response(null, { status: 403 });
  }

  const { filename } = await context.params;
  const image = await readProductImage(user.organizationId, filename);
  if (!image) return new Response(null, { status: 404 });
  return new Response(image.bytes, {
    headers: {
      "Cache-Control": "private, max-age=3600",
      "Content-Type": image.contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

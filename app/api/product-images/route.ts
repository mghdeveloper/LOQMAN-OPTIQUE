import { getCurrentUser } from "@/lib/auth";
import { deleteProductImages, ProductImageUploadError, storeProductImages } from "@/lib/product-image-storage";
import { isStoredProductImageUrl, PRODUCT_IMAGE_MAX_COUNT } from "@/lib/product-images";
import { z } from "zod";

async function getAuthorizedUser(permissions: string | string[]) {
  const user = await getCurrentUser();
  if (!user) return { response: Response.json({ error: "Authentication required." }, { status: 401 }) };
  const requiredPermissions = Array.isArray(permissions) ? permissions : [permissions];
  if (!user.roles.includes("Super Administrator") && requiredPermissions.some((permission) => !user.permissions.has(permission))) {
    return { response: Response.json({ error: "You do not have permission to manage product images." }, { status: 403 }) };
  }
  return { user };
}

export async function POST(request: Request) {
  const authorization = await getAuthorizedUser(["manage_products", "manage_prices"]);
  if (authorization.response) return authorization.response;

  const formData = await request.formData();
  const entries = formData.getAll("files");
  const files = entries.filter((entry): entry is File => entry instanceof File);
  if (entries.length < 1 || entries.length > PRODUCT_IMAGE_MAX_COUNT || files.length !== entries.length) {
    return Response.json({ error: `Choose between 1 and ${PRODUCT_IMAGE_MAX_COUNT} images.` }, { status: 400 });
  }

  try {
    const imageUrls = await storeProductImages(authorization.user.organizationId, files);
    return Response.json({ imageUrls });
  } catch (error) {
    if (error instanceof ProductImageUploadError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

const deleteInputSchema = z.object({
  imageUrls: z.array(z.string().refine(isStoredProductImageUrl)).max(PRODUCT_IMAGE_MAX_COUNT),
});

export async function DELETE(request: Request) {
  const authorization = await getAuthorizedUser(["manage_products", "manage_prices"]);
  if (authorization.response) return authorization.response;

  let input: unknown;
  try {
    input = await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ error: "Invalid image cleanup request." }, { status: 400 });
    throw error;
  }
  const parsed = deleteInputSchema.safeParse(input);
  if (!parsed.success) return Response.json({ error: "Choose valid uploaded images to remove." }, { status: 400 });
  await deleteProductImages(authorization.user.organizationId, parsed.data.imageUrls);
  return Response.json({ success: true });
}

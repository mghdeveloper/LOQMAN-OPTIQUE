import bwipjs from "bwip-js/node";
import { getCurrentUser } from "@/lib/auth";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Authentication required.", { status: 401 });
  if (!user.roles.includes("Super Administrator") && !user.permissions.has("view_products")) {
    return new Response("Product access required.", { status: 403 });
  }
  const { code } = await params;
  if (!/^[\w.-]{1,80}$/.test(code)) return new Response("Invalid barcode.", { status: 400 });

  const image = await bwipjs.toBuffer({
    bcid: "code128",
    text: code,
    scale: 3,
    height: 12,
    includetext: true,
    textxalign: "center",
  });
  return new Response(new Uint8Array(image), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

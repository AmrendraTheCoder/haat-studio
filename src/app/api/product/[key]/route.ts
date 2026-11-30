import { requirePasscode } from "@/lib/guard";
import { PHOTO_KEY, productPatchSchema } from "@/lib/product/schema";
import { readProduct, saveProduct } from "@/lib/product/store";

type Ctx = { params: Promise<{ key: string }> };

/** GET → what has been made from this photo: { researchId?, post? }. Empty when nothing yet. */
export async function GET(_req: Request, { params }: Ctx) {
  return Response.json((await readProduct((await params).key)) ?? {});
}

/** PUT { researchId?, post? } → the merged product. */
export async function PUT(req: Request, { params }: Ctx) {
  const denied = requirePasscode(req);
  if (denied) return denied;
  const { key } = await params;
  if (!PHOTO_KEY.test(key)) return Response.json({ error: "That is not a photo key." }, { status: 400 });
  const parsed = productPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, { status: 400 });
  return Response.json(await saveProduct(key, parsed.data));
}

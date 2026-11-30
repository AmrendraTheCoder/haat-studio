import { z } from "zod";
import { requirePasscode } from "@/lib/guard";
import { loadCatalogue } from "@/lib/market/catalogue";
import { makeKit } from "@/lib/market/kit";
import { readReport, saveReport } from "@/lib/research/build";

export const maxDuration = 90;

const request = z.object({
  price: z.coerce.number().int("Whole rupees only").min(1, "Enter the price you will sell at").max(1_000_000),
  sizes: z.string().trim().max(80).optional(),
  product: z.string().trim().max(80).optional(),
});

/** POST { price, sizes?, product? } → the report's listing kit, saved with the report. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = requirePasscode(req);
  if (denied) return denied;
  const report = await readReport((await params).id);
  if (!report) return Response.json({ error: "No report with that id." }, { status: 404 });
  if (!report.market) return Response.json({ error: "This report has no comparison with real listings. Make a new report with a product type." }, { status: 409 });
  const parsed = request.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });

  const cat = await loadCatalogue();
  const kit = await makeKit(report.market, cat?.categories[report.market.type], { ...parsed.data, product: parsed.data.product || report.answers.product }, report.answers.shopName);
  await saveReport({ ...report, kit });
  return Response.json(kit);
}

import { requirePasscode } from "@/lib/guard";
import { saleSchema } from "@/lib/market/sales";
import { readReport } from "@/lib/research/build";
import { addSale, readSales, removeSale } from "@/lib/research/sales-store";

type Ctx = { params: Promise<{ id: string }> };

/** GET → the report's sales log. It is the seller's own record, so where a passcode is set it needs it. */
export async function GET(req: Request, { params }: Ctx) {
  const denied = requirePasscode(req);
  if (denied) return denied;
  return Response.json(await readSales((await params).id));
}

/** POST { date, price, sold, units?, platform? } → the log with the new entry. */
export async function POST(req: Request, { params }: Ctx) {
  const denied = requirePasscode(req);
  if (denied) return denied;
  const { id } = await params;
  if (!(await readReport(id))) return Response.json({ error: "No report with that id." }, { status: 404 });
  const parsed = saleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });
  return Response.json(await addSale(id, parsed.data));
}

/** DELETE ?entry=<id> → the log without that entry. */
export async function DELETE(req: Request, { params }: Ctx) {
  const denied = requirePasscode(req);
  if (denied) return denied;
  const entry = new URL(req.url).searchParams.get("entry");
  if (!entry || !/^[0-9a-f]{8}$/.test(entry)) return Response.json({ error: "Say which entry to remove." }, { status: 400 });
  return Response.json(await removeSale((await params).id, entry));
}

import { requirePasscode } from "@/lib/guard";
import { LlmUnavailable } from "@/lib/llm";
import { attributesFromPhoto, pixelColour } from "@/lib/market/attributes";
import { loadCatalogue } from "@/lib/market/catalogue";
import { MARKET_TYPES, type MarketType } from "@/lib/market/engines";
// Read-only use of the studio's upload checks: size, format, and camera metadata (GPS) stripped.
import { InputError, prepareImage } from "@/lib/tryon/image";

export const maxDuration = 60;

const bad = (error: string, status = 400) => Response.json({ error }, { status });

/**
 * POST multipart { photo, type? } → the market form's attributes read from a garment photo:
 * { type, attributes, occasion, dropped, via }. Colour is measured from the pixels; the rest comes
 * from a free vision model, limited to the catalogue's values. If no vision model answers and the
 * seller already chose a type, the colour alone comes back (`via: "pixels"`).
 */
export async function POST(request: Request) {
  const denied = requirePasscode(request);
  if (denied) return denied;
  const cat = await loadCatalogue();
  if (!cat) return bad("No listings catalogue on this server.", 409);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad("Send the photo as multipart form data.");
  }
  const file = form.get("photo");
  if (!(file instanceof Blob)) return bad("Add a photo of the garment.");
  const given = form.get("type");
  const type = typeof given === "string" && (MARKET_TYPES as readonly string[]).includes(given) && cat.categories[given as MarketType] ? (given as MarketType) : null;

  let photo: Buffer;
  try {
    photo = (await prepareImage(Buffer.from(await file.arrayBuffer()), "garment")).bytes;
  } catch (err) {
    if (err instanceof InputError) return bad(err.message);
    throw err;
  }

  try {
    const out = await attributesFromPhoto(photo, cat);
    // The seller's own choice of type wins over the model's.
    if (type && out.type !== type) {
      const colour = await pixelColour(photo, cat.categories[type]!.values.colour ?? []);
      return Response.json({ type, attributes: colour.value ? { colour: colour.value } : {}, occasion: out.occasion, dropped: out.dropped, via: out.via, typeDisagreed: out.type });
    }
    return Response.json({ type: out.type, attributes: out.attributes, occasion: out.occasion, dropped: out.dropped, via: out.via });
  } catch (err) {
    if (!(err instanceof LlmUnavailable)) throw err;
    if (!type) return bad("No vision AI answered. Pick the product type and the colour can still be read from the photo.", 503);
    const colour = await pixelColour(photo, cat.categories[type]!.values.colour ?? []);
    return Response.json({ type, attributes: colour.value ? { colour: colour.value } : {}, occasion: null, dropped: [], via: "pixels" });
  }
}

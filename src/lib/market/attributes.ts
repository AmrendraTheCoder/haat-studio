import sharp from "sharp";
import { z } from "zod";
import { completeJSON, visionChainFromEnv, type Candidate } from "@/lib/llm";
// Read-only use of the try-on guardrails' colour science (CIELAB, CIEDE2000, Lab k-means).
import { deltaE76, palette, rgbToLab, sameFamily, type Lab, type Swatch } from "@/lib/tryon/colour";
import { MARKET_ATTRS, MARKET_TYPES, type Catalogue, type MarketAttr, type MarketType } from "./engines";

/**
 * Milestone 2: the garment photo fills the market form, so a seller stops picking attributes by
 * hand. Two parts, kept apart on purpose:
 *  - colour is measured from the pixels (Lab k-means palette, named by Lab hue and lightness),
 *    never guessed by a language model;
 *  - type, fabric, neck, sleeve, pattern and fit come from a free vision model, constrained to
 *    the catalogue's own value lists and validated; anything outside them is dropped, not kept.
 * Every field is a suggestion the seller can change.
 */

/* ── colour from pixels ── */

/**
 * Lab hue, chroma and lightness → a catalogue colour name. A nearest-reference lookup (ΔE00 to one
 * sample sRGB per name) read dark green as black and pale blue as grey on listing photos, because
 * a garment's shade varies far more in lightness than in hue. So the name follows the hue family
 * first, then lightness decides between its shades (Navy/Blue, Maroon/Red/Pink, Brown/Beige...).
 */
export function colourName([L, a, b]: Lab): string {
  const c = Math.hypot(a, b);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (L >= 88 && c < 10) return b > 6 ? "Cream" : "White";
  if (c < (L < 35 ? 5 : 8)) return L < 28 ? "Black" : L > 72 ? "White" : "Grey"; // studio-lit white cloth photographs at L 72–85
  if (h < 20 || h >= 335) return L < 35 ? "Maroon" : L > 65 || (c < 30 && L > 55) ? "Pink" : "Red";
  if (h < 45) return L < 35 ? "Maroon" : c < 35 && L <= 60 ? "Brown" : c < 30 ? "Beige" : h < 35 ? "Red" : "Orange";
  if (h < 70) return c < 35 ? (L > 60 ? "Beige" : "Brown") : "Orange";
  if (h < 105) return c < 30 ? (L > 80 ? "Cream" : L < 45 ? "Olive" : "Beige") : L < 50 ? "Olive" : "Yellow";
  if (h < 200) return L < 45 && h < 130 ? "Olive" : "Green";
  if (h < 295) return L < 38 ? "Navy" : "Blue";
  return L > 65 ? "Lavender" : "Purple";
}

/** When a category has no such name, the nearest one it has. */
const FALLBACK: Record<string, string[]> = {
  Navy: ["Blue"], Maroon: ["Red", "Brown"], Cream: ["White", "Beige"], Olive: ["Green", "Brown"], Lavender: ["Purple", "Pink"],
  Beige: ["Cream", "Brown", "White"], Brown: ["Beige", "Maroon"], Pink: ["Red"], Orange: ["Red", "Yellow"], Grey: ["Black", "White"], Purple: ["Blue"],
};

/** Skin tones in Lab: dropped from a photo with a model so a face or arms do not colour the garment. */
const isSkin = ([L, a, b]: Lab) => {
  const c = Math.hypot(a, b), h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return L > 30 && L < 82 && c > 10 && c < 45 && h > 25 && h < 75;
};

export interface PixelColour {
  value: string | null;
  /** 0 when the category has the colour's own name; null when a near name stood in for it. */
  distance: number | null;
  palette: Swatch[];
}

const THUMB = 96;

/** Garment pixels: a centre crop with the backdrop (the colour of the photo's border) removed. */
async function garmentPixels(image: Buffer): Promise<Lab[]> {
  const { data, info } = await sharp(image).rotate().flatten({ background: "#ffffff" }).removeAlpha().resize(THUMB, THUMB, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number): Lab => {
    const i = (y * info.width + x) * 3;
    return rgbToLab(data[i], data[i + 1], data[i + 2]);
  };
  const border: Lab[] = [];
  for (let x = 0; x < info.width; x++) border.push(at(x, 0), at(x, info.height - 1));
  for (let y = 0; y < info.height; y++) border.push(at(0, y), at(info.width - 1, y));
  const med = (k: 0 | 1 | 2) => border.map((p) => p[k]).sort((a, b) => a - b)[Math.floor(border.length / 2)];
  const backdrop: Lab = [med(0), med(1), med(2)];
  // the middle of the frame: the garment on a flat photo, the torso on a photo with a model
  const px: Lab[] = [];
  for (let y = Math.floor(info.height * 0.2); y < Math.ceil(info.height * 0.75); y++) {
    for (let x = Math.floor(info.width * 0.25); x < Math.ceil(info.width * 0.75); x++) {
      const p = at(x, y);
      if (deltaE76(p, backdrop) > 12) px.push(p);
    }
  }
  const noSkin = px.filter((p) => !isSkin(p));
  // a beige or brown garment looks like skin: keep everything when removing skin would leave too little
  return noSkin.length >= 0.3 * px.length ? noSkin : px;
}

/** The catalogue colour name for a palette, among the names this category uses. */
export function nameColour(sw: Swatch[], values: string[]): { value: string | null; distance: number | null } {
  if (!sw.length || !values.length) return { value: null, distance: null };
  const [a, b] = sw;
  const chromatic = (s: Swatch) => Math.hypot(s.lab[1], s.lab[2]) >= 8;
  if (b && values.includes("Multicolour") && a.share < 0.6 && b.share >= 0.3 && (chromatic(a) || chromatic(b)) && !sameFamily(a.lab, b.lab) && colourName(a.lab) !== colourName(b.lab))
    return { value: "Multicolour", distance: 0 };
  const name = colourName(a.lab);
  const value = [name, ...(FALLBACK[name] ?? [])].find((v) => values.includes(v)) ?? null;
  return { value, distance: value === name ? 0 : null };
}

export async function pixelColour(image: Buffer, values: string[]): Promise<PixelColour> {
  const px = await garmentPixels(image);
  const sw = palette(px, 3);
  return { ...nameColour(sw, values), palette: sw };
}

/* ── everything else from a vision model ── */

export type Vocabulary = Partial<Record<MarketType, Partial<Record<MarketAttr, string[]>>>>;

export function vocabulary(cat: Catalogue): Vocabulary {
  return Object.fromEntries(
    MARKET_TYPES.filter((t) => cat.categories[t]).map((t) => [t, Object.fromEntries(MARKET_ATTRS.filter((k) => k !== "colour" && cat.categories[t]!.values[k]?.length).map((k) => [k, cat.categories[t]!.values[k].filter((v) => v !== "Other")]))]),
  );
}

const OCCASIONS = ["daily", "office", "party", "festive", "wedding", "sports"] as const;

const SYSTEM = `You describe one garment from its photo for a clothing seller's product listing.
Answer ONLY with one JSON object. Use only the allowed values given; use null when the photo does not show it clearly. Never guess a fabric you cannot see; null is better than a wrong answer.`;

export function visionPrompt(v: Vocabulary): string {
  const types = Object.entries(v)
    .map(([t, attrs]) => `- "${t}": ${Object.entries(attrs!).map(([k, vals]) => `${k} one of ${JSON.stringify(vals)}`).join("; ")}`)
    .join("\n");
  return `What garment is in the photo? Pick its type, then its attributes from that type's allowed values.
Types and allowed values:
${types}
Also give the occasion it suits, one of ${JSON.stringify(OCCASIONS)}, and colour as one plain word.
If it is none of these types, use "type": null.
Return {"type": "...", "fabric": null, "neck": null, "sleeve": null, "pattern": null, "fit": null, "colour": null, "occasion": null}.`;
}

const nullable = z.string().nullish().transform((v) => (v && v.trim() && !/^(null|none|unknown|n\/a)$/i.test(v.trim()) ? v.trim() : null));
const answer = z.object({ type: nullable, fabric: nullable, neck: nullable, sleeve: nullable, pattern: nullable, fit: nullable, colour: nullable, occasion: nullable });

export interface PhotoAttributes {
  type: MarketType | null;
  /** Only values in the catalogue's list for that type. Colour is the pixel measurement. */
  attributes: Partial<Record<MarketAttr, string>>;
  occasion: (typeof OCCASIONS)[number] | null;
  colour: PixelColour | null;
  /** What the model said that is not an allowed value, so it was dropped. */
  dropped: { field: string; value: string }[];
  /** The model's own colour word, kept only for comparison with the pixel measurement. */
  modelColour: string | null;
  via: string;
}

/** Keeps a model's answer only where it is an allowed value (case-insensitive). */
export function validate(raw: z.infer<typeof answer>, v: Vocabulary): Omit<PhotoAttributes, "colour" | "via"> {
  const dropped: PhotoAttributes["dropped"] = [];
  const type = (MARKET_TYPES as readonly string[]).find((t) => t === raw.type?.toLowerCase()) as MarketType | undefined;
  if (raw.type && (!type || !v[type])) dropped.push({ field: "type", value: raw.type });
  const attributes: PhotoAttributes["attributes"] = {};
  if (type && v[type]) {
    for (const k of ["fabric", "neck", "sleeve", "pattern", "fit"] as const) {
      const said = raw[k];
      if (!said) continue;
      const hit = v[type]![k]?.find((x) => x.toLowerCase() === said.toLowerCase());
      if (hit) attributes[k] = hit;
      else dropped.push({ field: k, value: said });
    }
  }
  const occasion = OCCASIONS.find((o) => o === raw.occasion?.toLowerCase()) ?? null;
  return { type: type && v[type] ? type : null, attributes, occasion, dropped, modelColour: raw.colour };
}

export async function attributesFromPhoto(image: Buffer, cat: Catalogue, candidates: Candidate[] = visionChainFromEnv()): Promise<PhotoAttributes> {
  const v = vocabulary(cat);
  // A 768-px JPEG is plenty to read a garment and keeps the request small.
  const small = await sharp(image).rotate().flatten({ background: "#ffffff" }).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const out = await completeJSON(answer, { system: SYSTEM, prompt: visionPrompt(v), maxTokens: 300, temperature: 0, images: [{ mime: "image/jpeg", data: small }] }, candidates);
  const kept = validate(out.data, v);
  const colours = kept.type ? cat.categories[kept.type]?.values.colour ?? [] : [];
  const colour = kept.type ? await pixelColour(image, colours) : null;
  if (colour?.value) kept.attributes.colour = colour.value;
  return { ...kept, colour, via: out.via };
}

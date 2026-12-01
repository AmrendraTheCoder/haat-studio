import { z } from "zod";
import { completeJSON, LlmUnavailable, type Candidate } from "@/lib/llm";
import { pricesMentioned } from "@/lib/posts/caption";
import { claimVocab, falseClaims, numbers } from "./claims";
import { label, type CatalogueCategory, type MarketAttr, type MarketPlan } from "./engines";

/**
 * Milestone 4: the listing kit. Everything a seller pastes into a listing, from one screen.
 *
 * Facts come from code: the price and its 30%-margin floor, the sizes the seller typed, care lines
 * for the fabric, the hashtags (the same ones the post maker uses). Words come from the text AI,
 * then pass a guard that rejects any rupee amount but the seller's price, any number that was not
 * given, any word that contradicts a known attribute, and promises the seller never made. A
 * rejected answer gets one retry with the reasons; then the kit is built from a template.
 *
 * The title follows how the category's best-selling quarter of listings write theirs (field order
 * and length, analysis/market.py title_style): measured on Amazon.in for T-shirts and tops, on
 * Myntra for sarees and kurta sets. Meesho and Flipkart titles were not measured.
 */

export interface KitRequest {
  price: number;
  /** As the seller writes them: "S, M, L, XL" or "Free size". */
  sizes?: string;
  /** The seller's own name for the product, e.g. "Rangrez block-print kurta set". */
  product?: string;
}

export interface Kit {
  price: number;
  floor: number | null;
  belowFloor: boolean;
  title: string;
  titleChars: { got: number; bestQuarter: { p25: number; median: number; p75: number } | null };
  bullets: string[];
  description: string;
  altText: string;
  /** A short product name for the post maker (40 characters at most), so the post and the listing agree. */
  shortName: string;
  sizeLine: string | null;
  careLine: string | null;
  hashtags: string[];
  /** "ai" model id, or "template" when no answer passed the guard. */
  via: string;
  /** Why answers were rejected, when one was. */
  rejected: string[];
  platform: string;
  generated: string;
}

/** Common care for each fabric. A suggestion the seller checks against the garment's own label. */
const CARE: Record<string, string> = {
  Cotton: "Machine wash cold with similar colours. Do not bleach. Warm iron.",
  "Cotton blend": "Machine wash cold, gentle cycle. Do not bleach. Warm iron.",
  Linen: "Machine wash cold, gentle cycle. Iron while slightly damp.",
  Polyester: "Machine wash cold, gentle cycle. Do not wring. Low iron.",
  Rayon: "Hand wash cold. Do not wring or tumble dry. Iron on the reverse.",
  Crepe: "Hand wash cold or dry clean. Do not wring.",
  "Lycra/stretch": "Wash cold. Do not tumble dry or iron the print.",
  Georgette: "Dry clean recommended, or gentle hand wash cold.",
  Chiffon: "Dry clean recommended, or gentle hand wash cold.",
  Satin: "Dry clean recommended. Low iron on the reverse.",
  Silk: "Dry clean only.",
  "Art silk": "Dry clean recommended.",
  "Silk blend": "Dry clean only.",
  Organza: "Dry clean only.",
  Tissue: "Dry clean only.",
  Net: "Dry clean recommended.",
};

/** Promises a seller may not be able to keep: never written unless the seller wrote them. */
const PROMISES = /\b(free (delivery|shipping)|cod|cash on delivery|guarantee[ds]?|warranty|limited stock|only \d+ left|best ?seller|#1|no\.? ?1|100% (original|genuine|cotton|silk)|easy returns?|returns? accepted|handmade|handloom|hand[- ]?(embroidered|woven|block))\b/i;

const NOUN: Record<string, string> = { tshirt: "T-Shirt", top: "Top", saree: "Saree", "kurta-set": "Kurta Set" };
const PLATFORM: Record<string, string> = { tshirt: "Amazon.in", top: "Amazon.in", saree: "Myntra", "kurta-set": "Myntra" };

/** Attribute words as a title writes them, in the order the best-selling titles use. */
function orderedFacts(c: CatalogueCategory | undefined, plan: MarketPlan): string[] {
  const a = plan.attributes ?? {};
  const order = c?.title_style?.field_order ?? ["gender", "colour", "pattern", "fabric", "fit", "sleeve", "neck", "noun"];
  const out: string[] = [];
  for (const f of order) {
    if (f === "gender") out.push(`${c?.gender ?? ""}'s`.replace(/^'s$/, ""));
    else if (f === "noun") out.push(NOUN[plan.type]);
    else if (a[f as MarketAttr] && a[f as MarketAttr] !== "Other") out.push(label(a[f as MarketAttr]!));
  }
  // colour leads on Myntra titles even when the measured share is low; keep it if the seller gave one
  if (a.colour && !out.includes(a.colour)) out.splice(out[0]?.endsWith("'s") ? 1 : 0, 0, a.colour);
  return out.filter(Boolean);
}

export function kitPrompt(plan: MarketPlan, c: CatalogueCategory | undefined, r: KitRequest, shop: string): string {
  const s = c?.title_style;
  const facts = (Object.entries(plan.attributes ?? {}) as [MarketAttr, string][]).filter(([, v]) => v && v !== "Other").map(([k, v]) => `${k}: ${label(v)}`);
  return `Write a marketplace listing for this garment. Use ONLY these facts; do not add any other material, work, origin, size, offer, delivery or quality claim.
Garment: ${NOUN[plan.type]}${r.product ? ` (the seller calls it "${r.product}")` : ""}
Facts: ${facts.join("; ") || "none beyond the type"}
Shop / brand: ${shop || "(none)"}
Price: ₹${r.price}${r.sizes ? `\nSizes: ${r.sizes}` : ""}
Title style, measured on the best-selling quarter of ${s?.listings ?? "these"} ${PLATFORM[plan.type]} listings: ${s ? `${s.brand_first >= 0.5 ? "brand first, then " : ""}${s.field_order.join(", ")}; about ${s.chars.median} characters (most between ${s.chars.p25} and ${s.chars.p75})` : "brand, then the facts, then the garment"}.
Words buyers search for in this category (use one only if the facts say it is true): ${[...plan.seo.keywordsUsed, ...plan.seo.keywordsToConsider].slice(0, 10).join(", ")}

Return {"title": "...", "bullets": ["4 or 5 short lines, each about one fact"], "description": "2-3 plain sentences", "altText": "under 125 characters, describing the photo of a model wearing it", "shortName": "the product in 40 characters or fewer"}`;
}

const answer = z.object({
  title: z.string().trim().min(10).max(200),
  bullets: z.array(z.string().trim().min(3).max(200)).min(3).max(6),
  description: z.string().trim().min(20).max(600),
  altText: z.string().trim().min(10).max(160),
  shortName: z.string().trim().min(3).max(60),
});
type Answer = z.infer<typeof answer>;

/** A shade and the plain colour words that describe it truthfully. Kept to shades with one obvious family. */
export const SHADE_FAMILY: Record<string, string[]> = {
  Navy: ["blue"],
  Maroon: ["red"],
  Olive: ["green"],
  Lavender: ["purple"],
  Mustard: ["yellow"],
  Cream: ["white"],
};

/** Every reason an answer breaks the kit's rules; empty when it passes. */
export function kitViolations(a: Answer, plan: MarketPlan, c: CatalogueCategory | undefined, r: KitRequest, shop: string): string[] {
  const texts = [a.title, ...a.bullets, a.description, a.altText, a.shortName];
  const all = texts.join("\n");
  const out: string[] = [];
  const otherPrices = pricesMentioned(all).filter((p) => p !== r.price);
  if (otherPrices.length) out.push(`mentions a price the seller did not give: ${otherPrices.join(", ")}`);
  const given = new Set([String(r.price), ...numbers(r.sizes ?? ""), ...numbers(r.product ?? ""), ...numbers(shop), ...Object.values(plan.attributes ?? {}).flatMap((v) => numbers(label(v ?? "")))]);
  const invented = [...new Set(numbers(all).filter((n) => !given.has(n)))];
  if (invented.length) out.push(`uses numbers nobody gave: ${invented.join(", ")}`);
  if (c) {
    // "Navy blue" is how people write Navy: the family word of the known shade is not a contradiction.
    const family = new Set(SHADE_FAMILY[plan.attributes?.colour ?? ""] ?? []);
    const wrong = falseClaims(all, plan.attributes ?? {}, claimVocab(c.values)).filter((w) => !family.has(w));
    if (wrong.length) out.push(`contradicts the product's attributes: ${wrong.join(", ")}`);
  }
  const promise = all.match(PROMISES);
  if (promise && !(r.product ?? "").toLowerCase().includes(promise[0].toLowerCase())) out.push(`makes a promise the seller did not make: "${promise[0]}"`);
  if (a.altText.length > 125) out.push("alt text is over 125 characters");
  if (a.shortName.length > 40) out.push("short name is over 40 characters");
  return out;
}

/** The kit from code alone: no AI, nothing claimed beyond the seller's facts. */
export function templateKit(plan: MarketPlan, c: CatalogueCategory | undefined, r: KitRequest, shop: string): Answer {
  const fx = orderedFacts(c, plan);
  const title = [shop, ...fx].filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 200);
  const noun = NOUN[plan.type];
  const a = plan.attributes ?? {};
  const bullets = (["fabric", "pattern", "colour", "neck", "sleeve", "fit"] as MarketAttr[]).filter((k) => a[k] && a[k] !== "Other").map((k) => `${k[0].toUpperCase()}${k.slice(1)}: ${label(a[k]!)}`);
  while (bullets.length < 3) bullets.push(bullets.length === 0 ? `Type: ${noun}` : r.sizes ? `Sizes: ${r.sizes}` : `Price: ₹${r.price}`);
  const look = fx.filter((x) => !x.endsWith("'s") && x !== noun).join(" ").toLowerCase();
  return {
    title,
    bullets,
    description: `A ${look ? `${look} ` : ""}${noun.toLowerCase()}${shop ? ` from ${shop}` : ""}. Check the photos and the size details before you order.`,
    altText: `Model wearing a ${look ? `${look} ` : ""}${noun.toLowerCase()}`.slice(0, 125),
    shortName: (r.product || `${look} ${noun}`).trim().slice(0, 40),
  };
}

export async function makeKit(plan: MarketPlan, c: CatalogueCategory | undefined, r: KitRequest, shop: string, candidates?: Candidate[], now = new Date()): Promise<Kit> {
  const floor = plan.pricing.floorFor30;
  const rejected: string[] = [];
  let body: Answer | null = null;
  let via = "template";
  let prompt = kitPrompt(plan, c, r, shop);
  for (let attempt = 0; attempt < 2 && !body; attempt++) {
    try {
      const out = await completeJSON(answer, { system: "You write accurate marketplace listings for small Indian clothing sellers. Answer ONLY with one JSON object.", prompt, maxTokens: 900, temperature: 0.4 }, candidates);
      const why = kitViolations(out.data, plan, c, r, shop);
      if (why.length) {
        rejected.push(...why.map((w) => `${out.via}: ${w}`));
        prompt = `${kitPrompt(plan, c, r, shop)}\n\nYour last answer was rejected because it ${why.join("; ")}. Fix exactly that.`;
        continue;
      }
      body = out.data;
      via = out.via;
    } catch (err) {
      if (!(err instanceof LlmUnavailable)) throw err;
      break;
    }
  }
  body ??= templateKit(plan, c, r, shop);
  const fabric = plan.attributes?.fabric;
  return {
    price: r.price,
    floor,
    belowFloor: floor !== null && r.price < floor,
    ...body,
    titleChars: { got: body.title.length, bestQuarter: c?.title_style?.chars ?? null },
    sizeLine: r.sizes?.trim() ? `Sizes: ${r.sizes.trim()}` : null,
    careLine: fabric ? CARE[fabric] ?? null : null,
    hashtags: plan.hashtags,
    via,
    rejected,
    platform: PLATFORM[plan.type],
    generated: now.toISOString(),
  };
}

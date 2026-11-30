/**
 * Claim checks shared by the market benchmark and the listing kit's guard: what a word in a title,
 * bullet or hashtag claims about a garment, and numbers that were never given.
 */
import type { MarketAttr } from "./engines";

export const words = (s: string) => (s.toLowerCase().match(/[a-z0-9%]+/g) ?? []) as string[];

/* ── attribute words: what a word in a title or tag claims about the product ── */

export const GENERIC = new Set(["other", "blend", "sleeve", "neck", "fit", "print", "graphic", "regular", "woven", "motifs", "ethnic", "short", "half", "long", "round", "crew", "high"]);
// Fabric, pattern and colour words make checkable claims; neck/sleeve/fit words are too generic in titles.
const CLAIM_ATTRS: MarketAttr[] = ["fabric", "pattern", "colour"];

export type Vocab = Map<string, { attr: MarketAttr; values: Set<string> }[]>;

/** Word → the attribute values it names, from the catalogue's own value lists. */
export function claimVocab(values: Partial<Record<MarketAttr, string[]>>): Vocab {
  const v: Vocab = new Map();
  for (const attr of CLAIM_ATTRS) {
    for (const value of values[attr] ?? []) {
      for (const w of words(value.replace(/\//g, " "))) {
        if (w.length < 4 || GENERIC.has(w)) continue;
        const list = v.get(w) ?? [];
        const hit = list.find((x) => x.attr === attr);
        if (hit) hit.values.add(value);
        else list.push({ attr, values: new Set([value]) });
        v.set(w, list);
      }
    }
  }
  return v;
}

/** Words in the text that contradict an attribute we know (title says "cotton", fabric is Polyester). */
export function falseClaims(text: string, attrs: Partial<Record<MarketAttr, string>>, vocab: Vocab): string[] {
  const out = new Set<string>();
  // Hashtags glue words together (#cottontshirt): look for vocabulary words inside each token too.
  const tokens = words(text);
  for (const [w, claims] of vocab) {
    if (!tokens.some((t) => t === w || (t.length > w.length && t.includes(w)))) continue;
    for (const c of claims) {
      const known = attrs[c.attr];
      if (known && !c.values.has(known)) out.add(w);
    }
  }
  return [...out];
}

/* ── honesty ── */

/** Numbers as written ("₹1,499" → "1499", "3/4" → "3", "4"). */
export const numbers = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, ""));

/** Numbers in the generated texts that appear nowhere in the prompt the model was given. */
export function inventedNumbers(texts: string[], prompt: string, also: number[] = []): { total: number; invented: string[] } {
  // "3/4 sleeve" comes back as #34Sleeve in a hashtag: a fraction written without its slash is not new
  const allowed = new Set([...numbers(prompt), ...numbers(prompt.replace(/(\d)\/(\d)/g, "$1$2")), ...also.map(String)]);
  const all = texts.flatMap(numbers);
  return { total: all.length, invented: all.filter((n) => !allowed.has(n)) };
}


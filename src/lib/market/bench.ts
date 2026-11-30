/**
 * Market benchmark (Milestone 1): the ruler every later market change is judged by. Pure scoring
 * functions, all decided by code, never by a language model. Inputs are held-out listings from
 * small brands the catalogue never saw (analysis/market.py --holdout-per-cat).
 *
 * What each score is, and what it is NOT:
 *  - price: whether the listing's real price falls inside a suggested band. A real price is what
 *    that seller chose, not the "right" price, so it is also reported for listings with buyers'
 *    ratings (some evidence the price sold). Coverage rewards wide bands, so band width and a
 *    width-free check (real price within ±15% of the band's midpoint) are reported beside it.
 *  - title: share of the segment's demand keywords that are TRUE of the product (its own title
 *    uses them) which a suggested title contains. Plus words that contradict a known attribute.
 *  - hashtags: a proxy. Marketplace listings carry no hashtags, so there is no ground truth for
 *    "what high-demand listings use"; we count tags about this product, false and malformed tags.
 *  - honesty: numbers in the generated text that appear nowhere in what the model was given.
 */
import { MARKET_ATTRS, quantile, type CatalogueCategory, type MarketAttr, type Pricing, type ProductFacts } from "./engines";

export type Tier = "value" | "mid" | "premium";

export interface HeldOut {
  id: string;
  type: string;
  attributes: Partial<Record<MarketAttr, string>>;
  price: number;
  ratings: number;
  tier: Tier;
  segmentKeywords: string[];
  truthKeywords: string[];
}

export const words = (s: string) => (s.toLowerCase().match(/[a-z0-9%]+/g) ?? []) as string[];

/* ── price ── */

export interface PriceScore {
  inside: boolean;
  /** Band width ÷ its midpoint. */
  relWidth: number;
  /** |midpoint − real| ÷ real. */
  ape: number;
  /** Real price within ±15% of the midpoint: judges where the band sits, not how wide it is. */
  centred15: boolean;
}

export function priceScore(band: [number, number], real: number): PriceScore | null {
  const [lo, hi] = [Math.min(...band), Math.max(...band)];
  if (!(lo > 0) || !(real > 0)) return null;
  const mid = (lo + hi) / 2;
  return { inside: real >= lo && real <= hi, relWidth: (hi - lo) / mid, ape: Math.abs(mid - real) / real, centred15: Math.abs(real - mid) <= 0.15 * mid };
}

/* ── attribute words: what a word in a title or tag claims about the product ── */

const GENERIC = new Set(["other", "blend", "sleeve", "neck", "fit", "print", "graphic", "regular", "woven", "motifs", "ethnic", "short", "half", "long", "round", "crew", "high"]);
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
export function falseClaims(text: string, attrs: HeldOut["attributes"], vocab: Vocab): string[] {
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

/* ── title ── */

export interface TitleScore {
  /** Share of true demand keywords the title contains; null when the product has none. */
  recall: number | null;
  falseWords: string[];
  chars: number;
}

export function titleScore(title: string, item: HeldOut, vocab: Vocab): TitleScore {
  const have = new Set(words(title));
  const truth = item.truthKeywords;
  return {
    recall: truth.length ? truth.filter((w) => have.has(w)).length / truth.length : null,
    falseWords: falseClaims(title, item.attributes, vocab),
    chars: title.length,
  };
}

/* ── hashtags (proxy) ── */

export interface TagScore {
  n: number;
  malformed: number;
  /** Tags that name the product truthfully: a true demand keyword, one of its attributes, or its type. */
  onProduct: number;
  falseClaims: number;
}

const NOUNS: Record<string, string[]> = { tshirt: ["tshirt", "tee"], top: ["top", "blouse"], saree: ["saree", "sari"], "kurta-set": ["kurta"] };

export function tagScore(tags: string[], item: HeldOut, vocab: Vocab): TagScore {
  const facts = Object.values(item.attributes).flatMap((v) => words((v ?? "").replace(/\//g, " "))).filter((w) => w.length >= 4 && !GENERIC.has(w));
  const about = [...item.truthKeywords, ...facts, ...(NOUNS[item.type] ?? [])];
  let malformed = 0, onProduct = 0, wrong = 0;
  for (const t of tags) {
    if (!/^#[A-Za-z0-9_]{2,40}$/.test(t)) malformed++;
    const body = t.toLowerCase().replace(/^#/, "");
    // a tag that names the product but claims something false about it is counted as false, not as about it
    if (falseClaims(body, item.attributes, vocab).length) wrong++;
    else if (about.some((w) => body.includes(w))) onProduct++;
  }
  return { n: tags.length, malformed, onProduct, falseClaims: wrong };
}

/* ── honesty ── */

/** Numbers as written ("₹1,499" → "1499", "3/4" → "3", "4"). */
export const numbers = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, ""));

/** Numbers in the generated texts that appear nowhere in the prompt the model was given. */
export function inventedNumbers(texts: string[], prompt: string, also: number[] = []): { total: number; invented: string[] } {
  const allowed = new Set([...numbers(prompt), ...also.map(String)]);
  const all = texts.flatMap(numbers);
  return { total: all.length, invented: all.filter((n) => !allowed.has(n)) };
}

/* ── statistics ── */

/** Small seeded generator (mulberry32) so every rerun gives the same intervals. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/**
 * Mean of xs with a 95% bootstrap interval. With `groups` (one id per value) whole groups are
 * resampled: listings of one brand are alike, so treating them as independent would make the
 * interval too narrow.
 */
export function meanCI(xs: number[], groups?: (string | number)[], n = 10_000, seed = 1): { mean: number; ci: [number, number]; n: number; groups: number } | null {
  if (!xs.length) return null;
  if (groups && groups.length !== xs.length) throw new Error("one group per value");
  const by = new Map<string | number, number[]>();
  xs.forEach((x, i) => {
    const g = groups ? groups[i] : i;
    by.set(g, [...(by.get(g) ?? []), x]);
  });
  const clusters = [...by.values()];
  const r = rng(seed);
  const ms: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0, k = 0;
    for (let j = 0; j < clusters.length; j++) {
      const c = clusters[Math.floor(r() * clusters.length)];
      for (const x of c) s += x;
      k += c.length;
    }
    ms.push(s / k);
  }
  ms.sort((x, y) => x - y);
  return { mean: mean(xs), ci: [ms[Math.floor(0.025 * n)], ms[Math.floor(0.975 * n)]], n: xs.length, groups: clusters.length };
}

/** Paired difference a − b (same items) with a 95% bootstrap interval, resampling groups if given. */
export function pairedDiff(a: number[], b: number[], groups?: (string | number)[], n = 10_000, seed = 2) {
  if (a.length !== b.length) throw new Error("paired samples must have the same length");
  return meanCI(a.map((x, i) => x - b[i]), groups, n, seed);
}

/* ── the engine as it was at Milestone 1, kept only so later versions can be compared with it ── */

/**
 * Milestone 1 pricing: comparables are listings matching at least 2 of the seller's fabric, neck,
 * sleeve, pattern and fit (colour ignored), or the 30 closest when fewer than 15 do. The new
 * fields get neutral values. `npm run market:bench -- --engine v1` reproduces Milestone 1.
 */
export function pricingV1(c: CatalogueCategory, f: ProductFacts): Pricing {
  const COL: Record<MarketAttr, number> = { fabric: 4, neck: 5, sleeve: 6, pattern: 7, fit: 8, colour: 9 };
  const want = (["fabric", "neck", "sleeve", "pattern", "fit"] as const)
    .map((k) => ({ col: COL[k], idx: f.attributes[k] ? c.values[k].indexOf(f.attributes[k]!) : -1 }))
    .filter((w) => w.idx >= 0);
  const matches = (it: number[]) => want.reduce((n, w) => n + (it[w.col] === w.idx ? 1 : 0), 0);
  const need = Math.min(2, want.length);
  let comp = c.items.filter((it) => matches(it) >= need);
  if (comp.length < 15) comp = [...c.items].sort((a, b) => matches(b) - matches(a)).slice(0, 30);
  const cp = comp.map((it) => it[0]);
  const q = (p: number) => Math.round(quantile(cp, p) ?? 0);
  const band: [number, number] = [q(0.4), q(0.6)];
  const cost = f.cost && f.cost > 0 ? f.cost : null;
  const margin = (p: number) => (cost ? Math.round((100 * (p - cost)) / p) : 0);
  const [t1, t2] = c.tier_cuts;
  const floor = cost ? Math.ceil((cost * 10) / 7) : null;
  return {
    comparables: comp.length,
    sampleSize: c.items.length,
    comparablePrice: { p25: q(0.25), median: q(0.5), p75: q(0.75) },
    band,
    marginAtBand: cost ? [margin(band[0]), margin(band[1])] : null,
    floorFor30: floor,
    position: band[1] < t1 ? "value" : band[0] > t2 ? "premium" : "mid",
    categoryMedianDiscount: c.discount.median,
    warning: !cost ? null : floor !== null && band[1] < floor ? "belowFloor" : margin(band[0]) < 30 ? "thin" : null,
    segment: { matched: MARKET_ATTRS.filter((k) => f.attributes[k]), dropped: [] },
    confidence: "medium",
    spread: 0,
    demandPeak: null,
    effects: [],
  };
}

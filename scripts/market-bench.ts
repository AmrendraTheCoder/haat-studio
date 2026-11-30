/**
 * Market benchmark runner (Milestone 1). Three arms on the same held-out listings:
 *   engine      the app's code engines alone (price band, title, hashtags, tier)
 *   grounded    the text AI given the engine's market numbers, as the research report does
 *   ungrounded  the same AI, same prompt, without market numbers: what a general chatbot gives
 *
 * Inputs (both git-ignored, built by analysis/market.py, see docs/market-benchmark.md):
 *   data/market/bench/catalogue-train.json   catalogue WITHOUT the held-out brands
 *   data/market/bench/holdout.json           held-out listings and their scoring keys
 *
 * AI replies are cached in data/market/bench/ai-cache, so a rerun scores the same answers without
 * spending free-tier quota; pass --fresh to ask again. Aggregates (no listing text) are written to
 * docs/mini-project-report/results/market-bench.json; per-listing detail stays in data/.
 *
 *   npm run market:bench [-- --fresh] [-- --limit 40] [-- --engine v1]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { candidate, completeJSON } from "@/lib/llm";
import { hashtags, label, marketPlan, type Catalogue, type MarketAttr, type MarketType } from "@/lib/market/engines";
import { claimVocab, inventedNumbers, meanCI, pairedDiff, priceScore, pricingV1, tagScore, titleScore, type HeldOut, type Tier } from "@/lib/market/bench";

const args = process.argv.slice(2);
const FRESH = args.includes("--fresh");
/** Score only what the cache holds; listings whose batch is not cached count as unanswered. */
const CACHE_ONLY = args.includes("--cache-only");
let misses = 0;
const LIMIT = Number(args[args.indexOf("--limit") + 1]) || Infinity;
const MODEL = process.env.BENCH_MODEL ?? "gemini/gemini-2.5-flash";
/** v1 = the engine as at Milestone 1 (reproduces its results from the cache); current = src/lib/market/engines.ts. */
const ENGINE = args.includes("--engine") ? args[args.indexOf("--engine") + 1] : "current";
const BATCH = 10;
const DIR = "data/market/bench";
const OUT = `docs/mini-project-report/results/market-bench${args.includes("--engine") ? `-${args[args.indexOf("--engine") + 1]}` : ""}.json`;

const cat = JSON.parse(readFileSync(`${DIR}/catalogue-train.json`, "utf8")) as Catalogue;
const hold = JSON.parse(readFileSync(`${DIR}/holdout.json`, "utf8")) as {
  generated: string;
  rule: string;
  categories: Record<string, { held_out_brands: number; listings: { group: number; attributes: HeldOut["attributes"]; price: number; ratings: number; tier: Tier; segment_keywords: string[]; truth_keywords: string[] }[] }>;
};

const items: HeldOut[] = Object.entries(hold.categories).flatMap(([type, c]) =>
  c.listings.slice(0, LIMIT).map((r, i) => ({ id: `${type}-${i}`, type, group: `${type}-${r.group}`, attributes: r.attributes, price: r.price, ratings: r.ratings, tier: r.tier, segmentKeywords: r.segment_keywords, truthKeywords: r.truth_keywords })),
);

const groupOf = new Map(items.map((it) => [it.id, (it as HeldOut & { group: string }).group]));

/* ── arm 1: the engines ── */

const facts = (it: HeldOut) => ({ type: it.type as MarketType, attributes: it.attributes });
const plans = new Map(items.map((it) => [it.id, marketPlan(cat, facts(it), [], ENGINE === "v1" ? pricingV1 : undefined)!]));

/* ── arms 2 and 3: the AI, with and without the engine's numbers ── */

const SYSTEM = `You are a marketplace listing advisor for small Indian clothing sellers.
Answer ONLY with one JSON object. No markdown. Prices are whole Indian rupees.`;

const ASK = `For each product, suggest: a selling price range; a marketplace listing title (under 150 characters, describing only what is stated about the product); 10 to 15 hashtags; the product's price tier among similar listings on Indian marketplaces (value, mid or premium); and one sentence explaining the price.
Return {"products":[{"id":"...","priceMin":0,"priceMax":0,"title":"...","hashtags":["#..."],"tier":"mid","why":"..."}]} with one entry per product, same ids.`;

function describe(it: HeldOut): string {
  const c = cat.categories[it.type as MarketType]!;
  const attrs = (Object.entries(it.attributes) as [MarketAttr, string][]).map(([k, v]) => `${k}: ${label(v)}`).join("; ");
  return `${c.label.replace(/ \(.*\)$/, "")} (sold on ${/Amazon/.test(c.label) ? "Amazon.in" : "Myntra"}). ${attrs}.`;
}

/** The same market facts the research report gives the AI (src/lib/research/build.ts). */
function grounding(it: HeldOut): string {
  const m = plans.get(it.id)!;
  const p = m.pricing;
  return ` Market data (computed in code from ${m.category.listings} listings; use these numbers, never contradict them, do not invent others): comparable listings sell at ₹${p.comparablePrice.p25}–₹${p.comparablePrice.p75} (median ₹${p.comparablePrice.median}); the recommended band is ₹${p.band[0]}–₹${p.band[1]} (${p.position} tier); words in the titles of the best-selling listings: ${[...m.seo.keywordsUsed, ...m.seo.keywordsToConsider].slice(0, 10).join(", ")}; under-supplied: ${m.positioning.underSupplied.slice(0, 3).map((u) => `${u.value} ${u.attribute}`).join(", ") || "none clear"}.`;
}

const block = (it: HeldOut, grounded: boolean) => `- id ${it.id}: ${describe(it)}${grounded ? grounding(it) : ""}`;

const reply = z.object({
  products: z.array(
    z.object({
      id: z.string(),
      priceMin: z.coerce.number(),
      priceMax: z.coerce.number(),
      title: z.string().default(""),
      hashtags: z.array(z.string()).default([]),
      tier: z.string().default(""),
      why: z.string().default(""),
    }),
  ),
});
type Answer = z.infer<typeof reply>["products"][number];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ask(arm: "grounded" | "ungrounded", batch: HeldOut[]): Promise<{ answers: Answer[]; via: string; prompt: string }> {
  const prompt = `${ASK}\n\nProducts:\n${batch.map((it) => block(it, arm === "grounded")).join("\n")}`;
  const key = createHash("sha256").update(MODEL + SYSTEM + prompt).digest("hex").slice(0, 16);
  const file = path.join(DIR, "ai-cache", `${arm}-${key}.json`);
  if (!FRESH && existsSync(file)) return { ...JSON.parse(readFileSync(file, "utf8")), prompt };
  if (CACHE_ONLY) {
    misses++;
    return { answers: [], via: "", prompt };
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const out = await completeJSON(reply, { system: SYSTEM, prompt, maxTokens: 4000, temperature: 0.2 }, [candidate(MODEL)]);
      const saved = { answers: out.data.products, via: out.via };
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(saved));
      await sleep(7000); // free tier: stay under 10 requests a minute
      return { ...saved, prompt };
    } catch (err) {
      const msg = (err as Error).message;
      if (attempt >= 4 || !/429|503|500|timeout|aborted|format/i.test(msg)) throw err;
      console.log(`  ${arm}: retry ${attempt + 1} after: ${msg.slice(0, 120)}`);
      await sleep(30_000 * (attempt + 1));
    }
  }
}

/* ── scoring ── */

type Row = { id: string; type: string; group: string; rated: boolean; arm: string; answered: boolean; inside?: number; relWidth?: number; ape?: number; centred15?: number; tierHit?: number; recall?: number; falseTitle?: number; tags?: number; onProduct?: number; falseTags?: number; malformed?: number; nums?: number; invented?: number; inventedBeyondOwnPrice?: number };

const vocabs = new Map(Object.keys(hold.categories).map((t) => [t, claimVocab(cat.categories[t as MarketType]!.values)]));

function score(arm: string, it: HeldOut, a: { band: [number, number]; title: string; tags: string[]; tier: string; texts?: string[]; prompt?: string } | null): Row {
  const base = { id: it.id, type: it.type, group: groupOf.get(it.id)!, rated: it.ratings > 0, arm };
  if (!a) return { ...base, answered: false };
  const vocab = vocabs.get(it.type)!;
  const p = priceScore(a.band, it.price);
  const t = titleScore(a.title, it, vocab);
  const g = tagScore(a.tags, it, vocab);
  const row: Row = { ...base, answered: Boolean(p), tierHit: a.tier === it.tier ? 1 : 0, recall: t.recall ?? undefined, falseTitle: t.falseWords.length ? 1 : 0, tags: g.n, onProduct: g.n ? g.onProduct / g.n : 0, falseTags: g.falseClaims, malformed: g.malformed };
  if (p) Object.assign(row, { inside: +p.inside, relWidth: p.relWidth, ape: p.ape, centred15: +p.centred15 });
  if (a.texts && a.prompt) {
    const strict = inventedNumbers(a.texts, a.prompt);
    const loose = inventedNumbers(a.texts, a.prompt, a.band);
    Object.assign(row, { nums: strict.total, invented: strict.invented.length ? 1 : 0, inventedBeyondOwnPrice: loose.invented.length ? 1 : 0 });
  }
  return row;
}

const rows: Row[] = [];
const vias = new Set<string>();
for (const it of items) {
  const m = plans.get(it.id)!;
  rows.push(score("engine", it, { band: m.pricing.band, title: m.seo.title, tags: hashtags(facts(it)), tier: m.pricing.position }));
}
for (const arm of ["grounded", "ungrounded"] as const) {
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const { answers, via } = await ask(arm, batch);
    if (via) vias.add(via);
    for (const it of batch) {
      const a = answers.find((x) => x.id === it.id || x.id === `id ${it.id}`);
      // each product is judged against its own block of the prompt plus the shared instructions
      const own = `${ASK}\n${block(it, arm === "grounded")}`;
      rows.push(score(arm, it, a ? { band: [a.priceMin, a.priceMax], title: a.title, tags: a.hashtags, tier: a.tier.toLowerCase().trim(), texts: [a.title, ...a.hashtags, a.why], prompt: own } : null));
    }
    console.log(`${arm} ${Math.min(i + BATCH, items.length)}/${items.length}`);
  }
}

/* ── aggregate ── */

const METRICS = ["inside", "centred15", "ape", "relWidth", "tierHit", "recall", "falseTitle", "onProduct", "falseTags", "malformed", "invented", "inventedBeyondOwnPrice"] as const;
const ARMS = ["engine", "grounded", "ungrounded"];

function summary(sel: (r: Row) => boolean) {
  const out: Record<string, unknown> = {};
  for (const arm of ARMS) {
    const rs = rows.filter((r) => r.arm === arm && sel(r));
    const ok = rs.filter((r) => r.answered);
    out[arm] = {
      listings: rs.length,
      answered: ok.length,
      ...Object.fromEntries(
        METRICS.map((k) => {
          const has = ok.filter((r) => typeof r[k] === "number");
          return [k, meanCI(has.map((r) => r[k] as number), has.map((r) => r.group))];
        }).filter(([, v]) => v),
      ),
    };
  }
  // paired differences on listings every arm answered
  const ids = [...new Set(rows.filter(sel).map((r) => r.id))].filter((id) => ARMS.every((arm) => rows.find((r) => r.id === id && r.arm === arm)?.answered));
  const pick = (arm: string, k: (typeof METRICS)[number]) => ids.map((id) => rows.find((r) => r.id === id && r.arm === arm)![k]);
  const diffs: Record<string, unknown> = {};
  for (const [a, b] of [["engine", "ungrounded"], ["grounded", "ungrounded"], ["grounded", "engine"]]) {
    for (const k of ["inside", "centred15", "ape", "tierHit", "recall", "onProduct"] as const) {
      const xa = pick(a, k), xb = pick(b, k);
      const both = xa.map((x, i) => [x, xb[i], ids[i]] as const).filter(([x, y]) => typeof x === "number" && typeof y === "number");
      diffs[`${a}-${b}.${k}`] = pairedDiff(both.map((p) => p[0] as number), both.map((p) => p[1] as number), both.map((p) => groupOf.get(p[2])!));
    }
  }
  return { arms: out, pairedListings: ids.length, differences: diffs };
}

const result = {
  generated: new Date().toISOString().slice(0, 10),
  engine: ENGINE,
  model: [...vias].join(", "),
  split: { rule: hold.rule, built: hold.generated, listings: items.length, perCategory: Object.fromEntries(Object.entries(hold.categories).map(([k, v]) => [k, { listings: Math.min(v.listings.length, LIMIT), heldOutBrands: v.held_out_brands }])) },
  notes: [
    "inside, centred15, tierHit, falseTitle, invented: share of listings (0-1). ape: mean |band midpoint - real price| / real price. relWidth: band width / midpoint. recall: share of true demand keywords in the title. onProduct: share of hashtags about this product. falseTags, malformed: hashtags per listing.",
    "Real prices are what each seller chose, not the right price: 'rated' repeats every score on listings that have buyers' ratings.",
    "Hashtag scores are a proxy: marketplace listings carry no hashtags to compare with.",
    "invented: listing has at least one number in the AI's text that is not in its prompt; inventedBeyondOwnPrice also allows the AI's own suggested prices.",
    "Engine numbers come from code, so invented numbers do not apply to the engine arm.",
  ],
  all: summary(() => true),
  rated: summary((r) => r.rated),
  byCategory: Object.fromEntries(Object.keys(hold.categories).map((t) => [t, summary((r) => r.type === t)])),
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
writeFileSync(`${DIR}/bench-rows.json`, JSON.stringify(rows));

const f = (x: { mean: number; ci: [number, number] } | undefined, pct = true) => (x ? (pct ? `${(100 * x.mean).toFixed(1)}% [${(100 * x.ci[0]).toFixed(1)}, ${(100 * x.ci[1]).toFixed(1)}]` : `${x.mean.toFixed(2)} [${x.ci[0].toFixed(2)}, ${x.ci[1].toFixed(2)}]`) : "–");
for (const arm of ARMS) {
  const s = result.all.arms[arm] as Record<string, { mean: number; ci: [number, number] }> & { answered: number; listings: number };
  console.log(`\n${arm} (${s.answered}/${s.listings} answered)`);
  for (const k of METRICS) console.log(`  ${k.padEnd(24)} ${f(s[k], !["falseTags", "malformed"].includes(k))}`);
}
console.log(`\nwrote ${OUT}${CACHE_ONLY ? ` (cache only: ${misses} batches not cached)` : ""}`);

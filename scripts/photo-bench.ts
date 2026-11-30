/**
 * Photo-to-attributes benchmark (Milestone 2). For listings whose main photo is already on disk,
 * compares what we read from the photo with the catalogue's attribute labels:
 *   - each attribute from the vision model, against the majority-class baseline (always say the
 *     category's most common value: what a lazy form default would get right);
 *   - colour measured from pixels, against the vision model's colour word and the baseline;
 *   - downstream: the engine's price band from photo attributes vs from the true attributes, on
 *     the held-out listings (whose brands the training catalogue never saw).
 *
 * Inputs (git-ignored, from analysis/market.py --photo-set-out, see docs/market-benchmark.md):
 *   data/market/bench/photos.json, catalogue-train.json, holdout.json
 * Vision replies are cached in data/market/bench/vision-cache; --fresh asks again.
 *
 *   npm run market:photo-bench [-- --limit 20]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { candidate } from "@/lib/llm";
import { attributesFromPhoto, pixelColour, type PhotoAttributes } from "@/lib/market/attributes";
import { meanCI, pairedDiff, priceScore } from "@/lib/market/bench";
import { marketPlan, type Catalogue, type MarketAttr, type MarketType } from "@/lib/market/engines";

const args = process.argv.slice(2);
const FRESH = args.includes("--fresh");
const LIMIT = Number(args[args.indexOf("--limit") + 1]) || Infinity;
const MODEL = process.env.BENCH_VISION_MODEL ?? "gemini/gemini-3.1-flash-lite";
const DIR = "data/market/bench";
const OUT = "docs/mini-project-report/results/photo-bench.json";

const cat = JSON.parse(readFileSync(`${DIR}/catalogue-train.json`, "utf8")) as Catalogue;
const photos = JSON.parse(readFileSync(`${DIR}/photos.json`, "utf8")) as { categories: Record<string, { image: string; attributes: Partial<Record<MarketAttr, string>>; price: number; held_out: boolean }[]> };

type Item = { id: string; type: MarketType; image: string; truth: Partial<Record<MarketAttr, string>>; price: number; heldOut: boolean };
const items: Item[] = Object.entries(photos.categories).flatMap(([type, rows]) =>
  rows.slice(0, LIMIT).map((r, i) => ({ id: `${type}-${i}`, type: type as MarketType, image: path.join("retail", r.image), truth: r.attributes, price: r.price, heldOut: r.held_out })),
);

/** The most common value of each attribute in the training sample: the baseline to beat. */
function majority(type: MarketType, k: MarketAttr): string | null {
  const c = cat.categories[type]!;
  const col = 4 + ["fabric", "neck", "sleeve", "pattern", "fit", "colour"].indexOf(k);
  const counts = new Map<number, number>();
  for (const it of c.items) if (it[col] >= 0 && c.values[k][it[col]] !== "Other") counts.set(it[col], (counts.get(it[col]) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  return best ? c.values[k][best[0]] : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function read(it: Item): Promise<PhotoAttributes | { error: string }> {
  const bytes = readFileSync(it.image);
  const key = createHash("sha256").update(MODEL).update(bytes).digest("hex").slice(0, 16);
  const file = path.join(DIR, "vision-cache", `${key}.json`);
  if (!FRESH && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  for (let attempt = 0; ; attempt++) {
    try {
      const out = await attributesFromPhoto(bytes, cat, [candidate(MODEL)]);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(out));
      await sleep(4500); // free tier: under 15 requests a minute
      return out;
    } catch (err) {
      const msg = (err as Error).message;
      if (attempt >= 3 || !/429|503|500|timeout|aborted|format/i.test(msg)) return { error: msg.slice(0, 200) };
      await sleep(30_000 * (attempt + 1));
    }
  }
}

const ATTRS: MarketAttr[] = ["fabric", "neck", "sleeve", "pattern", "fit"];
type Rec = { id: string; type: MarketType; group: string; ok: boolean; typeHit: number; hits: Partial<Record<string, number>>; given: Partial<Record<string, number>>; base: Partial<Record<string, number>>; dropped: number };
const recs: Rec[] = [];
const downstream: { id: string; truth: ReturnType<typeof priceScore>; photo: ReturnType<typeof priceScore> }[] = [];
const sameish = (a: string, b: string) => {
  const fam: Record<string, string> = { Navy: "Blue", Maroon: "Red", Cream: "White", Beige: "Brown", Olive: "Green", Lavender: "Purple" };
  return (fam[a] ?? a) === (fam[b] ?? b);
};

let n = 0;
for (const it of items) {
  const got = await read(it);
  const colours = cat.categories[it.type]!.values.colour ?? [];
  const pix = await pixelColour(readFileSync(it.image), colours);
  const rec: Rec = { id: it.id, type: it.type, group: it.id, ok: !("error" in got), typeHit: 0, hits: {}, given: {}, base: {}, dropped: 0 };
  for (const k of [...ATTRS, "colour" as const]) {
    const t = it.truth[k];
    if (!t) continue;
    const m = majority(it.type, k);
    rec.base[k] = +(m === t);
  }
  if (it.truth.colour) {
    rec.hits.colourPixels = +(pix.value === it.truth.colour);
    rec.hits.colourPixelsFamily = +(pix.value !== null && sameish(pix.value, it.truth.colour));
    rec.given.colourPixels = +(pix.value !== null);
  }
  if (!("error" in got)) {
    rec.typeHit = +(got.type === it.type);
    rec.dropped = got.dropped.length;
    for (const k of ATTRS) {
      const t = it.truth[k];
      if (!t) continue;
      const said = got.attributes[k];
      rec.given[k] = +(said !== undefined);
      rec.hits[k] = +(said === t); // strict: saying nothing counts as wrong
    }
    if (it.truth.colour && got.modelColour) {
      const word = colours.find((c) => c.toLowerCase() === got.modelColour!.toLowerCase());
      rec.hits.colourModel = +(word === it.truth.colour);
    } else if (it.truth.colour) rec.hits.colourModel = 0;
    if (it.heldOut) {
      const truth = marketPlan(cat, { type: it.type, attributes: it.truth })!;
      // photo attributes, with the seller's type (the form asks for it first); colour is not used by the engine
      const photo = marketPlan(cat, { type: it.type, attributes: got.type === it.type ? got.attributes : {} })!;
      downstream.push({ id: it.id, truth: priceScore(truth.pricing.band, it.price), photo: priceScore(photo.pricing.band, it.price) });
    }
  }
  recs.push(rec);
  if (++n % 25 === 0) console.log(`${n}/${items.length}`);
}

/* ── aggregate ── */

const ci = (xs: (number | undefined)[]) => meanCI(xs.filter((x): x is number => typeof x === "number"));
function summary(rs: Rec[]) {
  const ok = rs.filter((r) => r.ok);
  return {
    photos: rs.length,
    answered: ok.length,
    type: ci(ok.map((r) => r.typeHit)),
    droppedPerPhoto: ci(ok.map((r) => r.dropped)),
    attributes: Object.fromEntries(
      [...ATTRS, "colour" as const].map((k) => [
        k,
        {
          labelled: rs.filter((r) => r.base[k] !== undefined).length,
          ...(k === "colour"
            ? { pixels: ci(rs.map((r) => r.hits.colourPixels)), pixelsSameFamily: ci(rs.map((r) => r.hits.colourPixelsFamily)), visionModel: ci(ok.map((r) => r.hits.colourModel)) }
            : { visionModel: ci(ok.map((r) => r.hits[k])), answeredShare: ci(ok.map((r) => r.given[k])) }),
          majorityBaseline: ci(rs.map((r) => r.base[k])),
        },
      ]),
    ),
  };
}

const down = downstream.filter((d) => d.truth && d.photo);
const result = {
  generated: new Date().toISOString().slice(0, 10),
  model: MODEL,
  notes: [
    "Accuracy is against the catalogue's attribute labels, which are themselves sometimes wrong. Attribute accuracy is strict: saying nothing counts as wrong; answeredShare is how often the model gave an allowed value.",
    "majorityBaseline always answers the category's most common value. colour: pixels is the CIEDE2000 measurement; pixelsSameFamily also accepts Navy for Blue, Maroon for Red and similar.",
    "Listing photos are marketplace photos (often on a model), not the flat photos sellers upload. Kurta sets have no local photos, so they are not measured.",
    "downstream: the engine's price band on held-out listings from the true attributes vs from the photo's attributes.",
  ],
  byCategory: Object.fromEntries(Object.keys(photos.categories).filter((t) => recs.some((r) => r.type === t)).map((t) => [t, summary(recs.filter((r) => r.type === t))])),
  all: summary(recs),
  downstream: {
    listings: down.length,
    insideTruth: ci(down.map((d) => +d.truth!.inside)),
    insidePhoto: ci(down.map((d) => +d.photo!.inside)),
    apeTruth: ci(down.map((d) => d.truth!.ape)),
    apePhoto: ci(down.map((d) => d.photo!.ape)),
    apePhotoMinusTruth: pairedDiff(down.map((d) => d.photo!.ape), down.map((d) => d.truth!.ape)),
  },
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(JSON.stringify({ all: result.all, downstream: result.downstream }, (k, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v), 1));

/**
 * Price benchmark (Milestone 3): the comparables engine, old against new, on the held-out listings
 * of the market benchmark. Code only, no AI calls, so it reruns in seconds.
 *
 *   v1       Milestone 1: at least 2 of 5 attributes match (colour ignored)
 *   current  all known attributes match, letting go of the least price-relevant one at a time
 *
 * Also checks that the new outputs mean something on data the engine never saw:
 *   - confidence: does the band's error shrink from low to medium to high?
 *   - demand peak: do held-out listings with buyers' ratings sit in the peak fifth more than the
 *     one in five expected by chance?
 *   - price effects ("embroidered sells above printed"): does the held-out data agree in direction?
 *
 *   npm run market:price-bench
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { meanCI, pairedDiff, priceScore, pricingV1 } from "@/lib/market/bench";
import { pricing, quantile, type Catalogue, type MarketAttr, type MarketType, type Pricing } from "@/lib/market/engines";

const DIR = "data/market/bench";
const OUT = "docs/mini-project-report/results/price-bench.json";
const cat = JSON.parse(readFileSync(`${DIR}/catalogue-train.json`, "utf8")) as Catalogue;
const hold = JSON.parse(readFileSync(`${DIR}/holdout.json`, "utf8")) as {
  categories: Record<string, { listings: { group: number; attributes: Partial<Record<MarketAttr, string>>; price: number; ratings: number }[] }>;
};

type Row = { id: string; type: string; group: string; rated: boolean; price: number; ratings: number; v1: Pricing; cur: Pricing };
const rows: Row[] = Object.entries(hold.categories).flatMap(([type, c]) =>
  c.listings.map((r, i) => {
    const f = { type: type as MarketType, attributes: r.attributes };
    const cc = cat.categories[type as MarketType]!;
    return { id: `${type}-${i}`, type, group: `${type}-${r.group}`, rated: r.ratings > 0, price: r.price, ratings: r.ratings, v1: pricingV1(cc, f), cur: pricing(cc, f) };
  }),
);

function arms(rs: Row[]) {
  const s = (k: "v1" | "cur") => rs.map((r) => priceScore(r[k].band, r.price)!);
  const a = s("v1"), b = s("cur"), g = rs.map((r) => r.group);
  const m = (xs: number[]) => meanCI(xs, g);
  return {
    listings: rs.length,
    v1: { inside: m(a.map((x) => +x.inside)), centred15: m(a.map((x) => +x.centred15)), ape: m(a.map((x) => x.ape)), relWidth: m(a.map((x) => x.relWidth)), comparablesMedian: quantile(rs.map((r) => r.v1.comparables), 0.5) },
    current: { inside: m(b.map((x) => +x.inside)), centred15: m(b.map((x) => +x.centred15)), ape: m(b.map((x) => x.ape)), relWidth: m(b.map((x) => x.relWidth)), comparablesMedian: quantile(rs.map((r) => r.cur.comparables), 0.5) },
    currentMinusV1: {
      inside: pairedDiff(b.map((x) => +x.inside), a.map((x) => +x.inside), g),
      centred15: pairedDiff(b.map((x) => +x.centred15), a.map((x) => +x.centred15), g),
      ape: pairedDiff(b.map((x) => x.ape), a.map((x) => x.ape), g),
    },
  };
}

/* confidence: error by level */
const byConfidence = Object.fromEntries(
  (["high", "medium", "low"] as const).map((lvl) => {
    const rs = rows.filter((r) => r.cur.confidence === lvl);
    const sc = rs.map((r) => priceScore(r.cur.band, r.price)!);
    return [lvl, { listings: rs.length, ape: meanCI(sc.map((x) => x.ape), rs.map((r) => r.group)), centred15: meanCI(sc.map((x) => +x.centred15), rs.map((r) => r.group)), spreadMedian: quantile(rs.map((r) => r.cur.spread), 0.5) }];
  }),
);

/* demand peak: held-out listings with ratings, weighted by log(1 + ratings) like the catalogue */
const withPeak = rows.filter((r) => r.cur.demandPeak);
const ratedPeak = withPeak.filter((r) => r.rated);
const inPeak = (r: Row) => +(r.price >= r.cur.demandPeak!.range[0] && r.price <= r.cur.demandPeak!.range[1]);
const peak = {
  listingsWithPeak: withPeak.length,
  ratedWithPeak: ratedPeak.length,
  // share of rated held-out listings whose price is in the peak fifth (chance: about 0.2)
  ratedInPeak: meanCI(ratedPeak.map(inPeak), ratedPeak.map((r) => r.group)),
  unratedInPeak: meanCI(withPeak.filter((r) => !r.rated).map(inPeak), withPeak.filter((r) => !r.rated).map((r) => r.group)),
};

/* price effects: same direction in the held-out listings? */
const effectChecks: { type: string; attribute: string; value: string; vs: string; trainSaysHigher: boolean; heldOut: [number, number] | null }[] = [];
const seen = new Set<string>();
for (const r of rows) {
  for (const e of r.cur.effects) {
    const key = `${r.type}|${e.attribute}|${e.value}|${e.vs.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const held = hold.categories[r.type].listings;
    const a = held.filter((h) => h.attributes[e.attribute] === e.value).map((h) => h.price);
    const b = held.filter((h) => h.attributes[e.attribute] === e.vs.value).map((h) => h.price);
    effectChecks.push({ type: r.type, attribute: e.attribute, value: e.value, vs: e.vs.value, trainSaysHigher: e.medianPrice > e.vs.medianPrice, heldOut: a.length >= 5 && b.length >= 5 ? [quantile(a, 0.5)!, quantile(b, 0.5)!] : null });
  }
}
const checkable = effectChecks.filter((e) => e.heldOut);
const agree = checkable.filter((e) => e.trainSaysHigher === e.heldOut![0] > e.heldOut![1]).length;

const result = {
  generated: new Date().toISOString().slice(0, 10),
  notes: [
    "Held-out listings of the market benchmark (whole small brands removed from the catalogue). Intervals resample brands.",
    "ape: mean |band midpoint - real price| / real price (lower is better). centred15: real price within ±15% of the midpoint. inside: within the p40-p60 band.",
    "demandPeak.ratedInPeak: share of held-out listings with buyers' ratings priced inside the engine's peak fifth; chance is about 0.2.",
    "effects: price differences the engine states, checked for direction on held-out listings where both values have at least 5.",
  ],
  all: arms(rows),
  rated: arms(rows.filter((r) => r.rated)),
  byCategory: Object.fromEntries(Object.keys(hold.categories).map((t) => [t, arms(rows.filter((r) => r.type === t))])),
  confidence: {
    counts: Object.fromEntries(Object.entries(byConfidence).map(([k, v]) => [k, v.listings])),
    byLevel: byConfidence,
    // high confidence comes mostly from categories whose prices are narrow, so it is shown per category
    byCategory: Object.fromEntries(Object.keys(hold.categories).map((t) => [t, Object.fromEntries((["high", "medium", "low"] as const).map((l) => [l, rows.filter((r) => r.type === t && r.cur.confidence === l).length]))])),
  },
  segment: { allMatched: rows.filter((r) => r.cur.segment.dropped.length === 0).length, droppedOnlyColour: rows.filter((r) => r.cur.segment.dropped.length && r.cur.segment.dropped.every((d) => d === "colour")).length, wholeCategory: rows.filter((r) => r.cur.segment.matched.length === 0).length },
  demandPeak: peak,
  effects: { stated: effectChecks.length, checkable: checkable.length, sameDirection: agree, checks: checkable },
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
const r3 = (x: unknown) => JSON.stringify(x, (k, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v));
console.log("all", r3(result.all), "\nrated", r3(result.rated.currentMinusV1), "\nconfidence", r3(result.confidence), "\nsegment", r3(result.segment), "\npeak", r3(result.demandPeak), "\neffects", result.effects.stated, result.effects.checkable, result.effects.sameDirection);

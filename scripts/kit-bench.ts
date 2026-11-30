/**
 * Listing kit benchmark (Milestone 4), on held-out listings of the market benchmark.
 *
 *   ai        makeKit(): the text AI writes, the guard checks, one retry, then the template
 *   template  templateKit(): code only
 *   engine    the Milestone 1 engine's title (seo().title)
 *
 * Scored by code: title recall of true demand keywords, titles within the best sellers' usual
 * length, words that contradict a known attribute (in every text of the kit), numbers nobody gave,
 * answers the guard rejected and how often the template had to stand in. Then, on a few listings,
 * the post maker's caption made from the kit: same price, no contradicting words.
 *
 *   npm run market:kit-bench [-- --limit 10] [-- --captions 3]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { candidate } from "@/lib/llm";
import { claimVocab, falseClaims, inventedNumbers, meanCI, titleScore, type HeldOut, type Tier } from "@/lib/market/bench";
import { label, marketPlan, type Catalogue, type MarketType } from "@/lib/market/engines";
import { makeKit, templateKit, type Kit } from "@/lib/market/kit";
import { pricesMentioned, writeCaption } from "@/lib/posts/caption";
import type { Report } from "@/lib/research/schema";

const args = process.argv.slice(2);
const opt = (k: string, d: number) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
const LIMIT = opt("--limit", 10);
const CAPTIONS = opt("--captions", 3);
const MODEL = process.env.BENCH_MODEL ?? "gemini/gemini-2.5-flash";
const DIR = "data/market/bench";
const OUT = "docs/mini-project-report/results/kit-bench.json";

const cat = JSON.parse(readFileSync(`${DIR}/catalogue-train.json`, "utf8")) as Catalogue;
const hold = JSON.parse(readFileSync(`${DIR}/holdout.json`, "utf8")) as {
  categories: Record<string, { listings: { group: number; attributes: HeldOut["attributes"]; price: number; ratings: number; tier: Tier; segment_keywords: string[]; truth_keywords: string[] }[] }>;
};
const items = Object.entries(hold.categories).flatMap(([type, c]) =>
  c.listings.slice(0, LIMIT).map((r, i) => ({ id: `${type}-${i}`, type, group: `${type}-${r.group}`, attributes: r.attributes, price: r.price, ratings: r.ratings, tier: r.tier, segmentKeywords: r.segment_keywords, truthKeywords: r.truth_keywords })),
);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cached<T>(kind: string, key: string, make: () => Promise<T>): Promise<T> {
  const file = path.join(DIR, "kit-cache", `${kind}-${createHash("sha256").update(MODEL + key).digest("hex").slice(0, 16)}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const out = await make();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(out));
  await sleep(7000);
  return out;
}

type Row = { arm: string; group: string; recall?: number; inLength: number; falseWords: number; invented: number; rejected?: number; template?: number };
const rows: Row[] = [];
const captions: { group: string; samePrice: number; falseWords: number }[] = [];

let n = 0;
for (const it of items) {
  const c = cat.categories[it.type as MarketType]!;
  const plan = marketPlan(cat, { type: it.type as MarketType, attributes: it.attributes })!;
  const price = Math.round((plan.pricing.band[0] + plan.pricing.band[1]) / 2);
  const vocab = claimVocab(c.values);
  const style = c.title_style?.chars;
  const given = `${price} ${Object.values(it.attributes).map((v) => label(v ?? "")).join(" ")}`;
  const score = (arm: string, title: string, texts: string[], extra: Partial<Row> = {}) => {
    const t = titleScore(title, it, vocab);
    rows.push({ arm, group: it.group, recall: t.recall ?? undefined, inLength: style ? +(title.length >= style.p25 && title.length <= style.p75) : 0, falseWords: +(falseClaims(texts.join(" \n"), it.attributes, vocab).length > 0), invented: +(inventedNumbers(texts, given).invented.length > 0), ...extra });
  };

  const kit = await cached<Kit>("kit", JSON.stringify([it.type, it.attributes, price]), () => makeKit(plan, c, { price }, "", [candidate(MODEL)]));
  score("ai", kit.title, [kit.title, ...kit.bullets, kit.description, kit.altText, kit.shortName], { rejected: +(kit.rejected.length > 0), template: +(kit.via === "template") });
  const tpl = templateKit(plan, c, { price }, "");
  score("template", tpl.title, [tpl.title, ...tpl.bullets, tpl.description, tpl.altText, tpl.shortName]);
  score("engine", plan.seo.title, [plan.seo.title]);

  if (Number(it.id.split("-").at(-1)) < CAPTIONS && kit.via !== "template") {
    const report = { kit, answers: { shopName: "" }, findings: { audience: { persona: "Shoppers on Instagram", whatTheyValue: ["clear photos"] }, hashtags: { local: [], broad: [], niche: [] } } } as unknown as Report;
    const cap = await cached("caption", JSON.stringify([kit.title, price]), () =>
      writeCaption({ post: { shopName: "", handle: "", product: kit.shortName.slice(0, 40), price, offer: "", cta: "dm" }, category: "tops", tone: "friendly", language: "english" }, report, [candidate(MODEL)]),
    );
    captions.push({ group: it.group, samePrice: +pricesMentioned(cap.caption).every((p) => p === price), falseWords: +(falseClaims(`${cap.caption} ${cap.hashtags.join(" ")}`, it.attributes, vocab).length > 0) });
  }
  if (++n % 10 === 0) console.log(`${n}/${items.length}`);
}

const m = (arm: string, k: keyof Row) => {
  const rs = rows.filter((r) => r.arm === arm && typeof r[k] === "number");
  return meanCI(rs.map((r) => r[k] as number), rs.map((r) => r.group));
};
const result = {
  generated: new Date().toISOString().slice(0, 10),
  model: MODEL,
  listings: items.length,
  notes: [
    "Held-out listings of the market benchmark; price = middle of the engine's band. Intervals resample brands.",
    "recall: share of the segment's true demand keywords in the title. inLength: title between the best-selling quarter's p25 and p75 length. falseWords: any word in the kit contradicting a known fabric, pattern or colour. invented: any number not given.",
    "rejected: the guard rejected at least one AI answer for this listing; template: no AI answer passed, so the template stood in.",
    "captions: the post maker's caption made from the kit: samePrice = every rupee amount equals the kit's price.",
  ],
  arms: Object.fromEntries(["ai", "template", "engine"].map((arm) => [arm, { recall: m(arm, "recall"), inLength: m(arm, "inLength"), falseWords: m(arm, "falseWords"), invented: m(arm, "invented"), ...(arm === "ai" ? { rejected: m(arm, "rejected"), template: m(arm, "template") } : {}) }])),
  captions: { n: captions.length, samePrice: meanCI(captions.map((c) => c.samePrice)), falseWords: meanCI(captions.map((c) => c.falseWords)) },
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, (k, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : k === "notes" ? undefined : v), 1));

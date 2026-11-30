# Market benchmark

The ruler for every change to the market side of Haat Studio (price band, title, hashtags, positioning). It asks one question: for a seller the catalogue has never seen, is our advice closer to the real market than what a general chatbot says?

## Rebuild and rerun

```bash
# 1. Split (needs the retail data, which is never committed): about 1 minute
uv run --python 3.12 python analysis/market.py --retail retail \
  --out data/market/bench/market-train.json \
  --app-out data/market/bench/catalogue-train.json \
  --holdout-per-cat 125 --holdout-out data/market/bench/holdout.json

# 2. Score: about 100 free-tier AI calls the first time, cached after that
npm run market:bench              # --fresh asks the AI again, --limit N per category
npm run market:bench -- --engine v1   # reproduces Milestone 1 from the cache

# Milestone 2: add --photo-set-out data/market/bench/photos.json to step 1, then
npm run market:photo-bench        # one free vision call per photo, cached

# Milestone 3: the comparables engine, v1 against the current one (code only, seconds)
npm run market:price-bench
```

The aggregates go to `docs/mini-project-report/results/market-bench.json` (no listing text). Per-listing rows, the held-out set and the AI cache stay in `data/market/bench/`, which git ignores.

## The split

- **Whole small brands are held out.** A Haat Studio seller is a small brand the catalogue has never seen, so the test brands (at most 50 listings each) are removed from every statistic, keyword list and sample the engines use in that run. This gives 125 listings per category, 500 in all, from 181 brands.
- **At most 5 listings come from one brand,** and each listing has at least 2 known attributes (what a seller would tell us).
- **Intervals resample brands, not listings.** Listings of one brand are near-copies, so the 95% intervals are bootstrap intervals over brands (10,000 resamples).

## The three arms

| Arm | What it is |
|---|---|
| engine | The app's code: `marketPlan()` in `src/lib/market/engines.ts` |
| grounded | Gemini 2.5 Flash given the engine's market numbers, as the research report does today |
| ungrounded | The same model, same prompt, without the market numbers: a general chatbot |

Both AI arms get the same instructions, ten products per request, at temperature 0.2.

## The tasks, all scored by code

| Task | Score | Known weakness |
|---|---|---|
| Price | Real price inside the band; band width; real price within ±15% of the band's midpoint (independent of width); error of the midpoint | A real price is what one seller chose, not the right price. Every score is repeated on listings with buyers' ratings. |
| Tier | Suggested value/mid/premium tier equals the real price's tier | Follows from the price, so not independent of it |
| Title | Share of the segment's demand keywords that are true of the product (its own title uses them) found in the suggested title; titles with a word that contradicts a known fabric, pattern or colour | The segment is all known attributes matching, relaxed until 50 listings: stricter than the engine's own rule, so the ruler does not grade itself. Catalogue attribute labels are sometimes wrong (a "Solid" T-shirt titled "printed"). |
| Hashtags | Share of tags truthfully about the product; false and malformed tags | A proxy: marketplace listings carry no hashtags, so there is no ground truth |
| Honesty | Listings where the AI's text has a number found nowhere in its prompt (strict), and the same allowing its own suggested prices | Engine numbers come from code, so this does not apply to the engine arm |

Not benchmarked yet: festival timing and city advice (no ground truth in this data, see Milestone 5), and the seller's cost (listings do not have one, so margins and the price floor are not tested).

## Milestone 2: attributes from the photo

`npm run market:photo-bench` reads the main photo of each listing that already sits in the retail folder: 125 T-shirts and 125 tops (the held-out listings) and 125 sarees. Kurta sets have no local photos, and downloading more would be new scraping, so they are not measured.

- **What is compared.** Each attribute from the vision model (limited to the catalogue's values) is checked against the catalogue's label, beside a majority-class baseline that always answers the category's most common value. Saying nothing counts as wrong.
- **Colour** is measured from the pixels (`src/lib/market/attributes.ts`: Lab palette, named by Lab hue and lightness, with the backdrop and skin removed).
- **Downstream check:** the engine's price band from the photo's attributes against the band from the true ones, on held-out listings.

**What it found (375 photos, Gemini 3.1 Flash-Lite).**
- Type was right in 95.2% of photos. Neck, sleeve, pattern and fit beat the baseline.
- Fabric did not (13.6% against 38.9%): it cannot be seen, the model stays silent, and silence counts as wrong.
- Colour from pixels was right in 55.0%, the model's own colour word in 76.2%. On photos with a person the model reads colour better than our pixel rules. The app still uses pixels; changing that is an open decision, to be made on a fresh photo set, not this one.
- Pricing from the photo's attributes was as good as from the true ones (midpoint error +0.7 points, CI −4.5 to 6.4).

**Caveats.**
- The colour-naming rules were adjusted once after looking at misses on these same photos (dark and pale shades, skin), so the colour score is optimistic. A fresh photo set is needed for an unbiased number.
- Listing photos are marketplace photos, often on a model, not the flat photos sellers upload.
- The catalogue's labels are sometimes wrong (a T-shirt labelled beige that is green).

## Milestone 3: comparables and confidence

`npm run market:price-bench` compares the Milestone 1 engine (`pricingV1` in `src/lib/market/bench.ts`) with the current one on the same 500 held-out listings.

- **Matching.** The current engine matches every known attribute, colour included. While fewer than 40 listings match, it lets go of the least price-relevant attribute that frees enough listings.
- **Confidence.** It states high, medium or low confidence from how many listings matched and how far their prices spread.
- **Demand peak.** It names the fifth of the price range where demand per listing is highest, only with at least 100 comparables and a lift of at least 1.15.
- **Price effects.** It states price differences between attribute values only where each value has at least 30 listings and the gap is at least 10%.

The benchmark also checks these claims on unseen data:
- whether the error falls as confidence rises;
- whether rated held-out listings sit in the peak fifth more often than the 1 in 5 expected by chance;
- whether stated price effects point the same way in the held-out listings.

## Milestones 4 to 7

| Command | What it checks |
|---|---|
| `npm run market:kit-bench` | The listing kit on 40 held-out listings: title keywords, title length, false claims, invented numbers, guard rejections, and whether the post maker's caption keeps the kit's price |
| `npm run market:geo-bench` | What the selling calendar shows across 30 cities, 4 product types and 12 months, old list against new. No ground truth for regional demand: it does not claim more sales |
| `npm run market:bench` | The whole chatbot comparison again with the current engine (`market-bench-current.json`) |

All benchmark inputs are rebuilt byte-for-byte by `analysis/market.py`: keyword rankings and attribute codes break ties alphabetically, not by Python's per-run set order.

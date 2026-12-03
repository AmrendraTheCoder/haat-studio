# Haat Studio

**Photo, post and plan for small Indian Instagram sellers, on free services only.**

A small seller photographs a garment laid flat. Haat Studio:
- returns the garment worn by a model;
- turns that into a ready-to-post Instagram image with the shop name and ₹ price;
- writes the caption and the marketplace listing;
- says what to charge and when to post, using real marketplace data.

The whole app works in **English or हिन्दी** and costs ₹0 to run.

- **Live app:** [haatstudio.vercel.app](https://haatstudio.vercel.app). Browsing is open; creating photos and reports needs the studio passcode.
- **Source:** [github.com/AmrendraTheCoder/haat-studio](https://github.com/AmrendraTheCoder/haat-studio)

| | |
|---|---|
| **Project** | Garment-to-Model Virtual Try-On for Small Online Sellers. Mini project, B.Tech. fifth semester, 2026–27 |
| **Team** | Amrendra Vikram Singh (24UEC092) · Avirat Kaushik (24UCS235) |
| **Guide** | Dr. Nishant Gupta |
| **Institute** | The LNM Institute of Information Technology, Jaipur |

---

## Contents

**About the project:** [The problem](#the-problem) · [What it does](#what-it-does) · [What we built](#what-we-built-and-what-we-didnt) · [How it works](#how-it-works) · [Fine-tuning](#fine-tuning-the-try-on-model-with-lora) · [Market engines](#market-engines) · [Results](#results) · [Limitations](#limitations) · [What's next](#whats-next)

**Running it:** [Quick start](#quick-start) · [Keys](#keys-and-the-env-file) · [Commands](#commands) · [Pages and API](#pages-and-api) · [Structure](#project-structure) · [Testing without a GPU](#testing-without-a-gpu-token) · [Deployment](#deployment) · [Troubleshooting](#troubleshooting) · [Licensing](#licensing) · [Further reading](#further-reading)

---

## The problem

India has millions of small clothing sellers on Instagram and WhatsApp: home boutiques, resellers and local makers. They compete with brands that have photoshoots, designers and marketing teams. A small seller usually has:

- **flat photos** of the product, often taken on a bed or a hanger. Buyers trust a garment more when they see it worn;
- **no budget** for a model shoot or a designer;
- **no data** on what to charge, which words buyers search for, or when demand peaks.

## What it does

*Example: Priya runs a kurti business from home in Jaipur.*

| Step | Tool | What happens |
|---|---|---|
| 1 | **Try-on studio** | Priya uploads a photo of the garment and picks a model. About 15–30 s later she has the garment on the model, with a before/after slider. The photo comes in Instagram's post, square and story sizes. She can use the **Standard** AI (FASHN VTON 1.5) or the **Haat-tuned** AI (with our LoRA adapter). Five automatic checks run before any photo is shown. |
| 2 | **Post maker** | The shop name, price, MRP and offer are drawn on the photo as real text. There are 6 layouts, 7 colour palettes, 3 sizes and a 5-slide carousel downloaded as a .zip. The caption and hashtags come in English, Hinglish or हिन्दी. |
| 3 | **Market research** | Ten questions about the shop give a report. Code calculates the profit per piece, a **price band from real listings**, an **SEO listing title**, hashtags, positioning and a **selling calendar for her state**. The AI writes the advice around those numbers. |
| 4 | **Listing kit and sales log** | Ready-to-paste text for a marketplace listing: title, bullet points, description, alt text, size and care lines. A sales log then compares her own prices with the market band. |

The garment's type, details and colour can be read from the photo. Colour is measured from the pixels; the AI only picks the other details from a fixed list.

## What we built and what we didn't

We did **not** build the try-on model or the text models. We built everything that makes them usable, and we adapted the try-on model itself.

| Not ours (open models, free tiers) | Ours |
|---|---|
| **FASHN VTON 1.5** (Apache-2.0): a 972M-parameter diffusion transformer that generates directly in pixel space at 864×576, run on Hugging Face ZeroGPU | **Training code for FASHN.** FASHN released only inference code. We reconstructed the training objective and confirmed it: the released model's loss is 863× lower under our version than under the opposite one |
| **Llama 3.3 70B** (Groq) and **Gemini 2.5 Flash** (Google), free text AI | **A LoRA adapter** for FASHN, trained and evaluated with statistics (see [Fine-tuning](#fine-tuning-the-try-on-model-with-lora)) |
| | **The serving layer:** a content-addressed cache, sharing of identical jobs, a GPU lock, an engine chain with fallback copies, and a quota meter that learns the hidden daily run limit |
| | **Output guardrails:** five checks on every photo, including a colour check in CIEDE2000 |
| | **Market engines** built from about 280,000 marketplace listings: price band, SEO title, hashtags, positioning and a sourced festival calendar |
| | **The app:** studio, post maker, research report, listing kit, sales log, Hindi translation and accessibility |
| | **Benchmarks** for every claim, in `scripts/*-bench.ts`, with results in [`docs/mini-project-report/results/`](docs/mini-project-report/results/) |

Two rules apply throughout:
- **Numbers come from code, never from a language model.** Prices, margins, dates, titles and hashtags are calculated. The AI only writes text, and a code check rejects any text that quotes a number it wasn't given.
- **Never show an invented result.** Template fallbacks are labelled. Test-engine output can't be featured. Empty landing-page slots say they're empty.

---

## How it works

### One try-on

```
browser ──multipart──▶ POST /api/tryon               passcode checked first
                          │
                          ├─ prepareImage    upright · transparency → white · ≤1536 px · GPS/EXIF removed
                          │
                          └─ studio.start    the only place a try-on can happen
                               1. result cache        same inputs → saved image, no GPU
                               2. in-flight sharing   a double-click joins the running job
                               3. GPU lock            one job at a time; the free quota is shared
                               4. engine chain        try each engine, keep every error
                                     ├─ fashn-space   FASHN on Hugging Face ZeroGPU (+ public copies when its queue is full)
                                     └─ local-lora    FASHN + our LoRA adapter on this computer (Haat-tuned)
                               5. quality checks      blank / unchanged → reject; colour / shape / face → warning
                                      │
browser ◀──NDJSON progress──  queued → running → checked → saved   (data/results/<key>/, or Vercel Blob)
```

- **The cache key is the request.** It is a SHA-256 hash of both prepared images and the settings, seed included. Asking again costs no GPU time. *Another variation* uses a new seed.
- **Live progress.** Progress streams as one JSON event per line, timestamped by the server. The live panel is computed from those events, never from timers.
- **Quota.** A free Hugging Face account gets 5 minutes of GPU time a day plus a hidden run limit, and each call reserves 60 s up front. The meter learns the run limit from Hugging Face's refusal message. A refusal becomes one plain sentence with the refill time.

### The five output checks

These run on thumbnails, with no GPU (`src/lib/tryon/quality.ts`).

| Check | What it catches | Effect |
|---|---|---|
| Blank | The image is one flat colour | reject |
| Unchanged | The model photo came back as it was | reject |
| Colour | The garment's colours aren't in the result: CIEDE2000 palette distance > 12 and a different colour family, or the old outfit is still showing | warning |
| Shape | The aspect ratio is more than 8% off the model photo's | warning |
| Face | The head area changed | warning |

A rejected photo falls through to the next engine. A warning is shown to the seller. On 10 real generations the checks flagged exactly the 3 real failures and none of the 7 good photos.

### Text AI

```
caption · research · listing kit · photo attributes
          │
          ▼
   completeJSON(schema)        the only text-AI call site
     → Groq (Llama 3.3 70B) → Gemini 2.5 Flash → labelled template
     · the reply must parse as JSON and match a zod schema, or the next provider is tried
     · a caption quoting a ₹ amount the seller didn't give is rejected
     · hashtags stay in Roman letters, even for Hindi captions
```

**Post text is drawn by code on a canvas** (`src/lib/posts/render.ts`), never by an image model. It is always spelled right, and it never covers the garment.

---

## Fine-tuning the try-on model with LoRA

FASHN VTON 1.5 was trained mostly on Western clothes, and its authors released no training code. The `ml/` folder ([ml/README.md](ml/README.md)) adds what was missing:

1. **The training objective, reconstructed.** It is a rectified-flow loss: predict *image − noise*, the velocity of the straight path from noise to image. Two checks confirm it:
   - a small model trained with our loss is sampled correctly by FASHN's unmodified sampler;
   - the released weights have an 863× lower loss under this convention than under the opposite one.
2. **Training pairs.** `build_pairs.py` turns retail listings into pairs of a person wearing the product and the same garment alone. It uses FASHN's own pose estimator, with a rejection rule for each failure we saw: back views, close-ups, multiple people, crops and similar. Train and validation sets are split by product family, so the same garment never appears in both; the overlap is checked and must be zero.
3. **LoRA adapters** on the 8 double-stream and 16 single-stream transformer blocks:
   - **96 adapters**, one on each attention and feed-forward matrix;
   - rank 16, α 16;
   - **9.83M trainable parameters**, which is 1.01% of the model, saved as a 37.5 MB file.

   The base weights stay frozen. Each adapter starts at zero, so training begins exactly at FASHN.
4. **Why LoRA and not full fine-tuning?** At half resolution, training state needs **2.10 GB with LoRA against 15.7 GB for a full fine-tune**. Only free 16 GB GPUs were available.
5. **The claim rule.** We report "improved" only when the paired bootstrap 95% confidence interval excludes zero **and** the Wilcoxon signed-rank test gives p < 0.05. Everything else is reported as "no clear change".

### Results on unseen garments

`laptop-v1` was trained on a laptop GPU (Apple MPS) at half resolution, on 187 Amazon pairs for 300 steps. It was evaluated on held-out garments, with the same noise and seed for both models.

| Metric | Base FASHN | + LoRA | Change, 95% CI | Wilcoxon p | Verdict |
|---|---|---|---|---|---|
| Denoising error (n = 28) | 0.0239 | 0.0214 | −10.2% [−0.0034, −0.0016] | < 0.001 | **improved** |
| PSNR (n = 12) | 15.82 dB | 18.40 dB | +2.58 dB [0.88, 4.41] | 0.034 | **improved** |
| SSIM (n = 12) | 0.769 | 0.805 | +0.037 [0.017, 0.059] | 0.007 | **improved** |
| Pose drift | | | −55% | 0.0005 | **improved** |
| Garment-pixel L1 | 0.208 | 0.198 | CI crosses 0 | 0.23 | no clear change |
| Colour ΔE2000 | | | CI crosses 0 | 0.09 | no clear change |

The same setup was repeated at **full resolution on a free Kaggle T4** (`indian-v2`, [results](docs/mini-project-report/results/lora_comparison_fullres.json)):
- denoising error improved by −1.43% (p = 0.001);
- PSNR, SSIM and garment L1 showed no clear change;
- it cost 53.4 s per step and 11.2 GB peak memory, 4.45 GPU-hours in total.

Conclusion: on the same small set of pairs, more resolution adds little. **The limit is the amount of data, not resolution.**

The adapter runs in the app as the **Haat-tuned** engine (`local-lora`). It uses the seller's own computer, takes about a minute per photo on an 8 GB Mac and spends no shared quota. Its results get their own cache keys and a badge.

---

## Market engines

`analysis/market.py` analyses a catalogue of about 280,000 public listings: T-shirts and tops from Amazon.in, sarees and kurta sets from Myntra. **Demand** is measured as log(1 + number of ratings), so a single bestseller can't dominate. `src/lib/market/` is a line-by-line TypeScript port of the analysis, run inside the app on a compact numbers-only sample.

| Engine | What it gives | How |
|---|---|---|
| **Price band** | A recommended ₹ band, the margin at the seller's cost, a floor that keeps a 30% margin, the tier, and a confidence level | Comparable listings that share all the seller's attributes, relaxed one attribute at a time until 40 match; the band is the 40th–60th price percentile |
| **SEO title** | A listing title, its length against the bestsellers' median, and high-demand words to add *only if true* | Built only from the seller's real attributes, in the order buyers search, using words ranked by the demand of the listings that use them |
| **Hashtags** | Product, category, city and occasion tags | From the same attributes and keywords, plus the seller's city |
| **Positioning** | Where the product sits against similar listings | Attribute lift: share of demand ÷ share of listings |
| **GEO calendar** | Festivals and wedding seasons for the seller's state and wear type, each with a "list by" date | City → state; sources: the DoPT holiday list, published muhurat lists, IMD seasons and fixed dates. *GEO here means geography, not "generative engine optimisation".* |

The AI writing the report is given these numbers and told not to contradict them.

---

## Results

Every number below comes from a script in `scripts/` and a file in [`docs/mini-project-report/results/`](docs/mini-project-report/results/).

**Market benchmark.** 500 listings from brands the catalogue had never seen. Our engine compared with the same AI used as a plain chatbot (Gemini 2.5 Flash without our data).

| | Engine (code) | Chatbot |
|---|---|---|
| Mean error of the band's midpoint vs the real price | **51.4%** | 65.9% |
| Band width relative to its midpoint | **24.5%** | 58.3% |
| Real price falls inside the band | 16.0% | 33.8%, from a band more than twice as wide |
| Hashtags that are about this product | **57.2%** | 46.0% |
| Listings with a number the AI invented | **0%** (code) | 3.4% |

The confidence label tracks how accurate the band is: on high-confidence bands the midpoint error is 13.9% (115 listings); on medium-confidence bands it is 62.6% (385). On the subset of listings with buyer ratings the engine's advantage isn't significant, and we report that.

**Other benchmarks**

| Benchmark | Result |
|---|---|
| Listing kit, 40 held-out listings | 0 false claims, 0 invented numbers |
| Selling calendar, 30 cities × 4 types × 12 months = 1,440 reports | Reports with no dates: 66.7% → **11.5%**. Dates from the wrong region: 18.6% → **0%**. Every date has a source |
| Reading attributes from a photo, 375 photos | Garment type 95.2%. Sleeve 80.3% (baseline 62.1%). Fabric 13.6%, worse than the 38.9% baseline, so the seller always confirms it. Colour: 55.0% measured from pixels (64.2% counting near shades such as navy for blue) and 76.2% from the AI, against an 18.8% baseline |
| Output guardrails, 10 real generations | Flagged all 3 real failures and none of the 7 good photos |
| First try-on baseline, 26 Oct 2026 | Tops scored 28–30 out of 30; a skirt on a model wearing a dress failed, so the app now matches models to garment types ([report](docs/eval-2026-10-26-baseline.md)) |

**Tests:** 270 app tests (vitest, no network) and 12 ML tests (pytest, a tiny model, no weights). Typecheck and lint are clean.

---

## Limitations

- **Garments.** Tops work best. A bottom needs a model wearing separates. Sarees and lehengas are beyond the base model.
- **Resolution.** The model generates at 864×576, so the larger Instagram sizes are upscaled.
- **The LoRA adapter** was trained on 187 Amazon pairs. Its image metrics rest on 12 generated images per model, because generations are limited by the free GPU.
- **Free GPU.** It allows only a handful of photos per day per account.
- **Market data** is a snapshot from October 2026. There is no regional sales data, so the calendar says *when* demand is likely, not how much more will sell.
- **No user accounts.** The passcode is shared, and the sales log isn't private between sellers.
- **Hindi wording** hasn't been reviewed by a native speaker. No real seller has tested the post maker yet, so we make no claim that it increases sales.
- **Licensing.** FASHN's human parser is licensed for research only, so this is a research demo, not a commercial product.

## What's next

1. Train on Indian ethnic wear. A set of kurta, kurta-set and saree pairs has been collected from Myntra for this.
2. Stronger data filters, for example against multipacks, banners and listings that show the wrong garment.
3. Compare adapter variants (rank, targets), then a partial unfreeze, adopted only if it passes the same claim rule.
4. Host the tuned model on a free GPU Space so the live site can offer it.
5. User accounts, and testing with real sellers.

---

## Quick start

**You need** Node.js 22 or newer and git. Python 3.12 is needed only for `ml/`.

```bash
git clone https://github.com/AmrendraTheCoder/haat-studio.git
cd haat-studio
./run.sh
```

The first run creates `.env` and says which keys are missing. Add them (see [Keys](#keys-and-the-env-file)) and run `./run.sh` again. The app opens at **<http://localhost:3100>**.

`./run.sh` does the following, and every step is safe to repeat:
1. checks the Node version;
2. installs packages with `npm ci`;
3. creates `.env`;
4. downloads the preset model photos and sample garments (`npm run setup`);
5. runs the tests, typecheck and lint;
6. starts the app on port 3100.

Options: `--no-checks` (faster start), `--prod` (production build with the standalone server), `--check` (install and verify only), `--clean` (delete build output and caches, never data, keys or `ml/`), `--zip` (a clean copy of the committed code as `../haat-studio-<date>.zip`), `PORT=3300 ./run.sh`.

<details>
<summary>Doing it by hand</summary>

```bash
npm ci
cp .env.example .env         # then fill in your keys
npm run setup                # preset photos and sample garments
npm test
npm run dev -- --port 3100
```
</details>

## Keys and the `.env` file

All config lives in one gitignored file, `.env`, copied from [`.env.example`](.env.example). Every key is free and needs no card.

| Key | Needed? | What it unlocks |
|---|---|---|
| `HF_TOKEN` | **Yes**, for try-ons ([get one](https://huggingface.co/settings/tokens), read access) | Try-ons on Hugging Face's free GPU. Anonymous calls are refused |
| `GROQ_API_KEY` / `GEMINI_API_KEY` | One recommended | AI captions, research, listing kit and reading attributes from photos. Without one, labelled templates are used |
| `STUDIO_PASSCODE` | **Yes on a public link** | Every creating route asks for it, so strangers can't spend the quota |
| `TRYON_ENGINES` | Optional, default `fashn-space` | Engine order. Add `local-lora` to offer Haat-tuned (needs `ml/` set up); `echo` is a test engine |
| `MARKET_FILE` | Optional | Catalogue used by the market engines. Without it, that step of the questionnaire is switched off |
| `DATA_DIR` | Optional, default `data` | Where results, reports and the quota ledger are saved |
| `BLOB_READ_WRITE_TOKEN` | On Vercel | Stores results in Vercel Blob, shared by every server instance |

The full list with comments is in `.env.example`. Without any keys the app still runs: everything except new photos works, and the app says so up front.

## Commands

| Command | Network | What it does |
|---|---|---|
| `npm run dev` | – | Development server (add `-- --port 3100` if 3000 is busy) |
| `npm test` | No | 270 unit tests: engine chain, cache, guardrails, colour, quota maths, market engines, calendar, captions, passcode, translations |
| `npm run typecheck` · `npm run lint` | No | TypeScript (including "every English string has a Hindi one") and ESLint |
| `npm run setup` | Yes | Downloads the preset models and sample garments into `public/` |
| `npm run engine:check` | Yes | Checks the token, the GPU Space status and its API. Uses no quota |
| `npm run llm:check` | Yes | Which text-AI providers are answering |
| `npm run eval` | Yes, **spends GPU quota** | Real generations for every sample garment, written to a report for scoring |
| `npm run market:bench` · `:photo-bench` · `:price-bench` · `:kit-bench` · `:geo-bench` | Some | The benchmarks in [Results](#results). Need the retail data, which isn't in the repo |
| `npm run build` then `npm run start:standalone` | – | Production build and server |
| `cd ml && .venv/bin/python -m pytest -q tests` | No | 12 ML tests on a tiny model |

## Pages and API

| Page | What it does |
|---|---|
| `/` | Landing page |
| `/studio` | The three steps: **Product → Model → Photo**. `?r=<key>` reconnects to a job or result |
| `/studio/post?r=<key>` | Post maker: 6 layouts, 7 palettes, 3 sizes, carousel, caption |
| `/research`, `/research/<id>` | Questionnaire and saved report (price band, SEO title, calendar, listing kit, sales log) |
| `/library` | Recent photos |
| `/help`, `/design` | Help, and how the app is designed |

| API | Method | What it does (🔒 = passcode) |
|---|---|---|
| `/api/tryon` | POST 🔒 | Start a try-on; streams progress |
| `/api/tryon/[key]` | GET | Reconnect to a running job, or get its saved result |
| `/api/results`, `/api/results/[key]/[file]` | GET | Recent results; `result.png`, the inputs, and the post, square and story exports |
| `/api/caption` | POST 🔒 | Write a caption |
| `/api/research`, `/api/research/[id]` | POST 🔒 / GET | Create or read a report |
| `/api/research/[id]/kit` | POST 🔒 | Listing kit |
| `/api/research/[id]/sales` | GET · POST · DELETE 🔒 | Sales log (reading needs the passcode too) |
| `/api/market/attributes` | POST 🔒 | Read type, details and colour from a garment photo |
| `/api/product/[key]` | GET · PUT 🔒 | The product record: linked report and post draft |
| `/api/quota` | GET | Free GPU quota left today |
| `/api/featured` | GET / POST | Featured photos (POST only with `CURATION=on`) |

## Project structure

```
src/
  app/                  pages and API routes (Next.js 16 App Router)
  components/           site, studio, posts, research, shared UI
  lib/
    tryon/              studio.ts (cache → sharing → lock → engines), fashn-space.ts, local-lora.ts,
                        image.ts, quality.ts + colour.ts (guardrails, CIEDE2000), store.ts, quota-ledger.ts
    llm/                completeJSON: provider chain + JSON validation
    market/             price band, SEO title, hashtags, positioning, calendar, listing kit, sales log
    posts/              post spec, canvas renderer, carousel zip, captions
    research/           questionnaire schema, report builder (maths and dates in code)
    product/            product record (report + post draft under one photo key)
    i18n/               English + Hindi dictionaries
    guard.ts · quota.ts · blob.ts · env.ts
analysis/market.py      catalogue analysis → the market engines' numbers
ml/                     Python: FASHN training code, LoRA, data pipeline, evaluation (ml/README.md)
scripts/                setup, checks, eval, benchmarks
tests/                  vitest, no network
docs/                   report sources and results, UX docs, model report, deploy guides
```

**Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, zod, sharp, @gradio/client, Vercel Blob, vitest. ML: PyTorch, safetensors, FASHN's `fashn-vton` package.

**Not committed:** `.env`, `data/`, `retail/`, `public/presets/`, `public/samples/`, model weights and training runs. `npm run setup` recreates the photo folders.

## Testing without a GPU token

`TRYON_ENGINES=echo` uses a test engine. It goes through the same queue and progress events and returns the model photo **unchanged**, labelled "test engine" everywhere.

```bash
TRYON_ENGINES=echo DATA_DIR=/tmp/haat-test npm run dev
TRYON_ENGINES=echo ECHO_FAIL=quota DATA_DIR=/tmp/haat-test npm run dev   # quota-spent screens
TRYON_ENGINES=echo ECHO_FAIL=error DATA_DIR=/tmp/haat-test npm run dev   # error screens
```

## Deployment

The try-on runs on Hugging Face's GPUs, so the web server needs only a small CPU.

- **Vercel** (the live site): `vercel --prod`. Set `HF_TOKEN`, a text-AI key and `STUDIO_PASSCODE`, and connect a Vercel Blob store so every instance sees the same results. The listings catalogue isn't part of the deploy: upload it to the same store with `npm run market:upload`, or the price band, title and listing kit stay off. See [docs/deploy-vercel.md](docs/deploy-vercel.md).
- **Docker / Hugging Face Space:** the [`Dockerfile`](Dockerfile) serves on port 7860 and saves to `/data`. See [docs/deploy.md](docs/deploy.md).
- **Laptop:** `./run.sh`, or `./run.sh --prod`. This is the only option that offers Haat-tuned, since it needs the local ML setup.

## Troubleshooting

| Problem | Fix |
|---|---|
| Port 3100 in use | Stop the other server, or `PORT=3300 ./run.sh` |
| "exceeded your ZeroGPU runs limit" | `HF_TOKEN` is missing or wrong, or today's free quota is spent; the meter shows when it refills |
| "This application is currently busy" | FASHN's public queue is full. The app moves to public copies automatically; try again later if all are full |
| Captions say "Template" | No working text-AI key. Add one, then run `npm run llm:check` |
| Haat-tuned is greyed out | Add `local-lora` to `TRYON_ENGINES` and set up `ml/` (see [ml/README.md](ml/README.md)) |

## Licensing

- This project's code: [Apache-2.0](LICENSE). FASHN VTON 1.5 code and weights: Apache-2.0.
- FASHN's default pipeline loads a human parser licensed for **non-commercial research only**. A commercial launch would need it replaced.
- Sixteen model photos (`public/presets/ai-*.jpg`) were made with an image model for this studio. They show no real person, are committed, and are labelled "AI-made model" wherever they are offered.
- The other preset model photos and the sample garments come from FASHN's Space examples and public product pages. `npm run setup` downloads them; this repository doesn't redistribute them.
- The retail catalogue (Amazon.in and Myntra, collected from public pages in October 2026) is used only for academic analysis. It isn't committed; only aggregate results appear in the repository and report.

## Further reading

- [docs/project-summary.md](docs/project-summary.md): plain-language overview
- [docs/model-report.md](docs/model-report.md) and [ml/README.md](ml/README.md): how FASHN works, and the fine-tuning
- [docs/market-benchmark.md](docs/market-benchmark.md): benchmark method and known weaknesses
- [docs/ux/](docs/ux/README.md): users, journeys, design system, usability testing, accessibility
- [docs/eval-2026-10-26-baseline.md](docs/eval-2026-10-26-baseline.md): the first scored try-on results
- [docs/mini-project-report/](docs/mini-project-report/): the report sources and every result file

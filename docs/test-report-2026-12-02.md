# Haat Studio: full test run, 2 December 2026

Everything was run on this laptop (a production build) and on the live site
(haatstudio.vercel.app, branch `main`). Six faults were found and fixed. The fixes are on `main`
(`1073895`, `165c64e`) and were checked again on the live site.

## 1. Verdict

| Part | Laptop | Live site |
|---|---|---|
| Try-on photo | Works. One real photo made in 42 s | Pages and saved photos work. **No new photo made** (needs the passcode) |
| Post maker and carousel | Works | Works |
| Market research report | Works | Form loads with real listings on. **No report made** (needs the passcode) |
| Listing kit, sales log | Works | Not run (needs the passcode) |
| Library, help, Hindi, phone width | Works | Works |
| Locks on creating routes | No passcode set on the laptop | All five answer 401 without the passcode |

## 2. Automated checks

| Check | Result |
|---|---|
| Type check | clean |
| Lint | clean |
| App tests | 270 passed (was 266; 4 added for today's fixes) |
| Training-kit tests | 12 passed |
| Production build | builds and starts |
| Try-on engine check | token valid, FASHN Space running, API shape unchanged. Used no GPU |
| Text AI check | Gemini 2.5 Flash answers in about 1 s. Groq has no key, so it is skipped |
| Price benchmark rerun | same as the report: 33.0% of rated listings in the demand peak, 19 of 26 price effects agree |
| Calendar benchmark rerun | same as the report |

## 3. What was done by hand in the browser (laptop, production build)

**Try-on.** Sample garment (navy crop top) → model → review → create. The photo came back in 42 s
(11 s of it in the queue). Four checks passed and one warned ("parts of the old outfit may still
show"), which is the check doing its job. The free quota went from 8 to 7 photos.

**Post maker.** All 6 templates at all 3 sizes drew (18 of 18). Single download gave a PNG. The
carousel made 5 slides and the .zip held 5 PNG files. The AI caption kept the price (₹899) and the
discount (25%). After a reload the draft came back.

**Research.** "Fill from a photo" read the garment as: women's top, square neck, puff sleeve,
embroidered, slim, navy. The report came in 11 s with a price band of ₹441–₹689, medium
confidence, from 53 comparable listings, with the selling calendar for Rajasthan.

**Listing kit.** Made a title, bullets, description, alt text, sizes and care.

**Sales log.** Three entries added; the summary read "3 listed, 2 sold" and placed each against
the band. It did not compare inside and outside the band, because there were fewer than 5 of each.

**Every page** at 1280 px and 375 px, in English and Hindi: no sideways scroll, no broken image,
no console error, no text under 11 px.

## 4. Faults found and fixed

| # | Fault | Where | Fix |
|---|---|---|---|
| 1 | **The live site had no listings data.** The data folder is not deployed, so the price band, listing title and listing kit were switched off there. The local production start had the same fault | Live and laptop | The site reads the numbers-only catalogue from its private store. Uploaded with `npm run market:upload`. Live site now shows "2,58,860 real marketplace listings" |
| 2 | **The kit's checker rejected "navy blue" for a navy garment** and threw away good AI answers; the kit fell back to the plain template | Both | The family word of a shade is allowed (navy → blue, maroon → red, and four more). Another colour is still rejected |
| 3 | **One product's listing kit could be attached to another photo.** Opening the post maker for photo B after making a report for photo A put A's name and price on B | Both | A report links to one photo only. Another photo can still use it for captions, but not its kit |
| 4 | A report started from a photo's "Listing" step was not tied to that photo | Both | The photo key is carried into the research form and linked when the report is made |
| 5 | **The Library page raised a hidden error on the live site.** The server wrote dates in UTC and the browser in Indian time | Live only | Dates are written in Indian time on both sides |
| 6 | Small rule breaks: the sales log's Add button was disabled with no reason shown; four controls were 40 px tall (the rule is 44 px); product type names stayed in English in Hindi | Both | Reason shown; 44 px; names translated |

The research AI also told the seller to write "100% breathable cotton", a claim the seller never
made. The AI's instructions now forbid that. This is an instruction, not a check in code, so it can
still happen.

## 5. Not tested, and why

- **A new photo, a report and a kit on the live site.** These need the studio passcode, and typing
  a password into a live site is a step for you. Each of them works on the laptop with the same code.
- **A real phone.** Only a 375 px window was used.
- **Sharing several slides from a phone.** It needs a phone's share sheet.
- **The Haat-tuned AI.** On this laptop the studio says it is not available. That part belongs to
  the model work and was not changed.
- **Hindi wording** has still not been read by a native speaker.
- **Sellers.** No seller has used the app. The seller test in `docs/seller-test-kit.md` is not run.

## 6. Things to know

- **The catalogue upload.** The file put in the private store holds numbers only (prices, rating
  counts, attribute codes): no titles, brands, links or photos. It is not in the public repository.
  To take it out again: `npm run market:upload -- --remove`. Run the upload again whenever the
  catalogue is rebuilt.
- **Test data left on this laptop:** one new photo (navy crop top), two research reports and three
  sales entries on the first of them. Nothing was written to the live site's data except the
  catalogue file.
- **The live site's free quota is small:** it shows 3 photos a day, learned from where Hugging Face
  stopped it. The laptop shows 8.
- **The AI's price advice can differ from the code's band.** In the test report the AI wrote
  "₹599–₹799" while the code's band was ₹441–₹689. The band from code is the one to trust; the
  report labels which is which.
- **The post maker does not keep the caption** after a reload. The rest of the draft is kept.
- **A commit from the model side arrived during the run** (`f96e4cd`: a full-resolution LoRA result
  and `ml/scripts/fetch_myntra.py`). It was not touched. A fetch script for Myntra should be checked
  against the data rule (no new scraping without permission) before it is run.

# Roadmap: UI, flow and the post maker

Written 30 Nov 2026, after the seven market milestones. It says what was just built, what is not
checked yet, and what to do next, in order.

## 1. What changed in the post maker (done)

**Why the old posts looked basic.** The canvas asked for the Inter font, but the app had stopped
loading it, so every post was drawn in the computer's default font. There were three layouts and all
three were "photo, then a flat box of text".

**Now:**

| Part | Before | After |
|---|---|---|
| Fonts | System fallback | Fraunces (headline) and Inter (prices), loaded by the post maker |
| Templates | 3 | 5: Classic, Offer, Magazine, Arch, Split |
| Colours | 3 | 5: adds Indigo and Sage |
| Discount | "19% off" in small text | A scallop sticker on the photo, the MRP struck through, "You save ₹300" |
| Long text | Could run off the edge | Measured, then shrunk or wrapped |
| Carousel | None | Up to 5 slides, downloaded as one .zip or shared together on a phone |

**The carousel slides**, in posting order:

1. **Cover**: the chosen template, with a "Swipe" tag.
2. **Price**: a coupon with the MRP struck through, the price as large as fits, the percent off and
   the rupees saved. With no MRP it shows the price alone; it never invents a discount.
3. **Details**: up to four lines. They come from the listing kit if the seller made one (those lines
   already passed the kit's checks), or the seller types them.
4. **Garment**: the seller's own garment photo beside the try-on photo.
5. **How to order**: three steps for the seller's way of ordering (DM, WhatsApp or link), and the
   handle.

A slide with nothing true to say is left out: no details typed means no Details slide.

**Rules kept:** text is drawn by code, never by an image model; no text over the garment; every
number on a slide is one the seller typed or arithmetic on it (`discountPct`, `savings`).

**Where the code is:** `src/lib/posts/render.ts` (drawing), `spec.ts` (templates, palettes, which
slides exist), `zip.ts` (the .zip file), `src/components/posts/PostMaker.tsx` (screen).

**Checked:** 261 tests pass. In the browser at 4:5: all five templates and all five slides; at 1:1:
the price and details slides.

**Not checked yet:**

- Story size (9:16) for the two new templates, Arch and Split.
- Hindi text on the new slides.
- Sharing five images at once on a real phone. Some phones refuse several files; the .zip download
  is the fallback.
- The new Hindi wording has not been read by a native speaker.

## 2. What is weak in the flow today

1. **Three tools, not one job.** Try-on, research and posts are separate pages. What links them is
   a photo key in the URL and a report id saved in the browser. A seller who starts on another phone
   loses the link.
2. **The unit is a photo, but the seller thinks in products.** The library lists photos. A product
   has a photo, a listing kit, a price, posts and sales; today those live in four places.
3. **No "what next".** After a report or a post, the page ends. The next step is in the side menu.
4. **Built on a laptop.** Sellers work on phones. Pages fit a phone, but the order of things and the
   position of the main button were not designed for one thumb.
5. **Nothing is measured with sellers.** Every number so far is a benchmark on data, not a person
   using the app.

## 3. What to do next, in order

| Step | What | Done when | Size |
|---|---|---|---|
| A | **Finish the post maker**: check the four items above; caption that knows it is a carousel ("swipe for the price"); the seller's logo and own colour; remember the last look | A seller makes a carousel on a phone and posts it without help | 1–2 days |
| B | **One product, one page**: a product page with three steps (Photo → Listing → Post) and a progress line; data carried forward on the server, not in the browser; library lists products | A product made on one device opens complete on another | 3–4 days |
| C | **Phone first**: go through every screen at 375 px; main action fixed at the bottom; a sample garment so a first-time visitor sees a result in one tap | Each main task needs no sideways scroll and no hunting for the button | 2 days |
| D | **Trust**: sales log visible only to its owner (today anyone with the link can read it); an optional "AI try-on photo" line on posts; confirm the live site has the market data file | Decisions below are made and built | 1–2 days |
| E | **Test with sellers**: five sellers, three tasks each (make a photo, price it, make a carousel); record time, errors, and a ten-question usability score | A table of results goes into the report | 1 week, mostly waiting |

Do A, then B. C is cheaper after B because B changes the screens. E can start as soon as A is done.

## 4. Decisions that are yours

1. **AI-photo label.** Should a post say the photo is an AI try-on? Honest, and some platforms may
   ask for it; sellers may not like it. My view: offer it, on by default.
2. **Sales log privacy.** Keep it open by link, or lock it to the passcode?
3. **Colour from a photo.** Keep the pixel method, or switch to the AI's word on photos with a
   person (76% against 55% in our test)?
4. **Step B changes how data is stored.** It is the largest step. If the demo is close, do A, C and
   E and leave B for after.

## 5. Still owed

- Review notes for Gates 1–7 of the market work.
- The live site has not been checked since the market features were pushed.

## 6. Update, later on 30 Nov 2026: steps A to E

The first redesign still looked plain. The reason was the photo: it was shown whole on a blurred
copy of itself, which no shop does. Shop posts and sale templates online share three habits: the
photo fills its frame, the discount is the headline, and layers overlap. The templates now do the
same.

| Step | What was built | Checked |
|---|---|---|
| Design | Photos fill the frame (a "Whole photo" switch keeps the old behaviour). The Offer template is now **Sale**: the percent off as a poster headline with the photo card over the foot of the letters | Browser: all five templates at 4:5; Sale at 9:16; Hindi |
| A | Logo, own brand colour (text colour chosen by contrast), look remembered, caption that invites a swipe for carousels | Tests; logo and colour picker not clicked through by hand |
| B | A product record on the server under the photo's key: the linked report and the post draft. A Photo → Listing → Post line on the post maker and the report | Browser: a draft saved, the page reloaded, the draft came back |
| C | Post maker on a phone: the preview stays in view while typing | Browser at 375 px, no sideways scroll |
| D | Sales log needs the passcode to read as well as to write. "AI try-on photo" line on posts, on by default, can be switched off | Tests and code; the lock not tried on the live site |
| E | `docs/seller-test-kit.md`: three tasks, timing sheet, ten usability statements, scoring | Not run: it needs five sellers |

**Rule that changed:** "the photo is never cropped" is now the seller's choice. "Fill" crops the
sides or the bottom a little; "Whole" crops nothing.

**Left from step B:** the library still lists photos, not products, and the try-on studio page does
not show the three-step line (that page belongs to the model work and was not touched).

**Still not checked:** sharing several slides on a real phone; Arch and Split at story size; Hindi
wording by a native speaker; steps C for the other screens (only the post maker was done).

## 7. Design pass, 30 Nov 2026 (third)

- **Duo**, a sixth template: the model photo with the seller's own garment photo pinned on like an
  instant print. It is the one layout a generic design tool cannot make, because only this app has
  both photos.
- **Sand** and **Blush** palettes (seven in all), the earthy tones most shop posts use.
- **Square Sale** redrawn: the photo card stands beside the headline instead of under it, so the
  person is no longer cut at the waist.
- **The template picker shows each template drawn with the seller's own photo and words**, instead
  of a name and a line of text.
- Seen in the browser: Duo at 4:5 and 1:1, Sale at 1:1 and 9:16, Arch and Split at 9:16.
- Not seen: Duo and Magazine at 9:16; Split at 9:16 still leaves the lower part of its colour block
  empty.

## 8. Design pass, 30 Nov 2026 (fourth)

Every template was drawn at all three sizes on one sheet, with a short name and a long one, with and
without an MRP, in English and Hindi, and the faults seen were fixed:

- **Sale (4:5 and 1:1)** is now two columns: the discount, name and price stand in the left one and
  a tall photo card fills the right one. Before, the photo hid the lower half of "19%" and was
  cropped to a wide shape that cut the garment at the thigh.
- **Sale (9:16)**: the headline is whole, the photo sits under it; an offer headline no longer runs
  over the shop name.
- **Split**: the name, price and MRP stand together at the foot of the colour block, so there is one
  gap, not two. At 9:16 the MRP row no longer touches the price or the order button.
- **Magazine**: the offer and the way to order have their own last row, so a two-line name cannot
  run into them.
- **Arch (9:16)**: a two-line name no longer pushes the price into the order button.
- **Long shop names** drop their letter-spacing instead of running off the edge (all templates).
- **Carousel**: detail lines and order steps are larger and share the slide as equal rows with a
  rule between them; the garment photo keeps its own shape instead of sitting in a box with bars.
- Not seen: a real phone, and the live site.

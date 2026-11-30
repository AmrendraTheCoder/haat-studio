import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { requirePasscode } from "@/lib/guard";
import { completeJSON, extractJSON, LlmUnavailable, type Candidate } from "@/lib/llm";
import { pricesMentioned, templateCaption, writeCaption } from "@/lib/posts/caption";
import { inr, postSchema, type CaptionRequest } from "@/lib/posts/spec";
import { createReport, economics, normalise, templateFindings, upcomingMoments } from "@/lib/research/build";
import { answersSchema, findingsSchema, type Answers } from "@/lib/research/schema";
import { researchPrompt } from "@/lib/research/build";
import { captionPrompt } from "@/lib/posts/caption";
import { messages } from "@/lib/i18n/messages";

const fixed = (id: string, reply: string | Error, configured = true): Candidate & { calls: number } => {
  const c = {
    id,
    configured,
    calls: 0,
    chat: async () => {
      c.calls++;
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
  return c;
};

describe("text AI choke point", () => {
  it("pulls JSON out of fences and chatter", () => {
    expect(extractJSON('Sure!\n```json\n{"a": 1}\n```\nHope that helps')).toEqual({ a: 1 });
    expect(() => extractJSON("no json here")).toThrow(/no JSON/);
  });

  it("skips unconfigured providers, falls through bad answers, and reports every failure", async () => {
    const schema = z.object({ ok: z.literal(true) });
    const unset = fixed("groq/x", "{}", false);
    const broken = fixed("gemini/y", new Error("HTTP 429"));
    const wrong = fixed("hf/z", '{"ok": false}');
    const right = fixed("hf/w", '{"ok": true}');
    const out = await completeJSON(schema, { system: "", prompt: "", maxTokens: 10, temperature: 0 }, [unset, broken, wrong, right]);
    expect(out).toEqual({ data: { ok: true }, via: "hf/w" });
    expect(unset.calls).toBe(0);

    const err = await completeJSON(schema, { system: "", prompt: "", maxTokens: 10, temperature: 0 }, [broken, wrong]).catch((e) => e);
    expect(err).toBeInstanceOf(LlmUnavailable);
    expect((err as LlmUnavailable).attempts.map((a) => a.id)).toEqual(["gemini/y", "hf/z"]);
  });
});

const answers: Answers = answersSchema.parse({
  shopName: "Kadam",
  product: "Cotton kurtis",
  category: "ethnic-women",
  city: "Jaipur",
  channels: ["instagram", "whatsapp"],
  priceMin: 499,
  priceMax: 1299,
  costPerPiece: 400,
  ages: ["18-24", "25-34"],
  gender: "women",
  goal: "festive-push",
});

describe("research (phase 5)", () => {
  it("validates the questionnaire, including price order", () => {
    const bad = answersSchema.safeParse({ ...answers, priceMin: 900, priceMax: 500 });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0].path).toEqual(["priceMax"]);
    expect(answersSchema.safeParse({ ...answers, channels: [] }).success).toBe(false);
  });

  it("does the profit maths itself and warns on thin margins", () => {
    const e = economics(answers);
    expect(e.perPiece).toEqual({ atMin: 99, atMax: 899, marginMinPct: 20, marginMaxPct: 69 });
    expect(e.warnings).toEqual([{ code: "thin", pct: 20 }]);
    expect(economics({ ...answers, costPerPiece: 600 }).warnings).toEqual([{ code: "loss" }]);
    expect(economics({ ...answers, costPerPiece: undefined }).warnings).toEqual([{ code: "noCost" }]);
    expect(economics({ ...answers, costPerPiece: undefined }).perPiece).toBeNull();
  });

  it("lists only upcoming moments inside the window, with days away", () => {
    const m = upcomingMoments(new Date("2026-12-01T10:00:00Z"));
    expect(m[0]).toMatchObject({ name: "Christmas", nameHi: "क्रिसमस", daysAway: 24 });
    expect(m.every((x) => x.daysAway >= 0 && x.daysAway <= 75)).toBe(true);
    expect(m.find((x) => x.name === "Holi")).toBeUndefined(); // 112 days away
  });

  it("tidies model output: hashtags, price order, weekday order", () => {
    const f = normalise({
      ...templateFindings(answers),
      pricing: { minRupees: 1500, maxRupees: 700, reasoning: "x" },
      weekPlan: [
        { day: "Wed", format: "reel", idea: "b" },
        { day: "Mon", format: "post", idea: "a" },
        { day: "Fri", format: "story", idea: "c" },
        { day: "Tue", format: "story", idea: "d" },
        { day: "Sun", format: "post", idea: "e" },
      ],
      hashtags: { broad: ["kurti", "#Kurti Love", "kurti"], niche: [], local: ["##jaipur"] },
    });
    expect(f.pricing).toMatchObject({ minRupees: 700, maxRupees: 1500 });
    expect(f.weekPlan.map((d) => d.day)).toEqual(["Mon", "Tue", "Wed", "Fri", "Sun"]);
    expect(f.hashtags).toMatchObject({ broad: ["#kurti", "#KurtiLove"], local: ["#jaipur"] });
  });

  it("uses the AI when one answers, and a labelled template when none does", async () => {
    const good = JSON.stringify(templateFindings(answers));
    expect(findingsSchema.safeParse(JSON.parse(good)).success).toBe(true);
    const viaAi = await createReport(answers, [fixed("groq/m", good)]);
    expect(viaAi.via).toBe("groq/m");

    const none = await createReport(answers, []);
    expect(none.via).toBe("template");
    expect(none.findings.summary).toMatch(/not market research/);
    expect(none.id).toMatch(/^[0-9a-f]{12}$/);
  });

  it("writes the report in Hindi when the seller uses the app in Hindi", async () => {
    expect(answers.language).toBe("en");
    const hi = { ...answers, language: "hi" as const };
    expect(researchPrompt(hi, [])).toMatch(/Hindi \(Devanagari script\)/);
    expect(researchPrompt(answers, [])).not.toMatch(/Devanagari/);

    const plan = templateFindings(hi);
    expect(findingsSchema.safeParse(plan).success).toBe(true);
    expect(plan.summary).toMatch(/मार्केट रिसर्च नहीं/);
    // Hashtags stay searchable in Roman letters.
    expect([...plan.hashtags.broad, ...plan.hashtags.local].every((h) => /^#[a-z0-9]+$/.test(h))).toBe(true);
    expect((await createReport(hi, [])).findings.summary).toMatch(/[\u0900-\u097F]/);
  });
});

const request = (over: Partial<CaptionRequest["post"]> = {}): CaptionRequest => ({
  post: postSchema.parse({ shopName: "Kadam", handle: "@kadam.studio", product: "Cotton kurti", price: 1299, mrp: 1599, offer: "Diwali sale", cta: "dm", ...over }),
  category: "tops",
  tone: "festive",
  language: "english",
});

describe("posts (phase 4)", () => {
  it("validates post details the way Instagram and shoppers need", () => {
    expect(postSchema.parse({ handle: "@@kadam.studio", product: "Kurti", price: "999", cta: "dm" })).toMatchObject({ handle: "kadam.studio", price: 999 });
    expect(postSchema.safeParse({ handle: "kadam studio!", product: "Kurti", price: 999, cta: "dm" }).success).toBe(false);
    const mrp = postSchema.safeParse({ handle: "", product: "Kurti", price: 999, mrp: 999, cta: "dm" });
    expect(mrp.error?.issues[0].path).toEqual(["mrp"]);
    expect(postSchema.safeParse({ handle: "", product: "Kurti", price: "", cta: "dm" }).success).toBe(false);
  });

  it("formats rupees the Indian way", () => {
    expect(inr(1299)).toBe("₹1,299");
    expect(inr(129999)).toBe("₹1,29,999");
  });

  it("finds every rupee amount in a caption", () => {
    expect(pricesMentioned("Now ₹1,299 (MRP Rs. 1599), was INR 2,000")).toEqual([1299, 1599, 2000]);
  });

  it("rejects an AI caption that invents a price, and keeps one that doesn't", async () => {
    const liar = fixed("groq/a", JSON.stringify({ caption: "Only ₹999 today!!", hashtags: ["#a", "#b", "#c"] }));
    const honest = fixed("gemini/b", JSON.stringify({ caption: "Festive ready ✨ ₹1,299 (MRP ₹1,599)", hashtags: ["kurti", "#Kurti", "#festive", "#jaipur"] }));
    const out = await writeCaption(request(), null, [liar, honest]);
    expect(out.via).toBe("gemini/b");
    expect(out.hashtags).toEqual(["#kurti", "#festive", "#jaipur"]);
  });

  it("falls back to a template that only uses the seller's own words", async () => {
    const out = await writeCaption(request(), null, []);
    expect(out.via).toBe("template");
    expect(out.caption).toContain("₹1,299");
    expect(out.caption).toContain("MRP ₹1,599 — 19% off");
    expect(out.caption).toContain("DM us to order");
    expect(out.caption).toContain("@kadam.studio");
    expect(pricesMentioned(out.caption).every((n) => n === 1299 || n === 1599)).toBe(true);
    const hinglish = templateCaption({ ...request(), language: "hinglish", tone: "friendly" }, null);
    expect(hinglish.caption).toMatch(/Naya Cotton kurti aa gaya/);
    expect(new Set(out.hashtags.map((h) => h.toLowerCase())).size).toBe(out.hashtags.length);
  });

  it("writes captions in Hindi: prompt, template, and the price check", () => {
    const hi = { ...request(), language: "hindi" as const, tone: "friendly" as const };
    expect(captionPrompt(hi, null)).toMatch(/Devanagari/);
    const out = templateCaption(hi, null);
    expect(out.caption).toContain("नया Cotton kurti आ गया");
    expect(out.caption).toContain("MRP ₹1,599 — 19% छूट");
    expect(out.caption).toContain("ऑर्डर के लिए DM करें");
    // A Devanagari product name keeps its vowel signs in the hashtag.
    expect(templateCaption({ ...hi, post: { ...hi.post, product: "सूती कुर्ती" } }, null).hashtags).toContain("#सूतीकुर्ती");
    expect(pricesMentioned("सिर्फ़ रु 999, पहले रु. १,५९९")).toEqual([999, 1599]);
  });
});

/** Names that are the same in Hindi: brands and places. */
const SAME_IN_BOTH = new Set([".research.channelNames.marketplace"]);

describe("Hindi dictionary", () => {
  // The type system makes both languages have the same keys; this catches empty or untranslated strings.
  const leaves = (o: unknown, path = ""): [string, string][] =>
    typeof o === "string"
      ? [[path, o]]
      : o && typeof o === "object"
        ? Object.entries(o).flatMap(([k, v]) => leaves(v, `${path}.${k}`))
        : [];

  it("has a non-empty Hindi string for every English one", () => {
    const hi = new Map(leaves(messages.hi));
    for (const [path, en] of leaves(messages.en)) {
      if (path === ".design.englishOnly") continue; // shown only in Hindi
      expect(hi.get(path), path).toBeTruthy();
      // Prose (three or more lowercase words) identical in both is almost always a missed translation.
      if (/(?:\b[a-z]{2,}\b.*){3}/.test(en) && !SAME_IN_BOTH.has(path)) expect.soft(hi.get(path), `${path} looks untranslated`).not.toBe(en);
    }
  });
});

describe("passcode guard", () => {
  const original = process.env.STUDIO_PASSCODE;
  afterEach(() => {
    if (original === undefined) delete process.env.STUDIO_PASSCODE;
    else process.env.STUDIO_PASSCODE = original;
  });
  const req = (code?: string) => new Request("http://x/api", { method: "POST", headers: code ? { "x-studio-passcode": code } : {} });

  it("lets everything through when no passcode is set", () => {
    delete process.env.STUDIO_PASSCODE;
    expect(requirePasscode(req())).toBeNull();
  });

  it("blocks missing or wrong passcodes and allows the right one", async () => {
    process.env.STUDIO_PASSCODE = "diwali2026";
    expect(requirePasscode(req())?.status).toBe(401);
    expect(await requirePasscode(req("wrong"))!.json()).toMatchObject({ needsPasscode: true, error: /isn't right/ });
    expect(requirePasscode(req("diwali2026"))).toBeNull();
  });
});

/* ── Post templates and carousel (pure parts; the drawing itself is checked in the browser) ── */
import { carouselSlides, parseDetails, savings, CAROUSEL_FORMATS, MAX_DETAILS, DETAIL_CHARS, TEMPLATES, PALETTES } from "@/lib/posts/spec";
import { crc32, zipStore } from "@/lib/posts/zip";

describe("carousel", () => {
  it("always has a cover, the price and how to order; leaves out slides with nothing to say", () => {
    expect(carouselSlides({ details: 0, garment: false })).toEqual(["cover", "price", "order"]);
    expect(carouselSlides({ details: 2, garment: true })).toEqual(["cover", "price", "details", "garment", "order"]);
    expect(carouselSlides({ details: 0, garment: true })).toEqual(["cover", "price", "garment", "order"]);
  });
  it("is never a story", () => {
    expect(CAROUSEL_FORMATS).not.toContain("story");
  });
  it("reads detail lines: strips bullets, drops blanks, keeps four, shortens long ones", () => {
    const lines = parseDetails(`- Pure cotton\n\n2) Hand block print\n• Sizes S to XL\n* Wash cold\nfifth line\n`);
    expect(lines).toEqual(["Pure cotton", "Hand block print", "Sizes S to XL", "Wash cold"]);
    expect(lines.length).toBeLessThanOrEqual(MAX_DETAILS);
    const long = parseDetails("x".repeat(200))[0];
    expect(long.length).toBe(DETAIL_CHARS);
    expect(long.endsWith("…")).toBe(true);
  });
  it("states a saving only against a higher MRP", () => {
    expect(savings({ price: 1299, mrp: 1599 })).toBe(300);
    expect(savings({ price: 1299, mrp: undefined })).toBeNull();
    expect(savings({ price: 1299, mrp: 1299 })).toBeNull();
  });
  it("has wording in both languages for every template, palette, slide and order step", () => {
    for (const lang of ["en", "hi"] as const) {
      const T = messages[lang].post;
      expect(Object.keys(T.templates).sort()).toEqual(Object.keys(TEMPLATES).sort());
      expect(Object.keys(T.palettes).sort()).toEqual(Object.keys(PALETTES).sort());
      expect(Object.keys(T.slideNames).sort()).toEqual(["cover", "details", "garment", "order", "price"]);
      for (const steps of Object.values(T.steps)) expect(steps).toHaveLength(3);
    }
  });
});

describe("zip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("hello"))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it("writes an archive whose entries can be read back", () => {
    const files = [
      { name: "a-1.png", data: new Uint8Array([1, 2, 3, 4, 5]) },
      { name: "a-2.png", data: new TextEncoder().encode("second file") },
    ];
    const zip = zipStore(files, new Date(2026, 10, 30, 12, 0, 0));
    const v = new DataView(zip.buffer);
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    let at = v.getUint32(end + 16, true);
    for (const f of files) {
      expect(v.getUint32(at, true)).toBe(0x02014b50);
      const nameLen = v.getUint16(at + 28, true);
      const local = v.getUint32(at + 42, true);
      expect(new TextDecoder().decode(zip.slice(at + 46, at + 46 + nameLen))).toBe(f.name);
      expect(v.getUint32(local, true)).toBe(0x04034b50);
      const size = v.getUint32(local + 18, true);
      const data = zip.slice(local + 30 + nameLen, local + 30 + nameLen + size);
      expect([...data]).toEqual([...f.data]);
      expect(v.getUint32(local + 14, true)).toBe(crc32(f.data));
      at += 46 + nameLen;
    }
  });
});

/* ── Brand colour, product record, carousel caption ── */
import { onAccentFor } from "@/lib/posts/spec";
import { postDraftSchema, productPatchSchema, stepsDone } from "@/lib/product/schema";

describe("brand colour", () => {
  it("picks dark text on a light colour and light text on a dark one", () => {
    expect(onAccentFor("#f0d060")).toBe("#1d1914");
    expect(onAccentFor("#ffffff")).toBe("#1d1914");
    expect(onAccentFor("#7a1030")).toBe("#fffaf0");
    expect(onAccentFor("#000000")).toBe("#fffaf0");
  });
});

describe("product record", () => {
  const post = { fields: { product: "Kurta set", price: "1299", mrp: "1599", offer: "", details: "Pure cotton" }, look: { format: "post", template: "badge", palette: "paper", fit: "fill", aiLabel: true }, kind: "carousel" };
  it("accepts a post draft and a report link, and rejects anything else", () => {
    expect(postDraftSchema.safeParse(post).success).toBe(true);
    expect(productPatchSchema.safeParse({ researchId: "0123456789ab", post }).success).toBe(true);
    expect(productPatchSchema.safeParse({ researchId: "../etc" }).success).toBe(false);
    expect(postDraftSchema.safeParse({ ...post, look: { ...post.look, accent: "red" } }).success).toBe(false);
  });
  it("derives the three steps from what is saved", () => {
    expect(stepsDone(null)).toEqual({ photo: true, listing: false, post: false });
    expect(stepsDone({ researchId: "0123456789ab" })).toEqual({ photo: true, listing: true, post: false });
  });
});

describe("carousel caption", () => {
  const base: CaptionRequest = { post: postSchema.parse({ shopName: "", handle: "", product: "Cotton kurti", price: 1299, offer: "", cta: "dm" }), category: "tops", tone: "friendly", language: "english" };
  it("invites a swipe only for a carousel, in the seller's language", () => {
    expect(templateCaption(base, null).caption).not.toMatch(/swipe/i);
    expect(templateCaption({ ...base, carousel: true }, null).caption).toMatch(/Swipe/);
    expect(templateCaption({ ...base, carousel: true, language: "hindi" }, null).caption).toContain("स्वाइप");
    expect(captionPrompt({ ...base, carousel: true }, null)).toMatch(/carousel/);
    expect(captionPrompt(base, null)).not.toMatch(/carousel/);
  });
});

describe("saved post drafts", () => {
  it("accept every template and palette the post maker offers", () => {
    const base = { fields: { product: "Kurta", price: "1", mrp: "", offer: "", details: "" }, kind: "single" };
    for (const template of Object.keys(TEMPLATES))
      for (const palette of Object.keys(PALETTES))
        expect(postDraftSchema.safeParse({ ...base, look: { format: "post", template, palette, fit: "fill", aiLabel: true } }).success).toBe(true);
  });
});

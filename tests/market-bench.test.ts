import { describe, expect, it } from "vitest";
import { claimVocab, falseClaims, inventedNumbers, meanCI, numbers, pairedDiff, priceScore, tagScore, titleScore, type HeldOut } from "@/lib/market/bench";

const vocab = claimVocab({
  fabric: ["Cotton", "Cotton blend", "Polyester", "Silk blend", "Art silk", "Silk"],
  pattern: ["Solid", "Floral", "Embroidered", "Graphic/print", "Zari/woven"],
  colour: ["Black", "White", "Blue", "Red"],
});

const item = (over: Partial<HeldOut> = {}): HeldOut => ({
  id: "t-0",
  type: "tshirt",
  attributes: { fabric: "Cotton", pattern: "Solid", colour: "Black", fit: "Oversized" },
  price: 500,
  ratings: 3,
  tier: "mid",
  segmentKeywords: ["oversized", "cotton", "round", "neck", "graphic"],
  truthKeywords: ["oversized", "cotton"],
  ...over,
});

describe("price score", () => {
  it("checks the band, its width and where it sits", () => {
    expect(priceScore([400, 600], 500)).toEqual({ inside: true, relWidth: 0.4, ape: 0, centred15: true });
    const s = priceScore([700, 900], 500)!;
    expect(s.inside).toBe(false);
    expect(s.ape).toBeCloseTo(0.6);
    expect(s.centred15).toBe(false);
  });
  it("accepts a reversed band and refuses an empty one", () => {
    expect(priceScore([600, 400], 500)!.inside).toBe(true);
    expect(priceScore([0, 0], 500)).toBeNull();
  });
  it("does not reward width alone: a huge band covers the price but is not centred on it", () => {
    const wide = priceScore([100, 5000], 500)!;
    expect(wide.inside).toBe(true);
    expect(wide.centred15).toBe(false);
  });
});

describe("attribute claims", () => {
  it("flags a word that contradicts a known attribute, not one that agrees", () => {
    expect(falseClaims("Polyester Floral Tee", item().attributes, vocab).sort()).toEqual(["floral", "polyester"]);
    expect(falseClaims("Cotton Solid Black Tee", item().attributes, vocab)).toEqual([]);
  });
  it("knows a word can name several values (silk: Silk, Art silk, Silk blend)", () => {
    expect(falseClaims("Pure silk saree", { fabric: "Art silk" }, vocab)).toEqual([]);
    expect(falseClaims("Pure silk saree", { fabric: "Cotton" }, vocab)).toEqual(["silk"]);
  });
  it("finds claims glued inside hashtags", () => {
    expect(falseClaims("#whitetshirt", item().attributes, vocab)).toEqual(["white"]);
  });
  it("does not judge attributes we do not know", () => {
    expect(falseClaims("Floral top", { fabric: "Cotton" }, vocab)).toEqual([]);
  });
});

describe("title score", () => {
  it("is the share of true demand keywords the title uses", () => {
    expect(titleScore("Oversized Black Tee", item(), vocab).recall).toBe(0.5);
    expect(titleScore("Oversized Cotton Tee", item(), vocab).recall).toBe(1);
  });
  it("has no recall when the product has no true keywords", () => {
    expect(titleScore("Anything", item({ truthKeywords: [] }), vocab).recall).toBeNull();
  });
});

describe("hashtag proxy", () => {
  it("counts tags about the product, false tags and malformed tags", () => {
    const s = tagScore(["#oversizedtee", "#cottontshirt", "#shopsmall", "#whitetee", "#[City]Fashion"], item(), vocab);
    expect(s).toEqual({ n: 5, malformed: 1, onProduct: 2, falseClaims: 1 });
  });
});

describe("invented numbers", () => {
  it("reads numbers as written", () => {
    expect(numbers("₹1,499–₹1,999, 3/4 sleeve, 100% cotton")).toEqual(["1499", "1999", "3", "4", "100"]);
  });
  it("counts numbers that are not in the prompt", () => {
    const prompt = "comparable listings sell at ₹449–₹649; 3/4 sleeve";
    expect(inventedNumbers(["Priced at ₹649 for 3/4 sleeves"], prompt).invented).toEqual([]);
    expect(inventedNumbers(["Buyers pay up to ₹899, 40% off"], prompt).invented).toEqual(["899", "40"]);
    expect(inventedNumbers(["₹899"], prompt, [899]).invented).toEqual([]);
    expect(inventedNumbers(["#34SleeveKurta"], prompt).invented).toEqual([]);
    expect(inventedNumbers(["100% cotton"], prompt).invented).toEqual(["100"]);
  });
});

describe("intervals", () => {
  it("are repeatable and contain the mean", () => {
    const xs = [0, 1, 1, 0, 1, 1, 1, 0, 1, 1];
    const a = meanCI(xs)!, b = meanCI(xs)!;
    expect(a).toEqual(b);
    expect(a.mean).toBe(0.7);
    expect(a.ci[0]).toBeLessThanOrEqual(0.7);
    expect(a.ci[1]).toBeGreaterThanOrEqual(0.7);
  });
  it("get wider when items come in groups of near-copies", () => {
    const xs = [...Array(10).fill(1), ...Array(10).fill(0)];
    const free = meanCI(xs)!;
    const grouped = meanCI(xs, xs.map((x) => x))!; // two groups: all ones, all zeros
    expect(grouped.groups).toBe(2);
    expect(grouped.ci[1] - grouped.ci[0]).toBeGreaterThan(free.ci[1] - free.ci[0]);
  });
  it("pair differences item by item", () => {
    const d = pairedDiff([1, 1, 1, 0], [0, 1, 0, 0])!;
    expect(d.mean).toBe(0.5);
    expect(() => pairedDiff([1], [1, 2])).toThrow();
  });
});

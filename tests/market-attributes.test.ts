import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { colourName, nameColour, pixelColour, validate, visionPrompt, type Vocabulary } from "@/lib/market/attributes";
import { rgbToLab } from "@/lib/tryon/colour";

const lab = (r: number, g: number, b: number) => rgbToLab(r, g, b);

describe("colour names from Lab", () => {
  it("names neutrals by lightness", () => {
    expect(colourName(lab(20, 20, 22))).toBe("Black");
    expect(colourName(lab(130, 130, 130))).toBe("Grey");
    expect(colourName(lab(200, 200, 200))).toBe("White"); // studio-lit white cloth is not paper white
  });
  it("keeps the hue family when a shade is dark or pale", () => {
    expect(colourName(lab(25, 60, 45))).toBe("Green"); // dark bottle green, not black
    expect(colourName(lab(150, 190, 235))).toBe("Blue"); // pale blue, not grey
    expect(colourName(lab(25, 35, 80))).toBe("Navy");
    expect(colourName(lab(110, 25, 40))).toBe("Maroon");
    expect(colourName(lab(200, 30, 40))).toBe("Red");
    expect(colourName(lab(240, 150, 180))).toBe("Pink");
  });
  it("tells earth tones from bright ones", () => {
    expect(colourName(lab(120, 75, 45))).toBe("Brown");
    expect(colourName(lab(214, 192, 158))).toBe("Beige");
    expect(colourName(lab(240, 200, 60))).toBe("Yellow");
    expect(colourName(lab(236, 125, 45))).toBe("Orange");
  });
});

describe("naming a palette for a category", () => {
  const one = (r: number, g: number, b: number, share = 1) => ({ lab: lab(r, g, b), share });
  it("uses a near name when the category lacks the exact one", () => {
    expect(nameColour([one(25, 35, 80)], ["Blue", "Black"]).value).toBe("Blue"); // no Navy in this category
    expect(nameColour([one(25, 35, 80)], ["Navy", "Blue"]).value).toBe("Navy");
  });
  it("calls two strong, different colours multicolour", () => {
    expect(nameColour([one(200, 30, 40, 0.5), one(40, 140, 80, 0.45)], ["Red", "Green", "Multicolour"]).value).toBe("Multicolour");
    expect(nameColour([one(200, 30, 40, 0.9), one(40, 140, 80, 0.1)], ["Red", "Green", "Multicolour"]).value).toBe("Red");
  });
  it("returns nothing for nothing", () => {
    expect(nameColour([], ["Red"]).value).toBeNull();
  });
});

describe("pixel colour of a photo", () => {
  it("ignores the backdrop and reads the garment", async () => {
    // a dark green square on a white backdrop
    const img = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#ffffff" } })
      .composite([{ input: { create: { width: 120, height: 140, channels: 3, background: "#1f4d33" } }, left: 40, top: 30 }])
      .jpeg()
      .toBuffer();
    const r = await pixelColour(img, ["Black", "Green", "White"]);
    expect(r.value).toBe("Green");
  });
});

describe("validating what the vision model said", () => {
  const v: Vocabulary = { tshirt: { fabric: ["Cotton", "Polyester"], neck: ["Round/crew", "V-neck"], pattern: ["Solid", "Graphic/print"] } };
  const raw = (o: Record<string, string | null>) => ({ type: null, fabric: null, neck: null, sleeve: null, pattern: null, fit: null, colour: null, occasion: null, ...o });

  it("keeps allowed values, matching case, and drops the rest", () => {
    const out = validate(raw({ type: "TSHIRT", fabric: "cotton", neck: "Crew neck", pattern: "Solid", occasion: "Daily", colour: "black" }), v);
    expect(out.type).toBe("tshirt");
    expect(out.attributes).toEqual({ fabric: "Cotton", pattern: "Solid" });
    expect(out.dropped).toEqual([{ field: "neck", value: "Crew neck" }]);
    expect(out.occasion).toBe("daily");
    expect(out.modelColour).toBe("black");
  });
  it("refuses a type the catalogue does not have", () => {
    const out = validate(raw({ type: "jeans", fabric: "Cotton" }), v);
    expect(out.type).toBeNull();
    expect(out.attributes).toEqual({});
    expect(out.dropped[0]).toEqual({ field: "type", value: "jeans" });
  });
  it("puts every allowed value in the prompt", () => {
    const p = visionPrompt(v);
    for (const x of ["Cotton", "Polyester", "Round/crew", "V-neck", "Graphic/print"]) expect(p).toContain(x);
  });
});

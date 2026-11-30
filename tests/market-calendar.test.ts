import { describe, expect, it } from "vitest";
import { DAYS, LEAD_DAYS, geoPlan, season, stateOf, wearOf } from "@/lib/market/calendar";

describe("city to state", () => {
  it("knows common spellings and ignores case and punctuation", () => {
    expect(stateOf("Jaipur")).toBe("Rajasthan");
    expect(stateOf("bangalore")).toBe("Karnataka");
    expect(stateOf("New Delhi")).toBe("Delhi");
    expect(stateOf("Kochi, Kerala")).toBe("Kerala");
    expect(stateOf("West Bengal")).toBe("West Bengal");
  });
  it("says it does not know rather than guessing", () => {
    expect(stateOf("Smalltown")).toBeNull();
  });
});

describe("the calendar data", () => {
  it("dates every day, in order, with a source", () => {
    for (const d of DAYS) {
      expect(d.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(d.date))).toBe(false);
      expect(d.source.label.length).toBeGreaterThan(5);
    }
    const dates = DAYS.map((d) => d.date);
    expect(dates).toEqual([...dates].sort());
  });
  it("matches the DoPT 2027 list it cites", () => {
    // copied from the O.M. dated 16.07.2026 (Annexures I and II)
    const dopt: Record<string, string> = {
      "Makar Sankranti / Magha Bihu": "2027-01-14", Pongal: "2027-01-15", "Republic Day": "2027-01-26", "Basant Panchami": "2027-02-11", "Id-ul-Fitr": "2027-03-10",
      Holi: "2027-03-23", "Gudi Padwa / Ugadi": "2027-04-07", "Vaisakhi / Vishu / Tamil New Year": "2027-04-14", "Poila Baisakh / Bohag Bihu": "2027-04-15",
      "Id-ul-Zuha (Bakrid)": "2027-05-17", "Independence Day": "2027-08-15", "Raksha Bandhan": "2027-08-17", "Ganesh Chaturthi": "2027-09-04", Onam: "2027-09-12",
      "Durga Puja (Saptami)": "2027-10-06", Dussehra: "2027-10-09", "Karwa Chauth": "2027-10-18", Diwali: "2027-10-29", "Chhath Puja": "2027-11-04", "Guru Nanak Jayanti": "2027-11-14",
    };
    for (const [name, date] of Object.entries(dopt)) expect(DAYS.find((d) => d.name === name)?.date, name).toBe(date);
  });
});

describe("what a seller is shown", () => {
  const dec1 = new Date("2026-12-01T00:00:00Z");
  it("shows a region's festivals only in that region", () => {
    const blr = geoPlan("Bengaluru", "ethnic", new Date("2027-01-01T00:00:00Z")).moments.map((m) => m.name);
    expect(blr).not.toContain("Lohri");
    expect(blr).toContain("Makar Sankranti / Magha Bihu");
    const amritsar = geoPlan("Amritsar", "ethnic", new Date("2027-01-01T00:00:00Z")).moments.map((m) => m.name);
    expect(amritsar).toContain("Lohri");
  });
  it("matches days to the kind of clothes sold", () => {
    expect(geoPlan("Jaipur", "ethnic", dec1).moments.map((m) => m.name)).not.toContain("Christmas");
    expect(geoPlan("Jaipur", "western", dec1).moments.map((m) => m.name)).toContain("Christmas");
    expect(geoPlan("Jaipur", null, dec1).moments.map((m) => m.name)).toContain("Christmas");
  });
  it("gives national days only for an unknown city", () => {
    const m = geoPlan("Smalltown", null, new Date("2027-01-01T00:00:00Z")).moments;
    expect(m.every((x) => !x.regional)).toBe(true);
  });
  it("sets a list-by date before each day, never in the past", () => {
    const m = geoPlan("Kolkata", "ethnic", new Date("2027-09-01T00:00:00Z")).moments.find((x) => x.name === "Durga Puja (Saptami)")!;
    expect(m.listBy).toBe("2027-09-15"); // 21 days before 6 October
    const soon = geoPlan("Delhi", "western", new Date("2026-12-20T00:00:00Z")).moments.find((x) => x.name === "Christmas")!;
    expect(soon.listBy).toBe("2026-12-20");
    expect(LEAD_DAYS.festival).toBe(21);
  });
  it("shows the wedding season for ethnic wear, not for T-shirts", () => {
    expect(geoPlan("Jaipur", "ethnic", dec1).wedding?.status).toBe("now");
    expect(geoPlan("Jaipur", "ethnic", new Date("2026-12-20T00:00:00Z")).wedding).toMatchObject({ from: "2027-01-15", status: 26 });
    expect(geoPlan("Jaipur", "western", dec1).wedding).toBeNull();
  });
  it("picks the season, and a mild winter in the south", () => {
    expect(season(new Date("2027-01-10T00:00:00Z"), "Punjab").fabrics).toMatch(/heavier/);
    expect(season(new Date("2027-01-10T00:00:00Z"), "Tamil Nadu").fabrics).toMatch(/Mild/);
    expect(season(new Date("2027-07-10T00:00:00Z"), "Kerala").name).toBe("monsoon");
  });
  it("reads the kind of wear from the product or the research category", () => {
    expect(wearOf("saree")).toBe("ethnic");
    expect(wearOf(undefined, "western-women")).toBe("western");
    expect(wearOf(undefined, "menswear")).toBeNull();
  });
});

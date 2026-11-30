/**
 * Timing-and-place check (Milestone 5). There is no ground truth for regional demand in our data,
 * so this does not claim the calendar sells more. It measures what the seller is shown:
 *   - old: the Milestone 1 list (the same days for every seller in India, any product);
 *   - new: src/lib/market/calendar.ts (the seller's state and kind of wear, a list-by date, a source).
 * Over 30 cities × 4 product types × 12 dates (the 1st of each month, Dec 2026 – Nov 2027):
 *   - days shown per report, and reports with nothing to plan for;
 *   - days shown outside their region or for the wrong kind of clothes, judged by the new table
 *     (so the new calendar has none by construction: this counts what the old list got wrong);
 *   - days shown with a source.
 *
 *   npm run market:geo-bench
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DAYS, geoPlan, stateOf, wearOf } from "@/lib/market/calendar";
import { MARKET_TYPES } from "@/lib/market/engines";

const OUT = "docs/mini-project-report/results/geo-bench.json";

/** The Milestone 1 list (src/lib/research/build.ts before Milestone 5), dates as they were. */
const OLD = [
  ["2026-11-08", "Diwali"], ["2026-11-14", "Children's Day"], ["2026-11-27", "Black Friday"], ["2026-12-25", "Christmas"], ["2026-12-31", "New Year's Eve"],
  ["2027-01-13", "Lohri"], ["2027-01-14", "Makar Sankranti / Pongal (around)"], ["2027-01-26", "Republic Day sales"], ["2027-02-14", "Valentine's Day"], ["2027-03-08", "Women's Day"],
] as const;
const OLD_TO_NEW: Record<string, string> = { Lohri: "Lohri", Christmas: "Christmas", "New Year's Eve": "New Year's Eve", "Makar Sankranti / Pongal (around)": "Makar Sankranti / Magha Bihu", "Republic Day sales": "Republic Day", "Valentine's Day": "Valentine's Day", "Women's Day": "Women's Day" };

const CITIES = ["Jaipur", "Delhi", "Lucknow", "Varanasi", "Amritsar", "Chandigarh", "Bhopal", "Indore", "Kolkata", "Bhubaneswar", "Patna", "Ranchi", "Guwahati", "Mumbai", "Pune", "Ahmedabad", "Surat", "Goa", "Bengaluru", "Mysuru", "Chennai", "Coimbatore", "Madurai", "Kochi", "Thiruvananthapuram", "Hyderabad", "Vijayawada", "Visakhapatnam", "Raipur", "Dehradun"];
const DATES = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 11 + i, 1)));
const WINDOW = 75;

type Tally = { reports: number; shown: number; empty: number; offRegion: number; wrongWear: number; sourced: number };
const blank = (): Tally => ({ reports: 0, shown: 0, empty: 0, offRegion: 0, wrongWear: 0, sourced: 0 });
const old = blank(), neu = blank();

for (const city of CITIES) {
  const state = stateOf(city)!;
  for (const type of MARKET_TYPES) {
    const wear = wearOf(type);
    for (const today of DATES) {
      const start = today.getTime();
      const o = OLD.filter(([d]) => {
        const away = (Date.parse(`${d}T00:00:00Z`) - start) / 86_400_000;
        return away >= 0 && away <= WINDOW;
      });
      old.reports++;
      old.shown += o.length;
      if (!o.length) old.empty++;
      for (const [, name] of o) {
        const day = DAYS.find((d) => d.name === OLD_TO_NEW[name]);
        if (day && day.regions !== "all" && !day.regions.includes(state)) old.offRegion++;
        if (day && day.wear !== "all" && day.wear !== wear) old.wrongWear++;
      }
      const n = geoPlan(city, wear, today, WINDOW).moments;
      neu.reports++;
      neu.shown += n.length;
      if (!n.length) neu.empty++;
      neu.sourced += n.filter((m) => m.source.label).length;
    }
  }
}

const per = (t: Tally) => ({ ...t, shownPerReport: +(t.shown / t.reports).toFixed(2), emptyShare: +(t.empty / t.reports).toFixed(3), offRegionShare: t.shown ? +(t.offRegion / t.shown).toFixed(3) : 0, wrongWearShare: t.shown ? +(t.wrongWear / t.shown).toFixed(3) : 0, sourcedShare: t.shown ? +(t.sourced / t.shown).toFixed(3) : 0 });
const result = {
  generated: new Date().toISOString().slice(0, 10),
  grid: { cities: CITIES.length, types: MARKET_TYPES.length, dates: DATES.length, windowDays: WINDOW },
  notes: [
    "No ground truth for regional demand: this measures what the seller is shown, not sales.",
    "offRegion and wrongWear are judged by the new calendar's own region and wear table (general knowledge of where a festival is major), so they count what the old list showed against it.",
    "The old list ended in March 2027, so it showed nothing for most of the year: see emptyShare.",
  ],
  old: per(old),
  new: per(neu),
};
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(JSON.stringify({ old: result.old, new: result.new }, null, 1));

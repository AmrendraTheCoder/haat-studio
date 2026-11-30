import { z } from "zod";

/**
 * Milestone 6: learn from the seller. The seller records what they listed at and whether it sold;
 * the report shows their own history against the recommended band. All of it is arithmetic in
 * code: no AI reads or writes these numbers.
 *
 * A sell-through comparison ("your listings inside the band sold more often") is stated only when
 * each side has at least MIN_FOR_CLAIM listings, and it is labelled as the seller's own record, not
 * a test: a handful of listings cannot separate price from photos, season or luck.
 */

export const MIN_FOR_CLAIM = 5;

export const PLATFORMS = ["instagram", "whatsapp", "meesho", "amazon", "flipkart", "myntra", "shop", "other"] as const;

export const saleSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-01"),
  price: z.coerce.number().int("Whole rupees only").min(1, "Enter the price you listed at").max(1_000_000),
  sold: z.boolean(),
  units: z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : v), z.coerce.number().int().min(0).max(100_000).optional()),
  platform: z.enum(PLATFORMS).default("instagram"),
});
export type SaleInput = z.input<typeof saleSchema>;
export type Sale = z.output<typeof saleSchema> & { id: string };

export type Position = "below" | "in" | "above";

export const positionOf = (price: number, band: [number, number]): Position => (price < band[0] ? "below" : price > band[1] ? "above" : "in");

export interface SalesSummary {
  entries: number;
  sold: number;
  byPosition: Record<Position, { listed: number; sold: number }>;
  /** Sell-through inside the band minus outside it, only when both sides have enough listings. */
  comparison: { inside: number; outside: number; insideListed: number; outsideListed: number } | null;
  /** Below the seller's 30%-margin floor: sold or not, these leave a thin margin. */
  belowFloor: number;
}

export function salesSummary(sales: Sale[], band: [number, number], floor: number | null): SalesSummary {
  const byPosition: SalesSummary["byPosition"] = { below: { listed: 0, sold: 0 }, in: { listed: 0, sold: 0 }, above: { listed: 0, sold: 0 } };
  for (const s of sales) {
    const p = byPosition[positionOf(s.price, band)];
    p.listed++;
    if (s.sold) p.sold++;
  }
  const inside = byPosition.in;
  const outside = { listed: byPosition.below.listed + byPosition.above.listed, sold: byPosition.below.sold + byPosition.above.sold };
  const comparison =
    inside.listed >= MIN_FOR_CLAIM && outside.listed >= MIN_FOR_CLAIM
      ? { inside: inside.sold / inside.listed, outside: outside.sold / outside.listed, insideListed: inside.listed, outsideListed: outside.listed }
      : null;
  return { entries: sales.length, sold: sales.filter((s) => s.sold).length, byPosition, comparison, belowFloor: floor ? sales.filter((s) => s.price < floor).length : 0 };
}

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MIN_FOR_CLAIM, positionOf, saleSchema, salesSummary, type Sale } from "@/lib/market/sales";

const sale = (price: number, sold: boolean, i = 0): Sale => ({ id: `0000000${i}`.slice(-8), date: "2026-12-01", price, sold, platform: "instagram" });
const band: [number, number] = [1000, 1200];

describe("sales against the band", () => {
  it("places a price below, in or above the band", () => {
    expect(positionOf(999, band)).toBe("below");
    expect(positionOf(1000, band)).toBe("in");
    expect(positionOf(1200, band)).toBe("in");
    expect(positionOf(1201, band)).toBe("above");
  });

  it("counts listings and sales per position, and those under the floor", () => {
    const s = salesSummary([sale(900, true), sale(1100, true), sale(1100, false), sale(1500, false)], band, 950);
    expect(s.byPosition).toEqual({ below: { listed: 1, sold: 1 }, in: { listed: 2, sold: 1 }, above: { listed: 1, sold: 0 } });
    expect(s.belowFloor).toBe(1);
    expect(s.sold).toBe(2);
  });

  it("compares inside and outside only with enough listings on each side", () => {
    const few = [...Array(MIN_FOR_CLAIM)].map((_, i) => sale(1100, i < 4, i));
    expect(salesSummary([...few, sale(1500, false)], band, null).comparison).toBeNull();
    const many = [...few, ...[...Array(MIN_FOR_CLAIM)].map((_, i) => sale(1500, i < 1, i + 10))];
    expect(salesSummary(many, band, null).comparison).toEqual({ inside: 0.8, outside: 0.2, insideListed: 5, outsideListed: 5 });
  });

  it("validates what the seller types", () => {
    expect(saleSchema.safeParse({ date: "1/12/2026", price: 100, sold: true }).success).toBe(false);
    expect(saleSchema.safeParse({ date: "2026-12-01", price: 0, sold: true }).success).toBe(false);
    expect(saleSchema.parse({ date: "2026-12-01", price: "1299", sold: false, units: "" })).toEqual({ date: "2026-12-01", price: 1299, sold: false, platform: "instagram" });
  });
});

describe("the sales log on disk", () => {
  beforeAll(() => {
    vi.stubEnv("DATA_DIR", mkdtempSync(path.join(tmpdir(), "haat-sales-")));
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
  });

  it("adds in date order, removes by id, and refuses a bad report id", async () => {
    const { addSale, readSales, removeSale } = await import("@/lib/research/sales-store");
    const id = "abcdef123456";
    await addSale(id, { date: "2026-12-05", price: 1200, sold: false });
    const two = await addSale(id, { date: "2026-12-01", price: 1100, sold: true, units: 2 });
    expect(two.map((s) => s.date)).toEqual(["2026-12-01", "2026-12-05"]);
    const one = await removeSale(id, two[0].id);
    expect(one).toHaveLength(1);
    expect(await readSales(id)).toHaveLength(1);
    expect(await readSales("../etc/passwd")).toEqual([]);
  });
});

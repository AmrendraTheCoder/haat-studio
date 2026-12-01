import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { blobRead, storesInBlob } from "@/lib/blob";
import { env } from "@/lib/env";
import { MARKET_ATTRS, MARKET_TYPES, type Catalogue, type MarketAttr, type MarketType } from "./engines";

/**
 * The compact listings catalogue written by analysis/market.py --app-out. Read once and kept in
 * memory (it is about 1 MB); re-read when the file changes. Null when there is none: everything
 * that uses it must work without it.
 */
let cached: { file: string; mtime: number; data: Catalogue } | null = null;

/** Where the catalogue sits in the Blob store, for hosts whose deploy has no data/ folder (Vercel). */
export const CATALOGUE_BLOB = "market/catalogue.json";
const BLOB_TTL_MS = 10 * 60 * 1000;
let fromBlob: { at: number; data: Catalogue | null } | null = null;

export function parseCatalogue(text: string): Catalogue | null {
  try {
    const data = JSON.parse(text) as Catalogue;
    return data.version === 1 && data.categories ? data : null;
  } catch {
    return null;
  }
}

/**
 * The file on disk first. Where there is none and the host stores in Blob, the copy uploaded with
 * `npm run market:upload`; the answer (found or not) is kept for ten minutes, so a missing
 * catalogue does not cost a network call on every request.
 */
export async function loadCatalogue(
  file = path.resolve(/*turbopackIgnore: true*/ process.cwd(), env().MARKET_FILE),
  blob: { enabled: () => boolean; read: (p: string) => Promise<Buffer | null>; now?: () => number } = { enabled: storesInBlob, read: blobRead },
): Promise<Catalogue | null> {
  try {
    const { mtimeMs } = await stat(file);
    if (cached && cached.file === file && cached.mtime === mtimeMs) return cached.data;
    const data = parseCatalogue(await readFile(file, "utf8"));
    if (!data) return null;
    cached = { file, mtime: mtimeMs, data };
    return data;
  } catch {
    if (!blob.enabled()) return null;
    const now = (blob.now ?? Date.now)();
    if (fromBlob && now - fromBlob.at < BLOB_TTL_MS) return fromBlob.data;
    let data: Catalogue | null = null;
    try {
      const buf = await blob.read(CATALOGUE_BLOB);
      data = buf ? parseCatalogue(buf.toString("utf8")) : null;
    } catch {
      data = null;
    }
    fromBlob = { at: now, data };
    return data;
  }
}

/** For tests. */
export const forgetCatalogue = () => {
  cached = null;
  fromBlob = null;
};

/** What the research form offers: the product types the catalogue has, and each one's attribute values. */
export type MarketOptions = { type: MarketType; label: string; listings: number; values: Partial<Record<MarketAttr, string[]>> }[];

export function marketOptions(cat: Catalogue | null): MarketOptions {
  if (!cat) return [];
  return MARKET_TYPES.flatMap((type) => {
    const c = cat.categories[type];
    if (!c) return [];
    const values = Object.fromEntries(MARKET_ATTRS.filter((k) => c.values[k]?.length).map((k) => [k, c.values[k].filter((v) => v !== "Other")]));
    return [{ type, label: c.label, listings: c.after_cleaning, values }];
  });
}

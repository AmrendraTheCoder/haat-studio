import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { blobReadJSON, blobWriteJSON, storesInBlob } from "@/lib/blob";
import { env } from "@/lib/env";
import { REPORT_ID } from "@/lib/research/schema";
import { PHOTO_KEY, type Product, type ProductPatch } from "./schema";

/** Stored like the sales log: Vercel Blob on the website, DATA_DIR on a laptop. */
const rel = (name: string) => `products/${name}.json`;
const file = (name: string) => path.resolve(process.cwd(), env().DATA_DIR, rel(name));

async function read<T>(name: string): Promise<T | null> {
  if (storesInBlob()) return blobReadJSON<T>(rel(name));
  try {
    return JSON.parse(await readFile(file(name), "utf8")) as T;
  } catch {
    return null;
  }
}

async function write(name: string, value: unknown) {
  if (storesInBlob()) return blobWriteJSON(rel(name), value);
  await mkdir(path.dirname(file(name)), { recursive: true });
  await writeFile(`${file(name)}.tmp`, JSON.stringify(value, null, 2));
  await rename(`${file(name)}.tmp`, file(name));
}

export async function readProduct(key: string): Promise<Product | null> {
  return PHOTO_KEY.test(key) ? read<Product>(key) : null;
}

/**
 * Merges the patch into the product; a report link is also recorded the other way round.
 * A report belongs to one photo: a link to a report that another photo already has is left out,
 * so one product's listing kit never names another product.
 */
export async function saveProduct(key: string, patch: ProductPatch): Promise<Product> {
  let p = patch;
  if (patch.researchId) {
    const owner = await photoForReport(patch.researchId);
    if (owner && owner !== key) p = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "researchId")) as ProductPatch;
  }
  const next: Product = { ...((await readProduct(key)) ?? {}), ...p, updated: new Date().toISOString() };
  await write(key, next);
  if (p.researchId) await write(`report-${p.researchId}`, { key });
  return next;
}

/** The photo a report was linked to, if any. */
export async function photoForReport(id: string): Promise<string | null> {
  if (!REPORT_ID.test(id)) return null;
  const link = await read<{ key: string }>(`report-${id}`);
  return link && PHOTO_KEY.test(link.key) ? link.key : null;
}

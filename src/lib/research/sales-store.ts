import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { blobReadJSON, blobWriteJSON, storesInBlob } from "@/lib/blob";
import { env } from "@/lib/env";
import type { Sale, SaleInput } from "@/lib/market/sales";
import { saleSchema } from "@/lib/market/sales";
import { REPORT_ID } from "./schema";

/**
 * A report's sales log, stored beside the report (Vercel Blob on the website, DATA_DIR on a
 * laptop). There are no accounts: whoever has the report's link can read the log, and adding to it
 * needs the studio passcode, like everything else that writes.
 */
const file = (id: string) => path.resolve(process.cwd(), env().DATA_DIR, "research", "sales", `${id}.json`);
const MAX_ENTRIES = 500;

export async function readSales(id: string): Promise<Sale[]> {
  if (!REPORT_ID.test(id)) return [];
  if (storesInBlob()) return (await blobReadJSON<Sale[]>(`research/sales/${id}.json`)) ?? [];
  try {
    return JSON.parse(await readFile(file(id), "utf8")) as Sale[];
  } catch {
    return [];
  }
}

async function write(id: string, sales: Sale[]) {
  if (storesInBlob()) return blobWriteJSON(`research/sales/${id}.json`, sales);
  await mkdir(path.dirname(file(id)), { recursive: true });
  await writeFile(`${file(id)}.tmp`, JSON.stringify(sales, null, 2));
  await rename(`${file(id)}.tmp`, file(id));
}

export async function addSale(id: string, input: SaleInput): Promise<Sale[]> {
  const sale: Sale = { ...saleSchema.parse(input), id: randomBytes(4).toString("hex") };
  const sales = [...(await readSales(id)), sale].sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_ENTRIES);
  await write(id, sales);
  return sales;
}

export async function removeSale(id: string, saleId: string): Promise<Sale[]> {
  const sales = (await readSales(id)).filter((s) => s.id !== saleId);
  await write(id, sales);
  return sales;
}

/**
 * Puts the compact listings catalogue (derived numbers only: no titles, brands or photos) into the
 * private Vercel Blob store, where the deployed site reads it. The deploy itself has no data/ folder.
 *
 *   npm run market:upload            upload data/market/catalogue.json
 *   npm run market:upload -- --remove   take it out of the store again
 *
 * Needs BLOB_READ_WRITE_TOKEN (.env.local, from `vercel env pull`).
 */
import { readFileSync } from "node:fs";
import { blobDelete, blobRead, blobWrite } from "@/lib/blob";
import { CATALOGUE_BLOB, parseCatalogue } from "@/lib/market/catalogue";

async function main() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is not set. Run `vercel env pull .env.local` first.");
  if (process.argv.includes("--remove")) {
    await blobDelete([CATALOGUE_BLOB]);
    console.log("Removed the catalogue from the store. The site switches the listings comparison off within ten minutes.");
    return;
  }
  const file = process.env.MARKET_FILE ?? "data/market/catalogue.json";
  const text = readFileSync(file, "utf8");
  const cat = parseCatalogue(text);
  if (!cat) throw new Error(`${file} is not a version 1 catalogue.`);
  // The file must hold numbers only: a title, a link or a brand name in it would be republishing listings.
  if (/https?:\/\/|"title"|"brand"|"url"|"image"/i.test(text)) throw new Error("The catalogue holds text that looks like raw listings. Not uploaded.");
  await blobWrite(CATALOGUE_BLOB, text, "application/json");
  const back = await blobRead(CATALOGUE_BLOB);
  if (!back || back.length !== Buffer.byteLength(text)) throw new Error("Uploaded, but reading it back did not match.");
  const n = Object.values(cat.categories).reduce((s, c) => s + (c?.after_cleaning ?? 0), 0);
  console.log(`Uploaded ${file}: ${Object.keys(cat.categories).length} categories, ${n.toLocaleString("en-IN")} listings summarised, ${(back.length / 1024).toFixed(0)} KB. The site picks it up within ten minutes.`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});

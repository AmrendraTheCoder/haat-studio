import { del, get, list, put } from "@vercel/blob";

/**
 * Shared storage for hosts without a disk that lasts (Vercel): a private Vercel Blob store.
 *
 * On Vercel every request can run on a different short-lived instance, each with its own /tmp.
 * A photo saved by one instance was missing for the next request (broken images, "Photos made: 0").
 * With a Blob store connected (BLOB_READ_WRITE_TOKEN), results, the quota ledger and research
 * reports are kept there instead. A laptop or a Docker host keeps using DATA_DIR on disk; set
 * STORAGE=blob to use the Blob store anywhere (for testing it).
 */
export function storesInBlob(): boolean {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return false;
  if (process.env.STORAGE === "disk") return false;
  return process.env.STORAGE === "blob" || Boolean(process.env.VERCEL);
}

/** Everything this app stores lives under one folder of the store. */
const ROOT = "haat-data/";
const full = (p: string) => ROOT + p.replace(/^\/+/, "");

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function blobRead(path: string): Promise<Buffer | null> {
  try {
    // useCache: false — a quota ledger or a featured list must be the latest copy, not a cached one.
    const r = await get(full(path), { access: "private", useCache: false });
    if (!r || !("stream" in r) || !r.stream) return null;
    return await streamToBuffer(r.stream);
  } catch (err) {
    if (/not found|404/i.test((err as Error).message)) return null;
    throw err;
  }
}

export async function blobWrite(path: string, data: Buffer | string, contentType = "application/octet-stream"): Promise<void> {
  await put(full(path), data, { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType });
}

export async function blobDelete(paths: string[]): Promise<void> {
  if (paths.length) await del(paths.map(full));
}

/** Paths (without the root folder) under a prefix; `folded` lists only the next level of "folders". */
export async function blobList(prefix: string, folded = false): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const page = folded
      ? await list({ prefix: full(prefix), mode: "folded", cursor, limit: 1000 })
      : await list({ prefix: full(prefix), cursor, limit: 1000 });
    if (folded && "folders" in page) out.push(...(page.folders as string[]).map((f) => f.slice(ROOT.length)));
    else out.push(...page.blobs.map((b) => b.pathname.slice(ROOT.length)));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

export async function blobReadJSON<T>(path: string): Promise<T | null> {
  const b = await blobRead(path);
  if (!b) return null;
  try {
    return JSON.parse(b.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export const blobWriteJSON = (path: string, value: unknown) => blobWrite(path, JSON.stringify(value, null, 2), "application/json");

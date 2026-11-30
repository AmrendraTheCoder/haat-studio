import { afterEach, describe, expect, it } from "vitest";
import { storesInBlob } from "@/lib/blob";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("where data is stored", () => {
  it("uses the Blob store on Vercel when one is connected, and the disk everywhere else", () => {
    delete process.env.STORAGE;
    delete process.env.VERCEL;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(storesInBlob()).toBe(false); // laptop, no store
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_x";
    expect(storesInBlob()).toBe(false); // laptop with the token pulled into .env.local: still the disk
    process.env.VERCEL = "1";
    expect(storesInBlob()).toBe(true); // Vercel with a store
    process.env.STORAGE = "disk";
    expect(storesInBlob()).toBe(false); // forced off
    delete process.env.VERCEL;
    process.env.STORAGE = "blob";
    expect(storesInBlob()).toBe(true); // forced on, for testing
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(storesInBlob()).toBe(false); // never without a token
  });
});

import { checkQuality } from "./quality";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";
import { PRESETS } from "@/lib/presets";
import { echo } from "./echo";
import { fashnLoraSpace, fashnSpace } from "./fashn-space";
import { localFashn, localLora } from "./local-lora";
import { blobStore, diskStore } from "./store";
import { storesInBlob } from "@/lib/blob";
import { TEST_ENGINES } from "@/lib/engines";
import { gpuLedger } from "./quota-ledger";
import { createStudio, type Studio } from "./studio";
import type { Engine } from "./types";

/** Adding an engine is one entry here plus its adapter file. */
const ENGINES: Record<string, () => Engine> = {
  "fashn-space": () => fashnSpace(),
  "fashn-lora-space": () => fashnLoraSpace(),
  "local-lora": () => localLora(),
  "local-fashn": () => localFashn(),
  echo: () => echo(),
};

export function enginesFromEnv(): Engine[] {
  return env()
    .TRYON_ENGINES.split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .map((id) => {
      const make = ENGINES[id];
      if (!make) throw new Error(`Unknown engine "${id}" in TRYON_ENGINES. Known: ${Object.keys(ENGINES).join(", ")}`);
      return make();
    });
}

// resolve, not join: an absolute DATA_DIR must stay absolute rather than nest under the project.
export const resultsDir = () => path.resolve(process.cwd(), env().DATA_DIR, "results");
// On Vercel each request may run on another instance with its own /tmp, so results go to the
// connected Blob store there; a laptop or a Docker host keeps them on disk (lib/blob.ts).
export const store = () => (storesInBlob() ? blobStore() : diskStore(resultsDir()));

/** What the studio can offer for each model choice, for the model picker. Never throws. */
export function modelAvailability(): Record<"base" | "tuned", { available: boolean; engine?: string; adapter?: string; local?: boolean; reason?: string }> {
  let all: Engine[] = [];
  try {
    all = enginesFromEnv();
  } catch {
    /* an unknown engine id is reported by the studio itself */
  }
  const pick = (variant: "base" | "tuned") => {
    const of = all.filter((e) => TEST_ENGINES.has(e.id) || (e.variant ?? "base") === variant);
    const ready = of.find((e) => e.configured);
    if (ready) return { available: true, engine: ready.id, adapter: ready.adapter, local: ready.local };
    return { available: false, reason: of[0]?.missing ?? (variant === "tuned" ? "add local-lora or fashn-lora-space to TRYON_ENGINES" : "no engine set up") };
  };
  return { base: pick("base"), tuned: pick("tuned") };
}

/** What's left of the free GPU quota — null when no quota-spending engine is set up (demo or test engine). */
export async function readQuota() {
  const ready = enginesFromEnv().find((e) => e.configured);
  if (!ready || TEST_ENGINES.has(ready.id)) return null;
  return gpuLedger(store()).status();
}

// One studio per process. On globalThis because `next dev` re-evaluates
// modules on every edit, and a second studio would mean a second GPU lock
// and a second in-flight map — the exact double submission they prevent.
//
// The studio outlives the module, so it must not keep functions from the module version that
// created it: after an edit it would still use the old engine registry ("Unknown engine" for an
// engine added since). Each evaluation of this module publishes its current functions on
// globalThis, and the studio always calls through them. STUDIO_REV replaces a studio created by
// an older version of this wiring.
const STUDIO_REV = 2;
const g = globalThis as {
  __haatStudio?: Studio;
  __haatStudioRev?: number;
  __haatWiring?: { engines: () => Engine[]; quality: typeof checkQuality };
};
g.__haatWiring = { engines: enginesFromEnv, quality: checkQuality };

export function studio(): Studio {
  if (!g.__haatStudio || g.__haatStudioRev !== STUDIO_REV) {
    g.__haatStudio = createStudio({
      engines: () => (g.__haatWiring?.engines ?? enginesFromEnv)(),
      store: store(),
      timeoutMs: env().TRYON_TIMEOUT_MS,
      usage: gpuLedger(store()),
      quality: (input) => (g.__haatWiring?.quality ?? checkQuality)(input),
    });
    g.__haatStudioRev = STUDIO_REV;
  }
  return g.__haatStudio;
}

export async function readPreset(id: string): Promise<Buffer | null> {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) return null;
  try {
    return await readFile(path.join(process.cwd(), "public", "presets", preset.file));
  } catch {
    return null;
  }
}

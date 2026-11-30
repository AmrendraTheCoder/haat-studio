import { Client, handle_file, type Status } from "@gradio/client";
import { env } from "@/lib/env";
import { EngineError, QUALITY_STEPS, type Engine } from "./types";

/**
 * FASHN VTON 1.5 on its official Hugging Face Space (ZeroGPU, free).
 *
 * Verified 2026-10-02: the endpoint accepts anonymous calls and queues them,
 * then refuses with "exceeded your ZeroGPU runs limit". An HF token is what
 * buys GPU time, so without one this engine reports itself unconfigured
 * rather than pretending to work.
 *
 * Parameter names come from the Space's /gradio_api/info. If FASHN renames
 * one, `npm run engine:check` fails before a seller sees it.
 */
export const FASHN_SPACE = "fashn-ai/fashn-vton-1.5";
export const FASHN_ENDPOINT = "/try_on";
export const FASHN_PARAMETERS = [
  "person_image",
  "garment_image",
  "category",
  "garment_photo_type",
  "num_timesteps",
  "guidance_scale",
  "seed",
  "segmentation_free",
] as const;

/**
 * The same Gradio API on a copy of FASHN's Space with the Haat LoRA adapter merged into the
 * weights (ml/haat_ft/lora.py merge). Configured by LORA_SPACE=owner/name; the adapter name in
 * the cache key comes from LORA_ADAPTER, so results from different adapters never mix.
 */
export function fashnLoraSpace(space = env().LORA_SPACE, token = env().HF_TOKEN, adapter = adapterName(env().LORA_ADAPTER)): Engine {
  const missing = !space ? "LORA_SPACE is not set — no Space serves the tuned model yet" : !token ? "HF_TOKEN is not set" : undefined;
  return { ...fashnSpace(token, [space ?? FASHN_SPACE]), id: "fashn-lora-space", label: `FASHN VTON 1.5 + Haat LoRA · ${space ?? "no Space"}`, variant: "tuned", adapter, configured: !missing, missing };
}

/** "ml/runs/laptop-v1/lora-best.safetensors" → "laptop-v1": the training run names the adapter. */
export const adapterName = (file: string) => file.split(/[\\/]/).slice(-2, -1)[0] || file.replace(/\.safetensors$/, "");

/**
 * FASHN's public Space has one shared queue. When it is full, Gradio refuses new jobs at once with
 * "This application is currently busy. Please try again." Nothing is spent, so the engine waits
 * and tries again a few times (while the seller sees "waiting for a free GPU") before giving up.
 */
export const BUSY_RETRY_SECONDS = [15, 30, 45];
export const isBusy = (e: unknown) => e instanceof EngineError && /currently busy|queue is full|too many requests/i.test(e.message);

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });

/**
 * Public copies of FASHN's Space that run the same model with the same /try_on API (checked
 * 2026-11-30: running on ZeroGPU, empty queues). FASHN's own Space comes first; when its queue is
 * full or it is down, the engine moves straight to the next copy. ZeroGPU quota belongs to the
 * caller's token, so a copy spends the same quota as the original. FASHN_SPACES overrides the list.
 */
export const FASHN_MIRRORS = ["merve/fashn-vton-1.5", "Nymbo/fashn-vton-1.5", "hmajid2301/fashn-vton-1.5"];
const spaceList = () => {
  const fromEnv = process.env.FASHN_SPACES?.split(",").map((s) => s.trim()).filter(Boolean);
  return fromEnv?.length ? fromEnv : [FASHN_SPACE, ...FASHN_MIRRORS];
};

type SpaceEngine = Engine & { runOnce(input: Parameters<Engine["run"]>[0], onEvent: Parameters<Engine["run"]>[1], signal: AbortSignal, space: string): Promise<Buffer> };

export function fashnSpace(token = env().HF_TOKEN, spaces: string | string[] = spaceList(), retrySeconds: number[] = BUSY_RETRY_SECONDS): SpaceEngine {
  const list = Array.isArray(spaces) ? spaces : [spaces];
  return {
    async run(input, onEvent, signal) {
      for (let round = 0; ; round++) {
        let last: unknown;
        for (const space of list) {
          try {
            return await this.runOnce(input, onEvent, signal, space);
          } catch (err) {
            last = err;
            // Full queue or a Space that is down: the next copy may be free. Anything else (quota,
            // a bad photo, a real failure) would be the same everywhere, so stop here.
            const moveOn = isBusy(err) || (err instanceof EngineError && err.kind === "unavailable");
            if (!moveOn || signal.aborted) throw err;
          }
        }
        if (!isBusy(last) || round >= retrySeconds.length) throw last;
        onEvent({ type: "queued", position: null, etaSeconds: retrySeconds[round] });
        await pause(retrySeconds[round] * 1000, signal);
      }
    },
    id: "fashn-space",
    label: "FASHN VTON 1.5 · Hugging Face ZeroGPU",
    variant: "base",
    configured: Boolean(token),
    missing: token ? undefined : "HF_TOKEN is not set — anonymous calls get no ZeroGPU quota",

    async runOnce(input, onEvent, signal, space) {
      let client: Client;
      try {
        client = await Client.connect(space, {
          token: token as `hf_${string}`,
          events: ["data", "status"],
        });
      } catch (err) {
        throw new EngineError(`could not reach the Space: ${(err as Error).message}`, "unavailable");
      }
      signal.throwIfAborted();

      const job = client.submit(FASHN_ENDPOINT, {
        person_image: handle_file(new Blob([new Uint8Array(input.person)], { type: "image/jpeg" })),
        garment_image: handle_file(new Blob([new Uint8Array(input.garment)], { type: "image/jpeg" })),
        category: input.settings.category,
        garment_photo_type: input.settings.photoType,
        num_timesteps: QUALITY_STEPS[input.settings.quality],
        guidance_scale: 1.5,
        seed: input.settings.seed,
        segmentation_free: !input.masked,
      } satisfies Record<(typeof FASHN_PARAMETERS)[number], unknown>);

      // Cancelling frees our place in the Space's queue; without it a
      // timed-out request still spends the GPU quota after we stop listening.
      const cancel = () => void job.cancel().catch(() => {});
      signal.addEventListener("abort", cancel, { once: true });

      try {
        for await (const msg of job) {
          if (msg.type === "status") {
            const status = msg as Status & { original_msg?: string };
            if (status.stage === "error") throw classify(status);
            if (status.original_msg === "process_starts") {
              onEvent({ type: "running", etaSeconds: status.eta ?? null });
            } else if (status.stage === "pending" && status.position !== undefined) {
              onEvent({ type: "queued", position: status.position, etaSeconds: status.eta ?? null });
            }
          } else if (msg.type === "data") {
            const file = (msg.data as { url?: string }[])[0];
            if (!file?.url) throw new EngineError("the Space returned no image", "unknown");
            const res = await fetch(file.url, { signal, headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) throw new EngineError(`downloading the result failed: HTTP ${res.status}`, "unavailable");
            return Buffer.from(await res.arrayBuffer());
          }
        }
      } finally {
        signal.removeEventListener("abort", cancel);
      }

      signal.throwIfAborted();
      throw new EngineError("the Space closed the stream without a result", "unknown");
    },
  };
}

/**
 * ZeroGPU's wording is the only signal we get, so classify on it. Observed:
 *   "You have exceeded your ZeroGPU runs limit. Authenticate with a Hugging Face token…"
 * and documented for signed-in users:
 *   "You have exceeded your GPU quota (60s requested vs. 12s left). Try again in 0:13:21"
 */
export function classify(status: Pick<Status, "message" | "title">): EngineError {
  const text = [status.title, typeof status.message === "string" ? status.message : ""]
    .filter(Boolean)
    .join(": ") || "the Space reported an error without a message";

  if (/quota|runs limit/i.test(text)) {
    const wait = text.match(/try again in (\d+):(\d{2}):(\d{2})/i);
    const seconds = wait ? Number(wait[1]) * 3600 + Number(wait[2]) * 60 + Number(wait[3]) : undefined;
    return new EngineError(text, "quota", seconds);
  }
  if (/no gpu was available|gpu task aborted|worker error|sleeping|building|restart|currently busy|queue is full|too many requests/i.test(text)) {
    return new EngineError(text, "unavailable");
  }
  if (/please upload/i.test(text)) return new EngineError(text, "input");
  return new EngineError(text, "unknown");
}

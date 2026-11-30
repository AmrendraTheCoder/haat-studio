import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import type { ChildProcess } from "node:child_process";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { adapterName, classify, fashnLoraSpace, fashnSpace, isBusy } from "@/lib/tryon/fashn-space";
import { classifyPython, localLora } from "@/lib/tryon/local-lora";
import { cacheKey, memoryStore } from "@/lib/tryon/store";
import { createStudio, enginesFor, explain, keySpace, type TryOnRequest } from "@/lib/tryon/studio";
import { EngineError, type Engine, type EngineEvent, type StreamEvent, type TryOnSettings } from "@/lib/tryon/types";

let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 8, height: 12, channels: 3, background: "#2a6" } }).png().toBuffer();
});

const settings: TryOnSettings = { category: "tops", photoType: "flat-lay", quality: "fast", seed: 42 };
const request = (o: Partial<TryOnRequest> = {}): TryOnRequest => ({ garment: Buffer.from("g"), person: Buffer.from("p"), personId: "standing-men", settings, ...o });

function fake(id: string, extra: Partial<Engine> = {}): Engine & { calls: number } {
  const e = {
    id, label: id, configured: true, calls: 0, ...extra,
    run(_i: unknown, onEvent: (ev: EngineEvent) => void) {
      e.calls++;
      onEvent({ type: "running", etaSeconds: 1 });
      return Promise.resolve(png);
    },
  };
  return e;
}

describe("model choice in the studio (base vs LoRA-tuned)", () => {
  const base = () => fake("fashn-space", { variant: "base" });
  const tuned = () => fake("local-lora", { variant: "tuned", adapter: "laptop-v1", local: true });

  it("keeps the original cache keys for base requests", () => {
    expect(keySpace([base(), tuned()], "base")).toBe("");
    expect(keySpace([fake("echo")], "base")).toBe("test:echo");
  });

  it("gives tuned results their own key space, per adapter", () => {
    expect(keySpace([base(), tuned()], "tuned")).toBe("tuned:laptop-v1");
    const k1 = cacheKey(Buffer.from("g"), Buffer.from("p"), settings, keySpace([base(), tuned()], "base"));
    const k2 = cacheKey(Buffer.from("g"), Buffer.from("p"), settings, keySpace([base(), tuned()], "tuned"));
    expect(k1).not.toBe(k2);
  });

  it("only tries engines of the chosen variant (test engines serve both)", () => {
    const all = [base(), tuned(), fake("echo")];
    expect(enginesFor(all, "base").map((e) => e.id)).toEqual(["fashn-space", "echo"]);
    expect(enginesFor(all, "tuned").map((e) => e.id)).toEqual(["local-lora", "echo"]);
    expect(enginesFor([fake("legacy")], "base").map((e) => e.id)).toEqual(["legacy"]); // no variant = base
  });

  it("runs the tuned engine, records the model on the result, and spends no shared quota locally", async () => {
    const b = base(), t = tuned();
    const spent: string[] = [];
    const studio = createStudio({ engines: () => [b, t], store: memoryStore(), timeoutMs: 1000, usage: { run: (id) => spent.push(id), refused: () => {} } });
    const end = await studio.start(request({ model: "tuned" })).done;
    expect(end.type).toBe("done");
    expect(t.calls).toBe(1);
    expect(b.calls).toBe(0);
    if (end.type === "done") expect(end.result.model).toEqual({ variant: "tuned", adapter: "laptop-v1" });
    expect(spent).toEqual([]);
  });

  it("never serves a base result for a tuned request", async () => {
    const b = base(), t = tuned();
    const studio = createStudio({ engines: () => [b, t], store: memoryStore(), timeoutMs: 1000 });
    await studio.start(request()).done;
    const second = await studio.start(request({ model: "tuned" })).done;
    expect(second.type === "done" && second.cached).toBe(false);
    expect(t.calls).toBe(1);
  });

  it("says so plainly when no tuned engine is set up", async () => {
    const studio = createStudio({ engines: () => [base()], store: memoryStore(), timeoutMs: 1000 });
    const end = await studio.start(request({ model: "tuned" })).done;
    expect(end.type).toBe("error");
    if (end.type === "error") expect(end.message).toMatch(/tuned model/);
  });

  it("uses the engine's own time limit instead of the studio's", async () => {
    const slow: Engine = {
      id: "local-lora", label: "slow", configured: true, variant: "tuned", adapter: "a", local: true, timeoutMs: 400,
      run: (_i, _o, signal) => new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve(png), 150);
        signal.addEventListener("abort", () => (clearTimeout(t), reject(signal.reason)));
      }),
    };
    const studio = createStudio({ engines: () => [slow], store: memoryStore(), timeoutMs: 50 });
    const events: StreamEvent[] = [];
    const job = studio.start(request({ model: "tuned" }));
    job.subscribe((e) => events.push(e));
    expect((await job.done).type).toBe("done");
  });
});

describe("LoRA engines", () => {
  it("names the adapter after its training run", () => {
    expect(adapterName("ml/runs/laptop-v1/lora-best.safetensors")).toBe("laptop-v1");
    expect(adapterName("C:\\runs\\indian-v2\\lora.safetensors")).toBe("indian-v2");
  });

  it("the hosted tuned engine needs LORA_SPACE and is a tuned variant", () => {
    const off = fashnLoraSpace(undefined, "hf_x", "laptop-v1");
    expect(off.configured).toBe(false);
    expect(off.missing).toMatch(/LORA_SPACE/);
    const on = fashnLoraSpace("me/haat-lora", "hf_x", "laptop-v1");
    expect(on).toMatchObject({ id: "fashn-lora-space", variant: "tuned", adapter: "laptop-v1", configured: true });
    expect(fashnSpace("hf_x").variant).toBe("base");
  });

  it("local-lora reports what is missing instead of failing later", () => {
    const e = localLora({ root: "/x", python: "py", adapter: "a.safetensors", exists: (p) => !p.endsWith("a.safetensors") });
    expect(e.configured).toBe(false);
    expect(e.missing).toMatch(/adapter is missing/);
    expect(localLora({ root: "/x", python: "py", adapter: "a", exists: () => false }).missing).toMatch(/Python environment/);
  });

  it("local-lora runs ml/scripts/sample.py with the adapter and returns its image", async () => {
    let seen: { cmd: string; args: string[]; cwd: string } | null = null;
    const spawn = (cmd: string, args: string[], opts: { cwd: string }) => {
      seen = { cmd, args, cwd: opts.cwd };
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter() as never, stderr: new EventEmitter(), kill: () => true }) as unknown as ChildProcess;
      (child.stdout as unknown as { resume: () => void }).resume = () => {};
      setTimeout(() => {
        writeFileSync(args[args.indexOf("--out") + 1], png);
        child.emit("close", 0);
      }, 5);
      return child;
    };
    const e = localLora({ root: "/proj", python: "py", adapter: "ml/runs/laptop-v1/lora-best.safetensors", exists: () => true, spawn });
    expect(e).toMatchObject({ configured: true, variant: "tuned", local: true, adapter: "laptop-v1" });
    const events: EngineEvent[] = [];
    const out = await e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, (ev) => events.push(ev), new AbortController().signal);
    expect(out.equals(png)).toBe(true);
    expect(seen!.cmd).toBe("/proj/py");
    expect(seen!.cwd).toBe("/proj/ml");
    expect(seen!.args[0]).toBe("/proj/ml/scripts/sample.py");
    expect(seen!.args).toEqual(expect.arrayContaining(["--lora", "/proj/ml/runs/laptop-v1/lora-best.safetensors", "--steps", "20", "--seed", "42", "--category", "tops", "--scale", "0.5"]));
    expect(events[0]).toMatchObject({ type: "running" });
  });

  it("sorts Python failures into engine error kinds", () => {
    expect(classifyPython("RuntimeError: MPS backend out of memory", 1).kind).toBe("unavailable");
    expect(classifyPython("ModuleNotFoundError: No module named 'fashn_vton'", 1).kind).toBe("unavailable");
    expect(classifyPython("ValueError: No person detected in the image", 1).kind).toBe("input");
    expect(classifyPython("something else", 2).kind).toBe("unknown");
  });
});

describe("local-lora failure messages", () => {
  it("reports a SIGKILL as running out of memory, not the shutdown warning", () => {
    const e = classifyPython("step 3\n/x/resource_tracker.py:254: UserWarning: resource_tracker: leaked\n  warnings.warn('resource_tracker: There appear to be %d '", null, "SIGKILL");
    expect(e.kind).toBe("unavailable");
    expect(e.message).toMatch(/out of memory/);
  });
  it("skips trailing warnings to find the real error line", () => {
    const e = classifyPython("Traceback\nValueError: bad image size\n  warnings.warn('x')", 1);
    expect(e.message).toMatch(/ValueError: bad image size/);
  });
});

describe("FASHN Space busy refusals", () => {
  const busy = () => new EngineError("This application is currently busy. Please try again.", "unavailable");

  it("classifies Gradio's queue-full refusal as busy and retryable", () => {
    const e = classify({ title: undefined, message: "This application is currently busy. Please try again." } as never);
    expect(e.kind).toBe("unavailable");
    expect(isBusy(e)).toBe(true);
    expect(isBusy(new EngineError("runs limit", "quota"))).toBe(false);
  });

  it("waits and retries while the queue is full, showing the wait as queued", async () => {
    const e = fashnSpace("hf_x", "s", [0, 0, 0]);
    let calls = 0;
    e.runOnce = async () => {
      calls++;
      if (calls < 3) throw busy();
      return png;
    };
    const events: EngineEvent[] = [];
    const out = await e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, (ev) => events.push(ev), new AbortController().signal);
    expect(out.equals(png)).toBe(true);
    expect(calls).toBe(3);
    expect(events.filter((ev) => ev.type === "queued")).toHaveLength(2);
  });

  it("gives up after the last retry and tells the seller plainly", async () => {
    const e = fashnSpace("hf_x", "s", [0]);
    e.runOnce = async () => {
      throw busy();
    };
    await expect(e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, () => {}, new AbortController().signal)).rejects.toThrow(/currently busy/);
    expect(explain([{ engine: "fashn-space", kind: "unavailable", message: "This application is currently busy. Please try again." }])).toMatch(/free GPU is full right now.*Nothing was spent/);
  });

  it("does not retry other errors", async () => {
    const e = fashnSpace("hf_x", "s", [0, 0]);
    let calls = 0;
    e.runOnce = async () => {
      calls++;
      throw new EngineError("runs limit", "quota");
    };
    await expect(e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, () => {}, new AbortController().signal)).rejects.toThrow(/runs limit/);
    expect(calls).toBe(1);
  });
});

describe("masked mode (replace only the garment's region)", () => {
  it("is used for the tuned AI always, and for separates on a model in a one-piece", async () => {
    const { maskedFor } = await import("@/lib/tryon/types");
    expect(maskedFor("tops", "tuned", "separates")).toBe(true);
    expect(maskedFor("tops", "base", "one-piece")).toBe(true);
    expect(maskedFor("bottoms", "base", "one-piece")).toBe(true);
    expect(maskedFor("one-pieces", "base", "one-piece")).toBe(false);
    expect(maskedFor("tops", "base", "separates")).toBe(false);
    expect(maskedFor("tops", "base", undefined)).toBe(false);
  });

  it("gives masked results their own cache keys and records the mode", async () => {
    const e = fake("fashn-space", { variant: "base" });
    let seen: unknown;
    e.run = (input, onEvent) => ((seen = input), onEvent({ type: "running", etaSeconds: 1 }), Promise.resolve(png));
    const studio = createStudio({ engines: () => [e], store: memoryStore(), timeoutMs: 1000 });
    const a = studio.start(request());
    const b = studio.start(request({ masked: true }));
    expect(a.key).not.toBe(b.key);
    const end = await b.done;
    expect((seen as { masked?: boolean }).masked).toBe(true);
    if (end.type === "done") expect(end.result.masked).toBe(true);
  });

  it("passes --masked to the local sampler", async () => {
    let args: string[] = [];
    const spawn = (_cmd: string, a: string[]) => {
      args = a;
      const child = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { resume: () => {} }), stderr: new EventEmitter(), kill: () => true }) as unknown as ChildProcess;
      setTimeout(() => (writeFileSync(a[a.indexOf("--out") + 1], png), child.emit("close", 0, null)), 5);
      return child;
    };
    const e = localLora({ root: "/proj", python: "py", adapter: "a/b/c.safetensors", exists: () => true, spawn });
    await e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings, masked: true }, () => {}, new AbortController().signal);
    expect(args).toContain("--masked");
  });
});

describe("FASHN Space copies", () => {
  it("moves to the next copy when a Space is full or down, without waiting", async () => {
    const e = fashnSpace("hf_x", ["official", "copy-a", "copy-b"], [0]);
    const tried: string[] = [];
    e.runOnce = async (_i, _o, _s, space) => {
      tried.push(space);
      if (space === "official") throw new EngineError("This application is currently busy. Please try again.", "unavailable");
      if (space === "copy-a") throw new EngineError("could not reach the Space: 503", "unavailable");
      return png;
    };
    const events: EngineEvent[] = [];
    await e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, (ev) => events.push(ev), new AbortController().signal);
    expect(tried).toEqual(["official", "copy-a", "copy-b"]);
    expect(events.some((ev) => ev.type === "queued")).toBe(false);
  });

  it("stops at once on a quota refusal: every copy spends the same token's quota", async () => {
    const e = fashnSpace("hf_x", ["official", "copy-a"], [0]);
    const tried: string[] = [];
    e.runOnce = async (_i, _o, _s, space) => {
      tried.push(space);
      throw new EngineError("You have exceeded your ZeroGPU runs limit", "quota");
    };
    await expect(e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, () => {}, new AbortController().signal)).rejects.toThrow(/runs limit/);
    expect(tried).toEqual(["official"]);
  });

  it("uses FASHN's own Space first, then the public copies", async () => {
    const { FASHN_MIRRORS, FASHN_SPACE } = await import("@/lib/tryon/fashn-space");
    expect(FASHN_SPACE).toBe("fashn-ai/fashn-vton-1.5");
    expect(FASHN_MIRRORS.length).toBeGreaterThan(0);
  });
});

describe("no invented outfit: tops and bottoms need a model in separates", () => {
  it("blocks a top or bottom on the model in a dress and picks a model that suits", async () => {
    const { blocksOutfit, presetFor } = await import("@/lib/ui/catalogue");
    const { PRESETS } = await import("@/lib/presets");
    const dress = PRESETS.find((p) => p.id === "standing-women")!;
    expect(blocksOutfit(dress, "tops")).toBe(true);
    expect(blocksOutfit(dress, "bottoms")).toBe(true);
    expect(blocksOutfit(dress, "one-pieces")).toBe(false);
    expect(blocksOutfit(PRESETS.find((p) => p.id === "casual-women"), "tops")).toBe(false);
    expect(presetFor(dress, PRESETS, "tops")?.wearing).toBe("separates");
    expect(presetFor(dress, PRESETS, "one-pieces")?.id).toBe("standing-women");
  });

  it("never pairs a sample top or bottom with a model in a one-piece", async () => {
    const { ALL_SAMPLES, PRESETS } = await import("@/lib/presets");
    for (const s of ALL_SAMPLES.filter((x) => x.category !== "one-pieces")) {
      expect(PRESETS.find((p) => p.id === s.preset)?.wearing).toBe("separates");
    }
  });
});

describe("local Standard engine", () => {
  it("runs the sampler without an adapter as a base engine", async () => {
    const { localFashn } = await import("@/lib/tryon/local-lora");
    let args: string[] = [];
    const spawn = (_cmd: string, a: string[]) => {
      args = a;
      const child = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { resume: () => {} }), stderr: new EventEmitter(), kill: () => true }) as unknown as ChildProcess;
      setTimeout(() => (writeFileSync(a[a.indexOf("--out") + 1], png), child.emit("close", 0, null)), 5);
      return child;
    };
    const e = localFashn({ root: "/proj", python: "py", exists: (p) => !p.endsWith(".safetensors") || p.includes("model.safetensors"), spawn });
    expect(e).toMatchObject({ id: "local-fashn", variant: "base", local: true, configured: true });
    expect(e.adapter).toBeUndefined();
    await e.run({ garment: Buffer.from("g"), person: Buffer.from("p"), settings }, () => {}, new AbortController().signal);
    expect(args).not.toContain("--lora");
    expect(args).toContain("--scale");
  });
});

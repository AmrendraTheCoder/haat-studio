"use client";

import { useId, useState } from "react";
import { CopyButton } from "@/components/research/ReportActions";
import { passcodeHeaders } from "@/lib/client/passcode";
import { useI18n } from "@/lib/i18n/client";
import type { Kit } from "@/lib/market/kit";
import { inr } from "@/lib/posts/spec";

/** Milestone 4: the listing kit on the report page. Made on request, saved with the report. */
export function ListingKit({ reportId, initial, suggestedPrice, product, platform }: { reportId: string; initial?: Kit; suggestedPrice: number; product: string; platform: string }) {
  const { t } = useI18n();
  const K = t.kit;
  const ids = { price: useId(), sizes: useId(), product: useId() };
  const [kit, setKit] = useState<Kit | undefined>(initial);
  const [price, setPrice] = useState(String(initial?.price ?? suggestedPrice));
  const [sizes, setSizes] = useState("");
  const [name, setName] = useState(product);
  const [state, setState] = useState<"idle" | "working" | "error">("idle");
  const [error, setError] = useState("");

  async function make() {
    setState("working");
    try {
      const res = await fetch(`/api/research/${reportId}/kit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...passcodeHeaders() },
        body: JSON.stringify({ price: price.replace(/[^\d]/g, ""), sizes: sizes || undefined, product: name || undefined }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setKit(out as Kit);
      setState("idle");
    } catch (err) {
      setError((err as Error).message);
      setState("error");
    }
  }

  return (
    <section aria-labelledby="kit-h2" className="mt-8 overflow-hidden rounded-2xl border border-line bg-paper-glow">
      <div className="border-b border-line bg-paper-2/60 px-5 py-4">
        <h2 id="kit-h2" className="text-xl font-semibold tracking-tight">
          {K.h2}
        </h2>
        <p className="mt-1 text-sm text-ink-2">{K.lead(platform)}</p>
      </div>
      <div className="grid gap-4 border-b border-line p-5 sm:grid-cols-3 print:hidden">
        <Field id={ids.price} label={K.price}>
          <input id={ids.price} className="input min-h-11" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))} />
        </Field>
        <Field id={ids.sizes} label={K.sizes}>
          <input id={ids.sizes} className="input min-h-11" placeholder={K.sizesHint} value={sizes} maxLength={80} onChange={(e) => setSizes(e.target.value)} />
        </Field>
        <Field id={ids.product} label={K.product}>
          <input id={ids.product} className="input min-h-11" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="sm:col-span-3">
          <button type="button" className="btn-primary" disabled={state === "working" || !price} onClick={() => void make()}>
            {state === "working" ? K.working : kit ? K.remake : K.make}
          </button>
          <p role="status" aria-live="polite" className="mt-2 text-sm text-danger">
            {state === "error" ? `${K.failed}: ${error}` : ""}
          </p>
        </div>
      </div>

      {kit && (
        <div className="grid gap-px bg-line lg:grid-cols-2">
          <Card title={K.title} copy={kit.title}>
            <p className="font-semibold">{kit.title}</p>
            {kit.titleChars.bestQuarter && <p className="mt-1 text-xs text-ink-3">{K.chars(kit.titleChars.got, kit.titleChars.bestQuarter.p25, kit.titleChars.bestQuarter.p75)}</p>}
            <p className="mt-2 text-xs text-ink-3">{K.otherPlatforms}</p>
          </Card>
          <Card title={K.bullets} copy={kit.bullets.map((b) => `• ${b}`).join("\n")}>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {kit.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </Card>
          <Card title={K.description} copy={kit.description}>
            <p className="text-sm">{kit.description}</p>
          </Card>
          <Card title={K.alt} copy={kit.altText}>
            <p className="text-sm">{kit.altText}</p>
          </Card>
          <Card title={K.sizeCare} copy={[kit.sizeLine, kit.careLine].filter(Boolean).join("\n")}>
            <p className="text-sm font-medium">{K.priceLine(inr(kit.price), kit.floor ? inr(kit.floor) : null)}</p>
            {kit.belowFloor && <p className="mt-1 text-sm font-medium text-danger">{K.belowFloor}</p>}
            {kit.sizeLine && <p className="mt-2 text-sm">{kit.sizeLine}</p>}
            {kit.careLine && (
              <>
                <p className="mt-2 text-sm">{kit.careLine}</p>
                <p className="mt-1 text-xs text-ink-3">{K.careNote}</p>
              </>
            )}
          </Card>
          <Card title={K.hashtags} copy={kit.hashtags.join(" ")}>
            <p className="text-sm leading-relaxed">{kit.hashtags.join(" ")}</p>
          </Card>
          <div className="bg-paper-glow p-5 text-xs text-ink-3 lg:col-span-2">
            <p>{K.useInPost}</p>
            {kit.via === "template" && <p className="mt-1">{K.template}</p>}
            {kit.rejected.length > 0 && <p className="mt-1">{K.rejected(kit.rejected.length)}</p>}
          </div>
        </div>
      )}
    </section>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

function Card({ title, copy, children }: { title: string; copy: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="bg-paper-glow p-5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide text-ink-3 uppercase">{title}</p>
        <CopyButton text={copy} label={t.market.copy} />
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

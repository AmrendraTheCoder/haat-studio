"use client";

import { useEffect, useId, useState } from "react";
import { passcodeHeaders } from "@/lib/client/passcode";
import { useI18n } from "@/lib/i18n/client";
import { MIN_FOR_CLAIM, PLATFORMS, positionOf, salesSummary, type Sale } from "@/lib/market/sales";
import { inr } from "@/lib/posts/spec";

/** Milestone 6: the seller's own listings and sales, against the recommended band. */
export function SalesLog({ reportId, band, floor }: { reportId: string; band: [number, number]; floor: number | null }) {
  const { t } = useI18n();
  const S = t.sales;
  const ids = { date: useId(), price: useId(), units: useId(), platform: useId() };
  const [sales, setSales] = useState<Sale[]>([]);
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), price: "", sold: false, units: "", platform: "instagram" as (typeof PLATFORMS)[number] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [locked, setLocked] = useState(false);
  const load = () =>
    fetch(`/api/research/${reportId}/sales`, { headers: passcodeHeaders() })
      .then((r) => {
        setLocked(r.status === 401);
        return r.ok ? r.json() : [];
      })
      .then(setSales)
      .catch(() => {});
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load reads only reportId
  }, [reportId]);

  async function send(method: "POST" | "DELETE", body?: unknown, entry?: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/research/${reportId}/sales${entry ? `?entry=${entry}` : ""}`, { method, headers: { "Content-Type": "application/json", ...passcodeHeaders() }, body: body ? JSON.stringify(body) : undefined });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setSales(out);
      if (method === "POST") setForm((f) => ({ ...f, price: "", units: "", sold: false }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const sum = salesSummary(sales, band, floor);
  const pct = (x: number) => Math.round(x * 100);
  return (
    <section aria-labelledby="sales-h2" className="card mt-8 p-5">
      <h2 id="sales-h2" className="text-xl font-semibold tracking-tight">
        {S.h2}
      </h2>
      <p className="mt-1 text-sm text-ink-2">{S.lead}</p>
      <p className="mt-1 text-xs text-ink-3">{S.privacy}</p>
      {locked && (
        <p className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-marigold/60 bg-marigold-wash px-4 py-3 text-sm">
          {S.locked}
          <button type="button" className="btn-ghost" onClick={() => void load()}>
            {S.unlock}
          </button>
        </p>
      )}

      <form
        className="mt-4 grid gap-3 sm:grid-cols-6 print:hidden"
        onSubmit={(e) => {
          e.preventDefault();
          void send("POST", { ...form, units: form.units || undefined });
        }}
      >
        <Field id={ids.date} label={S.date}>
          <input id={ids.date} type="date" className="input min-h-11" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
        </Field>
        <Field id={ids.price} label={S.price}>
          <input id={ids.price} inputMode="numeric" className="input min-h-11" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value.replace(/[^\d]/g, "") })} required />
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 block text-sm font-medium">{S.sold}</legend>
          <div className="flex gap-2">
            {[true, false].map((v) => (
              <button key={String(v)} type="button" aria-pressed={form.sold === v} className={`min-h-11 flex-1 rounded-xl border px-3 text-sm ${form.sold === v ? "border-accent-strong bg-accent-wash" : "border-line bg-paper-glow"}`} onClick={() => setForm({ ...form, sold: v })}>
                {v ? S.yes : S.no}
              </button>
            ))}
          </div>
        </fieldset>
        <Field id={ids.units} label={S.units}>
          <input id={ids.units} inputMode="numeric" className="input min-h-11" value={form.units} disabled={!form.sold} onChange={(e) => setForm({ ...form, units: e.target.value.replace(/[^\d]/g, "") })} />
        </Field>
        <Field id={ids.platform} label={S.platform}>
          <select id={ids.platform} className="input min-h-11" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value as (typeof PLATFORMS)[number] })}>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {S.platforms[p]}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-6">
          <button type="submit" className="btn-primary" disabled={busy || !form.price}>
            {S.add}
          </button>
          <p role="status" aria-live="polite" className={`mt-2 text-sm ${error ? "text-danger" : "text-ink-3"}`}>
            {error ? `${S.failed}: ${error}` : !form.price ? S.needPrice : ""}
          </p>
        </div>
      </form>

      {sales.length === 0 ? (
        <p className="mt-3 text-sm text-ink-3">{S.empty}</p>
      ) : (
        <>
          <p className="mt-4 text-sm font-medium">{S.totals(sum.entries, sum.sold)}</p>
          <p className="mt-1 text-sm text-ink-2">{(["below", "in", "above"] as const).map((p) => S.row(S.position[p], sum.byPosition[p].listed, sum.byPosition[p].sold)).join(" · ")}</p>
          {sum.comparison ? (
            <p className="mt-2 text-sm">
              {S.compare(pct(sum.comparison.inside), pct(sum.comparison.outside))} <span className="text-xs text-ink-3">{S.caution}</span>
            </p>
          ) : (
            <p className="mt-2 text-xs text-ink-3">{S.tooFew(MIN_FOR_CLAIM)}</p>
          )}
          {sum.belowFloor > 0 && <p className="mt-1 text-sm text-danger">{S.belowFloor(sum.belowFloor)}</p>}
          <ul className="mt-3 divide-y divide-line text-sm">
            {[...sales].reverse().map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-24 font-mono text-xs text-ink-3">{s.date}</span>
                <span className="w-20 font-medium tabular-nums">{inr(s.price)}</span>
                <span className="chip">{S.position[positionOf(s.price, band)]}</span>
                <span>{s.sold ? `${S.yes}${s.units ? ` × ${s.units}` : ""}` : S.no}</span>
                <span className="text-ink-3">{S.platforms[s.platform]}</span>
                <button type="button" className="btn-ghost ml-auto !px-3 !text-xs print:hidden" disabled={busy} onClick={() => void send("DELETE", undefined, s.id)}>
                  {S.remove}
                </button>
              </li>
            ))}
          </ul>
        </>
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

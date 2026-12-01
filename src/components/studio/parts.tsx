"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BeforeAfter } from "@/components/shared/BeforeAfter";
import { resultUrl } from "@/lib/client/check";
import { TEST_ENGINES } from "@/lib/engines";
import { HelpTip } from "@/components/shared/HelpTip";
import { ACCEPT_ATTR } from "@/lib/limits";
import { radioKeyDown, rovingTabIndex } from "@/lib/client/roving";
import { useI18n } from "@/lib/i18n/client";
import type { Messages } from "@/lib/i18n/messages";
import type { QuotaStatus } from "@/lib/quota";
import type { ResultMeta } from "@/lib/tryon/types";
import type { View } from "./types";

/* ── Stepper ─────────────────────────────────────────────────────────── */

const STEPS: View[] = ["product", "model", "review", "result"];

export function Stepper({
  view,
  reachable,
  complete,
  onGo,
  lockedReason,
}: {
  view: View;
  reachable: Record<View, boolean>;
  /** A tick means the step's inputs are actually filled in, not merely that it comes earlier. */
  complete: Record<View, boolean>;
  onGo: (v: View) => void;
  lockedReason: string | null;
}) {
  const { t } = useI18n();
  return (
    <ol className="flex items-center gap-1 rounded-2xl border border-line bg-paper-glow p-1.5 shadow-[var(--shadow-card)] sm:gap-2" aria-label={t.studio.steps.label}>
      {STEPS.map((id, i) => {
        const active = id === view;
        const done = !active && complete[id];
        const enabled = reachable[id] && !active && !lockedReason;
        return (
          <li key={id} className={`flex min-w-0 items-center gap-1 sm:flex-1 sm:gap-2 ${active ? "flex-[2_1_auto]" : "flex-1"} last:flex-none`}>
            <button
              type="button"
              disabled={!enabled}
              onClick={() => onGo(id)}
              aria-current={active ? "step" : undefined}
              title={lockedReason ?? (reachable[id] ? undefined : t.studio.steps.finishEarlier)}
              className={`flex min-h-11 min-w-0 items-center gap-1.5 rounded-xl py-1 pr-2 pl-1.5 text-xs transition-colors sm:gap-2 sm:pr-3 sm:text-sm ${
                active ? "bg-accent-wash text-ink" : enabled ? "text-ink hover:bg-paper-2" : "text-ink-3"
              } disabled:cursor-default`}
            >
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums ${
                  active ? "bg-accent-strong text-paper-glow" : done ? "bg-good text-paper-glow" : "border border-line-strong/60 text-ink-3"
                }`}
              >
                {done ? "✓" : i + 1}
              </span>
              <span className={`truncate font-semibold ${active ? "" : "sr-only sm:not-sr-only"}`}>{t.studio.steps[id]}</span>
            </button>
            {i < STEPS.length - 1 && <span className="h-px min-w-2 flex-1 bg-line" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

/* ── Dropzone ────────────────────────────────────────────────────────── */

/** Click, drop, or (when `pasteTarget`) paste an image. Only the first file is used. */
export function Dropzone({
  previewUrl,
  onFile,
  onClear,
  title,
  hint,
  className = "",
  pasteTarget = false,
  compact = false,
}: {
  previewUrl: string | null;
  onFile: (file: File, note?: string) => void;
  onClear?: () => void;
  title: string;
  hint: string;
  className?: string;
  pasteTarget?: boolean;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const take = (files: FileList | null | undefined) => {
    if (!files || files.length === 0) return;
    onFile(files[0], files.length > 1 ? t.dropzone.multiple(files.length) : undefined);
  };

  useEffect(() => {
    if (!pasteTarget) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) onFile(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pasteTarget, onFile]);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={`group relative overflow-hidden rounded-2xl border transition-colors ${
        over
          ? "border-dashed border-accent-strong bg-accent-wash"
          : previewUrl
            ? "border-line bg-paper-glow"
            : "border-dashed border-line-strong/70 bg-paper-glow hover:border-accent-strong hover:bg-accent-wash/40"
      } ${className}`}
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT_ATTR}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          take(e.target.files);
          e.target.value = ""; // choosing the same file again should still fire
        }}
      />
      <button type="button" onClick={() => input.current?.click()} className="absolute inset-0 size-full" aria-label={previewUrl ? t.dropzone.replaceAria(title) : title} />
      {previewUrl ? (
        <>
          <img src={previewUrl} alt="" className="pointer-events-none size-full object-contain p-3" />
          <div className="absolute right-2 bottom-2 flex gap-1.5">
            <span className="pointer-events-none inline-flex items-center rounded-lg bg-ink/80 px-3 text-xs font-medium text-paper backdrop-blur-sm">{t.dropzone.replace}</span>
            {onClear && (
              <button type="button" onClick={onClear} className="relative min-h-11 rounded-lg bg-paper-glow px-4 py-1 text-xs font-medium text-ink shadow-[var(--shadow-raised)] ring-1 ring-line hover:bg-paper-2">
                {t.dropzone.remove}
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="pointer-events-none grid size-full place-items-center p-4 text-center">
          <div>
            <span className={`mx-auto grid place-items-center rounded-full bg-accent-wash text-accent-strong ${compact ? "mb-2 size-9" : "mb-4 size-14"}`}>
              <svg viewBox="0 0 24 24" className={compact ? "size-5" : "size-7"} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
                <path d="M12 16V4m0 0-4 4m4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <p className={`font-semibold text-ink ${compact ? "text-xs" : "text-base"}`}>{title}</p>
            <p className={`mt-1 text-ink-3 ${compact ? "text-2xs leading-tight" : "text-xs leading-relaxed"}`}>{hint}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Choice cards (radio group) ──────────────────────────────────────── */

export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = 3,
}: {
  label: string;
  value: T | null;
  options: { value: T; title: string; hint?: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
  columns?: 2 | 3;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-2 ${columns === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={rovingTabIndex(active, i, value !== null)}
            onKeyDown={radioKeyDown}
            onClick={() => onChange(o.value)}
            className={`option flex min-h-11 flex-col items-center gap-1.5 px-2 py-3.5 text-center ${active ? "text-accent-strong" : ""}`}
          >
            {o.icon}
            <span className="text-sm font-semibold leading-tight text-ink">{o.title}</span>
            {o.hint && <span className="text-2xs leading-tight text-ink-3">{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

const icon = (d: string) => (
  <svg viewBox="0 0 32 32" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
export const ICONS = {
  tops: icon("M11 5 6 8 3 14l4 2 2-3v14h14V13l2 3 4-2-3-6-5-3c-1 2-3 3-5 3s-4-1-5-3Z"),
  bottoms: icon("M9 4h14l2 24h-6l-3-15-3 15H7L9 4Z"),
  "one-pieces": icon("M12 3h8l-1 6 5 19H8l5-19-1-6Z"),
  "flat-lay": icon("M5 22h22M9 22l2-10h10l2 10M13 12V8h6v4"),
  model: icon("M16 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 20 1-11-3 4-2-2 5-7h10l5 7-2 2-3-4 1 11"),
};

/* ── Action bar: sticky at the bottom on phones, inline on larger screens ── */

export function ActionBar({ children, reason }: { children: ReactNode; reason?: string | null }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-8 border-t border-line bg-paper-glow/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:pt-6 sm:pb-0 sm:backdrop-blur-none">
      <div className="flex items-center justify-between gap-3">{children}</div>
      {reason && <p className="mt-2 text-right text-xs leading-relaxed text-ink-3">{reason}</p>}
    </div>
  );
}

export function Notice({ tone, children }: { tone: "warn" | "error" | "info"; children: ReactNode }) {
  const styles = {
    warn: "border-marigold/60 bg-marigold-wash",
    error: "border-danger/30 bg-danger-wash",
    info: "border-line bg-paper-2",
  }[tone];
  const iconTone = { warn: "text-ink-2", error: "text-danger", info: "text-ink-3" }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed text-ink ${styles}`}>
      <svg viewBox="0 0 20 20" className={`mt-0.5 size-4 shrink-0 ${iconTone}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        {tone === "info" ? (
          <>
            <circle cx="10" cy="10" r="7.5" />
            <path d="M10 9v4.5M10 6.5v.01" strokeLinecap="round" />
          </>
        ) : (
          <>
            <path d="M10 3 2.5 16.5h15L10 3Z" strokeLinejoin="round" />
            <path d="M10 8.5v3.5M10 14.3v.01" strokeLinecap="round" />
          </>
        )}
      </svg>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ── Lightbox ────────────────────────────────────────────────────────── */

/* ── Free GPU quota ──────────────────────────────────────────────────── */

const noop = () => () => {};
/** False on the server and during hydration: clock times are written in the viewer's own time zone, after mount. */
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/** "today at 1:17 pm" / "कल 1:17 pm बजे" for an ISO time, relative to now. */
function useWhen(iso: string | null): string | null {
  const { t, locale } = useI18n();
  const mounted = useMounted();
  if (!iso || !mounted) return null;
  const at = new Date(iso);
  const loc = locale === "hi" ? "hi-IN" : "en-IN";
  const time = at.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = same(at, today) ? "today" : same(at, tomorrow) ? "tomorrow" : at.toLocaleDateString(loc, { day: "numeric", month: "short" });
  return t.quota.when(time, day);
}

/**
 * How much of today's free GPU time is left, and when it refills. Honest
 * about where the number comes from: Hugging Face's own refusal message when
 * there is one, otherwise this studio's count of its own photos.
 */
export function QuotaMeter({ quota }: { quota: QuotaStatus }) {
  const { t } = useI18n();
  const Q = t.quota;
  const refills = useWhen(quota.resetsAt);
  const reportedAt = useWhen(quota.reportedAt);
  const empty = quota.photosLeft === 0;
  const low = quota.photosLeft <= 2;
  // A refusal fills the bar of the limit that was hit, whatever our own count says.
  const hit = (which: "time" | "runs") => quota.refused && quota.limitedBy === which;
  return (
    <section aria-label={Q.title} className="card p-5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 font-semibold">
          {Q.title} <HelpTip topic="quota" />
        </h2>
        <p className={`font-semibold ${empty ? "text-danger" : low ? "text-ink" : "text-good"}`}>{Q.photosLeft(quota.photosLeft)}</p>
      </div>
      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 sm:gap-4">
        <Bar
          label={Q.timeRow(Q.dur(quota.usedSeconds), Q.dur(quota.limitSeconds))}
          value={hit("time") ? quota.limitSeconds : quota.usedSeconds}
          max={quota.limitSeconds}
        />
        {/* Unknown run limit: a count, no bar to fill. */}
        <Bar label={Q.runsRow(quota.runsUsed, quota.runsLimit)} value={hit("runs") ? (quota.runsLimit ?? 1) : quota.runsUsed} max={quota.runsLimit} />
      </div>
      <p className="mt-2.5 text-xs text-ink-2">
        {quota.resetsAt ? refills && (quota.resetsExact ? Q.refills(refills) : Q.refillsAbout(refills)) : Q.fresh}
      </p>
      {quota.refused && <p className="mt-1.5 text-xs text-ink-2">{quota.limitedBy === "runs" ? Q.refusedRuns : Q.refused(quota.requestSeconds)}</p>}
      {empty && !quota.refused && <p className="mt-1.5 text-xs text-ink-2">{Q.likelyRefused}</p>}
      <p className="mt-1.5 text-xs text-ink-3">
        {Q.rule(quota.requestSeconds, quota.perPhotoSeconds)} {quota.runsLimit ? Q.runsLearned(quota.runsLimit) : Q.runsUnknown}{" "}
        {quota.source === "huggingface" && reportedAt ? Q.reported(Q.dur(quota.leftSeconds), reportedAt) : Q.estimate}
      </p>
    </section>
  );
}

function Bar({ label, value, max }: { label: string; value: number; max: number | null }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  const tone = pct >= 100 ? "bg-danger" : pct >= 75 ? "bg-marigold" : "bg-good";
  return (
    <div>
      <p className="text-xs text-ink-2">{label}</p>
      {max !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={Math.min(value, max)}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-3"
        >
          <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(pct, 2)}%` }} />
        </div>
      )}
    </div>
  );
}

export function Lightbox({ result, onClose }: { result: ResultMeta; onClose: () => void }) {
  const { t } = useI18n();
  const close = useRef<HTMLButtonElement>(null);
  const [compare, setCompare] = useState(false);

  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.body.style.overflow;
    const opener = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      // Keep Tab inside the dialog: the page behind is inert while it's open.
      if (e.key !== "Tab" || !dialog.current) return;
      const items = [...dialog.current.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])")];
      if (items.length === 0) return;
      const [first, last] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      opener?.focus(); // back to the button that opened it
    };
  }, [onClose]);

  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-label={t.lightbox.label} className="fixed inset-0 z-50 flex flex-col bg-ink/95" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 p-3 text-paper" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => setCompare((c) => !c)} className="min-h-11 rounded-lg border border-paper/30 px-4 py-1.5 text-sm font-medium hover:bg-paper/10">
          {compare ? t.lightbox.resultOnly : t.lightbox.compare}
        </button>
        <button ref={close} type="button" onClick={onClose} className="btn-light">
          {t.lightbox.close}
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center p-3 pt-0" onClick={(e) => e.stopPropagation()}>
        {compare ? (
          <BeforeAfter before={resultUrl(result.key, "person.jpg")} after={resultUrl(result.key, "result.png")} className="aspect-[2/3] h-full max-h-full max-w-full rounded-xl" />
        ) : (
          <img src={resultUrl(result.key, "result.png")} alt={t.lightbox.alt} className="max-h-full max-w-full rounded-xl object-contain" />
        )}
      </div>
    </div>
  );
}

/* ── Recent photos ───────────────────────────────────────────────────── */

const ago = (iso: string, t: Messages, locale: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return t.recent.justNow;
  if (mins < 60) return t.recent.minutes(mins);
  const hours = Math.round(mins / 60);
  return hours < 24 ? t.recent.hours(hours) : new Date(iso).toLocaleDateString(locale === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
};

export function RecentGrid({
  results,
  featured,
  activeKey,
  onOpen,
  disabled = false,
}: {
  results: ResultMeta[];
  featured: string[];
  activeKey: string | null;
  onOpen: (r: ResultMeta) => void;
  /** While a photo is being made, opening another would hide its progress. */
  disabled?: boolean;
}) {
  const { t, locale } = useI18n();
  return (
    <section className="mt-16 border-t border-line pt-10">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-[-0.01em]">{t.recent.title}</h2>
        <p className="text-xs text-ink-3">{disabled ? t.recent.busy : t.recent.note}</p>
      </div>
      {results.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line-strong/60 bg-paper-glow p-8 text-center text-sm text-ink-3">{t.recent.empty}</p>
      ) : (
        <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {results.map((r) => (
            <button key={r.key} type="button" disabled={disabled} onClick={() => onOpen(r)} className="group text-left disabled:opacity-50" aria-label={t.recent.open(ago(r.createdAt, t, locale))}>
              <div
                className={`relative aspect-[2/3] overflow-hidden rounded-xl border bg-paper-2 shadow-[var(--shadow-card)] transition-shadow group-hover:shadow-[var(--shadow-raised)] ${r.key === activeKey ? "border-accent-strong ring-2 ring-accent-strong" : "border-line"}`}
              >
                <img src={resultUrl(r.key, "result.png")} alt="" loading="lazy" className="size-full object-cover transition-transform group-hover:scale-[1.03]" />
                <img src={resultUrl(r.key, "garment.jpg")} alt="" loading="lazy" className="absolute right-1.5 bottom-1.5 size-10 rounded-lg border border-line bg-paper-glow object-contain p-0.5" />
                {TEST_ENGINES.has(r.engine) && (
                  <span className="absolute inset-x-0 top-0 bg-marigold py-0.5 text-center text-2xs font-semibold text-ink uppercase">{t.recent.testEngine}</span>
                )}
                {featured.includes(r.key) && (
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-accent-strong px-1.5 py-0.5 text-2xs text-paper" title={t.recent.featured}>
                    ★
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-2xs text-ink-3">{ago(r.createdAt, t, locale)}</p>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

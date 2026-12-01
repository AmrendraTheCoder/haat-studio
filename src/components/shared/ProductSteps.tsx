"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n/client";

type Step = "photo" | "listing" | "post";

/**
 * One product, three steps: Photo → Listing → Post. Shown on each tool's page so the seller always
 * sees what is done and where to go next. `done` comes from the server, not from this browser.
 */
export function ProductSteps({ photoKey, researchId, done, active }: { photoKey: string | null; researchId: string | null; done: Record<Step, boolean>; active: Step }) {
  const { t } = useI18n();
  const S = t.productSteps;
  const href: Record<Step, string | null> = {
    photo: photoKey ? `/studio?r=${photoKey}` : "/studio",
    listing: researchId ? `/research/${researchId}` : photoKey ? `/research?r=${photoKey}` : "/research",
    post: photoKey ? `/studio/post?r=${photoKey}` : null,
  };
  const steps: Step[] = ["photo", "listing", "post"];
  return (
    <nav aria-label={S.label} className="mb-6 print:hidden">
      <ol className="grid grid-cols-3 gap-2">
        {steps.map((s, i) => {
          const inner = (
            <>
              <span
                aria-hidden
                className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${done[s] ? "bg-good text-paper" : s === active ? "bg-accent-strong text-paper" : "border border-line text-ink-3"}`}
              >
                {done[s] ? "✓" : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{S.names[s]}</span>
                <span className="block truncate text-2xs text-ink-3">{done[s] ? S.done : s === active ? S.now : href[s] ? S.todo : S.needsPhoto}</span>
              </span>
            </>
          );
          const cls = `flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 ${s === active ? "border-accent-strong bg-accent-wash" : "border-line bg-paper-glow"}`;
          return (
            <li key={s}>
              {href[s] && s !== active ? (
                <Link href={href[s]!} className={`${cls} hover:border-accent-strong`}>
                  {inner}
                </Link>
              ) : (
                <div className={cls} aria-current={s === active ? "step" : undefined}>
                  {inner}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

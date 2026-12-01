import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/fraunces/wght-italic.css";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { BeforeAfter } from "@/components/shared/BeforeAfter";
import { Placeholder } from "@/components/shared/Placeholder";
import { SiteFooter, SiteNav } from "@/components/site/site";
import { resultUrl } from "@/lib/client/check";
import type { Messages } from "@/lib/i18n/messages";
import { getMessages } from "@/lib/i18n/server";
import { loadCatalogue } from "@/lib/market/catalogue";
import { FORMATS, TEMPLATES } from "@/lib/posts/spec";
import { PRESETS, SAMPLE_GARMENTS } from "@/lib/presets";
import { readFeatured, readSetup, type Setup } from "@/lib/site";
import { siteUrl } from "@/lib/seo";
import type { ResultMeta } from "@/lib/tryon/types";

/** Structured data for search engines: what the app is and that it is free. Facts only, no ratings. */
function structuredData(description: string) {
  const url = siteUrl();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${url}/#app`,
        name: "Haat Studio",
        url,
        description,
        applicationCategory: "DesignApplication",
        operatingSystem: "Web",
        browserRequirements: "Requires a modern browser",
        inLanguage: ["en-IN", "hi-IN"],
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        featureList: ["Garment-to-model virtual try-on", "Instagram post maker with captions in English, Hinglish or Hindi", "Market research with price bands from real marketplace listings", "SEO listing titles and hashtags"],
        image: `${url}/opengraph-image.jpg`,
        author: [{ "@type": "Person", name: "Amrendra Vikram Singh" }, { "@type": "Person", name: "Avirat Kaushik" }],
      },
      { "@type": "WebSite", "@id": `${url}/#site`, name: "Haat Studio", url, inLanguage: ["en-IN", "hi-IN"] },
    ],
  };
}

export default async function Landing() {
  await connection();
  const [setup, featured, { t }, catalogue] = await Promise.all([readSetup(), readFeatured(), getMessages(), loadCatalogue()]);
  const hero = featured[0];
  const H = t.home;
  const presetLabel = (id: string, fallback: string) => t.model.presets[id]?.label ?? fallback;
  // Every figure on this page is counted from the code or the data, never typed in.
  const listings = catalogue ? Object.values(catalogue.categories).reduce((n, c) => n + (c?.after_cleaning ?? 0), 0) : 0;
  const stats: [string, string][] = [
    ...(listings ? [[listings.toLocaleString("en-IN"), H.stats.listings] as [string, string]] : []),
    [String(Object.keys(TEMPLATES).length), H.stats.designs],
    [String(Object.keys(FORMATS).length), H.stats.sizes],
    ["₹0", H.stats.cost],
  ];
  const stepMedia = [
    <SampleThumb key="s" setup={setup} t={t} />,
    <div key="m" className="grid h-full grid-cols-3 gap-2 p-4">
      {PRESETS.slice(0, 3).map((p) =>
        setup.presets.includes(p.id) ? (
          <img key={p.id} src={`/presets/${p.file}`} alt={presetLabel(p.id, p.label)} loading="lazy" decoding="async" className="size-full rounded-lg object-cover" />
        ) : (
          <Placeholder key={p.id} title={H.hero.model} className="size-full !p-2" />
        ),
      )}
    </div>,
    <SizesDiagram key="z" labels={H.how.sizes} />,
  ];

  return (
    <main className="overflow-x-clip">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(t.meta.description)).replace(/</g, "\\u003c") }} />
      <SiteNav />

      {/* ── Hero ── */}
      <section className="relative">
        <div aria-hidden className="dot-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_85%_25%,black,transparent_62%)]" />
        <div className="relative site-container pt-6 pb-4 md:pt-8">
          <ul className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1 border-b border-line pb-4 font-mono text-2xs tracking-[0.1em] text-ink-3 uppercase">
            <li className="inline-flex items-center gap-2 text-ink-2">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent-strong" />
              {H.kicker}
            </li>
            {H.meta.map((m) => (
              <li key={m} className="hidden md:block">
                {m}
              </li>
            ))}
          </ul>

          <div className="grid gap-12 pt-10 lg:grid-cols-12 lg:gap-8 lg:pt-14">
            <div className="lg:col-span-8">
              <h1 className="t-hero">
                <span className="line-mask">
                  <span>{H.h1a}</span>
                </span>
                <span className="line-mask">
                  <span className="accent-italic text-accent-strong">{H.h1b}</span>
                </span>
              </h1>
              <p className="rise mt-10 max-w-xl text-lg leading-relaxed text-ink-2 [animation-delay:200ms]">{H.lead}</p>
              <div className="rise mt-9 flex flex-wrap items-center gap-x-7 gap-y-4 [animation-delay:280ms]">
                <PillLink href="/studio">{H.tryFree}</PillLink>
                <Link href="/#how" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-ink">
                  <span className="link-draw">{H.seeHow}</span>
                  <span aria-hidden>↓</span>
                </Link>
              </div>
              <ul className="rise mt-7 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-3 [animation-delay:340ms]">
                {H.freeLine.split(" · ").map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check className="size-4 text-good" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-4 lg:pt-4">
              <HeroShowcase hero={hero} setup={setup} t={t} />
            </div>
          </div>

          <dl className={`mt-16 grid grid-cols-2 border-t border-line lg:mt-20 ${stats.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
            {stats.map(([n, label], i) => (
              <div key={label} className={`flex flex-col-reverse gap-2 border-b border-line py-6 pr-5 lg:border-b-0 ${i % 2 === 1 ? "border-l pl-5" : ""} ${i > 0 ? "lg:border-l lg:pl-6" : "lg:pl-0"}`}>
                <dt className="max-w-[22ch] text-sm leading-snug text-ink-3">{label}</dt>
                <dd className="t-serif text-4xl font-medium text-ink" lang="en">
                  {n}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── What you get, moving past ── */}
      <section aria-label={H.tools.kicker} className="mt-10 overflow-clip bg-ink py-5 text-paper">
        <div className="marquee">
          {[0, 1].map((copy) => (
            <ul key={copy} aria-hidden={copy === 1} className="flex shrink-0 items-center">
              {H.ticker.map((item) => (
                <li key={item} className="t-serif accent-italic flex items-center gap-8 pr-8 text-3xl whitespace-nowrap">
                  {item}
                  <Spark className="size-5 text-accent" />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </section>

      {/* ── How it works ── */}
      <section id="how" className="scroll-mt-20 py-24 sm:py-32">
        <div className="site-container grid gap-12 lg:grid-cols-12 lg:gap-8">
          <header className="lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
            <p className="kicker">{H.how.kicker}</p>
            <h2 className="mt-4 t-jumbo">{H.how.title}</h2>
            <div className="mt-8">
              <PillLink href="/studio">{H.tryFree}</PillLink>
            </div>
          </header>
          <ol className="lg:col-span-8">
            {H.how.steps.map((s, i) => (
              <li key={s.title} className="reveal group grid gap-6 border-t border-line py-10 last:border-b sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,17rem)] sm:items-center sm:gap-10">
                <span aria-hidden lang="en" className="t-numeral text-paper-3 transition-colors duration-500 group-hover:text-accent-strong">
                  0{i + 1}
                </span>
                <div>
                  <h3 className="t-serif text-3xl font-medium">{s.title}</h3>
                  <p className="mt-3 max-w-md leading-relaxed text-ink-2">{s.body}</p>
                </div>
                <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-line bg-paper-2 transition-transform duration-500 group-hover:-translate-y-1">
                  <div className="absolute inset-0">{stepMedia[i]}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Photo → post → plan ── */}
      <section id="tools" className="scroll-mt-20 border-y border-line bg-paper-2/60 py-24 sm:py-32">
        <div className="site-container">
          <SectionHead kicker={H.tools.kicker} title={H.tools.title} />
          <div className="grid gap-5 lg:grid-cols-12">
            <ToolCard href={TOOL_HREFS[0]} tool={H.tools.items[0]} n={1} className="lg:col-span-7" media="aspect-[16/10]">
              {hero ? (
                <div className="grid h-full grid-cols-[1fr_auto_1.15fr] items-center gap-4 p-6 sm:px-12">
                  <img src={resultUrl(hero.key, "garment.jpg")} alt={H.hero.productAlt} loading="lazy" decoding="async" className="aspect-square w-full rounded-xl border border-line bg-paper-glow object-contain p-3" />
                  <Arrow />
                  <img src={resultUrl(hero.key, "result.png")} alt={H.examples.resultAlt} loading="lazy" decoding="async" className="h-full max-h-full min-h-0 w-full rounded-xl object-cover shadow-[var(--shadow-raised)]" />
                </div>
              ) : (
                <Placeholder title={H.hero.result} className="m-5 h-[calc(100%-2.5rem)]">
                  {setup.engine.configured ? H.hero.resultReady : H.hero.resultDemo}
                </Placeholder>
              )}
            </ToolCard>
            <ToolCard href={TOOL_HREFS[1]} tool={H.tools.items[1]} n={2} dark className="lg:col-span-5" media="aspect-[16/10] lg:aspect-auto lg:flex-1 lg:min-h-64">
              {hero ? (
                <figure className="flex h-full flex-col items-center justify-center gap-2 p-5">
                  <img src={resultUrl(hero.key, "post.jpg")} alt={H.tools.postExport} loading="lazy" decoding="async" className="min-h-0 flex-1 rounded-lg object-contain shadow-[var(--shadow-float)]" />
                  <figcaption className="text-2xs text-paper/70">{H.tools.postExport}</figcaption>
                </figure>
              ) : (
                <Placeholder title={H.tools.items[1].title} className="m-5 h-[calc(100%-2.5rem)]" />
              )}
            </ToolCard>
            <Link href={TOOL_HREFS[2]} className="reveal card group grid gap-8 p-7 transition-shadow hover:shadow-[var(--shadow-raised)] sm:p-9 lg:col-span-12 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-5">
                <ToolLabel n={3} kicker={H.tools.items[2].kicker} />
                <h3 className="mt-5 t-serif text-4xl font-medium">{H.tools.items[2].title}</h3>
                <p className="mt-3 max-w-md leading-relaxed text-ink-2">{H.tools.items[2].body}</p>
                <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-accent-strong">
                  <span className="link-draw">{H.tools.items[2].cta}</span>
                  <span aria-hidden className="transition-transform group-hover:translate-x-1">→</span>
                </span>
              </div>
              <div className="lg:col-span-7">
                <p className="font-mono text-2xs tracking-[0.1em] text-ink-3 uppercase">{H.tools.planPreview}</p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {[t.report.whoBuys, t.report.pricing, t.report.weekPosts, t.report.moments, t.report.hashtags].map((label, i) => (
                    <li key={label} className="inline-flex items-center gap-3 rounded-full border border-line bg-paper-glow py-2 pr-5 pl-2 text-sm font-medium">
                      <span lang="en" className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-wash font-mono text-2xs font-medium text-accent-strong">
                        0{i + 1}
                      </span>
                      {label}
                    </li>
                  ))}
                </ul>
                {listings > 0 && (
                  <p className="mt-7 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-line pt-6">
                    <span lang="en" className="t-serif text-4xl font-medium">
                      {listings.toLocaleString("en-IN")}
                    </span>
                    <span className="text-sm text-ink-3">{H.stats.listings}</span>
                  </p>
                )}
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* ── Examples ── */}
      <section id="examples" className="scroll-mt-20 py-24 sm:py-32">
        <div className="site-container">
          <SectionHead kicker={H.examples.kicker} title={H.examples.title} aside={H.examples.note} />
          {/* A row to swipe: it also scrolls with the wheel, the trackpad and the arrow keys. */}
          <div
            role="region"
            aria-label={H.examples.title}
            tabIndex={0}
            className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 2xl:-mx-16 2xl:px-16"
          >
            {featured.length > 0
              ? featured.slice(0, 6).map((r, i) => <ExampleCard key={r.key} r={r} t={t} index={i + 1} total={Math.min(featured.length, 6)} />)
              : [0, 1, 2].map((i) => (
                  <Placeholder key={i} title={H.examples.slot(i + 1)} className="aspect-[2/3] w-[min(78vw,26rem)] shrink-0 snap-start lg:w-[28vw]">
                    {H.examples.slotBody}
                  </Placeholder>
                ))}
          </div>
        </div>
      </section>

      {/* ── Under the hood ── */}
      <section id="under-the-hood" className="scroll-mt-20 bg-ink py-24 text-paper sm:py-32">
        <div className="site-container">
          <div className="mb-14 max-w-4xl">
            <p className="inline-flex items-center gap-2 font-mono text-2xs tracking-[0.1em] text-paper/70 uppercase">
              <span aria-hidden className="size-1.5 rounded-full bg-accent" />
              {H.hood.kicker}
            </p>
            <h2 className="mt-4 t-jumbo">{H.hood.title}</h2>
          </div>
          <ol className="grid gap-x-8 gap-y-10 sm:grid-cols-2 xl:grid-cols-5">
            {H.hood.pipeline.map((s, i) => (
              <li key={s.title} className="reveal border-t border-paper/25 pt-5">
                <span lang="en" className="font-mono text-xs text-accent">
                  0{i + 1}
                </span>
                <p className="mt-3 t-serif text-2xl font-medium">{s.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-paper/70">{s.body}</p>
              </li>
            ))}
          </ol>
          <CostCard setup={setup} t={t} />
        </div>
      </section>

      {/* ── What's next ── */}
      <section id="next" className="scroll-mt-20 py-24 sm:py-32">
        <div className="site-container">
          <SectionHead kicker={H.next.kicker} title={H.next.title} />
          <ol className="border-t border-line">
            {ROADMAP.map((status, i) => (
              <li key={i} className="reveal grid gap-x-8 gap-y-2 border-b border-line py-6 md:grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,2fr)_7rem] md:items-baseline">
                <span className="font-mono text-xs text-ink-3">{H.next.phase(i + 1)}</span>
                <h3 className="t-serif text-2xl font-medium">{H.next.roadmap[i].title}</h3>
                <p className="text-sm leading-relaxed text-ink-2">{H.next.roadmap[i].body}</p>
                <span className="md:justify-self-end">
                  <span className={`chip ${status === "done" ? "!border-good/30 !bg-good-wash !text-good" : status === "now" ? "!border-accent-strong/30 !bg-accent-wash !text-accent-strong" : ""}`}>
                    {status === "done" && <Check className="size-3.5" />}
                    {H.next.status[status]}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Close ── */}
      <section className="site-container">
        <div className="relative overflow-hidden rounded-[2rem] bg-accent-strong px-6 py-16 text-paper-glow sm:px-12 sm:py-24 lg:px-16">
          <svg aria-hidden viewBox="0 0 400 400" className="pointer-events-none absolute -top-24 -right-24 size-[30rem] text-paper-glow/15" fill="none" stroke="currentColor">
            <circle cx="200" cy="200" r="199" />
            <circle cx="200" cy="200" r="150" />
            <circle cx="200" cy="200" r="101" />
          </svg>
          <h2 className="relative t-jumbo">
            <span className="block">{H.close.a}</span>
            <span className="accent-italic block">{H.close.b}</span>
          </h2>
          <div className="relative mt-12 flex flex-wrap items-center gap-x-8 gap-y-5">
            <Link href="/studio" className="group inline-flex min-h-16 items-center gap-5 rounded-full bg-paper-glow py-2 pr-2 pl-8 text-lg font-semibold text-ink transition-transform duration-300 hover:scale-[1.03]">
              {H.close.cta}
              <span aria-hidden className="grid size-12 place-items-center rounded-full bg-ink text-paper transition-transform duration-300 group-hover:-rotate-45">
                <Arrow className="size-5" />
              </span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-paper-glow/85">{H.close.small}</p>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}

function SectionHead({ kicker, title, aside }: { kicker: string; title: string; aside?: string }) {
  return (
    <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
      <div className="max-w-4xl">
        <p className="kicker">{kicker}</p>
        <h2 className="mt-4 t-jumbo">{title}</h2>
      </div>
      {aside && <p className="max-w-sm text-sm leading-relaxed text-ink-3">{aside}</p>}
    </div>
  );
}

/** The main action: a dark pill whose arrow turns on hover. */
function PillLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="group inline-flex min-h-14 items-center gap-4 rounded-full bg-ink py-2 pr-2 pl-7 text-base font-semibold text-paper transition-colors duration-300 hover:bg-accent-strong">
      {children}
      <span aria-hidden className="grid size-10 place-items-center rounded-full bg-paper-glow text-ink transition-transform duration-300 group-hover:-rotate-45">
        <Arrow className="size-4" />
      </span>
    </Link>
  );
}

function Check({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d="m5 10.5 3.2 3L15 6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Arrow({ className = "size-5 text-ink-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M5 12h14m-5-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A four-point spark between ticker items. */
function Spark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 0c.9 6.6 4.5 10.2 12 12-7.5 1.8-11.1 5.4-12 12-.9-6.6-4.5-10.2-12-12 7.5-1.8 11.1-5.4 12-12Z" />
    </svg>
  );
}

/** "₹0" in a disc with a ring of words turning slowly around it. Latin is spaced out to close the ring;
 *  Devanagari is left as typed, because spacing pulls its joined letters apart. */
function FreeBadge({ ring }: { ring: string }) {
  const latin = /^[\x20-\x7e·]+$/.test(ring);
  return (
    <div aria-hidden className="pointer-events-none absolute -top-10 -right-2 z-10 grid size-28 place-items-center rounded-full bg-ink text-paper shadow-[var(--shadow-float)] sm:-right-4">
      {ring && (
        <svg viewBox="0 0 120 120" className="spin-slow absolute inset-0 size-full">
          <defs>
            <path id="free-ring" d="M60 60m-47 0a47 47 0 1 1 94 0a47 47 0 1 1-94 0" />
          </defs>
          <text className={`fill-current text-2xs ${latin ? "font-mono tracking-[0.14em] uppercase" : "font-medium"}`}>
            <textPath href="#free-ring" textLength={latin ? 290 : undefined}>
              {ring}
            </textPath>
          </text>
        </svg>
      )}
      <span lang="en" className="t-serif text-3xl font-medium">
        ₹0
      </span>
    </div>
  );
}

function HeroShowcase({ hero, setup, t }: { hero: ResultMeta | undefined; setup: Setup; t: Messages }) {
  const h = t.home.hero;
  if (hero) {
    return (
      <figure className="rise mx-auto w-full max-w-[22rem] [animation-delay:120ms] sm:max-w-sm lg:ml-auto lg:mr-0">
        <div className="relative transition-transform duration-700 ease-[var(--ease-spring)] lg:rotate-2 lg:hover:rotate-0">
          <FreeBadge ring={t.home.ring} />
          <div className="rounded-[1.75rem] border border-line bg-paper-glow p-2 shadow-[var(--shadow-float)]">
            <BeforeAfter before={resultUrl(hero.key, "person.jpg")} after={resultUrl(hero.key, "result.png")} className="aspect-[2/3] rounded-[1.35rem]" />
          </div>
          <div className="pointer-events-none absolute -bottom-6 -left-4 w-28 -rotate-6 rounded-2xl border border-line bg-paper-glow p-2 shadow-[var(--shadow-raised)] sm:-left-10 sm:w-32">
            <img src={resultUrl(hero.key, "garment.jpg")} alt={h.productAlt} className="aspect-square w-full rounded-lg object-contain" />
            <p className="mt-1 text-center text-2xs font-medium text-ink-3">{h.productPhoto}</p>
          </div>
        </div>
        <figcaption className="mt-10 text-center text-xs text-ink-3">{h.caption}</figcaption>
      </figure>
    );
  }

  // No result yet: show the real inputs and say plainly that the output is pending.
  const sample = SAMPLE_GARMENTS.find((s) => setup.samples.includes(s.id));
  const preset = PRESETS.find((p) => p.id === sample?.preset && setup.presets.includes(p.id)) ?? PRESETS.find((p) => setup.presets.includes(p.id));
  return (
    <div className="rise mx-auto grid w-full max-w-md grid-cols-[minmax(0,0.7fr)_auto_minmax(0,1.3fr)] items-center gap-3">
      <div className="space-y-2">
        {sample ? (
          <img src={`/samples/${sample.file}`} alt={t.product.samples[sample.id] ?? sample.label} className="aspect-square w-full rounded-2xl border border-line bg-paper-glow object-contain p-2" />
        ) : (
          <Placeholder title={h.product} className="aspect-square" />
        )}
        <p className="text-center text-2xs text-ink-3">{h.yourProduct}</p>
        {preset ? (
          <img src={`/presets/${preset.file}`} alt={t.model.presets[preset.id]?.label ?? preset.label} className="aspect-[3/4] w-full rounded-2xl border border-line object-cover" />
        ) : (
          <Placeholder title={h.model} className="aspect-[3/4]" />
        )}
        <p className="text-center text-2xs text-ink-3">{h.aModel}</p>
      </div>
      <Arrow />
      <Placeholder title={h.result} className="aspect-[2/3]">
        {setup.engine.configured ? h.resultReady : h.resultDemo}
      </Placeholder>
    </div>
  );
}

function ToolLabel({ n, kicker, dark = false }: { n: number; kicker: string; dark?: boolean }) {
  return (
    <div className={`flex items-center gap-3 font-mono text-2xs tracking-[0.1em] uppercase ${dark ? "text-paper/70" : "text-ink-3"}`}>
      <span lang="en" className={`grid size-8 place-items-center rounded-full text-xs font-medium tracking-normal ${dark ? "bg-paper-glow text-ink" : "bg-ink text-paper"}`}>
        0{n}
      </span>
      {kicker}
    </div>
  );
}

function ToolCard({ href, tool, n, dark = false, className = "", media, children }: { href: string; tool: { kicker: string; title: string; body: string; cta: string }; n: number; dark?: boolean; className?: string; media: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={`reveal group flex flex-col overflow-hidden rounded-3xl border transition-shadow duration-300 hover:shadow-[var(--shadow-float)] ${dark ? "border-ink bg-ink text-paper" : "border-line bg-paper-glow shadow-[var(--shadow-card)]"} ${className}`}
    >
      <div className={`relative overflow-hidden ${media} ${dark ? "bg-paper/10" : "border-b border-line bg-paper-2"}`}>
        <div className="absolute inset-0 transition-transform duration-700 ease-[var(--ease-spring)] group-hover:scale-[1.03]">{children}</div>
      </div>
      <div className="flex flex-col p-7 sm:p-9">
        <div className="flex items-center justify-between gap-4">
          <ToolLabel n={n} kicker={tool.kicker} dark={dark} />
          <span aria-hidden className={`grid size-11 place-items-center rounded-full border transition-all duration-300 group-hover:-rotate-45 ${dark ? "border-paper/30 group-hover:bg-paper-glow group-hover:text-ink" : "border-line group-hover:border-ink group-hover:bg-ink group-hover:text-paper"}`}>
            <Arrow className="size-4" />
          </span>
        </div>
        <h3 className="mt-5 t-serif text-4xl font-medium">{tool.title}</h3>
        <p className={`mt-3 max-w-md leading-relaxed ${dark ? "text-paper/75" : "text-ink-2"}`}>{tool.body}</p>
        <span className={`mt-6 inline-flex items-center gap-2 text-sm font-semibold ${dark ? "text-paper" : "text-accent-strong"}`}>
          <span className="link-draw">{tool.cta}</span>
        </span>
      </div>
    </Link>
  );
}

function SampleThumb({ setup, t }: { setup: Setup; t: Messages }) {
  const samples = SAMPLE_GARMENTS.filter((s) => setup.samples.includes(s.id)).slice(0, 6);
  if (samples.length === 0) return <Placeholder title={t.home.hero.productPhoto} className="m-4 h-[calc(100%-2rem)]" />;
  return (
    <div className="grid h-full grid-cols-3 gap-2 p-4">
      {samples.map((s) => (
        <img key={s.id} src={`/samples/${s.file}`} alt={t.product.samples[s.id] ?? s.label} loading="lazy" decoding="async" className="size-full rounded-lg border border-line bg-paper-glow object-contain p-1.5" />
      ))}
    </div>
  );
}

/** A diagram of the three export frames — outlines, not a picture of a result. */
function SizesDiagram({ labels }: { labels: string[] }) {
  const frames = [
    { label: labels[0], w: 64, h: 80 },
    { label: labels[1], w: 72, h: 72 },
    { label: labels[2], w: 54, h: 96 },
  ];
  return (
    <div className="flex h-full items-end justify-center gap-5 p-6">
      {frames.map((f) => (
        <div key={f.label} className="flex flex-col items-center gap-2">
          <div className="grid place-items-center rounded-lg border-2 border-ink-3 bg-paper-glow shadow-[var(--shadow-card)]" style={{ width: f.w, height: f.h }}>
            <div className="h-3/5 w-2/5 rounded-full bg-accent-wash" />
          </div>
          <span className="text-2xs font-medium text-ink-3">{f.label}</span>
        </div>
      ))}
    </div>
  );
}

function ExampleCard({ r, t, index, total }: { r: ResultMeta; t: Messages; index: number; total: number }) {
  const e = t.home.examples;
  return (
    <Link href={`/studio?r=${r.key}`} className="group block w-[min(78vw,26rem)] shrink-0 snap-start lg:w-[28vw]" aria-label={e.open}>
      <div className="relative aspect-[2/3] overflow-hidden rounded-3xl border border-line bg-paper-2 shadow-[var(--shadow-card)] transition-shadow duration-300 group-hover:shadow-[var(--shadow-float)]">
        <img src={resultUrl(r.key, "result.png")} alt={e.resultAlt} loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-700 ease-[var(--ease-spring)] group-hover:scale-[1.04]" />
        <span lang="en" className="absolute top-4 left-4 rounded-full bg-ink/80 px-3 py-1 font-mono text-2xs tracking-[0.1em] text-paper backdrop-blur">
          0{index} / 0{total}
        </span>
        <span aria-hidden className="absolute top-4 right-4 grid size-11 place-items-center rounded-full bg-paper-glow text-ink opacity-0 transition-all duration-300 group-hover:-rotate-45 group-hover:opacity-100 group-focus-visible:opacity-100">
          <Arrow className="size-4" />
        </span>
        <img
          src={resultUrl(r.key, "garment.jpg")}
          alt={e.productAlt}
          loading="lazy"
          decoding="async"
          className="absolute bottom-4 left-4 size-20 -rotate-3 rounded-2xl border border-line bg-paper-glow object-contain p-1.5 shadow-[var(--shadow-raised)] transition-transform duration-500 group-hover:rotate-0"
        />
      </div>
    </Link>
  );
}

/** On the dark band: the price of running it, as large as the fact deserves. */
function CostCard({ setup, t }: { setup: Setup; t: Messages }) {
  const h = t.home.hood;
  return (
    <div className="reveal mt-20 grid gap-10 border-t border-paper/25 pt-12 lg:grid-cols-12 lg:gap-8">
      <div className="lg:col-span-5">
        <p className="font-mono text-2xs tracking-[0.1em] text-paper/70 uppercase">{h.costKicker}</p>
        <p lang="en" className="mt-4 t-hero text-accent">
          ₹0
        </p>
        <p className={`mt-6 inline-flex items-center gap-2 text-xs font-medium ${setup.engine.configured ? "text-paper" : "text-paper/70"}`}>
          <span className={`size-2 rounded-full ${setup.engine.configured ? "bg-good" : "bg-marigold"}`} />
          {h.server(setup.engine.configured)}
        </p>
      </div>
      <dl className="text-sm lg:col-span-7">
        {h.costRows.map(([k, v]) => (
          <div key={k} className="grid gap-1 border-b border-paper/15 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:gap-6">
            <dt className="text-paper/70">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Status per phase, in roadmap order; the words live in the dictionary. */
const ROADMAP: ("done" | "now" | "planned")[] = ["done", "done", "now", "done", "done", "done"];

const TOOL_HREFS = ["/studio", "/studio", "/research"];

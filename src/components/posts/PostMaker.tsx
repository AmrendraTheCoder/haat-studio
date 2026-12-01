"use client";

import "@fontsource-variable/fraunces";
import "@fontsource-variable/fraunces/wght-italic.css";
import "@fontsource-variable/inter";

import Link from "next/link";
import { cloneElement, useEffect, useId, useMemo, useRef, useState } from "react";
import { HelpTip, type HelpTopic } from "@/components/shared/HelpTip";
import { PageHeader } from "@/components/shared/PageHeader";
import { PasscodeField } from "@/components/shared/Passcode";
import { ProductSteps } from "@/components/shared/ProductSteps";
import { postDraftSchema, type Product } from "@/lib/product/schema";
import { resultUrl } from "@/lib/client/check";
import { passcodeHeaders } from "@/lib/client/passcode";
import { radioKeyDown, rovingTabIndex } from "@/lib/client/roving";
import { canShareFiles, shareImage, shareImages } from "@/lib/client/share";
import { TEST_ENGINES } from "@/lib/engines";
import { useI18n } from "@/lib/i18n/client";
import { loadFonts, renderPost, renderSlide, type Assets, type Draft, type Look } from "@/lib/posts/render";
import { CAROUSEL_FORMATS, CTAS, DETAIL_CHARS, FORMATS, LANGUAGES, MAX_DETAILS, PALETTES, TEMPLATES, TONES, carouselSlides, discountPct, inr, parseDetails, postSchema, type Cta, type PostFormat } from "@/lib/posts/spec";
import { zipStore } from "@/lib/posts/zip";
import type { Report } from "@/lib/research/schema";
import type { Setup } from "@/lib/site";
import type { ResultMeta } from "@/lib/tryon/types";

const BRAND_KEY = "haat.brand";
const RESEARCH_KEY = "haat.research";
const LOOK_KEY = "haat.look";
const LOGO_KEY = "haat.logo";

const store = {
  get<T>(key: string): T | null {
    try {
      const v = localStorage.getItem(key);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Not remembered; the form still works.
    }
  },
};

type Fields = { shopName: string; handle: string; product: string; price: string; mrp: string; offer: string; cta: Cta; details: string };
type Kind = "single" | "carousel";

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/png"));
function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function PostMaker({ result, setup }: { result: ResultMeta; setup: Setup }) {
  const { t: msg, locale } = useI18n();
  const T = msg.post;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgError, setImgError] = useState(false);
  const [fields, setFields] = useState<Fields>({ shopName: "", handle: "", product: "", price: "", mrp: "", offer: "", cta: "dm", details: "" });
  const [kind, setKind] = useState<Kind>("single");
  const [slideAt, setSlideAt] = useState(0);
  const [garment, setGarment] = useState<HTMLImageElement | null>(null);
  const [fromKit, setFromKit] = useState(false);
  const thumbs = useRef<(HTMLCanvasElement | null)[]>([]);
  const minis = useRef<Partial<Record<keyof typeof TEMPLATES, HTMLCanvasElement | null>>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [look, setLook] = useState<Look>({ format: "post", template: "panel", palette: "paper", fit: "fill", aiLabel: true });
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [savedAt, setSavedAt] = useState(0);
  const [tone, setTone] = useState<keyof typeof TONES>("friendly");
  const [language, setLanguage] = useState<keyof typeof LANGUAGES>(locale === "hi" ? "hinglish" : "english");
  const [research, setResearch] = useState<Report | null>(null);
  const [caption, setCaption] = useState<{ text: string; via: string } | null>(null);
  const [captionState, setCaptionState] = useState<"idle" | "working" | "error">("idle");
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [shareable, setShareable] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection needs the browser
  useEffect(() => setShareable(canShareFiles()), []);

  // Remembered shop details and the latest research, from this browser.
  const hydrated = useRef(false);
  useEffect(() => {
    hydrated.current = true;
    const brand = store.get<Partial<Fields>>(BRAND_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from browser storage
    if (brand) setFields((f) => ({ ...f, shopName: brand.shopName ?? "", handle: brand.handle ?? "", cta: brand.cta ?? f.cta }));
    // The seller's usual look (not the size) and logo, from this browser.
    const usual = store.get<Partial<Look>>(LOOK_KEY);
    if (usual) setLook((l) => ({ ...l, ...usual, format: l.format }));
    const logoUrl = store.get<string>(LOGO_KEY);
    if (logoUrl) {
      const im = new Image();
      im.onload = () => setLogo(im);
      im.src = logoUrl;
    }
    const local = store.get<string>(RESEARCH_KEY);
    // What was already made from this photo, from the server: it wins over this browser's memory.
    fetch(`/api/product/${result.key}`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((p: Product) => {
        setProduct(p);
        const draft = postDraftSchema.safeParse(p.post);
        if (draft.success) {
          setFields((f) => ({ ...f, ...draft.data.fields }));
          setLook(draft.data.look);
          setKind(draft.data.kind);
        }
        const id = p.researchId ?? local;
        if (id && !p.researchId)
          // The last report made in this browser. The server links it only if it is not another photo's
          // report; if it is, it still helps the caption, but its listing kit must not name this product.
          fetch(`/api/product/${result.key}`, { method: "PUT", headers: { "Content-Type": "application/json", ...passcodeHeaders() }, body: JSON.stringify({ researchId: id }) })
            .then((r) => (r.ok ? r.json() : null))
            .then((saved: Product | null) => {
              if (saved) setProduct(saved);
              loadResearch(id, saved?.researchId === id);
            })
            .catch(() => loadResearch(id, false));
        else loadResearch(id, true);
      });
    function loadResearch(id: string | null | undefined, own: boolean) {
      if (!id) return;
      fetch(`/api/research/${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((rep: Report | null) => {
          setResearch(rep);
          if (rep?.answers.shopName) setFields((f) => (f.shopName ? f : { ...f, shopName: rep.answers.shopName }));
          // A listing kit's name and price fill empty fields, so the post and the listing agree.
          if (rep?.kit && own) {
            const lines = parseDetails(rep.kit.bullets.join("\n")).join("\n");
            setFields((f) => ({ ...f, product: f.product || rep.kit!.shortName.slice(0, 40), price: f.price || String(rep.kit!.price), details: f.details || lines }));
            setFromKit(Boolean(lines));
          }
        })
        .catch(() => {});
    }
  }, [result.key]);

  // Only after the stored values were read: saving on the first render would
  // overwrite them with the empty initial form.
  const [brandLoaded, setBrandLoaded] = useState(false);
  useEffect(() => {
    if (!hydrated.current) return;
    if (!brandLoaded) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- skip the first pass, which still holds the empty form
      setBrandLoaded(true);
      return;
    }
    store.set(BRAND_KEY, { shopName: fields.shopName, handle: fields.handle, cta: fields.cta });
  }, [fields.shopName, fields.handle, fields.cta, brandLoaded]);

  useEffect(() => {
    let cancelled = false;
    const image = new Image();
    image.onload = async () => {
      await loadFonts();
      if (!cancelled) setImg(image);
    };
    image.onerror = () => !cancelled && setImgError(true);
    image.src = resultUrl(result.key, "result.png");
    // The seller's own garment photo, for the carousel's "garment → on the model" slide. Optional.
    const g = new Image();
    g.onload = () => !cancelled && setGarment(g);
    g.src = resultUrl(result.key, "garment.jpg");
    return () => {
      cancelled = true;
    };
  }, [result.key]);

  const parsed = useMemo(
    () => postSchema.safeParse({ ...fields, mrp: fields.mrp || undefined }),
    [fields],
  );
  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) out[String(i.path[0])] ??= T.errors[String(i.path[0])] ?? i.message;
    return out;
  }, [parsed, T]);

  const valid = parsed.success;
  const hasProduct = Boolean(product);
  // The look is remembered in this browser; the draft is saved to the product on the server.
  useEffect(() => {
    if (!brandLoaded) return;
    store.set(LOOK_KEY, { template: look.template, palette: look.palette, fit: look.fit, accent: look.accent, aiLabel: look.aiLabel });
  }, [look, brandLoaded]);
  useEffect(() => {
    if (!brandLoaded || !product || !valid) return;
    const body = { post: { fields: { product: fields.product, price: fields.price, mrp: fields.mrp, offer: fields.offer, details: fields.details }, look, kind } };
    if (!postDraftSchema.safeParse(body.post).success) return;
    const timer = setTimeout(() => {
      fetch(`/api/product/${result.key}`, { method: "PUT", headers: { "Content-Type": "application/json", ...passcodeHeaders() }, body: JSON.stringify(body) })
        .then((r) => (r.ok ? r.json() : null))
        .then((saved: Product | null) => {
          if (!saved) return;
          setProduct(saved);
          setSavedAt(Date.now());
        })
        .catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- product is the result of this save, not a cause
  }, [fields.product, fields.price, fields.mrp, fields.offer, fields.details, look, kind, brandLoaded, hasProduct, valid]);

  /** A logo is shrunk to 256 px and kept in this browser only. */
  function pickLogo(file: File | undefined) {
    if (!file) return;
    const im = new Image();
    im.onload = () => {
      const c = document.createElement("canvas");
      const s = Math.min(1, 256 / Math.max(im.naturalWidth, im.naturalHeight));
      c.width = Math.round(im.naturalWidth * s);
      c.height = Math.round(im.naturalHeight * s);
      c.getContext("2d")?.drawImage(im, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/png");
      store.set(LOGO_KEY, url);
      const small = new Image();
      small.onload = () => setLogo(small);
      small.src = url;
      URL.revokeObjectURL(im.src);
    };
    im.src = URL.createObjectURL(file);
  }


  const draft: Draft = useMemo(() => {
    const n = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
    return {
      shopName: fields.shopName.trim(),
      handle: fields.handle.trim().replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, ""),
      product: fields.product,
      price: n(fields.price),
      mrp: n(fields.mrp),
      offer: fields.offer.trim(),
      cta: T.ctas[fields.cta],
      details: parseDetails(fields.details),
      steps: T.steps[fields.cta],
      words: T.canvas,
    };
  }, [fields, T]);

  const carousel = kind === "carousel";
  const slides = useMemo(() => carouselSlides({ details: draft.details.length, garment: Boolean(garment) }), [draft.details.length, garment]);
  const at = Math.min(slideAt, slides.length - 1);
  const assets: Assets | null = useMemo(() => (img ? { photo: img, garment, logo } : null), [img, garment, logo]);

  /** Draws what the main canvas shows now: the single post, or the chosen slide. */
  const paint = (target: HTMLCanvasElement, i = at) => {
    if (!assets) return;
    if (carousel) renderSlide(target, assets, draft, look, slides[i], i, slides.length);
    else renderPost(target, assets, draft, look);
  };

  useEffect(() => {
    if (!assets || !canvas.current) return;
    // A short timer rather than requestAnimationFrame: it coalesces fast
    // typing the same way, but keeps running where frames are paused
    // (background tabs, embedded previews), so the canvas is never left blank.
    const timer = setTimeout(() => canvas.current && paint(canvas.current), 40);
    // The small slide previews are redrawn a little later, so typing stays smooth.
    const later = carousel ? setTimeout(() => slides.forEach((_, i) => thumbs.current[i] && paint(thumbs.current[i]!, i)), 160) : undefined;
    // Each template drawn small with the seller's own photo and words, so they choose by looking.
    const picker = setTimeout(() => {
      for (const t of Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]) {
        const el = minis.current[t];
        if (el) renderPost(el, assets, draft, { ...look, template: t, format: "square" });
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      clearTimeout(later);
      clearTimeout(picker);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paint reads exactly these values
  }, [assets, draft, look, carousel, slides, at]);

  const set = (k: keyof Fields) => (v: string) => {
    setFields((f) => ({ ...f, [k]: v }));
    setCaption(null);
  };
  const blur = (k: keyof Fields) => () => setTouched((was) => ({ ...was, [k]: true }));
  const err = (k: keyof Fields) => (touched[k] ? errors[k] : undefined);

  const downloadReason = !img ? T.loadingPhoto : !parsed.success ? Object.values(errors)[0] : null;
  const badgeHint = look.template === "badge" && !draft.mrp && !draft.offer ? T.badgeHint : null;

  const fileBase = `haat-${carousel ? "carousel" : "post"}-${result.key.slice(0, 8)}-${look.format}`;

  /** Every slide as a PNG, drawn fresh on a canvas of its own. */
  async function slideBlobs(): Promise<Blob[] | null> {
    const out: Blob[] = [];
    for (let i = 0; i < slides.length; i++) {
      const c = document.createElement("canvas");
      paint(c, i);
      const blob = await toBlob(c);
      if (!blob) return null;
      out.push(blob);
    }
    return out;
  }

  /** The image on screen: the single post, or the slide being looked at. */
  async function download() {
    if (!canvas.current || !img || downloadReason) return;
    setDownloading(true);
    // Redraw now rather than trust the last timer: the file must match the current fields.
    paint(canvas.current);
    const blob = await toBlob(canvas.current);
    setDownloading(false);
    if (blob) save(blob, carousel ? `${fileBase}-${at + 1}.png` : `${fileBase}.png`);
  }

  /** The whole carousel as one .zip, slides numbered in posting order. */
  async function downloadAll() {
    if (!img || downloadReason) return;
    setDownloading(true);
    const blobs = await slideBlobs();
    if (blobs) {
      const entries = await Promise.all(blobs.map(async (b, i) => ({ name: `${fileBase}-${i + 1}.png`, data: new Uint8Array(await b.arrayBuffer()) })));
      save(new Blob([zipStore(entries) as BlobPart], { type: "application/zip" }), `${fileBase}.zip`);
    }
    setDownloading(false);
  }

  /** Phone share sheet with the post and, if written, its caption — the shortest path to posting. */
  async function share() {
    if (!canvas.current || !img || downloadReason) return;
    setShareNote(null);
    const blobs = carousel ? await slideBlobs() : null;
    paint(canvas.current);
    const blob = await toBlob(canvas.current);
    if (!blob || (carousel && !blobs)) return setShareNote(T.shareImgFailed);
    if (caption) await navigator.clipboard?.writeText(caption.text).catch(() => {});
    const outcome = blobs
      ? await shareImages(blobs, blobs.map((_, i) => `${fileBase}-${i + 1}.png`), caption?.text)
      : await shareImage(blob, `${fileBase}.png`, caption?.text);
    if (outcome === "shared" && caption) setShareNote(T.shared);
    if (outcome === "failed") setShareNote(T.shareFailed);
  }

  async function writeCaption() {
    if (!parsed.success) {
      setTouched({ product: true, price: true, mrp: true, handle: true, offer: true, shopName: true, details: true });
      return;
    }
    setCaptionState("working");
    setCaptionError(null);
    try {
      const res = await fetch("/api/caption", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...passcodeHeaders() },
        body: JSON.stringify({ post: parsed.data, category: result.settings.category, tone, language, researchId: research?.id, carousel }),
      });
      const body = (await res.json().catch(() => null)) as { caption?: string; hashtags?: string[]; via?: string; error?: string } | null;
      if (!res.ok || !body?.caption) throw new Error(body?.error ?? msg.common.serverAnswered(res.status));
      setCaption({ text: `${body.caption}\n\n${(body.hashtags ?? []).join(" ")}`, via: body.via ?? "template" });
      setCaptionState("idle");
    } catch (e) {
      setCaptionError((e as Error).message);
      setCaptionState("error");
    }
  }

  const fmt = FORMATS[look.format];
  const X = msg.postX;
  const off = draft.price && draft.mrp && draft.mrp > draft.price ? discountPct({ price: draft.price, mrp: draft.mrp }) : null;
  const reviewRows: [string, string, boolean][] = [
    [X.rows.product, fields.product.trim() || X.none, Boolean(errors.product)],
    [X.rows.price, draft.price !== null ? inr(draft.price) : X.none, Boolean(errors.price)],
    [X.rows.mrp, draft.mrp !== null ? `${inr(draft.mrp)}${off !== null ? ` · ${X.off(off)}` : ""}` : X.none, Boolean(errors.mrp)],
    [X.rows.offer, draft.offer || X.none, Boolean(errors.offer)],
    [X.rows.shop, draft.shopName || X.none, Boolean(errors.shopName)],
    [X.rows.handle, draft.handle ? `@${draft.handle}` : X.none, Boolean(errors.handle)],
    [X.rows.cta, T.ctas[fields.cta], false],
    [X.rows.kind, carousel ? X.carouselOf(slides.length) : T.kinds.single.label, false],
    ...(carousel ? ([[X.rows.details, draft.details.length ? X.detailLines(draft.details.length) : X.none, false]] as [string, string, boolean][]) : []),
    [X.rows.template, T.templates[look.template].label, false],
    [X.rows.colours, T.palettes[look.palette], false],
    [X.rows.size, `${msg.result.sizes[look.format]} · ${fmt.width}×${fmt.height}`, false],
    [X.rows.caption, caption ? X.captionReady(caption.text.length) : X.captionNone, false],
  ];

  return (
    <main className="app-page">
      <PageHeader
        back={
          <Link href={`/studio?r=${result.key}`} className="inline-flex min-h-11 items-center rounded-lg text-sm font-medium text-ink-2 hover:text-ink">
            {T.back}
          </Link>
        }
        kicker={T.kicker}
        title={T.h1}
        lead={T.lead}
      />
      {TEST_ENGINES.has(result.engine) && (
        <p className="mb-4 rounded-xl border border-marigold/60 bg-marigold-wash px-4 py-3 text-sm">{T.testNote}</p>
      )}
      <ProductSteps photoKey={result.key} researchId={product?.researchId ?? null} done={{ photo: true, listing: Boolean(product?.researchId), post: Boolean(product?.post) }} active="post" />
      <div className="mb-8 empty:hidden">
        <PasscodeField required={setup.passcodeRequired} />
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_440px] 2xl:grid-cols-[minmax(0,1fr)_520px]">
        <div className="max-lg:contents lg:sticky lg:top-24">
          {/* On a phone the preview stays in view while the seller types below it. */}
          <div className="dot-grid grid place-items-center rounded-3xl border border-line bg-paper-2 p-3 max-lg:sticky max-lg:top-[7.75rem] max-lg:z-10 max-lg:shadow-[var(--shadow-raised)] sm:p-8">
            {imgError ? (
              <p className="p-10 text-center text-sm text-danger">{T.imgError}</p>
            ) : (
              <canvas
                ref={canvas}
                width={fmt.width}
                height={fmt.height}
                aria-label={T.preview}
                className={`h-auto max-h-[30vh] w-auto max-w-full rounded-lg shadow-[var(--shadow-float)] lg:max-h-[70vh] ${img ? "" : "skeleton"}`}
                style={{ aspectRatio: `${fmt.width} / ${fmt.height}` }}
              />
            )}
          </div>
          {carousel && (
            <>
              <p id="post-slides" className="mt-4 text-sm font-medium">
                {T.slidesLabel} <span className="font-normal text-ink-3">· {T.slideOf(at + 1, slides.length, T.slideNames[slides[at]])}</span>
              </p>
              <div role="radiogroup" aria-labelledby="post-slides" className="mt-2 flex gap-2 overflow-x-auto pb-1">
                {slides.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={at === i}
                    aria-label={T.slideOf(i + 1, slides.length, T.slideNames[s])}
                    tabIndex={rovingTabIndex(at === i, i, true)}
                    onKeyDown={radioKeyDown}
                    onClick={() => setSlideAt(i)}
                    className="option min-h-11 w-24 shrink-0 p-1.5 text-center"
                  >
                    <canvas
                      ref={(el) => {
                        thumbs.current[i] = el;
                      }}
                      width={fmt.width}
                      height={fmt.height}
                      aria-hidden
                      className="h-auto w-full rounded"
                      style={{ aspectRatio: `${fmt.width} / ${fmt.height}` }}
                    />
                    <span className="mt-1 block truncate text-2xs font-medium">
                      {i + 1}. {T.slideNames[s]}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-ink-3">{T.slidesNote(slides.length)}</p>
            </>
          )}
          <div className="max-lg:order-none">
          <p id="post-size" className="mt-4 flex items-center gap-2 text-sm font-medium">
            {T.sizeLabel} <HelpTip topic="postSize" />
          </p>
          <div role="radiogroup" aria-labelledby="post-size" className="mt-2 grid grid-cols-3 gap-2">
            {(Object.keys(FORMATS) as PostFormat[]).map((f, i) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={look.format === f}
                tabIndex={rovingTabIndex(look.format === f, i, true)}
                onKeyDown={radioKeyDown}
                disabled={carousel && !CAROUSEL_FORMATS.includes(f)}
                onClick={() => setLook((l) => ({ ...l, format: f }))}
                className="option min-h-11 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="font-semibold">{msg.result.sizes[f]}</span> <span className="text-2xs text-ink-3 tabular-nums">{FORMATS[f].ratio}</span>
              </button>
            ))}
          </div>
          {carousel && <p className="mt-2 text-xs text-ink-3">{T.carouselNoStory}</p>}
          </div>
        </div>

        <div className="space-y-6">
          <section className="card space-y-3 p-5 sm:p-6">
            <h2 id="post-kind" className="text-base font-semibold tracking-tight">
              {T.kindLabel}
            </h2>
            <div role="radiogroup" aria-labelledby="post-kind" className="grid grid-cols-2 gap-2">
              {(["single", "carousel"] as Kind[]).map((k, i) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  tabIndex={rovingTabIndex(kind === k, i, true)}
                  onKeyDown={radioKeyDown}
                  onClick={() => {
                    setKind(k);
                    // A carousel is a feed post: a story size moves to the 4:5 post.
                    if (k === "carousel") setLook((l) => (CAROUSEL_FORMATS.includes(l.format) ? l : { ...l, format: "post" }));
                  }}
                  className="option min-h-11 px-3 py-2.5 text-left"
                >
                  <span className="block text-sm font-semibold">{T.kinds[k].label}</span>
                  <span className="mt-0.5 block text-2xs leading-tight text-ink-3">{T.kinds[k].hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="card space-y-4 p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              {T.whatsOn} <HelpTip topic="postFields" />
            </h2>
            <Field label={T.product} required error={err("product")}>
              <input value={fields.product} onChange={(e) => set("product")(e.target.value)} onBlur={blur("product")} maxLength={40} placeholder={T.productPh} className="input" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={T.price} required error={err("price")}>
                <input value={fields.price} onChange={(e) => set("price")(e.target.value.replace(/[^\d]/g, ""))} onBlur={blur("price")} inputMode="numeric" placeholder="1299" className="input" />
              </Field>
              <Field label={T.mrp} hint={msg.common.optional} error={err("mrp")}>
                <input value={fields.mrp} onChange={(e) => set("mrp")(e.target.value.replace(/[^\d]/g, ""))} onBlur={blur("mrp")} inputMode="numeric" placeholder="1599" className="input" />
              </Field>
            </div>
            <Field label={T.offer} hint={msg.common.optional} error={err("offer")}>
              <input value={fields.offer} onChange={(e) => set("offer")(e.target.value)} onBlur={blur("offer")} maxLength={22} placeholder={T.offerPh} className="input" />
            </Field>
            {carousel && (
              <Field label={T.details} hint={T.detailsHint}>
                <textarea
                  value={fields.details}
                  onChange={(e) => {
                    set("details")(e.target.value);
                    setFromKit(false);
                  }}
                  rows={MAX_DETAILS}
                  maxLength={MAX_DETAILS * (DETAIL_CHARS + 2)}
                  placeholder={T.detailsPh}
                  className="input font-[inherit] text-sm leading-relaxed"
                />
              </Field>
            )}
            {carousel && fromKit && <p className="-mt-2 text-xs text-ink-3">{T.detailsFromKit}</p>}
            <div className="grid grid-cols-2 gap-3">
              <Field label={T.shopName} help="postShop" hint={msg.common.remembered} error={err("shopName")}>
                <input value={fields.shopName} onChange={(e) => set("shopName")(e.target.value)} onBlur={blur("shopName")} maxLength={30} placeholder="Kadam Studio" className="input" />
              </Field>
              <Field label={T.handle} hint={msg.common.remembered} error={err("handle")}>
                <input value={fields.handle} onChange={(e) => set("handle")(e.target.value)} onBlur={blur("handle")} maxLength={31} placeholder="@kadam.studio" className="input" />
              </Field>
            </div>
            <Field label={T.howOrder} help="postCta">
              <select value={fields.cta} onChange={(e) => set("cta")(e.target.value)} className="input">
                {(Object.keys(CTAS) as Cta[]).map((c) => (
                  <option key={c} value={c}>
                    {T.ctas[c]}
                  </option>
                ))}
              </select>
            </Field>
          </section>

          <section className="card space-y-4 p-5 sm:p-6">
            <h2 className="text-base font-semibold tracking-tight">{T.look}</h2>
            <p id="post-template" className="flex items-center gap-2 text-sm font-medium">
              {T.templateLabel} <HelpTip topic="template" />
            </p>
            <div role="radiogroup" aria-labelledby="post-template" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]).map((t, i) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={look.template === t}
                  tabIndex={rovingTabIndex(look.template === t, i, true)}
                  onKeyDown={radioKeyDown}
                  onClick={() => setLook((l) => ({ ...l, template: t }))}
                  className="option min-h-11 p-2 text-left"
                >
                  <canvas
                    ref={(el) => {
                      minis.current[t] = el;
                    }}
                    width={1080}
                    height={1080}
                    aria-hidden
                    className={`mb-2 aspect-square h-auto w-full rounded-md ${img ? "" : "skeleton"}`}
                  />
                  <span className="block text-sm font-semibold">{T.templates[t].label}</span>
                  <span className="mt-0.5 block text-2xs leading-tight text-ink-3">{T.templates[t].hint}</span>
                </button>
              ))}
            </div>
            {badgeHint && <p className="text-xs text-ink-2">{badgeHint}</p>}
            <p id="post-colours" className="flex items-center gap-2 text-sm font-medium">
              {T.coloursLabel} <HelpTip topic="palette" />
            </p>
            <div role="radiogroup" aria-labelledby="post-colours" className="flex flex-wrap gap-2">
              {(Object.keys(PALETTES) as (keyof typeof PALETTES)[]).map((p, i) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={look.palette === p}
                  tabIndex={rovingTabIndex(look.palette === p, i, true)}
                  onKeyDown={radioKeyDown}
                  onClick={() => setLook((l) => ({ ...l, palette: p }))}
                  className="option flex min-h-11 items-center gap-2 !rounded-full px-3.5 py-1.5 text-sm font-medium"
                >
                  <span className="flex">
                    <span className="size-4 rounded-full border border-black/10" style={{ background: PALETTES[p].bg }} />
                    <span className="-ml-1.5 size-4 rounded-full border border-black/10" style={{ background: PALETTES[p].accent }} />
                  </span>
                  {T.palettes[p]}
                </button>
              ))}
            </div>
          </section>

          <section className="card space-y-4 p-5 sm:p-6">
            <h2 className="text-base font-semibold tracking-tight">{T.brandTitle}</h2>
            <p id="post-fit" className="text-sm font-medium">
              {T.fitLabel}
            </p>
            <div role="radiogroup" aria-labelledby="post-fit" className="grid grid-cols-2 gap-2">
              {(["fill", "whole"] as const).map((f, i) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={look.fit === f}
                  tabIndex={rovingTabIndex(look.fit === f, i, true)}
                  onKeyDown={radioKeyDown}
                  onClick={() => setLook((l) => ({ ...l, fit: f }))}
                  className="option min-h-11 px-3 py-2.5 text-left"
                >
                  <span className="block text-sm font-semibold">{T.fits[f].label}</span>
                  <span className="mt-0.5 block text-2xs leading-tight text-ink-3">{T.fits[f].hint}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="btn-ghost cursor-pointer">
                {T.logoAdd}
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => pickLogo(e.target.files?.[0])} />
              </label>
              {logo && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setLogo(null);
                    store.set(LOGO_KEY, "");
                  }}
                >
                  {T.logoRemove}
                </button>
              )}
              <span className="text-xs text-ink-3">{T.logoHint}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="size-5" checked={Boolean(look.accent)} onChange={(e) => setLook((l) => ({ ...l, accent: e.target.checked ? PALETTES[l.palette].accent : undefined }))} />
                {T.ownColour}
              </label>
              {look.accent && <input type="color" aria-label={T.colourPick} value={look.accent} onChange={(e) => setLook((l) => ({ ...l, accent: e.target.value }))} className="h-11 w-16 cursor-pointer rounded-lg border border-line bg-paper-glow p-1" />}
            </div>
            <label className="flex min-h-11 items-start gap-2 text-sm font-medium">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={look.aiLabel} onChange={(e) => setLook((l) => ({ ...l, aiLabel: e.target.checked }))} />
              <span>
                {T.aiLabel}
                <span className="mt-0.5 block text-xs font-normal text-ink-3">{T.aiLabelHint}</span>
              </span>
            </label>
          </section>

          <section className="card space-y-4 p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                {T.captionTitle} <HelpTip topic="caption" />
              </h2>
              <span className={`chip ${setup.llm ? "!border-good/30 !bg-good-wash !text-good" : ""}`}>{setup.llm ? T.aiOn : T.aiOff}</span>
            </div>
            <p className="text-xs leading-relaxed text-ink-3">
              {research ? (
                <>
                  {T.usingResearch} <strong className="text-ink-2">{research.answers.product}</strong> ({research.answers.city}).{" "}
                  <Link className="underline" href={`/research/${research.id}`}>
                    {T.view}
                  </Link>
                </>
              ) : (
                <>
                  {T.noResearch}{" "}
                  <Link className="underline" href={`/research?r=${result.key}`}>
                    {T.runIt}
                  </Link>{" "}
                  {T.noResearchEnd}
                </>
              )}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={T.tone} help="tone">
                <select value={tone} onChange={(e) => setTone(e.target.value as keyof typeof TONES)} className="input">
                  {(Object.keys(TONES) as (keyof typeof TONES)[]).map((k) => (
                    <option key={k} value={k}>
                      {T.tones[k]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={T.language}>
                <select value={language} onChange={(e) => setLanguage(e.target.value as keyof typeof LANGUAGES)} className="input">
                  {(Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[]).map((k) => (
                    <option key={k} value={k}>
                      {T.languages[k]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <button type="button" onClick={writeCaption} disabled={captionState === "working"} className="btn-ghost w-full">
              {captionState === "working" ? T.writing : caption ? T.writeAnother : T.write}
            </button>
            {captionError && <p className="text-sm text-danger">{captionError}</p>}
            {caption && (
              <>
                <textarea
                  value={caption.text}
                  onChange={(e) => setCaption({ ...caption, text: e.target.value })}
                  rows={8}
                  className="input font-[inherit] text-sm leading-relaxed"
                  aria-label={T.captionAria}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-2xs text-ink-3">
                    {caption.via === "template" ? T.viaTemplate : T.viaAi(caption.via)}
                  </span>
                  <button
                    type="button"
                    className="btn-primary !px-4"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(caption.text).catch(() => {});
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? msg.common.copied : msg.common.copy}
                  </button>
                </div>
              </>
            )}
          </section>

          {/* Review: everything that will be on the post, then download or share. */}
          <section aria-labelledby="post-review" className="card overflow-hidden">
            <div className="border-b border-line px-5 py-4 sm:px-6">
              <h2 id="post-review" className="flex items-center gap-2 text-base font-semibold tracking-tight">
                {X.reviewTitle} <HelpTip topic="postReview" />
              </h2>
              <p className="mt-0.5 text-xs text-ink-3">{X.reviewLead}</p>
            </div>
            <dl className="divide-y divide-line text-sm">
              {reviewRows.map(([k, v, bad]) => (
                <div key={k} className="grid grid-cols-[7.5rem_1fr] gap-3 px-5 py-2.5 sm:px-6">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className={`min-w-0 font-medium break-words ${bad ? "text-danger" : ""}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-3 border-t border-line bg-paper-2/60 p-5 sm:p-6">
              {carousel ? (
                <>
                  <button type="button" onClick={downloadAll} disabled={Boolean(downloadReason) || downloading} className="btn-primary w-full !py-3 !text-base">
                    {downloading ? T.preparing : T.downloadAll(slides.length)}
                  </button>
                  <button type="button" onClick={download} disabled={Boolean(downloadReason) || downloading} className="btn-ghost w-full">
                    {T.downloadSlide(at + 1)}
                  </button>
                </>
              ) : (
                <button type="button" onClick={download} disabled={Boolean(downloadReason) || downloading} className="btn-primary w-full !py-3 !text-base">
                  {downloading ? T.preparing : T.download(msg.result.sizes[look.format], fmt.width, fmt.height)}
                </button>
              )}
              {shareable && (
                <button type="button" onClick={share} disabled={Boolean(downloadReason)} className="btn-ghost w-full !py-3 !text-base">
                  {carousel ? T.shareAll(slides.length) : T.share}
                </button>
              )}
              {downloadReason && <p className="text-center text-xs text-ink-3">{downloadReason}</p>}
              {shareNote && <p className="text-center text-xs text-ink-2">{shareNote}</p>}
              {savedAt > 0 && !downloadReason && <p className="text-center text-xs text-ink-3">✓ {T.saved}</p>}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function Field({
  label,
  hint,
  help,
  required,
  error,
  children,
}: {
  label: string;
  hint?: string;
  help?: HelpTopic;
  required?: boolean;
  error?: string;
  children: React.ReactElement<Record<string, unknown>>;
}) {
  const errorId = useId();
  const inputId = useId();
  // A <div>, not a wrapping <label>: the help button must not become the label's control.
  return (
    <div>
      <div className="mb-1.5 flex min-h-5 items-center justify-between gap-2 text-sm font-medium">
        <span className="inline-flex items-center gap-2">
          <label htmlFor={inputId}>
            {label}
            {required && (
              <span className="text-accent-strong" aria-hidden>
                {" "}
                *
              </span>
            )}
          </label>
          {help && <HelpTip topic={help} />}
        </span>
        {hint && <span className="text-2xs font-normal text-ink-3">{hint}</span>}
      </div>
      {cloneElement(children, { id: inputId, "aria-invalid": Boolean(error), "aria-describedby": error ? errorId : undefined, "aria-required": required || undefined })}
      {error && (
        <span id={errorId} className="mt-1 block text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  );
}

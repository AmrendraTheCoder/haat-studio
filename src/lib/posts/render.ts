import { FORMATS, PALETTES, discountPct, inr, onAccentFor, savings, type Palette, type PostFormat, type Slide, type Template } from "./spec";

/**
 * Draws a post, or one slide of a carousel, onto a canvas. Browser-only.
 *
 * Canvas rather than SVG-to-image: an SVG drawn as an <img> can't use the
 * page's web fonts, so text would fall back to a system font. Canvas text
 * uses the loaded fonts, and the preview *is* the download — the same
 * pixels, at full Instagram resolution.
 *
 * Every layout keeps text off the garment: it goes in a panel, a frame, a
 * colour block or a corner sticker — never across the photo. Text that could
 * overflow (a long name, a lakh-rupee price) is measured and shrunk or
 * wrapped, never clipped.
 */

export interface Draft {
  shopName: string;
  handle: string;
  product: string;
  price: number | null;
  mrp: number | null;
  offer: string;
  /** Already in the seller's language, like every word below. */
  cta: string;
  /** Carousel only: the seller's detail lines, and the order steps for their way of ordering. */
  details: string[];
  steps: string[];
  words: {
    placeholder: string;
    off: string;
    offBadge: string;
    mrp: string;
    newIn: string;
    yourShop: string;
    swipe: string;
    priceTitle: string;
    youSave: string;
    detailsTitle: string;
    garmentTitle: string;
    garment: string;
    onModel: string;
    orderTitle: string;
    aiPhoto: string;
  };
}

export interface Look {
  format: PostFormat;
  template: Template;
  palette: Palette;
  /** "fill" crops the photo to fill its frame (how shops post); "whole" shows all of it on a plain backdrop. */
  fit: "fill" | "whole";
  /** The seller's own brand colour, replacing the palette's accent. "#rrggbb". */
  accent?: string;
  /** A small "AI try-on photo" line on the photo. */
  aiLabel: boolean;
}

export interface Assets {
  photo: HTMLImageElement;
  /** The seller's own garment photo, for the "garment → on the model" slide. */
  garment: HTMLImageElement | null;
  /** The shop's logo, drawn in a circle on the photo's corner. */
  logo?: HTMLImageElement | null;
}

type Ctx = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };
type Colours = (typeof PALETTES)[Palette];

// Devanagari has no glyphs in Fraunces, Inter or Geist Mono; Noto Sans Devanagari picks those up.
const DEVA = '"Noto Sans Devanagari Variable"';
const DISPLAY = `"Fraunces Variable", ${DEVA}, Georgia, serif`;
const SANS = `"Inter Variable", Inter, ${DEVA}, system-ui, sans-serif`;
const MONO = `"Geist Mono", ui-monospace, ${DEVA}, monospace`;

const display = (size: number, weight = 600, italic = false) => `${italic ? "italic " : ""}${weight} ${size}px ${DISPLAY}`;
const sans = (size: number, weight = 600) => `${weight} ${size}px ${SANS}`;
const mono = (size: number, weight = 500) => `${weight} ${size}px ${MONO}`;

/** Waits for the weights and glyphs (including ₹) the canvas will use. */
export async function loadFonts() {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all([
    document.fonts.load(sans(64, 900), "₹1,29,999 Aa"),
    document.fonts.load(sans(32, 600), "Aa"),
    document.fonts.load(display(64, 600), "Aa"),
    document.fonts.load(display(64, 500, true), "Aa"),
    document.fonts.load(`800 64px ${DEVA}`, "ऑर्डर करें"),
    document.fonts.load(mono(28), "Aa@"),
  ]).catch(() => {});
}

/* ── Text ── */

function wrap(ctx: Ctx, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  const kept = lines.slice(0, maxLines);
  // A single word wider than the line, or lines past the limit, end in an ellipsis rather than spilling.
  kept.forEach((l, i) => {
    const cut = i === maxLines - 1 && lines.length > maxLines;
    if (!cut && ctx.measureText(l).width <= maxWidth) return;
    let s = l;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
    kept[i] = `${s.trimEnd()}…`;
  });
  return kept;
}

/** The largest size from `max` down to `min` at which the text fits `maxWidth`; sets the font. */
function fit(ctx: Ctx, text: string, font: (size: number) => string, max: number, maxWidth: number, min = 22): number {
  let size = max;
  ctx.font = font(size);
  while (size > min && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = font(size);
  }
  return size;
}

/** Wrapped text that also shrinks until it fits the line count. Returns the lines and the size used. */
function fitWrap(ctx: Ctx, text: string, font: (size: number) => string, max: number, maxWidth: number, maxLines: number, min = 30) {
  let size = max;
  for (;;) {
    ctx.font = font(size);
    const lines = wrap(ctx, text, maxWidth, maxLines);
    if (size <= min || !lines.some((l) => l.endsWith("…"))) return { lines, size };
    size -= 4;
  }
}

/** "K A D A M" — letter-spacing only for Latin text; spacing out Devanagari breaks its joined letters. */
const spaced = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s.toUpperCase().split("").join(" ") : s);
const upper = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s.toUpperCase() : s);
const label = (d: Draft) => (d.handle ? `@${d.handle}` : d.shopName);
const off = (d: Draft) => (d.price && d.mrp && d.mrp > d.price ? discountPct({ price: d.price, mrp: d.mrp }) : null);
const saved = (d: Draft) => (d.price && d.mrp ? savings({ price: d.price, mrp: d.mrp }) : null);
const priceText = (d: Draft) => (d.price ? inr(d.price) : "₹ —");

/**
 * The shop name as a letter-spaced line, sized to fit; a long name that still does not fit at the
 * smallest size drops the spacing rather than running off the edge. Sets the font.
 */
function shopLine(ctx: Ctx, d: Draft, size: number, maxWidth: number): string {
  const raw = d.shopName || label(d) || d.words.yourShop;
  for (const text of [spaced(raw), upper(raw)]) {
    fit(ctx, text, (s) => mono(s, 500), size, maxWidth, 16);
    if (ctx.measureText(text).width <= maxWidth) return text;
  }
  return wrap(ctx, upper(raw), maxWidth, 1)[0];
}

/* ── Shapes ── */

const rounded = (b: Box, r: number) => (ctx: Ctx) => ctx.roundRect(b.x, b.y, b.w, b.h, r);
const archPath = (b: Box) => (ctx: Ctx) => {
  const r = b.w / 2;
  ctx.moveTo(b.x, b.y + b.h);
  ctx.lineTo(b.x, b.y + r);
  ctx.arc(b.x + r, b.y + r, r, Math.PI, 0);
  ctx.lineTo(b.x + b.w, b.y + b.h);
  ctx.closePath();
};

// Set by the entry points for the post being drawn.
let FILL = true;

/**
 * The photo inside any shape. "fill" crops it to the frame, keeping the upper part (the face and the
 * garment's top) when height has to go; "whole" shows all of it on the panel colour.
 */
function photo(ctx: Ctx, img: HTMLImageElement, b: Box, fallback: string, shape: (ctx: Ctx) => void = (c) => c.rect(b.x, b.y, b.w, b.h), fill = FILL) {
  ctx.save();
  ctx.beginPath();
  shape(ctx);
  ctx.clip();
  ctx.fillStyle = fallback;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const scale = fill ? Math.max(b.w / iw, b.h / ih) : Math.min(b.w / iw, b.h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, b.x + (b.w - dw) / 2, b.y + (b.h - dh) * (fill ? 0.2 : 0.5), dw, dh);
  ctx.restore();
}

/** Logo on the photo's top-left corner; returns how far it pushes anything beside it. */
function logoMark(ctx: Ctx, a: Assets, x: number, y: number, r = 46): number {
  const img = a.logo;
  if (!img) return 0;
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(x + r, y + r, r + 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
  ctx.clip();
  const s = Math.min((r * 2) / img.naturalWidth, (r * 2) / img.naturalHeight);
  ctx.drawImage(img, x + r - (img.naturalWidth * s) / 2, y + r - (img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
  ctx.restore();
  return r * 2 + 18;
}

function pill(ctx: Ctx, text: string, x: number, y: number, size: number, bg: string, fg: string, align: "left" | "right" | "center" = "left", outline = false) {
  ctx.font = sans(size, 700);
  const padX = size * 0.75;
  const h = size * 1.9;
  const w = ctx.measureText(text).width + padX * 2;
  const left = align === "left" ? x : align === "right" ? x - w : x - w / 2;
  ctx.beginPath();
  ctx.roundRect(left, y, w, h, h / 2);
  if (outline) {
    ctx.strokeStyle = fg;
    ctx.lineWidth = 3;
    ctx.stroke();
  } else {
    ctx.fillStyle = bg;
    ctx.fill();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + padX, y + h / 2 + size * 0.04);
  ctx.textBaseline = "alphabetic";
  return { w, h, left };
}

/** A scallop-edged sticker (the Haat scallop), tilted, with a big line and a small one. */
function sticker(ctx: Ctx, cx: number, cy: number, r: number, c: Colours, big: string, small: string | null) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.16);
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = c.accent;
  const bumps = 18;
  const ring = r * 0.9;
  const bump = ((Math.PI * ring) / bumps) * 1.08;
  ctx.beginPath();
  ctx.arc(0, 0, ring, 0, Math.PI * 2);
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * ring + bump, Math.sin(a) * ring);
    ctx.arc(Math.cos(a) * ring, Math.sin(a) * ring, bump, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = c.onAccent;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 9]);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.onAccent;
  ctx.textAlign = "center";
  if (small) {
    fit(ctx, big, (s) => sans(s, 900), r * 0.62, r * 1.25);
    ctx.fillText(big, 0, r * 0.1);
    fit(ctx, small, (s) => sans(s, 800), r * 0.24, r * 1.1, 14);
    ctx.fillText(small, 0, r * 0.42);
  } else {
    ctx.font = sans(r * 0.26, 900);
    const lines = wrap(ctx, big, r * 1.3, 3);
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * r * 0.32 + r * 0.09));
  }
  ctx.restore();
  ctx.textAlign = "left";
}

/** Price, then struck-through MRP and what is saved, on one baseline. */
function priceLine(ctx: Ctx, d: Draft, x: number, baseline: number, size: number, maxWidth: number, c: Colours, tail: "pct" | "save" = "pct") {
  const pct = off(d);
  const small = Math.round(size * 0.4);
  const mrp = pct !== null ? inr(d.mrp!) : "";
  const note = pct === null ? "" : tail === "save" ? `${d.words.youSave} ${inr(saved(d)!)}` : `${pct}% ${d.words.off}`;
  ctx.font = sans(small, 600);
  const mw = mrp ? ctx.measureText(mrp).width : 0;
  ctx.font = sans(small, 800);
  const extra = mrp ? size * 0.3 + mw + size * 0.2 + ctx.measureText(note).width : 0;
  const used = fit(ctx, priceText(d), (s) => sans(s, 900), size, Math.max(160, maxWidth - extra), 40);
  ctx.fillStyle = c.accent;
  ctx.fillText(priceText(d), x, baseline);
  if (!mrp) return;
  let cursor = x + ctx.measureText(priceText(d)).width + size * 0.3;
  ctx.font = sans(small, 600);
  ctx.fillStyle = c.soft;
  ctx.fillText(mrp, cursor, baseline);
  strike(ctx, cursor, baseline, mw, small, c.soft);
  cursor += mw + size * 0.2;
  ctx.font = sans(small, 800);
  ctx.fillStyle = c.ink;
  ctx.fillText(note, cursor, baseline);
  return used;
}

function strike(ctx: Ctx, x: number, baseline: number, w: number, size: number, colour: string) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(2, size * 0.08);
  ctx.beginPath();
  ctx.moveTo(x - 3, baseline - size * 0.34);
  ctx.lineTo(x + w + 3, baseline - size * 0.34);
  ctx.stroke();
}

/* ── Templates (a single post, and the cover of a carousel). Each returns where the photo is. ── */

function classic(ctx: Ctx, a: Assets, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  const story = look.format === "story";
  const P = 64;
  const m = 36;
  const panelH = story ? 600 : look.format === "post" ? 420 : 340;
  const box = { x: m, y: m, w: W - m * 2, h: H - panelH - m };
  photo(ctx, a.photo, box, c.panel, rounded(box, 40));

  const tag = label(d);
  const shift = logoMark(ctx, a, box.x + 24, box.y + 24);
  if (tag) pill(ctx, tag, box.x + 24 + shift, box.y + (shift ? 42 : 24), 28, "rgba(0,0,0,0.5)", "#ffffff");

  // Laid out top-down with explicit gaps, so lines never touch whatever the
  // text; the order button sits on its own bottom row, clear of the price.
  const top = H - panelH;
  const nameSize = story ? 74 : look.format === "post" ? 60 : 54;
  const priceSize = story ? 104 : look.format === "square" ? 70 : 84;
  let y = top;
  if (d.offer) {
    y += story ? 78 : 60;
    ctx.font = mono(26, 500);
    ctx.fillStyle = c.accent;
    ctx.fillText(upper(d.offer), P, y);
    y += nameSize + 14;
  } else {
    y += nameSize + (story ? 54 : 36);
  }
  ctx.fillStyle = c.ink;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), nameSize, W - P * 2 - 0, story ? 2 : 1, 38);
  name.lines.forEach((l, i) => ctx.fillText(l, P, y + i * (nameSize + 8)));
  y += (name.lines.length - 1) * (nameSize + 8) + priceSize + (story ? 44 : 26);
  priceLine(ctx, d, P, y, priceSize, W - P * 2, c);

  const rowY = H - (story ? 90 : look.format === "square" ? 40 : 56);
  const pillSize = story ? 38 : 30;
  const { h } = pill(ctx, `${d.cta}  →`, W - P, rowY - pillSize * 1.9, pillSize, c.accent, c.onAccent, "right");
  if (d.shopName && d.handle) {
    ctx.font = sans(26, 600);
    ctx.fillStyle = c.soft;
    ctx.fillText(d.shopName, P, rowY - h / 2 + 10);
  }
  return box;
}

function magazine(ctx: Ctx, img: HTMLImageElement, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  const story = look.format === "story";
  const top = story ? 190 : 130;
  const bottom = story ? 340 : look.format === "post" ? 270 : 256;
  const m = 56;
  ctx.fillStyle = c.soft;
  ctx.textAlign = "center";
  const shop = shopLine(ctx, d, 30, W - m * 2);
  ctx.fillText(shop, W / 2, top / 2 + 12);
  ctx.textAlign = "left";
  const box = { x: m, y: top, w: W - m * 2, h: H - top - bottom };
  photo(ctx, img, box, c.panel);
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(box.x - 12, box.y - 12, box.w + 24, box.h + 24);

  const y0 = H - bottom + 12;
  const priceW = 360;
  ctx.fillStyle = c.ink;
  const nameSize = story ? 62 : 52;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s, 500, true), nameSize, W - m * 2 - priceW - 30, 2, 36);
  name.lines.forEach((l, i) => ctx.fillText(l, m, y0 + 78 + i * (name.size + 8)));
  ctx.textAlign = "right";
  fit(ctx, priceText(d), (s) => sans(s, 900), story ? 76 : 64, priceW, 36);
  ctx.fillStyle = c.accent;
  ctx.fillText(priceText(d), W - m, y0 + 82);
  ctx.fillStyle = c.soft;
  const pct = off(d);
  if (pct !== null) {
    const sub = `${d.words.mrp} ${inr(d.mrp!)} · ${pct}% ${d.words.off}`;
    fit(ctx, sub, (z) => sans(z, 600), 27, priceW, 18);
    ctx.fillText(sub, W - m, y0 + 130);
  }
  // The offer and the way to order share the last row, so a two-line name never runs into them.
  const rowY = H - (story ? 90 : 42);
  fit(ctx, d.cta, (z) => sans(z, 600), story ? 32 : 27, (W - m * 2) / 2);
  ctx.fillText(d.cta, W - m, rowY);
  if (d.offer) {
    ctx.textAlign = "left";
    ctx.fillStyle = c.accent;
    fit(ctx, upper(d.offer), (z) => mono(z, 500), story ? 28 : 24, (W - m * 2) / 2 - 30, 14);
    ctx.fillText(upper(d.offer), m, rowY);
  }
  ctx.textAlign = "left";
  return box;
}

function arch(ctx: Ctx, img: HTMLImageElement, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  const story = look.format === "story";
  const square = look.format === "square";
  const top = story ? 170 : square ? 96 : 120;
  const bottom = story ? 600 : square ? 310 : 390;
  const aw = Math.min(story ? 860 : square ? 700 : 800, (H - top - bottom) * 1.5);
  const box = { x: (W - aw) / 2, y: top, w: aw, h: H - top - bottom };

  ctx.fillStyle = c.soft;
  ctx.textAlign = "center";
  const shop = shopLine(ctx, d, 28, W - 160);
  ctx.fillText(shop, W / 2, top / 2 + 10);

  // An outline arch a little outside the photo: the jharokha window.
  const outer = { x: box.x - 18, y: box.y - 18, w: box.w + 36, h: box.h + 18 };
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  archPath(outer)(ctx);
  ctx.stroke();
  photo(ctx, img, box, c.panel, archPath(box));

  const pct = off(d);
  if (pct !== null) sticker(ctx, box.x + box.w - 30, box.y + box.h - 150, square ? 92 : 108, c, `${pct}%`, d.words.offBadge);

  let y = H - bottom;
  ctx.textAlign = "center";
  const nameSize = story ? 76 : square ? 52 : 62;
  ctx.fillStyle = c.ink;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), nameSize, W - 160, story ? 2 : 1, 36);
  y += name.size + (story ? 60 : 34);
  name.lines.forEach((l, i) => ctx.fillText(l, W / 2, y + i * (name.size + 8)));
  y += (name.lines.length - 1) * (name.size + 8);
  const priceSize = story ? 104 : square ? 66 : 82;
  fit(ctx, priceText(d), (s) => sans(s, 900), priceSize, W - 200, 40);
  y += priceSize + (story ? 30 : 14);
  ctx.fillStyle = c.accent;
  ctx.fillText(priceText(d), W / 2, y);
  const sub = [d.offer ? upper(d.offer) : "", pct !== null ? `${d.words.mrp} ${inr(d.mrp!)}` : ""].filter(Boolean).join("  ·  ");
  if (sub) {
    y += story ? 60 : 44;
    ctx.fillStyle = c.soft;
    fit(ctx, sub, (s) => sans(s, 600), story ? 32 : 26, W - 200);
    ctx.fillText(sub, W / 2, y);
    if (pct !== null) {
      const full = ctx.measureText(sub).width;
      const mw = ctx.measureText(inr(d.mrp!)).width;
      strike(ctx, W / 2 + full / 2 - mw, y, mw, story ? 32 : 26, c.soft);
    }
  }
  const pillSize = story ? 36 : 28;
  pill(ctx, `${d.cta}  →`, W / 2, H - (story ? 96 : square ? 34 : 48) - pillSize * 1.9, pillSize, c.accent, c.onAccent, "center");
  ctx.textAlign = "left";
  return box;
}

function split(ctx: Ctx, img: HTMLImageElement, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  const story = look.format === "story";
  const box = story ? { x: 0, y: 0, w: W, h: Math.round(H * 0.64) } : { x: 0, y: 0, w: Math.round(W * 0.58), h: H };
  const block = story ? { x: 0, y: box.h, w: W, h: H - box.h } : { x: box.w, y: 0, w: W - box.w, h: H };
  photo(ctx, img, box, c.panel);
  ctx.fillStyle = c.accent;
  ctx.fillRect(block.x, block.y, block.w, block.h);

  const pad = story ? 64 : 44;
  const x = block.x + pad;
  const tw = block.w - pad * 2;
  ctx.fillStyle = c.onAccent;
  const y = block.y + (story ? 104 : 96);
  ctx.globalAlpha = 0.8;
  const shop = shopLine(ctx, d, story ? 28 : 22, tw);
  ctx.fillText(shop, x, y);
  ctx.globalAlpha = 1;
  ctx.fillRect(x, y + 22, 56, 4);

  // Everything below the shop name is measured first and stood on the foot of the block, above
  // the order button, so the one gap is between the shop name and the product.
  const pct = off(d);
  const ctaSize = fit(ctx, `${d.cta}  →`, (s) => sans(s, 700), story ? 36 : 28, tw - 50, 18);
  const ctaTop = block.y + block.h - (story ? 96 : 64) - ctaSize * 1.9;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), story ? 84 : 58, tw, story ? 2 : 4, 34);
  ctx.font = sans(ctaSize, 700);
  const ctaW = ctx.measureText(`${d.cta}  →`).width + ctaSize * 1.5 + 30;
  // Only a story without an MRP has the price and the order button on one row.
  const priceSize = fit(ctx, priceText(d), (s) => sans(s, 900), story ? 128 : 92, story && pct === null ? tw - ctaW : tw, 44);
  const mrpRow = pct !== null ? (story ? 70 : 60) : 0;
  const gap = story ? 30 : 22;
  // In a story the order button sits on the price's row, to the right; elsewhere it has its own row.
  let foot = story ? block.y + block.h - 110 : ctaTop - (story ? 0 : 54);
  if (pct !== null) {
    ctx.font = sans(30, 600);
    ctx.globalAlpha = 0.8;
    const mrp = inr(d.mrp!);
    ctx.fillText(mrp, x, foot);
    const mw = ctx.measureText(mrp).width;
    strike(ctx, x, foot, mw, 30, c.onAccent);
    ctx.globalAlpha = 1;
    pill(ctx, `${pct}% ${d.words.off}`, x + mw + 20, foot - 38, 26, c.onAccent, c.accent);
    ctx.fillStyle = c.onAccent;
    foot -= mrpRow;
  }
  ctx.font = sans(priceSize, 900);
  ctx.fillText(priceText(d), x - 2, foot);
  foot -= priceSize + gap;
  ctx.font = display(name.size);
  name.lines.forEach((l, i) => ctx.fillText(l, x, foot - (name.lines.length - 1 - i) * (name.size + 8)));
  foot -= (name.lines.length - 1) * (name.size + 8) + name.size + 18;
  if (d.offer) {
    fit(ctx, upper(d.offer), (s) => mono(s, 500), story ? 26 : 24, tw, 14);
    ctx.fillText(upper(d.offer), x, foot);
  }
  if (story) pill(ctx, `${d.cta}  →`, block.x + block.w - pad, block.y + block.h - 110 - ctaSize * 1.35, ctaSize, c.onAccent, c.accent, "right");
  else pill(ctx, `${d.cta}  →`, x, ctaTop, ctaSize, c.accent, c.onAccent, "left", true);
  return box;
}

/**
 * The sale poster: the discount as the headline, as large as the width allows, with the photo card
 * laid over the foot of the letters. Without an MRP the headline is the seller's offer words.
 */
function sale(ctx: Ctx, a: Assets, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  const story = look.format === "story";
  const square = look.format === "square";
  const P = 64;
  ctx.fillStyle = c.accent;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = c.onAccent;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.16;
  for (let r = 150; r <= 470; r += 64) {
    ctx.beginPath();
    ctx.arc(W + 30, -30, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = c.onAccent;
  const shop = shopLine(ctx, d, 26, W - P * 2 - 300);
  ctx.fillText(shop, P, 96);
  ctx.globalAlpha = 1;

  const pct = off(d);
  const card = (box: Box) => {
    ctx.shadowColor = "rgba(0,0,0,0.3)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = c.onAccent;
    ctx.fillRect(box.x - 14, box.y - 14, box.w + 28, box.h + 28);
    ctx.shadowColor = "transparent";
    photo(ctx, a.photo, box, c.panel);
    logoMark(ctx, a, box.x + 20, box.y + 20);
    ctx.fillStyle = c.onAccent;
  };
  const mrp = pct !== null ? inr(d.mrp!) : "";
  const cta = `${d.cta}  →`;

  if (!story) {
    // Two columns: the words stand in the left one, top and bottom, and a tall photo card fills the
    // right one, so the whole garment shows and no letter hides behind the photo.
    const cardX = 500;
    const box = { x: cardX, y: 130, w: W - cardX - 64, h: H - 130 - (square ? 150 : 170) };
    const cw = cardX - P - 40;
    if (pct !== null) {
      const used = fit(ctx, `${pct}%`, (s) => sans(s, 900), 300, cw, 120);
      const base = 150 + used * 0.78;
      ctx.fillText(`${pct}%`, P - 6, base);
      ctx.font = display(Math.round(used * 0.44), 500, true);
      ctx.fillText(d.words.offBadge, P, base + used * 0.52);
    } else {
      const head = fitWrap(ctx, upper(d.offer || d.words.newIn), (s) => sans(s, 900), 124, cw, 3, 56);
      head.lines.forEach((l, i) => ctx.fillText(l, P - 4, 170 + head.size * 0.8 + i * head.size * 1.06));
    }
    card(box);

    // Bottom of the left column, built upwards from the last row.
    let y = H - 84;
    if (mrp) {
      ctx.font = sans(30, 600);
      ctx.globalAlpha = 0.8;
      ctx.fillText(mrp, P, y);
      const mw = ctx.measureText(mrp).width;
      strike(ctx, P, y, mw, 30, c.onAccent);
      ctx.globalAlpha = 1;
      pill(ctx, `${d.words.youSave} ${inr(saved(d)!)}`, P + mw + 18, y - 36, 24, c.onAccent, c.accent);
      y -= 62;
    }
    const priceSize = fit(ctx, priceText(d), (s) => sans(s, 900), square ? 88 : 100, cw, 40);
    ctx.fillStyle = c.onAccent;
    ctx.fillText(priceText(d), P - 2, y);
    y -= priceSize + 14;
    const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), square ? 50 : 58, cw, 3, 34);
    name.lines.forEach((l, i) => ctx.fillText(l, P, y - (name.lines.length - 1 - i) * (name.size + 8)));
    y -= (name.lines.length - 1) * (name.size + 8) + name.size + 16;
    if (pct !== null && d.offer) {
      ctx.globalAlpha = 0.85;
      fit(ctx, upper(d.offer), (s) => mono(s, 500), 24, cw, 14);
      ctx.fillText(upper(d.offer), P, y);
      ctx.globalAlpha = 1;
    }
    const ctaSize = 28;
    pill(ctx, cta, W - 64, H - 58 - ctaSize * 1.9, ctaSize, c.onAccent, c.accent, "right");
    return box;
  }

  // Story: the headline across the top, whole, and the photo card under it.
  const bottom = 610;
  const headSize = 420;
  const base = 136 + headSize * 0.74;
  const box = { x: 96, y: 0, w: W - 192, h: 0 };
  if (pct !== null) {
    const used = fit(ctx, `${pct}%`, (s) => sans(s, 900), headSize, W * 0.64, 120);
    ctx.fillText(`${pct}%`, P - 8, base);
    const w = ctx.measureText(`${pct}%`).width;
    ctx.font = display(Math.round(used * 0.34), 500, true);
    ctx.fillText(d.words.offBadge, P + w + 18, base - used * 0.36);
    box.y = base + 40;
  } else {
    const head = fitWrap(ctx, upper(d.offer || d.words.newIn), (s) => sans(s, 900), Math.round(headSize * 0.5), W - P * 2, 2, 70);
    const first = 150 + head.size * 0.8;
    head.lines.forEach((l, i) => ctx.fillText(l, P - 4, first + i * head.size * 1.02));
    box.y = first + (head.lines.length - 1) * head.size * 1.02 + 60;
  }
  box.h = H - bottom - box.y;
  card(box);

  let y = H - bottom + 14;
  if (pct !== null && d.offer) {
    y += 70;
    ctx.globalAlpha = 0.85;
    ctx.font = mono(24, 500);
    ctx.fillText(upper(d.offer), P, y);
    ctx.globalAlpha = 1;
  } else y += 30;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), 72, W - P * 2, 2, 34);
  y += name.size + 26;
  name.lines.forEach((l, i) => ctx.fillText(l, P, y + i * (name.size + 8)));
  y += (name.lines.length - 1) * (name.size + 8);
  const priceSize = 108;
  y += priceSize + 30;
  const ctaSize = 36;
  ctx.font = sans(Math.round(priceSize * 0.4), 600);
  const mw = mrp ? ctx.measureText(mrp).width + priceSize * 0.3 : 0;
  fit(ctx, priceText(d), (s) => sans(s, 900), priceSize, W - P * 2 - mw, 40);
  ctx.fillText(priceText(d), P, y);
  if (mrp) {
    const x = P + ctx.measureText(priceText(d)).width + priceSize * 0.3;
    const small = Math.round(priceSize * 0.4);
    ctx.font = sans(small, 600);
    ctx.globalAlpha = 0.8;
    ctx.fillText(mrp, x, y);
    strike(ctx, x, y, ctx.measureText(mrp).width, small, c.onAccent);
    ctx.globalAlpha = 1;
    pill(ctx, `${d.words.youSave} ${inr(saved(d)!)}`, P, y + 36, 32, c.onAccent, c.accent);
  }
  pill(ctx, cta, P, H - 96 - ctaSize * 1.9, ctaSize, c.accent, c.onAccent, "left", true);
  return box;
}

/** The model photo with the seller's own garment photo pinned on its corner, like an instant print. */
function duo(ctx: Ctx, a: Assets, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  const story = look.format === "story";
  const square = look.format === "square";
  const P = 60;
  const bottom = story ? 600 : square ? 300 : 370;
  const side = square ? 190 : 200;
  const box = { x: P, y: P, w: W - P * 2 - side, h: H - P - bottom };
  photo(ctx, a.photo, box, c.panel);
  logoMark(ctx, a, box.x + 20, box.y + 20);

  // The shop name runs down the strip beside the photo.
  ctx.save();
  ctx.translate(box.x + box.w + side / 2 + 8, box.y + 6);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = c.soft;
  const shop = shopLine(ctx, d, 26, box.h * 0.55);
  ctx.fillText(shop, 0, 0);
  ctx.fillStyle = c.accent;
  ctx.fillRect(0, 26, 56, 4);
  ctx.restore();

  const pw = story ? 380 : square ? 270 : 330;
  const ph = Math.round(pw * 1.2);
  const px = W - P - pw + 6;
  const py = box.y + box.h - ph * 0.72;
  ctx.save();
  ctx.translate(px + pw / 2, py + ph / 2);
  ctx.rotate(0.06);
  ctx.shadowColor = "rgba(0,0,0,0.32)";
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-pw / 2 - 16, -ph / 2 - 16, pw + 32, ph + 16 + 64);
  ctx.shadowColor = "transparent";
  photo(ctx, a.garment ?? a.photo, { x: -pw / 2, y: -ph / 2, w: pw, h: ph }, "#f4f1ec", undefined, false);
  ctx.fillStyle = "#3a332c";
  ctx.textAlign = "center";
  fit(ctx, upper(d.words.garment), (s) => mono(s, 500), 22, pw - 20, 12);
  ctx.fillText(upper(d.words.garment), 0, ph / 2 + 38);
  ctx.restore();
  ctx.textAlign = "left";

  let y = H - bottom;
  const textW = px - P - 36;
  if (d.offer) {
    y += story ? 80 : 56;
    ctx.font = mono(26, 500);
    ctx.fillStyle = c.accent;
    ctx.fillText(upper(d.offer), P, y);
  } else y += story ? 30 : 16;
  ctx.fillStyle = c.ink;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), story ? 76 : square ? 50 : 60, textW, 2, 36);
  y += name.size + 14;
  name.lines.forEach((l, i) => ctx.fillText(l, P, y + i * (name.size + 8)));
  y += (name.lines.length - 1) * (name.size + 8);
  const priceSize = story ? 108 : square ? 68 : 84;
  y = Math.max(y + priceSize + 22, py + ph + 64 + priceSize * 0.9);
  const pillSize = story ? 36 : 28;
  ctx.font = sans(pillSize, 700);
  const ctaW = ctx.measureText(`${d.cta}  →`).width + pillSize * 1.5 + 30;
  priceLine(ctx, d, P, y, priceSize, W - P * 2 - (story ? 0 : ctaW), c);
  if (story) pill(ctx, `${d.cta}  →`, P, H - 100 - pillSize * 1.9, pillSize, c.accent, c.onAccent);
  else pill(ctx, `${d.cta}  →`, W - P, y - pillSize * 1.5, pillSize, c.accent, c.onAccent, "right");
  return box;
}

function cover(ctx: Ctx, a: Assets, d: Draft, look: Look, c: Colours, W: number, H: number): Box {
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, W, H);
  const img = a.photo;
  let box: Box;
  if (look.template === "badge") return aiLine(ctx, d, look, sale(ctx, a, d, look, c, W, H));
  if (look.template === "duo" && a.garment) return aiLine(ctx, d, look, duo(ctx, a, d, look, c, W, H));
  if (look.template === "frame") box = magazine(ctx, img, d, look, c, W, H);
  else if (look.template === "arch") box = arch(ctx, img, d, look, c, W, H);
  else if (look.template === "split") box = split(ctx, img, d, look, c, W, H);
  else return aiLine(ctx, d, look, classic(ctx, a, d, look, c, W, H));
  logoMark(ctx, a, box.x + 20, box.y + (look.template === "arch" ? box.w * 0.5 : 20));
  return aiLine(ctx, d, look, box);
}

/** "AI try-on photo", small, on the photo's bottom-left corner. */
function aiLine(ctx: Ctx, d: Draft, look: Look, box: Box): Box {
  if (look.aiLabel) pill(ctx, d.words.aiPhoto, box.x + 16, box.y + box.h - 16 - 20 * 1.9, 20, "rgba(0,0,0,0.5)", "#ffffff");
  return box;
}

/* ── Carousel slides ── */

/** Shop on the left, "which slide" dots on the right: the same place on every inner slide. */
function footer(ctx: Ctx, d: Draft, W: number, H: number, index: number, total: number, ink: string, soft: string, accent: string) {
  const y = H - 62;
  ctx.font = mono(24, 500);
  ctx.fillStyle = soft;
  const tag = label(d) || d.shopName;
  if (tag) ctx.fillText(tag, 72, y + 8);
  ctx.fillStyle = ink;
  for (let i = 0; i < total; i++) {
    const cx = W - 72 - (total - 1 - i) * 30;
    ctx.beginPath();
    ctx.arc(cx, y, i === index ? 9 : 6, 0, Math.PI * 2);
    ctx.globalAlpha = i === index ? 1 : 0.35;
    ctx.fillStyle = i === index ? accent : ink;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function heading(ctx: Ctx, d: Draft, c: Colours, eyebrow: string, maxWidth: number, P: number) {
  ctx.font = mono(26, 500);
  ctx.fillStyle = c.accent;
  ctx.fillText(upper(eyebrow), P, 124);
  ctx.fillRect(P, 146, 56, 4);
  ctx.fillStyle = c.ink;
  const name = fitWrap(ctx, d.product.trim() || d.words.placeholder, (s) => display(s), 66, maxWidth, 2, 40);
  name.lines.forEach((l, i) => ctx.fillText(l, P, 232 + i * (name.size + 8)));
  return 232 + (name.lines.length - 1) * (name.size + 8);
}

/** The price as a coupon: MRP struck, the selling price as large as fits, and what the buyer saves. */
function priceSlide(ctx: Ctx, img: HTMLImageElement, d: Draft, look: Look, c: Colours, W: number) {
  const P = 72;
  const square = look.format === "square";
  heading(ctx, d, c, d.offer || d.words.priceTitle, W - P * 2 - 270, P);

  const t = { x: P, y: square ? 370 : 420, w: W - P * 2, h: square ? 470 : 620 };
  const tear = t.y + t.h * 0.7;
  ctx.fillStyle = c.panel;
  ctx.beginPath();
  ctx.roundRect(t.x, t.y, t.w, t.h, 44);
  ctx.fill();
  ctx.fillStyle = c.bg;
  for (const nx of [t.x, t.x + t.w]) {
    ctx.beginPath();
    ctx.arc(nx, tear, 28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = c.soft;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  ctx.moveTo(t.x + 44, tear);
  ctx.lineTo(t.x + t.w - 44, tear);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  const pct = off(d);
  const x = t.x + 56;
  if (pct !== null) {
    ctx.font = mono(26, 500);
    ctx.fillStyle = c.soft;
    ctx.fillText(d.words.mrp, x, t.y + 84);
    ctx.font = sans(square ? 50 : 60, 600);
    const mrp = inr(d.mrp!);
    ctx.fillText(mrp, x, t.y + (square ? 146 : 160));
    strike(ctx, x, t.y + (square ? 146 : 160), ctx.measureText(mrp).width, square ? 50 : 60, c.soft);
  }
  fit(ctx, priceText(d), (s) => sans(s, 900), square ? 170 : 220, t.w - 112, 60);
  ctx.fillStyle = c.accent;
  ctx.fillText(priceText(d), x - 4, tear - (pct !== null ? (square ? 44 : 64) : square ? 90 : 150));

  const row = tear + (t.y + t.h - tear) / 2;
  if (pct !== null) {
    const size = square ? 32 : 38;
    const first = pill(ctx, `${pct}% ${d.words.off}`, x, row - size * 0.95, size, c.accent, c.onAccent);
    pill(ctx, `${d.words.youSave} ${inr(saved(d)!)}`, x + first.w + 18, row - size * 0.95, size, c.accent, c.ink, "left", true);
  } else {
    ctx.fillStyle = c.ink;
    fit(ctx, d.cta, (s) => sans(s, 700), 40, t.w - 112);
    ctx.fillText(d.cta, x, row + 14);
  }

  // The photo as a round thumbnail on the coupon's corner (cropped here on purpose: it is a reminder, not the product shot).
  const r = 124;
  const cx = t.x + t.w - 150;
  const cy = t.y + 6;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const s = (r * 2) / Math.min(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, cx - (img.naturalWidth * s) / 2, cy - r - (img.naturalHeight * s - r * 2) * 0.22, img.naturalWidth * s, img.naturalHeight * s);
  ctx.restore();
  ctx.strokeStyle = c.bg;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  if (pct !== null) pill(ctx, `${d.cta}  →`, P, t.y + t.h + (square ? 28 : 52), square ? 28 : 34, c.accent, c.onAccent);
}

function detailsSlide(ctx: Ctx, img: HTMLImageElement, d: Draft, look: Look, c: Colours, W: number, H: number) {
  const P = 72;
  const square = look.format === "square";
  const bottom = heading(ctx, d, c, d.words.detailsTitle, W - P * 2, P);
  const pw = square ? 320 : 380;
  const top = bottom + 70;
  const box = { x: W - P - pw, y: top, w: pw, h: H - top - 130 };
  photo(ctx, img, box, c.panel, rounded(box, 32));

  // The lines share the photo's height as equal rows with a rule between them, so two lines or
  // four fill the slide the same way.
  const n = Math.max(d.details.length, 2);
  const rowH = Math.min(box.h / n, square ? 190 : 250);
  const size = square ? 36 : 44;
  const lh = Math.round(size * 1.24);
  const tx = P + 84;
  const tw = box.x - 44 - tx;
  const startY = top + (box.h - rowH * d.details.length) / 2;
  d.details.forEach((line, i) => {
    const y0 = startY + i * rowH;
    if (i > 0) {
      ctx.fillStyle = c.soft;
      ctx.globalAlpha = 0.3;
      ctx.fillRect(P, y0, box.x - 44 - P, 2);
      ctx.globalAlpha = 1;
    }
    ctx.font = sans(size, 600);
    const lines = wrap(ctx, line, tw, Math.max(1, Math.floor((rowH - 24) / lh)));
    const first = y0 + rowH / 2 - ((lines.length - 1) * lh) / 2 + size * 0.34;
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.arc(P + 30, y0 + rowH / 2, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.onAccent;
    ctx.textAlign = "center";
    ctx.font = sans(28, 800);
    ctx.fillText(String(i + 1), P + 30, y0 + rowH / 2 + 10);
    ctx.textAlign = "left";
    ctx.fillStyle = c.ink;
    ctx.font = sans(size, 600);
    lines.forEach((l, j) => ctx.fillText(l, tx, first + j * lh));
  });
}

function garmentSlide(ctx: Ctx, a: Assets, d: Draft, look: Look, c: Colours, W: number, H: number) {
  const P = 72;
  const bottom = heading(ctx, d, c, d.words.garmentTitle, W - P * 2, P);
  const top = bottom + 64;
  const gap = 28;
  const w = (W - P * 2 - gap) / 2;
  const h = H - top - 190;
  // The garment photo keeps its own shape (no bars around it), centred beside the model photo.
  const g = a.garment ?? a.photo;
  const gh = Math.min(h, Math.round((w * g.naturalHeight) / g.naturalWidth));
  const left = { x: P, y: top + (h - gh) / 2, w, h: gh };
  const right = { x: P + w + gap, y: top, w, h };
  photo(ctx, g, left, c.panel, rounded(left, 32), true);
  photo(ctx, a.photo, right, c.panel, rounded(right, 32));
  ctx.fillStyle = c.accent;
  ctx.beginPath();
  ctx.arc(W / 2, top + h / 2, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = c.bg;
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.fillStyle = c.onAccent;
  ctx.textAlign = "center";
  ctx.font = sans(36, 800);
  ctx.fillText("→", W / 2, top + h / 2 + 13);
  ctx.font = mono(24, 500);
  ctx.fillStyle = c.soft;
  ctx.fillText(upper(d.words.garment), left.x + w / 2, left.y + left.h + 46);
  ctx.fillText(upper(look.aiLabel ? `${d.words.onModel} · ${d.words.aiPhoto}` : d.words.onModel), right.x + w / 2, top + h + 46);
  ctx.textAlign = "left";
}

function orderSlide(ctx: Ctx, d: Draft, look: Look, c: Colours, W: number, H: number) {
  const P = 72;
  const square = look.format === "square";
  ctx.fillStyle = c.accent;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = c.onAccent;
  ctx.globalAlpha = 0.8;
  const shop = shopLine(ctx, d, 26, W - P * 2);
  ctx.fillText(shop, P, 124);
  ctx.globalAlpha = 1;
  ctx.fillRect(P, 146, 56, 4);
  fit(ctx, d.words.orderTitle, (s) => display(s), square ? 96 : 112, W - P * 2, 50);
  ctx.fillText(d.words.orderTitle, P, square ? 270 : 300);

  // The steps share the space between the title and the handle card as equal rows.
  const from = square ? 330 : 380;
  const to = H - (square ? 300 : 340) - 30;
  const rowH = Math.min((to - from) / Math.max(d.steps.length, 1), square ? 150 : 190);
  const size = square ? 42 : 50;
  const startY = from + (to - from - rowH * d.steps.length) / 2;
  d.steps.forEach((step, i) => {
    const mid = startY + i * rowH + rowH / 2;
    if (i > 0) {
      ctx.globalAlpha = 0.25;
      ctx.fillRect(P, mid - rowH / 2, W - P * 2, 2);
    }
    ctx.globalAlpha = 0.6;
    ctx.font = display(square ? 84 : 104, 500, true);
    ctx.fillText(String(i + 1), P, mid + (square ? 28 : 34));
    ctx.globalAlpha = 1;
    ctx.font = sans(size, 700);
    const lines = wrap(ctx, step, W - P * 2 - 130, 2);
    lines.forEach((l, j) => ctx.fillText(l, P + 130, mid - ((lines.length - 1) * (size + 10)) / 2 + size * 0.34 + j * (size + 10)));
  });

  const card = { x: P, y: H - (square ? 300 : 340), w: W - P * 2, h: square ? 140 : 160 };
  ctx.beginPath();
  ctx.roundRect(card.x, card.y, card.w, card.h, 36);
  ctx.fill();
  ctx.fillStyle = c.accent;
  ctx.textAlign = "center";
  const who = d.handle ? `@${d.handle}` : d.shopName || d.cta;
  const s = fit(ctx, who, (z) => sans(z, 800), square ? 60 : 68, card.w - 80, 28);
  ctx.fillText(who, W / 2, card.y + card.h / 2 + s * 0.34);
  ctx.textAlign = "left";
}

/* ── Entry points ── */

function colours(look: Look): Colours {
  const base = PALETTES[look.palette];
  return look.accent && /^#[0-9a-f]{6}$/i.test(look.accent) ? ({ ...base, accent: look.accent, onAccent: onAccentFor(look.accent) } as unknown as Colours) : base;
}

function start(canvas: HTMLCanvasElement, look: Look) {
  const { width: W, height: H } = FORMATS[look.format];
  canvas.width = W;
  canvas.height = H;
  FILL = look.fit === "fill";
  return { W, H, ctx: canvas.getContext("2d"), c: colours(look) };
}

/** A single post in the chosen template. */
export function renderPost(canvas: HTMLCanvasElement, a: Assets, d: Draft, look: Look) {
  const { W, H, ctx, c } = start(canvas, look);
  if (ctx) cover(ctx, a, d, look, c, W, H);
}

/** One slide of a carousel; `index` and `total` draw the "which slide" dots. */
export function renderSlide(canvas: HTMLCanvasElement, a: Assets, d: Draft, look: Look, slide: Slide, index: number, total: number) {
  const { W, H, ctx, c } = start(canvas, look);
  if (!ctx) return;
  if (slide === "cover") {
    const box = cover(ctx, a, d, look, c, W, H);
    // On the photo's top-right corner; the offer sticker, when there is one, sits at the bottom.
    pill(ctx, `${d.words.swipe}  →`, box.x + box.w - 24, box.y + (look.template === "arch" ? box.w * 0.5 : 24), 26, "rgba(0,0,0,0.55)", "#ffffff", "right");
    return;
  }
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, W, H);
  if (slide === "price") priceSlide(ctx, a.photo, d, look, c, W);
  else if (slide === "details") detailsSlide(ctx, a.photo, d, look, c, W, H);
  else if (slide === "garment") garmentSlide(ctx, a, d, look, c, W, H);
  else orderSlide(ctx, d, look, c, W, H);
  if (slide === "order") footer(ctx, d, W, H, index, total, c.onAccent, c.onAccent, c.onAccent);
  else footer(ctx, d, W, H, index, total, c.ink, c.soft, c.accent);
}

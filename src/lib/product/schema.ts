import { z } from "zod";

/**
 * A product is one try-on photo and what was made from it: the market report (listing) and the post
 * draft. It is saved on the server under the photo's key, so the three tools agree and a product
 * started on one device opens complete on another. Client-safe: no Node imports here.
 */
export const PHOTO_KEY = /^[0-9a-f]{32}$/;

export const postDraftSchema = z.object({
  fields: z.object({
    product: z.string().max(40),
    price: z.string().max(8),
    mrp: z.string().max(8),
    offer: z.string().max(22),
    details: z.string().max(400),
  }),
  look: z.object({
    format: z.enum(["post", "square", "story"]),
    template: z.enum(["panel", "badge", "frame", "arch", "split", "duo"]),
    palette: z.enum(["paper", "ink", "festive", "indigo", "sage", "sand", "blush"]),
    fit: z.enum(["fill", "whole"]),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    aiLabel: z.boolean(),
  }),
  kind: z.enum(["single", "carousel"]),
});
export type PostDraft = z.infer<typeof postDraftSchema>;

export const productPatchSchema = z.object({
  researchId: z.string().regex(/^[0-9a-f]{12}$/).optional(),
  post: postDraftSchema.optional(),
});
export type ProductPatch = z.infer<typeof productPatchSchema>;
export type Product = ProductPatch & { updated?: string };

/** Which of the three steps are done, for the progress line. */
export const stepsDone = (p: Product | null) => ({ photo: true, listing: Boolean(p?.researchId), post: Boolean(p?.post) });

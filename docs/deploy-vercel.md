# Deploying on Vercel

```bash
vercel --prod
```

`vercel.json` downloads the preset models and sample garments during the build (`npm run setup`),
then runs `next build`. `.vercelignore` keeps training code, datasets, the report and `.env` out of the upload.

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Needed for | Notes |
|---|---|---|
| `HF_TOKEN` | photos | Hugging Face token; anonymous ZeroGPU calls are refused |
| `GEMINI_API_KEY` or `GROQ_API_KEY` | captions, research | without one, the labelled templates are used |
| `STUDIO_PASSCODE` | every public link | there is no login; without it anyone spends your free GPU quota |

Redeploy after changing them.

## Limits of this host

- Every request can run on a different short-lived instance with its own `/tmp`. Connect a **Vercel Blob**
  store (`vercel blob create-store <name> --access private --yes` in the linked project; free on Hobby):
  its `BLOB_READ_WRITE_TOKEN` makes saved photos, the GPU quota ledger and research reports live in the
  store, shared by every instance (`src/lib/blob.ts`). Without a store they fall back to `/tmp` and go
  missing between requests (broken images, "Photos made: 0"). This project's store is `haat-studio-data`.
- **The listings catalogue is not in the deploy** (`data/` is ignored). Without it the site says "No listings
  catalogue on this server" and the price band, listing title and listing kit are off. Put the compact
  catalogue (numbers only: no titles, brands or photos) into the same store with `npm run market:upload`;
  the site reads it from there and checks again every ten minutes. `npm run market:upload -- --remove`
  takes it out. Run the upload again after the catalogue is rebuilt.
- A running job lives in that instance's memory, so re-attaching from another tab may start fresh.
- `/api/tryon` asks for 300 s (`maxDuration`), the most a Hobby project allows; a try-on takes about 32 s.

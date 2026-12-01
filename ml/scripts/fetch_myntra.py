"""
Myntra ethnic-wear listings -> the retail layout build_pairs.py reads, with the extra photos downloaded.

The scraped Myntra catalogue (retail/sarees/details/products_detail_V2.jsonl) holds sarees, kurta
sets and kurtas, but only each product's main photo was downloaded. A training pair needs two
photos of the same product, so this script picks products and fetches the rest of their photos:

    <out>/myntra/kurta/details/products_detail.jsonl
    <out>/myntra/kurta-set/details/products_detail.jsonl
    <out>/myntra/saree/details/products_detail.jsonl
    <out>/myntra/images/<image id>.jpg

Selection, per category: rated products first (most ratings first: real, selling products with
studio photos), one product per near-duplicate group (duplicates.json; colour variants of one
design share a group), up to --per-category products. The group becomes `parent_asin`, so
build_pairs.py splits train/val by group and no design is in both.

Photos are fetched at 768 x 1024 (the model trains at 576 x 864), politely (a few threads),
and the download resumes: files already on disk are skipped, so it can run in short pieces.

    python scripts/fetch_myntra.py --details retail/sarees/details/products_detail_V2.jsonl \
        --duplicates retail/sarees/duplicates.json --out retail-phase2 [--per-category 1000] \
        [--max-photos 6] [--seconds 160] [--threads 8]

Then:
    python scripts/build_pairs.py --retail retail-phase2 --source myntra --out data/pairs-ethnic \
        --categories kurta:tops,kurta-set:one-pieces,saree:saree
    python scripts/prepare_data.py --csv data/pairs-ethnic/pairs.csv --out data/prepared-ethnic --new-category saree:4
    python scripts/train_lora.py --data data/prepared-ethnic --new-categories 1 ...
"""

import argparse
import concurrent.futures as cf
import json
import os
import re
import time
import urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("--details", required=True)
ap.add_argument("--duplicates")
ap.add_argument("--out", required=True)
ap.add_argument("--per-category", type=int, default=1000)
ap.add_argument("--max-photos", type=int, default=6)
ap.add_argument("--size", default="h_1024,q_85,w_768", help="Myntra CDN transform")
ap.add_argument("--seconds", type=float, default=0, help="stop downloading after this long (0 = no limit); re-run to resume")
ap.add_argument("--threads", type=int, default=8)
ap.add_argument("--select-only", action="store_true")
a = ap.parse_args()

FOLDER = {"kurtas": "kurta", "kurta-sets": "kurta-set", "sarees": "saree"}
root = os.path.join(a.out, "myntra")
img_dir = os.path.join(root, "images")
os.makedirs(img_dir, exist_ok=True)
group = json.load(open(a.duplicates))["groups"] if a.duplicates else {}
resize = lambda u: re.sub(r"/h_\d+,q_\d+,w_\d+/", f"/{a.size}/", u)  # noqa: E731
image_id = lambda u: u.rsplit("/", 1)[-1].split(".")[0]  # noqa: E731  same as build_pairs.py


def select():
    by_cat = {f: [] for f in FOLDER.values()}
    for line in open(a.details):
        if not line.strip():
            continue
        p = json.loads(line)
        parts = p.get("url", "").split("/")
        folder = FOLDER.get(parts[3] if len(parts) > 3 else "")
        if folder:
            by_cat[folder].append(p)
    summary = {}
    for folder, products in by_cat.items():
        products.sort(key=lambda p: -(p.get("rating_count") or 0))
        seen, chosen = set(), []
        for p in products:
            fam = group.get(str(p["product_id"]), str(p["product_id"]))
            urls = list(dict.fromkeys(resize(u) for u in (p.get("images") or [])))[: a.max_photos]
            if fam in seen or len(urls) < 2:
                continue
            seen.add(fam)
            chosen.append({"product_id": str(p["product_id"]), "parent_asin": fam, "title": p.get("title"), "brand": p.get("brand"),
                           "url": p.get("url"), "price_current": p.get("price_current"), "rating_count": p.get("rating_count"),
                           "attributes": p.get("attributes") or {}, "images": urls, "hires_images": urls})
            if len(chosen) >= a.per_category:
                break
        os.makedirs(os.path.join(root, folder, "details"), exist_ok=True)
        with open(os.path.join(root, folder, "details", "products_detail.jsonl"), "w") as f:
            for p in chosen:
                f.write(json.dumps(p, ensure_ascii=False) + "\n")
        summary[folder] = {"listings": len(products), "chosen": len(chosen), "photos": sum(len(p["images"]) for p in chosen),
                           "rated_chosen": sum(1 for p in chosen if p["rating_count"])}
    json.dump(summary, open(os.path.join(root, "selection.json"), "w"), indent=2)
    print(json.dumps(summary, indent=2))
    return [u for folder in FOLDER.values() for line in open(os.path.join(root, folder, "details", "products_detail.jsonl"))
            for u in json.loads(line)["images"]]


def fetch(url):
    path = os.path.join(img_dir, image_id(url) + ".jpg")
    if os.path.exists(path):
        return "skip"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research; haat-studio)"})
            data = urllib.request.urlopen(req, timeout=20).read()
            if len(data) < 2000:
                return "tiny"
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
            return "ok"
        except Exception:
            time.sleep(1 + attempt)
    return "failed"


urls = select()
if a.select_only:
    raise SystemExit
todo = [u for u in urls if not os.path.exists(os.path.join(img_dir, image_id(u) + ".jpg"))]
print(f"{len(urls)} photos selected, {len(urls) - len(todo)} already on disk, {len(todo)} to fetch")
t0, counts = time.time(), {}
with cf.ThreadPoolExecutor(a.threads) as ex:
    futures = []
    for u in todo:
        futures.append(ex.submit(fetch, u))
        if a.seconds and time.time() - t0 > a.seconds:
            break
    for i, fut in enumerate(cf.as_completed(futures), 1):
        r = fut.result()
        counts[r] = counts.get(r, 0) + 1
        if a.seconds and time.time() - t0 > a.seconds:
            ex.shutdown(cancel_futures=True)
            break
left = len([u for u in urls if not os.path.exists(os.path.join(img_dir, image_id(u) + ".jpg"))])
print(json.dumps({"this_run": counts, "seconds": round(time.time() - t0), "left": left}))

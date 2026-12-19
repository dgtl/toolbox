# Dear Family Toolbox

Family utility page at **https://tools.southbayca.org** (pg.southbayca.org opens straight to Passwords).
A single Cloudflare Worker. The calculators and password generator run entirely in the browser; nothing you type is sent or stored.

Tools: Passwords (complex / both / EZ remember, QR), Tape Measure (feet-inch-fraction math),
Time Math (hh:mm, shift length across midnight), Date Math (days between, add days, weekdays only),
News Feed (sports, politics, around town, crime headlines + LAPD crime trends),
Accident Exchange (collect each driver's license, vehicle and insurance, attach photos, share with one QR code).

Touch and hold any tile to rearrange the home screen (order saved per device in localStorage `tb-order`).

## News Feed
- `/api/news?tab=sports|politics|local|crime[&sub=team]` — the Worker reads public RSS (Bing News search, Google fallback (Google blocks Cloudflare);
  politics from NPR, Politico, The Hill, Fox News, Washington Examiner, interleaved). Cached 15 min.
- `/api/crime?area=<LAPD division>|Citywide` — monthly counts from LAPD NIBRS open data
  (data.lacity.org `k7nn-b2ep`), grouped into 9 categories by NIBRS code. Cached 6 hr.
  LASD (Lawndale/Lennox) data isn't published as an open API, so trends are LAPD-only.

## Layout
- `src/index.js` — the Worker Cloudflare deploys. **Generated — don't edit by hand.**
- `dev/` — sources: `base.html` (page shell, themes, password tool), `tools.js` (router + calculators),
  `reorder.js` (tile rearranging), `news.js` (News Feed page),
  `worker_tail.js` (Worker routes incl. /api/news and /api/crime, manifest, service worker), `qrlib.js`, `words.js` (EFF list, CC BY 3.0), icons.
- `dev/VERSION` — bump on every change so installed phones pick up the update.

## Change and deploy
```
# edit files in dev/, bump dev/VERSION, then:
python3 dev/build.py
git commit -am "..." && git push
```
Cloudflare Workers Builds deploys `main` automatically (`wrangler.jsonc`, Worker name `toolbox`).

## Accident Exchange
- License (PDF417) and VIN barcodes are read on the phone (`dev/scanner.js`, ported from PoliceDoc; ZXing served at `/zxing.js`).
- Insurance cards are read on the phone with Tesseract (`public/lib`, same files as PoliceDoc; served as static assets), Gemini only as a backup.
- Photos of a license front, plate or printed VIN go to Gemini via `POST /api/acc/read` (secret `GEMINI_API_KEY`, optional `GEMINI_MODEL`).
- The draft (with photos) stays on the phone in IndexedDB. Sharing uploads it to KV (`ACC` binding) for 30 days;
  everyone scans the QR to open `/x/<id>` (read-only, printable). The phone that shared it can update or delete it.
- `/api/acc/vin` decodes year/make/model from NHTSA; `/api/acc/where` turns GPS into a street address (OpenStreetMap).

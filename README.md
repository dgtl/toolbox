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
One exchange per collision. The toolbox user taps Start and shows one QR code (`/j/<id>`). Everyone scans it and
fills in their own info on their own phone (saved to the server as they go); the starter only sees a short roster
(who's in, who's done) plus where/when. Required for drivers (CA VC 16025): name, address, license #, plate,
insurance company and policy #, and who owns the vehicle (owner's name and address if someone else).
Closing it out locks everything into a packet; the same link then shows the packet to everyone (review + PDF made
on the phone with pdf-lib, photos two to a page with who added them). After that, people can only add addendums
(updated insurance, up to 10 photos), stamped with name and time. Nothing is deleted. Kept 90 days.
- Data: D1 `toolbox-accident` (binding `ACCDB`; tables cases, parts, photos, packets, addenda). Photos: KV (binding `ACC`).
- License (PDF417) and VIN barcodes are read on the phone (`dev/scanner.js`, ported from PoliceDoc; ZXing at `/zxing.js`).
- Insurance cards are read on the phone with Tesseract (`public/lib`, same files as PoliceDoc), Gemini as a backup.
- Registration card, plate, printed VIN and license-front photos go to Gemini via `POST /api/acc/read` (secret `GEMINI_API_KEY`, optional `GEMINI_MODEL`).
- GPS pin: map from OpenStreetMap tiles proxied at `/api/acc/tile/z/x/y.png` (edge-cached a week), drawn with a pin on the host screen, packet and PDF; tap opens Apple/Google Maps.
- `/api/acc/vin` decodes year/make/model from NHTSA; `/api/acc/where` turns GPS into a street address (OpenStreetMap).

## Countdown (Date Math)
- Builder at the bottom of Date Math: name, date, time, zone, style. Saved in KV `ACC` as `cd:<id>`.
- `/c/<id>.gif` — animated GIF drawn fresh on every open (60 one-second frames, plays once, no-store), for emails.
- `/c/<id>` — live countdown page (the email's "View the countdown" link); `/c/<id>?embed` is the iframe version for web pages.
- `/c/preview.gif?n=&t=&z=&s=` — unsaved preview while building. `POST /api/cd` creates one (60/day per connection).
- GIF encoder and Inter glyphs (SIL OFL) are in `dev/countdown.js` and `dev/cdfont.js` (made by `dev/make_cdfont.py`).

## Page Maker
- Builder at `tools.southbayca.org/pm` (tile on the home screen). Locked by Cloudflare Access (emails ending @southbayca.org);
  the Worker also verifies the Access token (`ACCESS_TEAM` = team domain, optional `ACCESS_AUD`) and the @southbayca.org domain. Without `ACCESS_TEAM` it stays closed.
- Pages are served at `southbayca.org/site-<name>` (the bare domain is a custom domain of this Worker; nothing else is served there).
- Blocks: text, photos, button, countdown, map, RSVP form, contact form. Pages/replies in D1 (`pm_pages`, `pm_resp`, `pm_imgs`), photos in KV `pmimg:<id>` at `/pmimg/<id>`.
- Edit links `/pm#edit=<name>.<key>` let another family member edit; the maker can always edit from their list.


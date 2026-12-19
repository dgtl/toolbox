# Dear Family Toolbox

Family utility page at **https://tools.southbayca.org** (pg.southbayca.org opens straight to Passwords).
A single Cloudflare Worker. The calculators and password generator run entirely in the browser; nothing you type is sent or stored.

Tools: Passwords (complex / both / EZ remember, QR), Tape Measure (feet-inch-fraction math),
Time Math (hh:mm, shift length across midnight), Date Math (days between, add days, weekdays only),
News Feed (sports, politics, around town, crime headlines + LAPD crime trends).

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

# Dear Family Toolbox

Family utility page at **https://tools.southbayca.org** (pg.southbayca.org opens straight to Passwords).
A single Cloudflare Worker; everything runs in the browser and nothing is sent to or stored on the server.

Tools: Passwords (complex / both / EZ remember, QR), Tape Measure (feet-inch-fraction math),
Time Math (hh:mm, shift length across midnight), Date Math (days between, add days, weekdays only),
Flash Morse at `/morse` (text by flashlight: reads Morse through the camera, sends with the flashlight or screen).

## Layout
- `src/index.js` — the Worker Cloudflare deploys. **Generated — don't edit by hand.**
- `dev/` — sources: `base.html` (page shell, themes, password tool), `tools.js` (router + calculators),
  `worker_tail.js` (Worker routes, manifest, service worker), `qrlib.js`, `words.js` (EFF list, CC BY 3.0), icons.
- `dev/VERSION` — bump on every change so installed phones pick up the update.

## Change and deploy
```
# edit files in dev/, bump dev/VERSION, then:
python3 dev/build.py
git commit -am "..." && git push
```
Cloudflare Workers Builds deploys `main` automatically (`wrangler.jsonc`, Worker name `toolbox`).

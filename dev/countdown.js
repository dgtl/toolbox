// ---------- Countdown: an animated GIF for emails (drawn fresh on every open) and a live page for the web ----------
// A countdown is stored in KV as cd:<id> = {n: name, t: epoch ms, z: IANA zone, s: style}. Nothing about viewers is kept.

const CD_STYLES = { // [card, box, number, label, title, footer]
  midnight: ["#1e293b", "#0b1220", "#e2e8f0", "#38bdf8", "#e2e8f0", "#94a3b8"],
  daylight: ["#ffffff", "#f1f5f9", "#0f172a", "#2563eb", "#0f172a", "#64748b"],
  crimson:  ["#ffffff", "#f4f4f4", "#000000", "#d90f20", "#000000", "#555555"],
  forest:   ["#14302a", "#0a1a14", "#e3f1ea", "#34d399", "#e3f1ea", "#8fb3a3"],
  sunset:   ["#3d1a2c", "#22101b", "#fde8ef", "#fb923c", "#fde8ef", "#d59ab3"],
  lavender: ["#2a2445", "#16132a", "#ece9fb", "#a78bfa", "#ece9fb", "#a8a1d1"],
  gold:     ["#111111", "#000000", "#f5d061", "#f5d061", "#ffffff", "#a3a3a3"],
};
const CD_ZONES = ["America/Los_Angeles", "America/Denver", "America/Phoenix", "America/Chicago", "America/New_York", "America/Anchorage", "Pacific/Honolulu", "UTC"];

// --- glyphs ---
const CDG = {};
function cdGlyph(font, ch) {
  const k = font + ch;
  if (CDG[k]) return CDG[k];
  const f = CDFONT[font], g = f.g[ch] || f.g["?"] || f.g["0"];
  const bin = g[5] ? atob(g[5]) : "", a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return (CDG[k] = { adv: g[0], x: g[1], y: g[2], w: g[3], h: g[4], a });
}
function cdAscii(s) {
  return String(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "");
}
function cdWidth(font, s, track) { let w = 0; for (const ch of s) w += cdGlyph(font, ch).adv + (track || 0); return w - (s.length ? track || 0 : 0); }
function cdFit(font, s, max) {
  if (cdWidth(font, s) <= max) return s;
  while (s.length > 1 && cdWidth(font, s + "...") > max) s = s.slice(0, -1);
  return s.trimEnd() + "...";
}

// --- palette: 8 blend levels for each text color over each background ---
function hex(c) { return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); }
function cdPalette(st) {
  const C = st.map(hex), pal = [], at = {};
  function add(key, fg, bg) {
    at[key] = pal.length;
    for (let l = 0; l < 8; l++) pal.push(bg.map((b, i) => Math.round(b + (fg[i] - b) * l / 7)));
  }
  add("box/card", C[1], C[0]);      // rounded box edges
  add("num/box", C[2], C[1]); add("lab/box", C[3], C[1]);
  add("title/card", C[4], C[0]); add("foot/card", C[5], C[0]); add("lab/card", C[3], C[0]);
  while (pal.length < 64) pal.push([0, 0, 0]);
  return { pal, at };
}

// --- drawing on an indexed canvas ---
function cdText(cv, W, font, s, x, base, ramp, track) { // base = baseline y
  const top = base - CDFONT[font].asc;
  for (const ch of s) {
    const g = cdGlyph(font, ch);
    for (let j = 0; j < g.h; j++) {
      const y = top + g.y + j; if (y < 0 || y >= cv.length / W) continue;
      for (let i = 0; i < g.w; i++) {
        const v = g.a[j * g.w + i]; if (!v) continue;
        const xx = Math.round(x) + g.x + i; if (xx < 0 || xx >= W) continue;
        cv[y * W + xx] = ramp + v;
      }
    }
    x += g.adv + (track || 0);
  }
}
function cdCenter(cv, W, font, s, cx, base, ramp, track) { cdText(cv, W, font, s, cx - cdWidth(font, s, track) / 2, base, ramp, track); }
function cdBox(cv, W, x0, y0, w, h, r, ramp) { // filled rounded rectangle, edges blended into the card
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cov = 1;
    const dx = x < r ? r - x - 0.5 : x >= w - r ? x - (w - r) + 0.5 : 0, dy = y < r ? r - y - 0.5 : y >= h - r ? y - (h - r) + 0.5 : 0;
    if (dx > 0 && dy > 0) cov = Math.max(0, Math.min(1, r - Math.hypot(dx, dy) + 0.5));
    if (cov > 0) cv[(y0 + y) * W + x0 + x] = ramp + Math.round(cov * 7);
  }
}
function cdParts(ms) {
  let s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60);
  return [d, h, m, s - m * 60];
}
function cdWhen(cd) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: cd.z, weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })
      .format(new Date(cd.t)).replace(/, (\d{1,2}:\d\d)/, " at $1");
  } catch (e) { return new Date(cd.t).toUTCString(); }
}

const CD_W = 600, CD_H = 300;
function cdBase(cd, P) { // everything that doesn't change from second to second
  const W = CD_W, cv = new Uint8Array(W * CD_H).fill(P.at["box/card"]);
  const title = cdFit("title", cdAscii(cd.n) || "Countdown", W - 48);
  cdCenter(cv, W, "title", title, W / 2, 50, P.at["title/card"]);
  const foot = cdFit("foot", cdAscii(cdWhen(cd)), W - 40);
  cdCenter(cv, W, "foot", foot, W / 2, 272, P.at["foot/card"]);
  for (let i = 0; i < 4; i++) cdBox(cv, W, 30 + i * 138, 74, 126, 150, 14, P.at["box/card"]);
  const L = ["DAYS", "HOURS", "MINUTES", "SECONDS"];
  for (let i = 0; i < 4; i++) cdCenter(cv, W, "label", L[i], 30 + i * 138 + 63, 205, P.at["lab/box"], 1.5);
  return cv;
}
function cdFrame(base, P, parts) {
  const W = CD_W, cv = base.slice();
  parts.forEach((v, i) => {
    const s = String(v).padStart(2, "0"), font = s.length > 2 ? "mid" : "big";
    const cell = Math.max(...[..."0123456789"].map((c) => cdGlyph(font, c).adv)), cx = 30 + i * 138 + 63;
    let x = cx - (cell * s.length) / 2;
    for (const ch of s) { const g = cdGlyph(font, ch); cdText(cv, W, font, ch, x + (cell - g.adv) / 2, font === "big" ? 147 : 140, P.at["num/box"]); x += cell; }
  });
  return cv;
}

// --- GIF89a encoder: global palette, one full frame then only the changed rectangle each second ---
function lzw(px, minCode) {
  const out = []; let cur = 0, bits = 0;
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1;
  const dict = new Map();
  const emit = (c) => { cur |= c << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear);
  let prefix = px[0];
  for (let i = 1; i < px.length; i++) {
    const k = px[i], key = prefix * 4096 + k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict.clear(); size = minCode + 1; next = eoi + 1; }
    prefix = k;
  }
  emit(prefix); emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return out;
}
function gif(W, H, pal, frames, delayCs) {
  const b = [];
  const w16 = (v) => b.push(v & 255, (v >> 8) & 255);
  const str = (s) => { for (const c of s) b.push(c.charCodeAt(0)); };
  const bitsPal = Math.max(1, Math.ceil(Math.log2(pal.length))), n = 1 << bitsPal;
  str("GIF89a"); w16(W); w16(H); b.push(0x80 | 0x70 | (bitsPal - 1), 0, 0);
  for (let i = 0; i < n; i++) { const c = pal[i] || [0, 0, 0]; b.push(c[0], c[1], c[2]); }
  let prev = null;
  for (const f of frames) {
    let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1;
    if (prev) { // smallest rectangle that changed
      x0 = W; y0 = H; x1 = -1; y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f[y * W + x] !== prev[y * W + x]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) px.set(f.subarray((y0 + y) * W + x0, (y0 + y) * W + x0 + w), y * w);
    b.push(0x21, 0xf9, 4, 0x04, delayCs & 255, delayCs >> 8, 0, 0); // graphic control: keep previous frame, delay
    b.push(0x2c); w16(x0); w16(y0); w16(w); w16(h); b.push(0);
    const min = Math.max(2, bitsPal), data = lzw(px, min);
    b.push(min);
    for (let i = 0; i < data.length; i += 255) { const c = data.slice(i, i + 255); b.push(c.length, ...c); }
    b.push(0);
    prev = f;
  }
  b.push(0x3b);
  return new Uint8Array(b);
}

function cdGif(cd, now, frames) {
  const P = cdPalette(CD_STYLES[cd.s] || CD_STYLES.midnight), base = cdBase(cd, P);
  const left = cd.t - now, n = Math.max(1, Math.min(frames, Math.floor(left / 1000) + 1));
  const list = [];
  for (let i = 0; i < n; i++) list.push(cdFrame(base, P, cdParts(left - i * 1000)));
  return gif(CD_W, CD_H, P.pal, list, 100); // plays once, then holds on the last second shown
}
function cdClean(o) {
  const n = String(o.n || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60);
  const t = Math.round(+o.t), z = CD_ZONES.includes(o.z) ? o.z : "America/Los_Angeles", s = CD_STYLES[o.s] ? o.s : "midnight";
  if (!n || !(t > Date.UTC(2000, 0, 1) && t < Date.UTC(2200, 0, 1))) return null;
  return { n, t, z, s };
}
const cdEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NOSTORE = { "cache-control": "no-store, no-cache, must-revalidate, max-age=0, private", pragma: "no-cache", expires: "0" };

function cdPage(cd, embed, nonce) {
  const st = CD_STYLES[cd.s] || CD_STYLES.midnight;
  const L = ["Days", "Hours", "Minutes", "Seconds"];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${cdEsc(cd.n)} countdown</title>
<style nonce="${nonce}">
:root{--card:${st[0]};--box:${st[1]};--num:${st[2]};--lab:${st[3]};--title:${st[4]};--foot:${st[5]}}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:${embed ? "transparent" : "var(--card)"};color:var(--title);
 min-height:${embed ? "0" : "100vh"};display:flex;align-items:center;justify-content:center;padding:${embed ? "0" : "24px 16px"}}
.cd{width:100%;max-width:${embed ? "100%" : "620px"};background:var(--card);border-radius:${embed ? "12px" : "0"};padding:${embed ? "14px 12px 12px" : "0"};text-align:center}
h1{margin:0 0 ${embed ? "12px" : "22px"};font-size:${embed ? "clamp(1rem,4.5vw,1.3rem)" : "clamp(1.4rem,6vw,2.2rem)"};line-height:1.2;overflow-wrap:anywhere}
.row{display:grid;grid-template-columns:repeat(4,1fr);gap:${embed ? "8px" : "clamp(8px,2.5vw,16px)"}}
.b{background:var(--box);border-radius:12px;padding:${embed ? "10px 2px 8px" : "clamp(14px,4vw,24px) 4px clamp(10px,3vw,16px)"}}
.n{display:block;color:var(--num);font-weight:800;font-variant-numeric:tabular-nums;line-height:1;font-size:${embed ? "clamp(1.4rem,8vw,2.4rem)" : "clamp(2rem,11vw,4.2rem)"}}
.l{display:block;margin-top:8px;color:var(--lab);font-size:${embed ? ".62rem" : "clamp(.62rem,2.6vw,.8rem)"};font-weight:700;letter-spacing:.1em;text-transform:uppercase}
.f{margin-top:${embed ? "10px" : "20px"};color:var(--foot);font-size:${embed ? ".8rem" : ".95rem"}}
.done .n{opacity:.5}
</style></head><body><div class="cd" id="cd"><h1>${cdEsc(cd.n)}</h1><div class="row">
${L.map((l, i) => `<div class="b"><span class="n" id="n${i}">--</span><span class="l">${l}</span></div>`).join("")}
</div><div class="f" id="f">${cdEsc(cdWhen(cd))}</div></div>
<script nonce="${nonce}">(function(){var T=${cd.t},when=${JSON.stringify(cdWhen(cd))};
function tick(){var s=Math.max(0,Math.floor((T-Date.now())/1000)),d=Math.floor(s/86400);s-=d*86400;var h=Math.floor(s/3600);s-=h*3600;var m=Math.floor(s/60);s-=m*60;
[d,h,m,s].forEach(function(v,i){document.getElementById("n"+i).textContent=(v<10?"0":"")+v});
if(T<=Date.now()){document.getElementById("cd").className="cd done";document.getElementById("f").textContent="It's here! "+when;return}
setTimeout(tick,1000-Date.now()%1000+5)}tick()})();</script></body></html>`;
}

async function cdRoute(request, env, url, pathname) {
  const KV = env.ACC;
  if (pathname === "/api/cd" && request.method === "POST") {
    const o = request.headers.get("origin");
    if (o && o !== url.origin) return ajson({ error: "forbidden" }, 403);
    let body; try { body = await request.json(); } catch (e) { return ajson({ error: "Bad request" }, 400); }
    const cd = cdClean(body);
    if (!cd) return ajson({ error: "Give it a name and a date." }, 400);
    if (await limited(request, env, "cd", 60)) return ajson({ error: "That's a lot of countdowns today. Try again tomorrow." }, 429);
    const id = rid(6).replace(/[-_]/g, "x").toLowerCase();
    await KV.put("cd:" + id, JSON.stringify(cd), { expirationTtl: Math.max(60 * 86400, Math.round((cd.t - Date.now()) / 1000) + 365 * 86400) });
    return ajson({ id, when: cdWhen(cd) });
  }
  // Preview while building: same picture, nothing saved, a few seconds long.
  if (pathname === "/c/preview.gif") {
    const cd = cdClean({ n: url.searchParams.get("n"), t: url.searchParams.get("t"), z: url.searchParams.get("z"), s: url.searchParams.get("s") });
    if (!cd) return new Response("Bad request", { status: 400 });
    return new Response(cdGif(cd, Date.now(), 5), { headers: { ...COMMON, ...NOSTORE, "content-type": "image/gif" } });
  }
  let cd;
  if (pathname === "/c/preview") { // live web preview while building, nothing saved
    cd = cdClean({ n: url.searchParams.get("n"), t: url.searchParams.get("t"), z: url.searchParams.get("z"), s: url.searchParams.get("s") });
    if (!cd) return new Response("Bad request", { status: 400 });
  } else {
    const m = pathname.match(/^\/c\/([a-z0-9]{8})(\.gif)?$/);
    if (!m) return null;
    const raw = KV && (await KV.get("cd:" + m[1]));
    if (!raw) return new Response("This countdown doesn't exist.", { status: 404, headers: { ...COMMON, "content-type": "text/plain; charset=utf-8" } });
    cd = JSON.parse(raw);
    if (m[2]) return new Response(cdGif(cd, Date.now(), 60), { headers: { ...COMMON, ...NOSTORE, "content-type": "image/gif", "access-control-allow-origin": "*" } });
  }
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return new Response(cdPage(cd, url.searchParams.has("embed"), nonce), {
    headers: { ...COMMON, "content-type": "text/html; charset=utf-8", "cache-control": "no-cache",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors *` },
  });
}

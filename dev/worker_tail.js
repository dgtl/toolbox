const VERSION = "pg-v14"; // bump to force installed apps to pick up a new version

const MANIFEST = JSON.stringify({
  name: "Dear Family Password Generator",
  short_name: "Passwords",
  description: "Generate strong passwords. Runs entirely on your device.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#0f172a",
  theme_color: "#0f172a",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
});

// Service worker: network-first for the page, cache fallback so it works offline.
const SW = `
const CACHE = "${VERSION}";
const ASSETS = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    if (new URL(req.url).pathname !== "/") return;
    e.respondWith(fetch(req).then(r => {
      const copy = r.clone(); caches.open(CACHE).then(c => c.put("/", copy)); return r;
    }).catch(() => caches.match("/")));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
`;

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const ICONS = {
  "/icon-192.png": ICON_192,
  "/icon-512.png": ICON_512,
  "/apple-touch-icon.png": ICON_180,
  "/favicon.ico": ICON_192,
};


// ---------- News Feed (server fetches public RSS + LA City open data; nothing about the viewer is stored) ----------
const GN = (q) => "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=en-US&gl=US&ceid=US:en";
const BING = (q, days) => "https://www.bing.com/news/search?format=rss&count=30&q=" + encodeURIComponent(q) + (days ? "&qft=" + encodeURIComponent('interval="' + (days <= 1 ? 4 : days <= 7 ? 7 : 8) + '"') : "");
const TEAMS = {
  chargers: ["Chargers", '"Los Angeles Chargers"'], rams: ["Rams", '"Los Angeles Rams"'], dodgers: ["Dodgers", '"Dodgers"'],
  lakers: ["Lakers", '"Lakers"'], kings: ["Kings", '"LA Kings" OR "Los Angeles Kings"'], clippers: ["Clippers", '"Clippers"'],
};
const POLITICS = [ // left to right, each tried directly then through Google News
  ["NPR", "https://feeds.npr.org/1014/rss.xml", "npr.org"],
  ["Politico", "https://rss.politico.com/politics-news.xml", "politico.com"],
  ["The Hill", "https://thehill.com/homenews/feed/", "thehill.com"],
  ["Fox News", "https://moxie.foxnews.com/google-publisher/politics.xml", "foxnews.com"],
  ["Washington Examiner", "https://www.washingtonexaminer.com/section/politics/feed/", "washingtonexaminer.com"],
];
const PLACES = ["Lawndale", "Hawthorne", "Torrance", "Redondo Beach", "Gardena", "Manhattan Beach", "Hermosa Beach", "Lennox", "El Segundo",
  "Inglewood", "Harbor Gateway", "Palos Verdes", "Lomita", "Carson", "San Pedro", "South Bay"];
const PLACE_RE = new RegExp("\\b(" + PLACES.join("|") + ")\\b"); // case-sensitive: "El Segundo", not "el segundo"
const JUNK_RE = /weather underground|forecast|weather alert|precipitation|obituar/i;
const LOCAL_FEEDS = [["Easy Reader", "https://easyreadernews.com/feed/"]];
const LOCAL_Q = ["Lawndale California", "Torrance", "Redondo Beach", "Hawthorne California", "Gardena", "Manhattan Beach", "El Segundo", "Hermosa Beach"];
const CRIME_Q = ["Lawndale sheriff", "Lennox sheriff", "Torrance police", "Hawthorne police California", "Gardena police", "Redondo Beach police", "Inglewood police", "Manhattan Beach police"];
const CRIME_RE = /police|sheriff|deput|arrest|shoot|shot|stab|robber|burglar|theft|stolen|crash|suspect|killed|murder|homicide|chase|charged|carjack|assault|missing|investigat/i;

function unent(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();
}
function tag(x, t) { const m = x.match(new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">", "i")); return m ? unent(m[1]) : ""; }
function parseRss(xml, src) {
  const out = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const x = m[0];
    let t = tag(x, "title"), link = tag(x, "link"), s = tag(x, "source") || tag(x, "News:Source") || src || "";
    if (!link) { const g = x.match(/<guid[^>]*>([^<]+)</i); if (g && /^https?:/.test(g[1].trim())) link = g[1].trim(); }
    if (s && t.endsWith(" - " + s)) t = t.slice(0, -(s.length + 3));
    const ts = Date.parse(tag(x, "pubDate") || tag(x, "dc:date")) || 0;
    if (t && /^https?:\/\//.test(link)) out.push({ t, link, src: s, ts });
  }
  return out;
}
async function getFeed(url, src) {
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (DearFamilyToolbox news reader)", accept: "application/rss+xml, application/xml, text/xml, */*" }, cf: { cacheTtl: 600 } });
    if (!r.ok) return [];
    return parseRss(await r.text(), src);
  } catch (e) { return []; }
}
async function search(q, days) { // Bing News (Google blocks Cloudflare), Google as a backup
  let items = await getFeed(BING(q, days));
  if (!items.length) items = await getFeed(GN(q + " when:" + days + "d"));
  const since = Date.now() - (days + 1) * 864e5;
  return items.filter((i) => !i.ts || i.ts > since);
}
function tidy(items, max) {
  const seen = new Set(), out = [];
  items.sort((a, b) => b.ts - a.ts);
  for (const it of items) {
    const k = it.t.toLowerCase().replace(/[^a-z0-9]+/g, " ").slice(0, 70);
    if (seen.has(k)) continue; seen.add(k); out.push(it);
    if (out.length >= max) break;
  }
  return out;
}
async function newsFor(tab, sub) {
  if (tab === "sports") {
    const keys = TEAMS[sub] ? [sub] : Object.keys(TEAMS);
    const lists = await Promise.all(keys.map((k) => search(TEAMS[k][1], 4).then((a) => a.filter((i) => new RegExp("\\b" + TEAMS[k][0] + "\\b", "i").test(i.t)).map((i) => Object.assign(i, { team: TEAMS[k][0] })))));
    return { items: tidy(lists.flat(), 40) };
  }
  if (tab === "politics") {
    const lists = await Promise.all(POLITICS.map(async ([name, url, site]) => {
      let a = await getFeed(url, name);
      if (!a.length) a = (await getFeed(GN("politics site:" + site + " when:2d"))).map((i) => Object.assign(i, { src: name }));
      return tidy(a.map((i) => Object.assign(i, { src: name })), 8);
    }));
    const out = []; // take turns so no one outlet fills the page
    for (let i = 0; i < 8; i++) for (const l of lists) if (l[i]) out.push(l[i]);
    return { items: out, sources: POLITICS.map((p) => p[0]) };
  }
  if (tab === "local") {
    const lists = await Promise.all(LOCAL_Q.map((q) => search(q, 7)).concat(LOCAL_FEEDS.map(([n, u]) => getFeed(u, n))));
    const week = Date.now() - 8 * 864e5;
    return { items: tidy(lists.flat().filter((i) => PLACE_RE.test(i.t) && !JUNK_RE.test(i.t + " " + i.src) && (!i.ts || i.ts > week)), 40) };
  }
  if (tab === "crime") {
    const lists = await Promise.all(CRIME_Q.map((q) => search(q, 10)).concat(LOCAL_FEEDS.map(([n, u]) => getFeed(u, n))));
    return { items: tidy(lists.flat().filter((i) => PLACE_RE.test(i.t) && CRIME_RE.test(i.t) && !JUNK_RE.test(i.t + " " + i.src)), 30) };
  }
  return null;
}

const LAPD_AREAS = ["77th Street", "Central", "Devonshire", "Foothill", "Harbor", "Hollenbeck", "Hollywood", "Mission", "N Hollywood", "Newton",
  "Northeast", "Olympic", "Pacific", "Rampart", "Southeast", "Southwest", "Topanga", "Van Nuys", "West LA", "West Valley", "Wilshire"];
const CRIME_CATS = [ // NIBRS offense code at the end of each description
  ["Car thefts", (c) => c === "240"],
  ["Car break-ins & parts", (c) => c === "23F" || c === "23G"],
  ["Home burglaries", (c, d) => c === "220" && /residential/i.test(d) && !/non-residential/i.test(d)],
  ["Business burglaries", (c, d) => c === "220" && !(/residential/i.test(d) && !/non-residential/i.test(d))],
  ["Robberies", (c) => c === "120"],
  ["Serious assaults", (c) => c === "13A"],
  ["Shoplifting", (c) => c === "23C"],
  ["Vandalism", (c) => c === "290"],
  ["Fraud & ID theft", (c) => /^26[A-H]$/.test(c)],
];
async function crimeFor(area) {
  const DS = "https://data.lacity.org/resource/k7nn-b2ep.json";
  const from = new Date(); from.setUTCMonth(from.getUTCMonth() - 26); from.setUTCDate(1);
  let where = "date_occ >= '" + from.toISOString().slice(0, 10) + "'";
  if (area) where += " AND trim(area_name) = '" + area + "'";
  const q = (p) => fetch(DS + "?" + new URLSearchParams(p), { cf: { cacheTtl: 3600 } }).then((r) => { if (!r.ok) throw new Error("data.lacity.org " + r.status); return r.json(); });
  const [rows, mx] = await Promise.all([
    q({ $select: "date_trunc_ym(date_occ) AS m, nibr_description AS d, count(*) AS n", $where: where, $group: "m, d", $limit: "50000" }),
    q({ $select: "max(date_occ) AS mx", $where: area ? "trim(area_name) = '" + area + "'" : "1=1" }),
  ]);
  const last = (mx[0] && mx[0].mx || "").slice(0, 7); // newest month in the data is still filling in, so leave it out
  let months = [...new Set(rows.map((r) => r.m.slice(0, 7)))].filter((m) => m < last).sort().slice(-25);
  const series = CRIME_CATS.map(([name]) => ({ name, n: months.map(() => 0) }));
  for (const r of rows) {
    const mi = months.indexOf(r.m.slice(0, 7)); if (mi < 0) continue;
    const cm = r.d.match(/-\s*([0-9]{2}[0-9A-Z])\s*$/); const code = cm ? cm[1] : "";
    CRIME_CATS.forEach(([, f], i) => { if (f(code, r.d)) series[i].n[mi] += +r.n; });
  }
  // LAPD switched to NIBRS in 2024; drop early months that are only partly in this dataset
  const tot = months.map((_, i) => series.reduce((a, x) => a + x.n[i], 0)), med = [...tot].sort((a, b) => a - b)[tot.length >> 1] || 0;
  let cut = 0; while (cut < months.length - 13 && tot[cut] < med * 0.6) cut++;
  if (cut) { months = months.slice(cut); series.forEach((x) => { x.n = x.n.slice(cut); }); }
  return { area: area || "Citywide", months, series, through: mx[0] && mx[0].mx ? mx[0].mx.slice(0, 10) : null };
}
async function cachedJson(request, ctx, key, ttl, make) {
  const cache = caches.default, ck = new Request("https://cache.toolbox/" + VERSION + "/" + key);
  const hit = await cache.match(ck);
  if (hit) return hit;
  let body, status = 200;
  try { body = await make(); if (!body) { body = { error: "Unknown feed" }; status = 404; } }
  catch (e) { body = { error: String(e.message || e) }; status = 502; }
  const res = new Response(JSON.stringify(body), { status, headers: { ...COMMON, "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=" + Math.min(ttl, 300) } });
  if (status === 200) ctx.waitUntil(cache.put(ck, res.clone()));
  return res;
}

// ---------- Accident Exchange ----------
// Photo reading goes to Gemini (secret GEMINI_API_KEY). Shared copies live in KV (binding ACC) for 30 days.
const ACC_TTL = 30 * 86400;
const ajson = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...COMMON, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const rid = (n) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha(s) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function limited(request, env, what, max) { // per connection per day, kept in KV
  if (!env.ACC) return false;
  const k = "rl:" + what + ":" + new Date().toISOString().slice(0, 10) + ":" + (await sha(request.headers.get("cf-connecting-ip") || "")).slice(0, 24);
  const n = +(await env.ACC.get(k)) || 0;
  if (n >= max) return true;
  await env.ACC.put(k, String(n + 1), { expirationTtl: 2 * 86400 });
  return false;
}
const S = (props, req) => ({ type: "OBJECT", properties: Object.fromEntries(props.map((p) => [p, { type: "STRING" }])), required: req || [] });
const READS = {
  license: ["Read this driver license or ID card (front). Give the full name as first middle last, the license number exactly as printed, the issuing state as a two-letter code, date of birth as MM/DD/YYYY, street address, and city/state/ZIP as one line. Empty strings for anything you can't read.",
    S(["name", "dl", "dlState", "dob", "street", "csz"])],
  insurance: ["Read this auto insurance ID card. Give the insurance company, policy number, the claims or customer phone number, the named insured, the expiration date, and the vehicle's year, make, model and VIN if shown. Exactly as printed; empty strings for anything not shown.",
    S(["company", "policy", "phone", "insured", "expires", "year", "make", "model", "vin"])],
  plate: ["Read the vehicle license plate in this photo. Give the characters exactly as on the plate (letters and digits only, no spaces) and the two-letter state code printed on it if you can tell. Empty strings if no plate is readable.",
    S(["plate", "state"])],
  vin: ["Read the vehicle identification number (VIN) in this photo: 17 capital letters and digits (never I, O or Q), on a dashboard plate, door-jamb sticker, title, registration or insurance card. Give it exactly as printed, no spaces; most likely first. Empty list if none. Also give box: where the VIN is in the image, as [ymin, xmin, ymax, xmax] scaled 0 to 1000 (empty if none).",
    { type: "OBJECT", properties: { vins: { type: "ARRAY", items: { type: "STRING" } }, box: { type: "ARRAY", items: { type: "INTEGER" } } }, required: ["vins"] }],
};
async function accRead(request, env) {
  if (!env.GEMINI_API_KEY) return ajson({ error: "The photo reader isn't set up yet." }, 503);
  const b = await request.json().catch(() => ({}));
  const spec = READS[b.kind], img = String(b.image || "");
  if (!spec || !img || img.length > 4e6 || !/^[A-Za-z0-9+/=]+$/.test(img)) return ajson({ error: "Bad request" }, 400);
  if (await limited(request, env, "read", 200)) return ajson({ error: "That's a lot of photo reads today. Type it in for now." }, 429);
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(env.GEMINI_MODEL || "gemini-flash-latest") + ":generateContent", {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: "image/jpeg", data: img } }, { text: spec[0] }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: spec[1] } }),
  }).catch(() => null);
  if (!r || !r.ok) return ajson({ error: "The photo reader isn't answering right now." }, 502);
  let o = {};
  try { o = JSON.parse(((await r.json()).candidates?.[0]?.content?.parts || []).map((x) => x.text || "").join("") || "{}"); } catch (e) { o = {}; }
  const up = (s, n) => String(s || "").toUpperCase().trim().slice(0, n || 80);
  if (b.kind === "vin") {
    const vins = [...new Set((o.vins || []).map((v) => up(v).replace(/[^A-Z0-9]/g, "")).filter((v) => v.length === 17))].slice(0, 3);
    const box = Array.isArray(o.box) && o.box.length === 4 && o.box.every((n) => n >= 0 && n <= 1000) ? o.box.map(Number) : null;
    return ajson({ vins, box });
  }
  if (b.kind === "plate") return ajson({ plate: up(o.plate, 8).replace(/[^A-Z0-9]/g, ""), state: up(o.state, 2).replace(/[^A-Z]/g, "") });
  if (b.kind === "license") {
    const x = { name: up(o.name), dl: up(o.dl, 20).replace(/\s/g, ""), dlState: up(o.dlState, 2), dob: String(o.dob || "").slice(0, 10), street: up(o.street), csz: up(o.csz) };
    return ajson({ license: x.name || x.dl ? x : null });
  }
  const x = { company: up(o.company), policy: up(o.policy, 40), phone: String(o.phone || "").slice(0, 30), insured: up(o.insured), expires: String(o.expires || "").slice(0, 20),
    year: up(o.year, 4), make: up(o.make, 30), model: up(o.model, 30), vin: up(o.vin, 17).replace(/[^A-Z0-9]/g, "") };
  return ajson({ insurance: x.company || x.policy ? x : null });
}
async function accVin(url) {
  const v = (url.searchParams.get("v") || "").toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, "");
  if (v.length !== 17) return ajson({ error: "bad vin" }, 400);
  const r = await fetch("https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/" + v + "?format=json", { cf: { cacheTtl: 86400 } });
  const x = ((await r.json()).Results || [])[0] || {};
  return ajson({ year: x.ModelYear || "", make: (x.Make || "").toUpperCase(), model: (x.Model || "").toUpperCase() });
}
async function accWhere(url) {
  const lat = parseFloat(url.searchParams.get("lat")), lon = parseFloat(url.searchParams.get("lon"));
  if (!isFinite(lat) || !isFinite(lon)) return ajson({ error: "bad coordinates" }, 400);
  const r = await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=" + lat.toFixed(6) + "&lon=" + lon.toFixed(6),
    { headers: { "user-agent": "DearFamilyToolbox/1.0 (+https://tools.southbayca.org)", "accept-language": "en" } });
  const a = (await r.json()).address || {};
  const road = a.road || a.pedestrian || a.highway || "", city = a.city || a.town || a.village || a.suburb || "";
  return ajson({ address: [[a.house_number, road].filter(Boolean).join(" "), city].filter(Boolean).join(", ") });
}
function clip(v, n) { return String(v == null ? "" : v).slice(0, n || 200); }
function cleanParty(p) {
  p = p || {};
  const o = (x, keys) => Object.fromEntries(keys.map((k) => [k, clip((x || {})[k], 120)]));
  return { role: ["driver", "witness", "passenger"].includes(p.role) ? p.role : "driver",
    ...o(p, ["name", "dl", "dlState", "dob", "street", "csz", "phone", "email"]), note: clip(p.note, 2000), ownerDiff: !!p.ownerDiff,
    owner: o(p.owner, ["name", "street", "csz", "phone"]), veh: o(p.veh, ["vin", "year", "make", "model", "color", "plate", "plateState"]),
    ins: o(p.ins, ["co", "policy", "phone", "insured", "exp"]) };
}
async function accShare(request, env) {
  if (!env.ACC) return ajson({ error: "Sharing isn't set up yet." }, 503);
  const len = +request.headers.get("content-length") || 0;
  if (len > 24e6) return ajson({ error: "That's too much to upload. Remove a few photos." }, 413);
  const b = await request.json().catch(() => null);
  if (!b || !Array.isArray(b.parties) || b.parties.length > 12) return ajson({ error: "Bad request" }, 400);
  const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 20).filter((p) => typeof p === "string" && p.length < 3e6 && /^[A-Za-z0-9+/=]+$/.test(p));
  let id = b.id, old = null;
  if (id) {
    if (!/^[A-Za-z0-9_-]{22}$/.test(id)) return ajson({ error: "Bad request" }, 400);
    old = await env.ACC.get("x:" + id, "json");
    if (!old || old.del !== (await sha(String(b.del || "")))) id = null, old = null;
  }
  if (!id && await limited(request, env, "share", 40)) return ajson({ error: "Too many shares today from this connection." }, 429);
  const del = id ? String(b.del) : rid(24);
  id = id || rid(16);
  const exp = Date.now() + ACC_TTL * 1000;
  const rec = { v: 1, del: await sha(del), exp, made: old ? old.made : Date.now(), updated: Date.now(),
    when: clip(b.when, 20), where: clip(b.where, 300), report: clip(b.report, 120), notes: clip(b.notes, 4000), parties: b.parties.map(cleanParty), photos: photos.length };
  await Promise.all(photos.map((p, i) => env.ACC.put("x:" + id + ":p" + i, Uint8Array.from(atob(p), (c) => c.charCodeAt(0)), { expirationTtl: ACC_TTL })));
  if (old) for (let i = photos.length; i < old.photos; i++) await env.ACC.delete("x:" + id + ":p" + i);
  await env.ACC.put("x:" + id, JSON.stringify(rec), { expirationTtl: ACC_TTL });
  return ajson({ id, del, exp });
}
async function accDelete(request, env) {
  const b = await request.json().catch(() => ({}));
  if (!env.ACC || !/^[A-Za-z0-9_-]{22}$/.test(b.id || "")) return ajson({ ok: true });
  const rec = await env.ACC.get("x:" + b.id, "json");
  if (rec && rec.del === (await sha(String(b.del || "")))) {
    for (let i = 0; i < rec.photos; i++) await env.ACC.delete("x:" + b.id + ":p" + i);
    await env.ACC.delete("x:" + b.id);
  }
  return ajson({ ok: true });
}
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function viewPage(id, r, nonce) {
  const ROLE = { driver: "Driver", witness: "Witness", passenger: "Passenger" };
  const row = (k, v) => (v ? "<tr><th>" + esc(k) + "</th><td>" + esc(v) + "</td></tr>" : "");
  const tel = (v) => (v ? '<a href="tel:' + esc(String(v).replace(/[^\d+]/g, "")) + '">' + esc(v) + "</a>" : "");
  const rowH = (k, h) => (h ? "<tr><th>" + esc(k) + "</th><td>" + h + "</td></tr>" : "");
  const when = r.when ? new Date(r.when + "Z").toLocaleString("en-US", { timeZone: "UTC", dateStyle: "full", timeStyle: "short" }) : "";
  let h = '<h1>Accident information exchange</h1><p class="sub">Shared from the Dear Family Toolbox. Available until ' + esc(new Date(r.exp).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "long" })) + '. Save or print a copy now.</p>';
  h += '<div class="bar"><button type="button" id="pr">Save as PDF / Print</button></div>';
  h += '<section><h2>Incident</h2><table>' + row("When", when) + row("Where", r.where) + row("Police report #", r.report) + row("Notes", r.notes) + "</table></section>";
  r.parties.forEach((p, i) => {
    h += "<section><h2>" + (i + 1) + ". " + esc(ROLE[p.role]) + (p.name ? ": " + esc(p.name) : "") + "</h2><table>";
    h += row("Name", p.name) + rowH("Phone", tel(p.phone)) + rowH("Email", p.email ? '<a href="mailto:' + esc(p.email) + '">' + esc(p.email) + "</a>" : "") + row("Address", [p.street, p.csz].filter(Boolean).join(", "))
      + row("Driver license", [p.dl, p.dlState].filter(Boolean).join(" ")) + row("Date of birth", p.dob);
    if (p.role === "driver") {
      const v = p.veh, n = p.ins;
      h += row("Vehicle", [v.year, v.make, v.model, v.color].filter(Boolean).join(" ")) + row("Plate", [v.plate, v.plateState].filter(Boolean).join(" ")) + row("VIN", v.vin)
        + row("Insurance", n.co) + row("Policy #", n.policy) + rowH("Claims phone", tel(n.phone)) + row("Named insured", n.insured) + row("Policy expires", n.exp);
      if (p.ownerDiff) h += row("Registered owner", p.owner.name) + row("Owner address", [p.owner.street, p.owner.csz].filter(Boolean).join(", ")) + rowH("Owner phone", tel(p.owner.phone));
    }
    h += row("Notes", p.note) + "</table></section>";
  });
  if (r.photos) {
    h += '<section><h2>Photos (' + r.photos + ')</h2><div class="ph">';
    for (let i = 0; i < r.photos; i++) h += '<a href="/x/' + id + "/p/" + i + '" target="_blank" rel="noopener"><img src="/x/' + id + "/p/" + i + '" alt="Photo ' + (i + 1) + '" loading="lazy"></a>';
    h += "</div><p class=\"sub\">Tap a photo to open it full size, then save it.</p></section>";
  }
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Accident information exchange</title>'
    + '<style nonce="' + nonce + '">:root{color-scheme:light dark;--bg:#f4f6f9;--card:#fff;--ink:#111827;--mut:#5b6472;--line:#e3e7ee;--acc:#1d4ed8}'
    + "@media (prefers-color-scheme:dark){:root{--bg:#0f172a;--card:#16213a;--ink:#e8edf6;--mut:#9aa6ba;--line:#26324c;--acc:#7aa2ff}}"
    + "body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,sans-serif}main{max-width:760px;margin:0 auto;padding:20px 16px 40px}"
    + "h1{font-size:1.5rem;margin:0 0 4px}.sub{color:var(--mut);font-size:.9rem;margin:0 0 12px}section{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin:14px 0;break-inside:avoid}"
    + "h2{font-size:1.1rem;margin:0 0 8px}table{width:100%;border-collapse:collapse}th{text-align:left;color:var(--mut);font-weight:600;width:38%;padding:5px 8px 5px 0;vertical-align:top;font-size:.9rem}td{padding:5px 0;word-break:break-word}tr+tr th,tr+tr td{border-top:1px solid var(--line)}"
    + "a{color:var(--acc)}.ph{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.ph img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;display:block}"
    + "button{font:600 15px system-ui;border:0;border-radius:10px;padding:11px 16px;background:var(--acc);color:#fff}@media print{.bar{display:none}body{background:#fff;color:#000}section{border-color:#bbb}.ph{grid-template-columns:repeat(2,1fr)}}</style>"
    + "</head><body><main>" + h + "</main><script nonce=\"" + nonce + "\">document.getElementById('pr').addEventListener('click',function(){window.print()});</script></body></html>";
}
async function accView(request, env, pathname) {
  const m = pathname.match(/^\/x\/([A-Za-z0-9_-]{22})(?:\/p\/(\d{1,2}))?$/);
  const gone = () => new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found</title><p>This accident exchange has expired or was deleted.</p>', { status: 404, headers: { ...COMMON, "content-type": "text/html; charset=utf-8" } });
  if (!m || !env.ACC) return gone();
  if (m[2] != null) {
    const img = await env.ACC.get("x:" + m[1] + ":p" + m[2], "arrayBuffer");
    if (!img) return new Response("Not found", { status: 404 });
    return new Response(img, { headers: { ...COMMON, "content-type": "image/jpeg", "cache-control": "private, max-age=3600" } });
  }
  const r = await env.ACC.get("x:" + m[1], "json");
  if (!r) return gone();
  const nonce = rid(16);
  return new Response(viewPage(m[1], r, nonce), { headers: { ...COMMON, "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex",
    "content-security-policy": "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
}

const COMMON = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), { pathname } = url;

    if (pathname === "/api/news") {
      const tab = url.searchParams.get("tab") || "", sub = url.searchParams.get("sub") || "all";
      if (!/^(sports|politics|local|crime)$/.test(tab) || !/^[a-z]{1,12}$/.test(sub)) return new Response("Bad request", { status: 400 });
      return cachedJson(request, ctx, "news/" + tab + "/" + sub, 900, () => newsFor(tab, sub));
    }
    if (pathname === "/api/crime") {
      const a = url.searchParams.get("area") || "Harbor";
      const area = a === "Citywide" ? "" : LAPD_AREAS.find((x) => x === a);
      if (area === undefined) return new Response("Bad request", { status: 400 });
      return cachedJson(request, ctx, "crime/" + (area || "all"), 21600, () => crimeFor(area));
    }

    if (pathname.startsWith("/api/acc/")) {
      const o = request.headers.get("origin");
      if (o && o !== url.origin) return ajson({ error: "forbidden" }, 403);
      try {
        if (pathname === "/api/acc/read" && request.method === "POST") return await accRead(request, env);
        if (pathname === "/api/acc/share" && request.method === "POST") return await accShare(request, env);
        if (pathname === "/api/acc/delete" && request.method === "POST") return await accDelete(request, env);
        if (pathname === "/api/acc/vin") return await accVin(url);
        if (pathname === "/api/acc/where") return await accWhere(url);
      } catch (e) { return ajson({ error: "Something went wrong. Try again." }, 502); }
      return ajson({ error: "not found" }, 404);
    }
    if (pathname.startsWith("/x/")) return accView(request, env, pathname);
    if (pathname === "/zxing.js") {
      return new Response(ZXING, { headers: { ...COMMON, "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=604800" } });
    }

    if (pathname === "/manifest.webmanifest") {
      return new Response(MANIFEST, { headers: { ...COMMON, "content-type": "application/manifest+json", "cache-control": "no-cache" } });
    }
    if (pathname === "/sw.js") {
      return new Response(SW, { headers: { ...COMMON, "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" } });
    }
    if (ICONS[pathname]) {
      return new Response(b64ToBytes(ICONS[pathname]), { headers: { ...COMMON, "content-type": "image/png", "cache-control": "public, max-age=604800" } });
    }
    if (pathname !== "/" && pathname !== "/index.html") {
      return new Response("Not found", { status: 404 });
    }

    // Fresh nonce per request so only our own inline script/style can run.
    const nonceBytes = new Uint8Array(16);
    crypto.getRandomValues(nonceBytes);
    const nonce = btoa(String.fromCharCode(...nonceBytes));

    return new Response(PAGE.replace("__QRLIB__", () => QRLIB).replace("__WORDS__", () => WORDS).replaceAll("__NONCE__", nonce), {
      headers: {
        ...COMMON,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
        "content-security-policy":
          `default-src 'none'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src 'nonce-${nonce}'; ` +
          "img-src 'self' blob: data:; manifest-src 'self'; worker-src 'self'; connect-src 'self'; " +
          "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-frame-options": "DENY",
        "permissions-policy": "camera=(self), microphone=(), geolocation=(self)",
      },
    });
  },
};

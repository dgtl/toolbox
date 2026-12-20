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
// One exchange per collision. The toolbox user starts it and shows a QR (/j/<id>); everyone scans it and
// fills in their own info on their own phone. Data in D1 (binding ACCDB), photos in KV (binding ACC).
// When the host closes it, the record locks; later additions are append-only addendums. Kept 90 days.
// Photo reading goes to Gemini (secret GEMINI_API_KEY).
const ACC_TTL = 90 * 86400;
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
  registration: ["Read this vehicle registration card. Give the license plate (letters and digits only), its two-letter state, the VIN, vehicle year, make and model, the registered owner's name, the owner's street address and city/state/ZIP as one line, and the expiration date. Exactly as printed; empty strings for anything not shown.",
    S(["plate", "state", "vin", "year", "make", "model", "owner", "street", "csz", "expires"])],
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
  if (b.kind === "registration") {
    const x = { plate: up(o.plate, 8).replace(/[^A-Z0-9]/g, ""), state: up(o.state, 2).replace(/[^A-Z]/g, ""), vin: up(o.vin, 17).replace(/[^A-Z0-9]/g, ""), year: up(o.year, 4), make: up(o.make, 30), model: up(o.model, 30),
      owner: up(o.owner), street: up(o.street), csz: up(o.csz), expires: String(o.expires || "").slice(0, 20) };
    return ajson({ registration: x.plate || x.vin || x.owner ? x : null });
  }
  if (b.kind === "license") {
    const x = { name: up(o.name), dl: up(o.dl, 20).replace(/\s/g, ""), dlState: up(o.dlState, 2), dob: String(o.dob || "").slice(0, 10), street: up(o.street), csz: up(o.csz) };
    return ajson({ license: x.name || x.dl ? x : null });
  }
  const x = { company: up(o.company), policy: up(o.policy, 40), phone: String(o.phone || "").slice(0, 30), insured: up(o.insured), expires: String(o.expires || "").slice(0, 20),
    year: up(o.year, 4), make: up(o.make, 30), model: up(o.model, 30), vin: up(o.vin, 17).replace(/[^A-Z0-9]/g, "") };
  return ajson({ insurance: x.company || x.policy ? x : null });
}
async function accTile(m) {
  const z = +m[1], x = +m[2], y = +m[3], n = 2 ** z;
  if (z < 3 || z > 19 || x >= n || y >= n) return new Response("Not found", { status: 404 });
  const r = await fetch("https://tile.openstreetmap.org/" + z + "/" + x + "/" + y + ".png",
    { headers: { "user-agent": "DearFamilyToolbox/1.0 (+https://tools.southbayca.org)", referer: "https://tools.southbayca.org/" }, cf: { cacheEverything: true, cacheTtl: 604800 } });
  if (!r.ok) return new Response("Map tile unavailable", { status: 502 });
  return new Response(r.body, { headers: { ...COMMON, "content-type": "image/png", "cache-control": "public, max-age=604800" } });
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
  return { role: ["driver", "passenger", "witness"].includes(p.role) ? p.role : "driver",
    ...o(p, ["name", "dl", "dlState", "dob", "street", "csz", "phone", "email"]),
    own: p.own === "self" || p.own === "other" ? p.own : "",
    owner: o(p.owner, ["name", "street", "csz", "phone"]), veh: o(p.veh, ["vin", "year", "make", "model", "color", "plate", "plateState", "regExp"]),
    ins: o(p.ins, ["co", "policy", "phone", "exp"]) };
}
// What California requires drivers to exchange (Vehicle Code 16025): name, address, license number,
// registration (plate), insurance company and policy number, and the owner's name and address.
function missing(p) {
  const m = [];
  if (!p.name) m.push("name");
  if (p.role === "driver") {
    if (!p.street || !p.csz) m.push("address");
    if (!p.dl) m.push("license number");
    if (!p.veh.plate) m.push("plate");
    if (!p.ins.co) m.push("insurance company");
    if (!p.ins.policy) m.push("policy number");
    if (!p.own) m.push("who owns the vehicle");
    if (p.own === "other" && (!p.owner.name || !p.owner.street || !p.owner.csz)) m.push("owner's name and address");
  } else if (!p.phone && !p.street) m.push("phone or address");
  return m;
}
let dbReady = false;
async function db(env) {
  if (!env.ACCDB) throw new Error("not set up");
  if (!dbReady) {
    await env.ACCDB.batch([
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, host_pid TEXT NOT NULL, created INTEGER NOT NULL, exp INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', closed_at INTEGER, when_at TEXT, where_txt TEXT, report TEXT)"),
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS parts (case_id TEXT NOT NULL, pid TEXT NOT NULL, secret_hash TEXT NOT NULL, joined INTEGER NOT NULL, updated INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, data TEXT, PRIMARY KEY (case_id, pid))"),
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS photos (case_id TEXT NOT NULL, k TEXT NOT NULL, pid TEXT NOT NULL, at INTEGER NOT NULL, add_id INTEGER, removed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (case_id, k))"),
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS packets (case_id TEXT PRIMARY KEY, data TEXT NOT NULL)"),
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS addenda (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT NOT NULL, pid TEXT NOT NULL, name TEXT, at INTEGER NOT NULL, ins TEXT, photos TEXT)"),
    ]);
    for (const col of ["lat REAL", "lon REAL"]) { try { await env.ACCDB.prepare("ALTER TABLE cases ADD COLUMN " + col).run(); } catch (e) { /* already there */ } }
    dbReady = true;
  }
  return env.ACCDB;
}
const okId = (x) => /^[A-Za-z0-9_-]{16,32}$/.test(String(x || ""));
async function getCase(D, id) {
  if (!okId(id)) return null;
  const c = await D.prepare("SELECT * FROM cases WHERE id = ? AND exp > ?").bind(id, Date.now()).first();
  return c || null;
}
async function getPart(D, c, pid, secret) {
  if (!c || !okId(pid)) return null;
  const p = await D.prepare("SELECT * FROM parts WHERE case_id = ? AND pid = ?").bind(c.id, pid).first();
  return p && p.secret_hash === (await sha(String(secret || ""))) ? p : null;
}
const b64img = (p) => typeof p === "string" && p.length > 100 && p.length < 3e6 && /^[A-Za-z0-9+/=]+$/.test(p);
async function putImg(env, c, b64) { // photos vanish on their own at the exchange's purge time
  const k = rid(12);
  await env.ACC.put("i:" + c.id + ":" + k, Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)), { expiration: Math.max(Math.ceil(c.exp / 1000), Math.ceil(Date.now() / 1000) + 120) });
  return k;
}
async function buildPacket(D, c) {
  const parts = (await D.prepare("SELECT pid, data, done, updated FROM parts WHERE case_id = ? ORDER BY joined").bind(c.id).all()).results || [];
  const ph = (await D.prepare("SELECT k, pid, at FROM photos WHERE case_id = ? AND add_id IS NULL AND removed = 0 ORDER BY at").bind(c.id).all()).results || [];
  const people = [];
  for (const r of parts) {
    const p = r.data ? JSON.parse(r.data) : null;
    const photos = ph.filter((x) => x.pid === r.pid).map((x) => x.k);
    if (!p || (!p.name && !photos.length)) continue; // scanned the code but never filled anything in
    people.push({ pid: r.pid, done: !!r.done, party: p, photos });
  }
  return { id: c.id, when: c.when_at, where: c.where_txt, report: c.report, lat: c.lat, lon: c.lon, created: c.created, closed: c.closed_at, exp: c.exp, people };
}
// Permanently delete exchanges past their purge date (runs hourly and whenever one is started).
async function purge(env) {
  if (!env.ACCDB) return;
  const D = await db(env), now = Date.now();
  await D.batch([
    D.prepare("DELETE FROM parts WHERE case_id IN (SELECT id FROM cases WHERE exp < ?)").bind(now),
    D.prepare("DELETE FROM photos WHERE case_id IN (SELECT id FROM cases WHERE exp < ?)").bind(now),
    D.prepare("DELETE FROM packets WHERE case_id IN (SELECT id FROM cases WHERE exp < ?)").bind(now),
    D.prepare("DELETE FROM addenda WHERE case_id IN (SELECT id FROM cases WHERE exp < ?)").bind(now),
    D.prepare("DELETE FROM cases WHERE exp < ?").bind(now),
  ]);
}
async function accCase(request, env, url, pathname) {
  const D = await db(env);
  const post = request.method === "POST";
  const b = post ? await request.json().catch(() => ({})) : {};
  const q = (k) => (post ? b[k] : url.searchParams.get(k));
  const now = Date.now();
  const r = pathname.slice("/api/acc/".length);

  if (r === "start" && post) { // the toolbox user starts an exchange
    if (await limited(request, env, "start", 30)) return ajson({ error: "Too many new exchanges today from this connection." }, 429);
    const id = rid(12), key = rid(24), pid = rid(12), secret = rid(24);
    await purge(env);
    await D.batch([
      D.prepare("INSERT INTO cases (id, key_hash, host_pid, created, exp, when_at, where_txt, report) VALUES (?, ?, ?, ?, ?, ?, ?, '')").bind(id, await sha(key), pid, now, now + ACC_TTL * 1000, clip(b.when, 20), clip(b.where, 300)),
      D.prepare("INSERT INTO parts (case_id, pid, secret_hash, joined, updated) VALUES (?, ?, ?, ?, ?)").bind(id, pid, await sha(secret), now, now),
    ]);
    return ajson({ id, key, pid, secret });
  }
  const c = await getCase(D, q("id"));
  if (!c) return ajson({ gone: true, error: "This exchange has expired or doesn't exist." }, 404);
  const isHost = !!q("key") && c.key_hash === (await sha(String(q("key"))));

  if (r === "join" && post) { // someone scanned the QR
    if (c.status !== "open") return ajson({ closed: true });
    const n = await D.prepare("SELECT count(*) AS n FROM parts WHERE case_id = ?").bind(c.id).first();
    if (n.n >= 60) return ajson({ error: "This exchange is full." }, 429);
    if (await limited(request, env, "join", 60)) return ajson({ error: "Too many joins today from this connection." }, 429);
    const pid = rid(12), secret = rid(24);
    await D.prepare("INSERT INTO parts (case_id, pid, secret_hash, joined, updated) VALUES (?, ?, ?, ?, ?)").bind(c.id, pid, await sha(secret), now, now).run();
    return ajson({ pid, secret });
  }
  if (r === "info") { // the case's state, plus this phone's own entry
    const p = await getPart(D, c, q("pid"), q("secret"));
    const host = await D.prepare("SELECT data FROM parts WHERE case_id = ? AND pid = ?").bind(c.id, c.host_pid).first();
    const hostName = host && host.data ? JSON.parse(host.data).name || "" : "";
    const out = { status: c.status, exp: c.exp, hostName, isHost, when: c.when_at, where: c.where_txt, report: c.report, lat: c.lat, lon: c.lon };
    if (p) {
      out.me = { pid: p.pid, done: !!p.done, party: p.data ? JSON.parse(p.data) : null };
      out.me.photos = ((await D.prepare("SELECT k FROM photos WHERE case_id = ? AND pid = ? AND add_id IS NULL AND removed = 0 ORDER BY at").bind(c.id, p.pid).all()).results || []).map((x) => x.k);
    }
    if (isHost) { // the roster: who's in, who's done (names only)
      const rows = (await D.prepare("SELECT pid, done, data, updated FROM parts WHERE case_id = ? ORDER BY joined").bind(c.id).all()).results || [];
      out.roster = rows.map((x) => { const d = x.data ? JSON.parse(x.data) : {}; return { pid: x.pid, name: d.name || "", role: d.role || "", done: !!x.done, updated: x.updated, me: x.pid === c.host_pid }; });
    }
    return ajson(out);
  }
  if (r === "packet") {
    if (c.status !== "closed") return ajson({ open: true });
    const pk = await D.prepare("SELECT data FROM packets WHERE case_id = ?").bind(c.id).first();
    const add = (await D.prepare("SELECT id, pid, name, at, ins, photos FROM addenda WHERE case_id = ? ORDER BY id").bind(c.id).all()).results || [];
    return ajson({ packet: JSON.parse(pk.data), addenda: add.map((a) => ({ id: a.id, pid: a.pid, name: a.name, at: a.at, ins: a.ins ? JSON.parse(a.ins) : null, photos: a.photos ? JSON.parse(a.photos) : [] })) });
  }
  if (r === "img") {
    const k = q("k");
    if (!/^[A-Za-z0-9_-]{16}$/.test(String(k || ""))) return new Response("Not found", { status: 404 });
    const img = await env.ACC.get("i:" + c.id + ":" + k, "arrayBuffer");
    if (!img) return new Response("Not found", { status: 404 });
    return new Response(img, { headers: { ...COMMON, "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });
  }
  if (!post) return ajson({ error: "not found" }, 404);

  if (r === "incident") { // host: when / where / report number
    if (!isHost) return ajson({ error: "forbidden" }, 403);
    if (c.status !== "open") return ajson({ error: "This exchange is closed." }, 409);
    const la = +b.lat, lo = +b.lon, pin = isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la || lo);
    await D.prepare("UPDATE cases SET when_at = ?, where_txt = ?, report = ?, lat = ?, lon = ? WHERE id = ?").bind(clip(b.when, 20), clip(b.where, 300), clip(b.report, 60), pin ? la : null, pin ? lo : null, c.id).run();
    return ajson({ ok: true });
  }
  if (r === "close") { // host: lock it and build the packet
    if (!isHost) return ajson({ error: "forbidden" }, 403);
    if (c.status === "open") {
      c.status = "closed"; c.closed_at = now;
      const pk = await buildPacket(D, c);
      await D.batch([
        D.prepare("UPDATE cases SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'").bind(now, c.id),
        D.prepare("INSERT OR IGNORE INTO packets (case_id, data) VALUES (?, ?)").bind(c.id, JSON.stringify(pk)),
      ]);
    }
    return ajson({ ok: true });
  }
  const p = await getPart(D, c, b.pid, b.secret);
  if (!p) return ajson({ error: "This phone isn't part of this exchange. Scan the code again." }, 403);

  if (r === "save") { // a person's own info, saved as they go
    if (c.status !== "open") return ajson({ error: "This exchange is closed. You can add an addendum instead.", closed: true }, 409);
    const party = cleanParty(b.party), want = !!b.done, miss = want ? missing(party) : [];
    if (miss.length) return ajson({ error: "Still needed: " + miss.join(", ") + ".", missing: miss }, 400);
    await D.prepare("UPDATE parts SET data = ?, done = ?, updated = ? WHERE case_id = ? AND pid = ?").bind(JSON.stringify(party), want ? 1 : 0, now, c.id, p.pid).run();
    return ajson({ ok: true, done: want });
  }
  if (r === "photo") { // add one photo to your entry (while open)
    if (c.status !== "open") return ajson({ error: "This exchange is closed. Add photos as an addendum.", closed: true }, 409);
    if (!b64img(b.image)) return ajson({ error: "Bad photo" }, 400);
    const n = await D.prepare("SELECT count(*) AS n FROM photos WHERE case_id = ? AND pid = ? AND add_id IS NULL AND removed = 0").bind(c.id, p.pid).first();
    if (n.n >= 20) return ajson({ error: "That's the limit of 20 photos." }, 429);
    const k = await putImg(env, c, b.image);
    await D.prepare("INSERT INTO photos (case_id, k, pid, at) VALUES (?, ?, ?, ?)").bind(c.id, k, p.pid, now).run();
    return ajson({ k });
  }
  if (r === "unphoto") { // take a photo back out (only before the exchange is closed)
    if (c.status !== "open") return ajson({ error: "This exchange is closed. Nothing can be removed.", closed: true }, 409);
    await D.prepare("UPDATE photos SET removed = 1 WHERE case_id = ? AND pid = ? AND k = ? AND add_id IS NULL").bind(c.id, p.pid, String(b.k || "")).run();
    return ajson({ ok: true });
  }
  if (r === "addendum") { // after closing: updated insurance and more photos, stamped, never changed
    if (c.status !== "closed") return ajson({ error: "Not closed yet. Just update your info." }, 409);
    if (await limited(request, env, "addendum", 30)) return ajson({ error: "Too many addendums today from this connection." }, 429);
    const ins = b.ins ? Object.fromEntries(["co", "policy", "phone", "exp"].map((k) => [k, clip(b.ins[k], 120)])) : null;
    const hasIns = ins && Object.values(ins).some(Boolean);
    const imgs = (Array.isArray(b.photos) ? b.photos : []).slice(0, 10).filter(b64img);
    if (!hasIns && !imgs.length) return ajson({ error: "Add updated insurance or a photo first." }, 400);
    const keys = [];
    for (const im of imgs) keys.push(await putImg(env, c, im));
    const name = p.data ? JSON.parse(p.data).name || "" : "";
    await D.prepare("INSERT INTO addenda (case_id, pid, name, at, ins, photos) VALUES (?, ?, ?, ?, ?, ?)").bind(c.id, p.pid, name, now, hasIns ? JSON.stringify(ins) : null, JSON.stringify(keys)).run();
    return ajson({ ok: true });
  }
  return ajson({ error: "not found" }, 404);
}

const COMMON = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(purge(env)); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url), { pathname } = url;

    // southbayca.org itself: only Page Maker pages (/site-<name>) and their photos live here
    if (url.hostname === PM_HOST) {
      if (pathname === "/") return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>southbayca.org</title><body style="font:17px system-ui;background:#0f172a;color:#94a3b8;display:grid;place-items:center;min-height:90vh;margin:0">southbayca.org',
        { headers: { ...COMMON, "content-type": "text/html; charset=utf-8" } });
      try { const r = await pmPublic(request, env, url, pathname); if (r) return r; }
      catch (e) { return new Response("Something went wrong. Try again in a minute.", { status: 502 }); }
      return new Response("Not found", { status: 404 });
    }
    if (pathname === "/pm" || pathname.startsWith("/pm/")) return pmBuilder(request, env, url, pathname);
    if (pathname.startsWith("/pmimg/")) return (await pmPublic(request, env, url, pathname)) || new Response("Not found", { status: 404 });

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
        if (pathname === "/api/acc/vin") return await accVin(url);
        const tm = pathname.match(/^\/api\/acc\/tile\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/);
        if (tm) return await accTile(tm);
        if (pathname === "/api/acc/where") return await accWhere(url);
        return await accCase(request, env, url, pathname);
      } catch (e) { return ajson({ error: "Something went wrong. Try again." }, 502); }
    }
    if (pathname === "/api/cd" || pathname.startsWith("/c/")) {
      const r = await cdRoute(request, env, url, pathname);
      if (r) return r;
    }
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
    if (pathname !== "/" && pathname !== "/index.html" && !/^\/j\/[A-Za-z0-9_-]{16}$/.test(pathname)) {
      return new Response("Not found", { status: 404 });
    }

    // Fresh nonce per request so only our own inline script/style can run.
    const nonceBytes = new Uint8Array(16);
    crypto.getRandomValues(nonceBytes);
    const nonce = btoa(String.fromCharCode(...nonceBytes));

    let html = PAGE.replace("__QRLIB__", () => QRLIB).replace("__WORDS__", () => WORDS).replaceAll("__NONCE__", nonce);
    if (pathname.startsWith("/j/")) {
      // An accident exchange link, opened by anyone who scans the QR: a plain web page, not an installable app.
      // No manifest, no home-screen app tags, no offline service worker, so phones don't offer to install it.
      html = html.replace('<link rel="manifest" href="/manifest.webmanifest">', "")
        .replace(/<meta name="(apple-mobile-web-app-capable|mobile-web-app-capable|apple-mobile-web-app-status-bar-style|apple-mobile-web-app-title)"[^>]*>/g, "")
        .replace('<link rel="apple-touch-icon" href="/apple-touch-icon.png">', "")
        .replace("<title>Dear Family Toolbox</title>", "<title>Accident information exchange</title>")
        .replace('navigator.serviceWorker.register("/sw.js")', "Promise.resolve()");
    }
    return new Response(html, {
      headers: {
        ...COMMON,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
        "content-security-policy":
          `default-src 'none'; script-src 'nonce-${nonce}' 'wasm-unsafe-eval'; style-src 'nonce-${nonce}'; ` +
          "img-src 'self' blob: data:; frame-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self'; " +
          "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-frame-options": "DENY",
        "permissions-policy": "camera=(self), microphone=(), geolocation=(self)",
      },
    });
  },
};

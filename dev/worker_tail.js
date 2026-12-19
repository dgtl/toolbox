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
const BING = (q) => "https://www.bing.com/news/search?format=rss&q=" + encodeURIComponent(q);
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
const PLACE_RE = new RegExp("\\b(" + PLACES.join("|") + ")\\b", "i");
const LOCAL_FEEDS = [["Daily Breeze", "https://www.dailybreeze.com/feed/"], ["Easy Reader", "https://easyreadernews.com/feed/"]];
const LOCAL_Q = ['"Lawndale" Los Angeles', '"Torrance" OR "Redondo Beach" OR "Hermosa Beach" OR "Manhattan Beach"', '"Hawthorne" OR "Gardena" OR "El Segundo" California', '"South Bay" Los Angeles'];
const CRIME_WORDS = "(police OR sheriff OR deputies OR arrested OR shooting OR stabbing OR robbery OR burglary OR crash OR suspect)";
const CRIME_Q = ['"Lawndale" OR "Lennox" ' + CRIME_WORDS, '"Torrance" OR "Redondo Beach" OR "Hermosa Beach" ' + CRIME_WORDS,
  '"Hawthorne" OR "Gardena" OR "Inglewood" California ' + CRIME_WORDS];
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
async function search(q, days) { // Google News, Bing if Google comes back empty
  let items = await getFeed(GN(q + " when:" + days + "d"));
  if (!items.length) items = await getFeed(BING(q));
  return items;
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
    return { items: tidy(lists.flat().filter((i) => PLACE_RE.test(i.t) && (!i.ts || i.ts > week)), 40) };
  }
  if (tab === "crime") {
    const lists = await Promise.all(CRIME_Q.map((q) => search(q, 10)).concat(LOCAL_FEEDS.map(([n, u]) => getFeed(u, n))));
    return { items: tidy(lists.flat().filter((i) => PLACE_RE.test(i.t) && CRIME_RE.test(i.t)), 30) };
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
  const res = new Response(JSON.stringify(body), { status, headers: { ...COMMON, "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=" + ttl } });
  if (status === 200) ctx.waitUntil(cache.put(ck, res.clone()));
  return res;
}

const COMMON = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), { pathname } = url;

    if (pathname === "/api/news-debug") { // per-source counts, for troubleshooting feeds
      const qs = CRIME_Q.concat(LOCAL_Q), out = {};
      for (const u of [GN("Torrance"), BING("Torrance police"), "https://www.dailybreeze.com/feed/"]) {
        try { const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (DearFamilyToolbox news reader)" } }); out[u] = r.status + " " + (await r.text()).slice(0, 300); } catch (e) { out[u] = String(e); }
      }
      await Promise.all(qs.map(async (q) => { const g = await getFeed(GN(q + " when:10d")); out[q] = g.length + " | " + g.slice(0, 3).map((i) => i.t).join(" || "); }));
      await Promise.all(LOCAL_FEEDS.map(async ([n, u]) => { out[n] = (await getFeed(u, n)).length; }));
      return new Response(JSON.stringify(out, null, 1), { headers: { ...COMMON, "content-type": "application/json" } });
    }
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
          `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; ` +
          "img-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self'; " +
          "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "x-frame-options": "DENY",
        "permissions-policy": "camera=(), microphone=(), geolocation=()",
      },
    });
  },
};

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
const ASSETS = ["/", "/morse", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];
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
      const key = new URL(req.url).pathname === "/morse" ? "/morse" : "/";
      const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); return r;
    }).catch(() => caches.match(new URL(req.url).pathname === "/morse" ? "/morse" : "/")));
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

const COMMON = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);

    if (pathname === "/manifest.webmanifest") {
      return new Response(MANIFEST, { headers: { ...COMMON, "content-type": "application/manifest+json", "cache-control": "no-cache" } });
    }
    if (pathname === "/sw.js") {
      return new Response(SW, { headers: { ...COMMON, "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" } });
    }
    if (ICONS[pathname]) {
      return new Response(b64ToBytes(ICONS[pathname]), { headers: { ...COMMON, "content-type": "image/png", "cache-control": "public, max-age=604800" } });
    }
    if (pathname === "/morse" || pathname === "/morse/") {
      const n = new Uint8Array(16); crypto.getRandomValues(n);
      const nonce = btoa(String.fromCharCode(...n));
      return new Response(MORSE.replaceAll("__NONCE__", nonce), {
        headers: {
          ...COMMON,
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-cache",
          "content-security-policy":
            `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; ` +
            "img-src 'self'; media-src 'self' blob: mediastream:; connect-src 'self'; " +
            "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          "x-frame-options": "DENY",
          "permissions-policy": "camera=(self), microphone=(), geolocation=(), screen-wake-lock=(self)",
        },
      });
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

// ---------- Page Maker: family members (@southbayca.org) build simple pages served at southbayca.org/site-<name> ----------
// Builder + API live at tools.southbayca.org/pm and are locked by Cloudflare Access; the Worker also checks the Access token itself.
// Pages, photos and form replies are kept in D1 (ACCDB) and KV (ACC).

const PM_DOMAIN = "southbayca.org", PM_HOST = "southbayca.org";
const PM_RESERVED = new Set(["admin", "api", "app", "login", "mail", "www", "tools", "test", "help", "support", "official", "secure", "account", "bank", "pay", "billing"]);
const pmSlugOk = (s) => /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(s) && !s.includes("--") && !PM_RESERVED.has(s);

// --- who is signed in (Cloudflare Access JWT, checked here too) ---
let PM_CERTS = null;
function b64u(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
async function pmUser(request, env) {
  const team = env.ACCESS_TEAM; // e.g. "southbayca.cloudflareaccess.com"
  if (!team) return { err: "setup" };
  const cookie = (request.headers.get("cookie") || "").match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  const tok = request.headers.get("cf-access-jwt-assertion") || (cookie && cookie[1]);
  if (!tok) return { err: "signin" };
  try {
    const [h, p, sig] = tok.split("."), head = JSON.parse(new TextDecoder().decode(b64u(h))), pay = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (!PM_CERTS || PM_CERTS.at < Date.now() - 3600e3) PM_CERTS = { at: Date.now(), keys: (await (await fetch("https://" + team + "/cdn-cgi/access/certs")).json()).keys };
    const jwk = PM_CERTS.keys.find((k) => k.kid === head.kid);
    if (!jwk) return { err: "signin" };
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(sig), new TextEncoder().encode(h + "." + p)))) return { err: "signin" };
    if (pay.iss !== "https://" + team || !(pay.exp * 1000 > Date.now())) return { err: "signin" };
    if (env.ACCESS_AUD && ![].concat(pay.aud).includes(env.ACCESS_AUD)) return { err: "signin" };
    const email = String(pay.email || "").toLowerCase();
    if (!email.endsWith("@" + PM_DOMAIN)) return { err: "domain", email };
    return { email, aud: [].concat(pay.aud)[0] };
  } catch (e) { return { err: "signin" }; }
}

async function pmDb(env) {
  if (!env.ACCDB) throw new Error("not set up");
  if (!pmDb.ok) {
    await env.ACCDB.batch([
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS pm_pages (slug TEXT PRIMARY KEY, owner TEXT NOT NULL, edit_hash TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)"),
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS pm_resp (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT, data TEXT NOT NULL)"),
      env.ACCDB.prepare("CREATE TABLE IF NOT EXISTS pm_imgs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, at INTEGER NOT NULL, bytes INTEGER)"),
    ]);
    pmDb.ok = true;
  }
  return env.ACCDB;
}

// --- page content: cleaned on the way in, so the renderer can trust it ---
const pmStr = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, n);
const pmImgId = (x) => /^[a-z0-9]{16}$/.test(String(x || "")) ? String(x) : null;
function pmUrl(u) {
  u = pmStr(u, 500).trim();
  if (/^(mailto:|tel:|sms:)/i.test(u)) return u;
  if (!/^https?:\/\//i.test(u) && /^[\w-]+(\.[\w-]+)+/.test(u)) u = "https://" + u;
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (e) { return ""; }
}
function pmClean(o) {
  const page = { title: pmStr(o.title, 100).trim(), style: CD_STYLES[o.style] ? o.style : "midnight", cover: pmImgId(o.cover), blocks: [] };
  for (const b of (Array.isArray(o.blocks) ? o.blocks : []).slice(0, 40)) {
    if (b.t === "text") page.blocks.push({ t: "text", h: pmStr(b.h, 120), body: pmStr(b.body, 8000) });
    else if (b.t === "photos") { const imgs = (Array.isArray(b.imgs) ? b.imgs : []).map(pmImgId).filter(Boolean).slice(0, 24); if (imgs.length) page.blocks.push({ t: "photos", imgs, cap: pmStr(b.cap, 300) }); }
    else if (b.t === "button") { const url = pmUrl(b.url); if (url) page.blocks.push({ t: "button", label: pmStr(b.label, 60) || "Open", url }); }
    else if (b.t === "countdown") { const at = Math.round(+b.at); if (at > Date.UTC(2000, 0, 1) && at < Date.UTC(2200, 0, 1)) page.blocks.push({ t: "countdown", at, z: CD_ZONES.includes(b.z) ? b.z : "America/Los_Angeles", label: pmStr(b.label, 80) }); }
    else if (b.t === "form") page.blocks.push({ t: "form", kind: b.kind === "rsvp" ? "rsvp" : "contact", h: pmStr(b.h, 120), btn: pmStr(b.btn, 40) });
    else if (b.t === "map") { const q = pmStr(b.q, 200).trim(); if (q) page.blocks.push({ t: "map", q }); }
  }
  return page;
}

// --- public page ---
function pmInline(s) { // escaped text with **bold** and bare links
  return cdEsc(s).replace(/\*\*([^*\n]{1,200})\*\*/g, "<b>$1</b>")
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, (m) => '<a href="' + m + '" target="_blank" rel="noopener">' + m.replace(/^https?:\/\//, "") + "</a>");
}
function pmPara(s) { return s.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => "<p>" + pmInline(p).replace(/\n/g, "<br>") + "</p>").join(""); }
function pmWhen(at, z) { return cdWhen({ t: at, z }); }

function pmRender(slug, pg, nonce) {
  const st = CD_STYLES[pg.style] || CD_STYLES.midnight;
  const firstText = (pg.blocks.find((b) => b.t === "text") || {}).body || "";
  const desc = firstText.replace(/\*\*/g, "").replace(/\s+/g, " ").trim().slice(0, 180);
  const img = (id, cls, alt) => '<img class="' + cls + '" src="/pmimg/' + id + '" alt="' + cdEsc(alt || "") + '" loading="lazy">';
  let cds = 0, html = "";
  for (const b of pg.blocks) {
    if (b.t === "text") html += '<section class="tx">' + (b.h ? "<h2>" + cdEsc(b.h) + "</h2>" : "") + pmPara(b.body) + "</section>";
    else if (b.t === "photos") html += '<section class="ph' + (b.imgs.length === 1 ? " one" : "") + '"><div class="grid">' +
      b.imgs.map((id) => '<a href="/pmimg/' + id + '" target="_blank">' + img(id, "", b.cap) + "</a>").join("") + "</div>" + (b.cap ? '<p class="cap">' + cdEsc(b.cap) + "</p>" : "") + "</section>";
    else if (b.t === "button") html += '<section><a class="btn" href="' + cdEsc(b.url) + '" target="_blank" rel="noopener">' + cdEsc(b.label) + "</a></section>";
    else if (b.t === "map") html += '<section><a class="btn sec" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(b.q) + '" target="_blank" rel="noopener">📍 ' + cdEsc(b.q) + "</a></section>";
    else if (b.t === "countdown") {
      const i = cds++;
      html += '<section class="cd" data-at="' + b.at + '">' + (b.label ? "<h2>" + cdEsc(b.label) + "</h2>" : "") + '<div class="row">' +
        ["Days", "Hours", "Minutes", "Seconds"].map((l, k) => '<div class="b"><span class="n" data-k="' + k + '">--</span><span class="l">' + l + "</span></div>").join("") +
        '</div><p class="f">' + cdEsc(pmWhen(b.at, b.z)) + "</p></section>";
    } else if (b.t === "form") {
      const rsvp = b.kind === "rsvp";
      html += '<section class="fm"><h2>' + cdEsc(b.h || (rsvp ? "RSVP" : "Get in touch")) + '</h2><form data-kind="' + b.kind + '">' +
        '<label>Name<input name="name" required maxlength="80" autocomplete="name"></label>' +
        '<label>Email<input name="email" type="email" maxlength="120" autocomplete="email"' + (rsvp ? "" : " required") + "></label>" +
        (rsvp ? '<label>Will you be there?<select name="attending" required><option value="">Choose…</option><option>Yes</option><option>No</option><option>Maybe</option></select></label>' +
          '<label>How many in your party?<input name="guests" type="number" min="1" max="50" value="1" inputmode="numeric"></label>' +
          '<label>Note (optional)<textarea name="message" rows="3" maxlength="1000"></textarea></label>'
          : '<label>Phone (optional)<input name="phone" type="tel" maxlength="30" autocomplete="tel"></label><label>Message<textarea name="message" rows="4" required maxlength="2000"></textarea></label>') +
        '<input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
        '<button type="submit">' + cdEsc(b.btn || (rsvp ? "Send RSVP" : "Send")) + '</button><p class="msg" role="status"></p></form></section>';
    }
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${cdEsc(pg.title || slug)}</title><meta name="robots" content="noindex">
<meta property="og:title" content="${cdEsc(pg.title || slug)}">${desc ? `<meta name="description" content="${cdEsc(desc)}"><meta property="og:description" content="${cdEsc(desc)}">` : ""}
${pg.cover ? `<meta property="og:image" content="https://${PM_HOST}/pmimg/${pg.cover}">` : ""}
<style nonce="${nonce}">
:root{--card:${st[0]};--box:${st[1]};--num:${st[2]};--acc:${st[3]};--fg:${st[4]};--mut:${st[5]}}
*{box-sizing:border-box}html,body{margin:0}
body{background:var(--card);color:var(--fg);font:17px/1.6 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.cover{width:100%;max-height:52vh;object-fit:cover;display:block}
main{max-width:680px;margin:0 auto;padding:28px 16px 48px}
h1{font-size:clamp(1.8rem,7vw,2.6rem);line-height:1.15;margin:0 0 18px;overflow-wrap:anywhere}
h2{font-size:1.25rem;line-height:1.25;margin:0 0 10px}
section{margin:0 0 28px}p{margin:0 0 12px}a{color:var(--acc)}
.ph .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.ph.one .grid{grid-template-columns:1fr}
.ph img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;display:block;background:var(--box)}.ph.one img{aspect-ratio:auto;max-height:80vh;object-fit:contain}
.cap{color:var(--mut);font-size:.9rem;margin-top:8px}
.btn{display:block;text-align:center;background:var(--acc);color:var(--card);text-decoration:none;font-weight:700;padding:14px 18px;border-radius:12px}
.btn.sec{background:var(--box);color:var(--fg);font-weight:600}
.cd{text-align:center}.cd .row{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cd .b{background:var(--box);border-radius:12px;padding:14px 2px 10px}.cd .n{display:block;color:var(--num);font-weight:800;font-size:clamp(1.6rem,9vw,2.8rem);line-height:1;font-variant-numeric:tabular-nums}
.cd .l{display:block;margin-top:6px;color:var(--acc);font-size:.66rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase}.cd .f{color:var(--mut);font-size:.9rem;margin-top:10px}
.fm form{background:var(--box);border-radius:14px;padding:16px;display:grid;gap:12px}
.fm label{display:grid;gap:4px;font-size:.88rem;color:var(--mut)}
.fm input,.fm select,.fm textarea{font:inherit;font-size:16px;color:var(--fg);background:var(--card);border:1px solid color-mix(in srgb,var(--mut) 40%,transparent);border-radius:10px;padding:10px 12px;width:100%}
.fm button{font:inherit;font-weight:700;border:0;border-radius:10px;padding:13px;background:var(--acc);color:var(--card);cursor:pointer}
.fm .msg{margin:0;font-size:.95rem}.hp{position:absolute;left:-9999px;width:1px;height:1px}
footer{text-align:center;color:var(--mut);font-size:.75rem;padding:0 16px 28px}
</style></head><body>
${pg.cover ? `<img class="cover" src="/pmimg/${pg.cover}" alt="">` : ""}
<main><h1>${cdEsc(pg.title || slug)}</h1>${html}</main>
<footer>${PM_HOST}/site-${cdEsc(slug)}</footer>
<script nonce="${nonce}">(function(){
var cds=[].slice.call(document.querySelectorAll(".cd[data-at]"));
function tick(){cds.forEach(function(c){var s=Math.max(0,Math.floor((+c.dataset.at-Date.now())/1000)),d=Math.floor(s/86400);s-=d*86400;var h=Math.floor(s/3600);s-=h*3600;var m=Math.floor(s/60);s-=m*60;
[d,h,m,s].forEach(function(v,k){c.querySelector('[data-k="'+k+'"]').textContent=(v<10?"0":"")+v})});if(cds.length)setTimeout(tick,1000-Date.now()%1000+5)}tick();
[].forEach.call(document.querySelectorAll(".fm form"),function(f){f.addEventListener("submit",function(e){e.preventDefault();var m=f.querySelector(".msg"),b=f.querySelector("button"),d={kind:f.dataset.kind};
[].forEach.call(f.elements,function(x){if(x.name)d[x.name]=x.value});b.disabled=true;m.textContent="Sending…";
fetch(location.pathname.replace(/\\/$/,"")+"/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(d)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||"Couldn't send");
f.reset();m.textContent=d.kind==="rsvp"?"Thanks! Your RSVP is in.":"Thanks! Your message was sent."})}).catch(function(x){m.textContent=x.message||"Couldn't send. Try again."}).then(function(){b.disabled=false})})});
})();</script></body></html>`;
}

const pmJson = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...COMMON, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// Public side: southbayca.org/site-<name>, its form endpoint, and photos (any host).
async function pmPublic(request, env, url, pathname) {
  const im = pathname.match(/^\/pmimg\/([a-z0-9]{16})$/);
  if (im) {
    const v = env.ACC && (await env.ACC.get("pmimg:" + im[1], { type: "arrayBuffer" }));
    if (!v) return new Response("Not found", { status: 404 });
    return new Response(v, { headers: { ...COMMON, "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
  }
  const m = pathname.match(/^\/site-([a-z0-9-]{3,40})(\/send)?\/?$/);
  if (!m) return null;
  const D = await pmDb(env);
  const row = await D.prepare("SELECT data FROM pm_pages WHERE slug = ?").bind(m[1]).first();
  if (m[2]) {
    if (request.method !== "POST") return pmJson({ error: "Not allowed" }, 405);
    if (!row) return pmJson({ error: "This page is gone." }, 404);
    const o = request.headers.get("origin");
    if (o && o !== url.origin) return pmJson({ error: "forbidden" }, 403);
    let d; try { d = await request.json(); } catch (e) { return pmJson({ error: "Bad request" }, 400); }
    if (d.website) return pmJson({ ok: true }); // a bot filled the hidden box
    const pg = JSON.parse(row.data), kind = d.kind === "rsvp" ? "rsvp" : "contact";
    if (!pg.blocks.some((b) => b.t === "form" && b.kind === kind)) return pmJson({ error: "Bad request" }, 400);
    const rec = { name: pmStr(d.name, 80).trim(), email: pmStr(d.email, 120).trim(), phone: pmStr(d.phone, 30).trim(), message: pmStr(d.message, 2000).trim() };
    if (kind === "rsvp") { rec.attending = ["Yes", "No", "Maybe"].includes(d.attending) ? d.attending : ""; rec.guests = Math.max(1, Math.min(50, Math.round(+d.guests) || 1)); }
    if (!rec.name || (kind === "contact" && !rec.message) || (kind === "rsvp" && !rec.attending)) return pmJson({ error: "Please fill in the required boxes." }, 400);
    if (await limited(request, env, "pmsend", 30)) return pmJson({ error: "Too many messages today. Try again tomorrow." }, 429);
    await D.prepare("INSERT INTO pm_resp (slug, at, kind, data) VALUES (?, ?, ?, ?)").bind(m[1], Date.now(), kind, JSON.stringify(rec)).run();
    return pmJson({ ok: true });
  }
  if (!row) return new Response(pmMissing(m[1]), { status: 404, headers: { ...COMMON, "content-type": "text/html; charset=utf-8" } });
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return new Response(pmRender(m[1], JSON.parse(row.data), nonce), {
    headers: { ...COMMON, "content-type": "text/html; charset=utf-8", "cache-control": "no-cache",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` },
  });
}
function pmMissing(slug) {
  return '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found</title><body style="font:17px system-ui;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;min-height:90vh;margin:0;text-align:center;padding:16px"><div><h1 style="font-size:1.4rem">There\'s no page here</h1><p style="color:#94a3b8">southbayca.org/site-' + cdEsc(slug) + " hasn't been made, or it was taken down.</p></div>";
}

// Builder API: tools.southbayca.org/pm/api/... (behind Access)
async function pmApi(request, env, url, pathname, user) {
  const D = await pmDb(env), me = user.email;
  const o = request.headers.get("origin");
  if (request.method !== "GET" && o && o !== url.origin) return pmJson({ error: "forbidden" }, 403);
  if (pathname === "/pm/api/me") return pmJson({ email: me, aud: user.aud });
  if (pathname === "/pm/api/pages") {
    const r = await D.prepare("SELECT p.slug, p.data, p.updated, (SELECT COUNT(*) FROM pm_resp r WHERE r.slug = p.slug) AS n FROM pm_pages p WHERE p.owner = ? ORDER BY p.updated DESC").bind(me).all();
    return pmJson({ pages: r.results.map((x) => ({ slug: x.slug, title: JSON.parse(x.data).title, updated: x.updated, responses: x.n })) });
  }
  if (pathname === "/pm/api/check") {
    const s = (url.searchParams.get("slug") || "").toLowerCase();
    if (!pmSlugOk(s)) return pmJson({ ok: false, why: "Use 3 to 40 letters, numbers or dashes." });
    const row = await D.prepare("SELECT owner FROM pm_pages WHERE slug = ?").bind(s).first();
    return pmJson({ ok: !row || row.owner === me, why: row && row.owner !== me ? "That name is taken." : "" });
  }
  if (pathname === "/pm/api/img" && request.method === "POST") {
    const buf = await request.arrayBuffer();
    if (buf.byteLength < 200 || buf.byteLength > 4e6) return pmJson({ error: "That photo is too big." }, 400);
    const u = new Uint8Array(buf);
    if (!(u[0] === 0xff && u[1] === 0xd8)) return pmJson({ error: "Photos only." }, 400);
    if (await limited(request, env, "pmimg:" + me, 400)) return pmJson({ error: "That's a lot of photos today." }, 429);
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
    await env.ACC.put("pmimg:" + id, buf);
    await D.prepare("INSERT INTO pm_imgs (id, owner, at, bytes) VALUES (?, ?, ?, ?)").bind(id, me, Date.now(), buf.byteLength).run();
    return pmJson({ id });
  }
  const pm = pathname.match(/^\/pm\/api\/page\/([a-z0-9-]{3,40})(\/responses)?$/);
  if (!pm) return pmJson({ error: "Not found" }, 404);
  const slug = pm[1], row = await D.prepare("SELECT * FROM pm_pages WHERE slug = ?").bind(slug).first();
  const key = request.headers.get("x-edit-key") || "";
  const mayEdit = row && (row.owner === me || (key && (await sha(key)) === row.edit_hash));
  if (pm[2]) {
    if (!mayEdit) return pmJson({ error: "Not yours" }, 403);
    if (request.method === "DELETE") { await D.prepare("DELETE FROM pm_resp WHERE slug = ?").bind(slug).run(); return pmJson({ ok: true }); }
    const r = await D.prepare("SELECT at, kind, data FROM pm_resp WHERE slug = ? ORDER BY at DESC LIMIT 1000").bind(slug).all();
    return pmJson({ responses: r.results.map((x) => ({ at: x.at, kind: x.kind, ...JSON.parse(x.data) })) });
  }
  if (request.method === "GET") {
    if (!row) return pmJson({ error: "Not found" }, 404);
    if (!mayEdit) return pmJson({ error: "You need the edit link for this page." }, 403);
    return pmJson({ slug, page: JSON.parse(row.data), owner: row.owner, mine: row.owner === me });
  }
  if (request.method === "DELETE") {
    if (!mayEdit || row.owner !== me) return pmJson({ error: "Only the person who made it can delete it." }, 403);
    await D.batch([D.prepare("DELETE FROM pm_pages WHERE slug = ?").bind(slug), D.prepare("DELETE FROM pm_resp WHERE slug = ?").bind(slug)]);
    return pmJson({ ok: true });
  }
  if (request.method === "PUT") {
    if (!pmSlugOk(slug)) return pmJson({ error: "Use 3 to 40 letters, numbers or dashes for the address." }, 400);
    if (row && !mayEdit) return pmJson({ error: "That name is taken." }, 409);
    let body; try { body = await request.json(); } catch (e) { return pmJson({ error: "Bad request" }, 400); }
    const page = pmClean(body);
    if (!page.title) return pmJson({ error: "Give the page a title." }, 400);
    const now = Date.now();
    if (row) {
      await D.prepare("UPDATE pm_pages SET data = ?, updated = ? WHERE slug = ?").bind(JSON.stringify(page), now, slug).run();
      return pmJson({ ok: true, slug });
    }
    if (await limited(request, env, "pmnew:" + me, 30)) return pmJson({ error: "That's a lot of new pages today." }, 429);
    const editKey = rid(18);
    await D.prepare("INSERT INTO pm_pages (slug, owner, edit_hash, data, created, updated) VALUES (?, ?, ?, ?, ?, ?)").bind(slug, me, await sha(editKey), JSON.stringify(page), now, now).run();
    return pmJson({ ok: true, slug, editKey });
  }
  return pmJson({ error: "Not allowed" }, 405);
}

async function pmBuilder(request, env, url, pathname) {
  const user = await pmUser(request, env);
  const isApi = pathname.startsWith("/pm/api/");
  if (user.err) {
    const msg = user.err === "domain" ? "Page Maker is for @southbayca.org accounts. You're signed in as " + user.email + "."
      : user.err === "setup" ? "Page Maker isn't switched on yet." : "Please sign in with your @southbayca.org email.";
    if (isApi) return pmJson({ error: msg }, user.err === "setup" ? 503 : 401);
    return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page Maker</title><body style="font:17px system-ui;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;min-height:90vh;margin:0;padding:16px;text-align:center"><div><h1 style="font-size:1.3rem">Page Maker</h1><p>' + cdEsc(msg) + '</p><p><a style="color:#38bdf8" href="/cdn-cgi/access/logout">Sign in with a different email</a></p></div>',
      { status: 403, headers: { ...COMMON, "content-type": "text/html; charset=utf-8" } });
  }
  if (isApi) { try { return await pmApi(request, env, url, pathname, user); } catch (e) { return pmJson({ error: "Something went wrong. Try again." }, 500); } }
  if (pathname !== "/pm" && pathname !== "/pm/") return new Response("Not found", { status: 404 });
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return new Response(PM_PAGE.replaceAll("__NONCE__", nonce).replace("__ME__", cdEsc(user.email)).replace("__STYLES__", () => JSON.stringify(CD_STYLES)), {
    headers: { ...COMMON, "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` },
  });
}

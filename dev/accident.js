// Accident Exchange
// The toolbox user starts an exchange and shows one QR code (/j/<id>). Everyone scans it and fills in
// their OWN info on their OWN phone; it saves to the server as they go. The person who started it sees
// only a short roster (who's in, who's done), then closes it out. That locks the record and the same
// link turns into the full packet (review + PDF) for everyone. After that, people can only add
// addendums (updated insurance, more photos), stamped with their name and the time. Nothing is deleted.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var root = $("acc");
  if (!root) return;

  // ---------- small helpers ----------
  function ls(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function btn(txt, cls, fn) { var b = el("button", cls, txt); b.type = "button"; b.addEventListener("click", fn); return b; }
  function get(o, path) { return path.split(".").reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
  function set(o, path, v) { var p = path.split("."), last = p.pop(); p.reduce(function (a, k) { return a[k]; }, o)[last] = v; }
  function toast(t) { var x = $("toast"); x.textContent = t; x.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(function () { x.classList.remove("show"); x.textContent = "Copied"; }, 3000); }
  function busy(on, msg) { $("acc-busy").classList.toggle("show", !!on); $("acc-busy-t").textContent = msg || "Working..."; }
  function nowLocal() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function fmtWhen(w) { if (!w) return ""; var d = new Date(w + "Z"); return isNaN(d) ? w : d.toLocaleString("en-US", { timeZone: "UTC", dateStyle: "full", timeStyle: "short" }); }
  function fmtTs(t) { return new Date(t).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }); }
  function pickFiles(multiple, camera) {
    return new Promise(function (res) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = "image/*"; inp.hidden = true;
      if (multiple) inp.multiple = true;
      if (camera) inp.capture = "environment";
      inp.onchange = function () { res(Array.prototype.slice.call(inp.files || [])); inp.remove(); };
      document.body.appendChild(inp); inp.click();
    });
  }
  function jpeg(canvas, max, q) {
    var s = Math.min(1, max / Math.max(canvas.width, canvas.height)), c = canvas;
    if (s < 1) { c = document.createElement("canvas"); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s); c.getContext("2d").drawImage(canvas, 0, 0, c.width, c.height); }
    return c.toDataURL("image/jpeg", q || 0.8);
  }
  function api(path, body) {
    return fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {})
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ("Error " + r.status)); e.j = j; throw e; } return j; }); });
  }
  function aiRead(kind, canvas) { return api("/api/acc/read", { kind: kind, image: jpeg(canvas, 1600, 0.85).split(",")[1] }); }
  function qs(o) { return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + "=" + encodeURIComponent(o[k]); }).join("&"); }

  // ---------- state ----------
  var m = location.pathname.match(/^\/j\/([A-Za-z0-9_-]{16})$/);
  var CID = m ? m[1] : null;
  var C = CID ? ls("acc-c:" + CID) : null; // this phone's pass for the exchange: { pid, secret, key (only the starter) }
  var INFO = null, ME = null, PHOTOS = [], timers = [];
  function link() { return location.origin + "/j/" + CID; }
  function remember(id) { var l = (ls("acc-list") || []).filter(function (x) { return x.id !== id; }); l.unshift({ id: id, at: Date.now() }); ls("acc-list", l.slice(0, 15)); }
  function stopTimers() { timers.forEach(clearInterval); timers = []; }
  function visible() { return !$("v-accident").classList.contains("hidden"); }

  function blankParty() {
    return { role: "driver", name: "", dl: "", dlState: "", dob: "", street: "", csz: "", phone: "", email: "", own: "",
      owner: { name: "", street: "", csz: "", phone: "" },
      veh: { vin: "", year: "", make: "", model: "", color: "", plate: "", plateState: "", regExp: "" },
      ins: { co: "", policy: "", phone: "", exp: "" } };
  }
  function norm(p) { var b = blankParty(); p = p || {}; Object.keys(b).forEach(function (k) { if (p[k] == null) p[k] = b[k]; else if (typeof b[k] === "object") Object.keys(b[k]).forEach(function (j) { if (p[k][j] == null) p[k][j] = b[k][j]; }); }); return p; }
  // What California requires drivers to exchange (VC 16025); same check as the server.
  function missing(p) {
    var x = [];
    if (!p.name) x.push("name");
    if (p.role === "driver") {
      if (!p.street) x.push("street"); if (!p.csz) x.push("csz");
      if (!p.dl) x.push("dl"); if (!p.veh.plate) x.push("veh.plate");
      if (!p.ins.co) x.push("ins.co"); if (!p.ins.policy) x.push("ins.policy");
      if (!p.own) x.push("own");
      if (p.own === "other") { if (!p.owner.name) x.push("owner.name"); if (!p.owner.street) x.push("owner.street"); if (!p.owner.csz) x.push("owner.csz"); }
    } else if (!p.phone && !p.street) x.push("phone");
    return x;
  }

  // ---------- reading: license / VIN barcodes on the phone, insurance card on the phone, others by Gemini ----------
  function parseAAMVA(raw) {
    var t = String(raw || "");
    if (!/ANSI|AAMVA|\bDAQ|DCS|DAA/.test(t)) return null;
    var f = {}, mm, re = /(?:^|[\n\r\x1e]|DL|ID)(DAQ|DCS|DAC|DAD|DCT|DAA|DAG|DAI|DAJ|DAK|DBB)([^\n\r\x1e]*)/g;
    while ((mm = re.exec(t))) if (!(mm[1] in f)) f[mm[1]] = mm[2].trim();
    if (!f.DAQ && !f.DCS && !f.DAA) return null;
    var last = f.DCS || "", first = f.DAC || "", middle = f.DAD || "";
    if (!first && f.DCT) { var p = f.DCT.split(/[ ,]+/); first = p[0]; middle = p[1] || ""; }
    if (!last && f.DAA) { var q = f.DAA.split(/,/); last = q[0] || ""; first = q[1] || first; middle = q[2] || middle; }
    if (middle === "NONE") middle = "";
    var zip = (f.DAK || "").replace(/\D/g, "").slice(0, 5), dob = (f.DBB || "").replace(/\D/g, ""), d = "";
    if (dob.length === 8) d = +dob.slice(0, 4) > 1900 ? dob.slice(4, 6) + "/" + dob.slice(6, 8) + "/" + dob.slice(0, 4) : dob.slice(0, 2) + "/" + dob.slice(2, 4) + "/" + dob.slice(4, 8);
    return { name: [first, middle, last].filter(Boolean).join(" ").toUpperCase(), dl: (f.DAQ || "").replace(/\s/g, ""), dlState: (f.DAJ || "").toUpperCase().slice(0, 2),
      street: (f.DAG || "").toUpperCase(), csz: [f.DAI, [f.DAJ, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ").toUpperCase(), dob: d };
  }
  function fill(o, x) { Object.keys(x).forEach(function (k) { if (x[k]) o[k] = x[k]; }); }
  var INS_LIST = ["STATE FARM", "GEICO", "PROGRESSIVE", "ALLSTATE", "FARMERS", "MERCURY", "USAA", "AAA", "WAWANESA",
    "LIBERTY MUTUAL", "NATIONWIDE", "TRAVELERS", "INFINITY", "KEMPER", "BRISTOL WEST", "21ST CENTURY", "THE GENERAL",
    "DAIRYLAND", "SAFECO", "AMICA", "THE HARTFORD", "CALIFORNIA CASUALTY", "ROOT"];
  var DROP = /\b(THE|INSURANCE|INS|INSURANCE COMPANY|CO|COMPANY|COMPANIES|INC|INCORPORATED|CORP|CORPORATION|GROUP|LLC|EXCHANGE|AUTO|AUTOMOBILE|MUTUAL AUTOMOBILE|OF CALIFORNIA|CA)\b/g;
  function insKey(s) { var k = String(s || "").toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9 ]+/g, " ").replace(DROP, " ").replace(/\s+/g, ""); return k || String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, ""); }
  function snapInsurer(raw) {
    var k = insKey(raw); if (!k) return "";
    var hit = INS_LIST.find(function (n) { return insKey(n) === k; }); if (hit) return hit;
    if (/AUTO(MOBILE)?\s*CLUB|\bCSAA\b/.test(String(raw).toUpperCase())) return "AAA";
    return INS_LIST.filter(function (n) { return insKey(n).length >= 4 && k.indexOf(insKey(n)) === 0; }).sort(function (a, b) { return insKey(b).length - insKey(a).length; })[0] || "";
  }
  var STOP = /^(EFF|EFFECTIVE|EXP|EXPIRES|EXPIRATION|DATE|DATES|PERIOD|TERM|FROM|THRU|THROUGH|TO|VIN|VEH|VEHICLE|YEAR|YR|MAKE|MODEL|NAIC|AGENT|AGENCY|INSURED|NAMED|ISSUED|COMPANY|CO|GROUP|PHONE|CLAIMS)\b/;
  function parseInsCard(text) { // from PoliceDoc's 555
    var lines = String(text || "").toUpperCase().split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean);
    var company = "";
    for (var n = 0; n < lines.length && !company; n++) company = snapInsurer(lines[n]);
    if (!company) { var flat = insKey(lines.join(" ")); company = INS_LIST.slice().sort(function (a, b) { return insKey(b).length - insKey(a).length; }).find(function (x) { return insKey(x).length >= 3 && flat.indexOf(insKey(x)) >= 0; }) || ""; }
    var tok = function (l) { return (l.match(/\b[A-Z0-9][A-Z0-9-]{4,24}\b/g) || []).filter(function (t) { return (t.match(/\d/g) || []).length >= 5 && !/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(t); }); };
    var whole = function (t) {
      var out = [];
      for (var w of String(t).split(/\s+/)) {
        if (!w) continue;
        if (out.length && (STOP.test(w) || /^[A-Z]{3,}$/.test(w))) break;
        if (/^\d{1,4}[/.]\d{1,2}/.test(w) || /^\d{1,2}-\d{1,2}-\d{2,4}$/.test(w)) break;
        if (!/^[A-Z0-9-]+$/.test(w)) break;
        out.push(w); if (out.join(" ").length > 28) break;
      }
      var v = out.join(" "); return (v.match(/\d/g) || []).length >= 5 ? v : "";
    };
    var policy = "";
    lines.forEach(function (l, i) {
      if (policy || !/\bPOL(ICY)?\b|POLICY\s*(NO|NUMBER|#)/.test(l)) return;
      var after = l.replace(/.*?\bPOL(ICY)?\b\s*(NO\.?|NUMBER|#)?\s*[:#]?\s*/, "").trim();
      policy = whole(after) || tok(after)[0] || whole(lines[i + 1] || "") || tok(lines[i + 1] || "")[0] || "";
    });
    if (!policy) policy = lines.map(tok).reduce(function (a, b) { return a.concat(b); }, []).filter(function (t) { return !/^\d{5}(-\d{4})?$/.test(t); }).sort(function (a, b) { return b.length - a.length; })[0] || "";
    return { company: company, policy: policy.replace(/^-+|-+$/g, "") };
  }
  function lookupVin(p, after) {
    if (!AccScan.vinValid(p.veh.vin)) return;
    api("/api/acc/vin?v=" + p.veh.vin).then(function (j) { ["year", "make", "model"].forEach(function (k) { if (j[k] && !p.veh[k]) p.veh[k] = j[k]; }); after(); }).catch(function () {});
  }
  async function scanLicense(p, after) {
    var r = await AccScan.liveCode({ top: "Scan the barcode on the back of the license<small>Lay it flat and fill the band with the wide barcode. It reads by itself.</small>", accept: parseAAMVA });
    if (r && !r.fallback) { fill(p, r); after(); toast("License read"); return; }
    if (!r) return;
    var files = await pickFiles(false, true); if (!files.length) return;
    busy(true, "Reading the license...");
    try {
      var c = await AccScan.fileToCanvas(files[0]), hit = null;
      (await AccScan.barcodeTexts(c)).some(function (t) { hit = parseAAMVA(t); return hit; });
      if (!hit) hit = (await aiRead("license", c)).license || null;
      if (hit) { fill(p, hit); after(); toast("License read"); } else toast("Couldn't read that license. Type it in.");
    } catch (e) { toast(e.message || "Couldn't read that"); }
    busy(false);
  }
  async function scanVin(p, after) {
    var r = await AccScan.liveBarcode({ ai: function (c) { return aiRead("vin", c).then(function (j) { return j.vins && j.vins[0] ? { vin: j.vins[0], box: j.box } : null; }); } });
    var done = function (v) { p.veh.vin = v; after(); lookupVin(p, after); toast("VIN read"); };
    if (r && r.vin) return done(r.vin);
    if (!r) return;
    var files = await pickFiles(false, true); if (!files.length) return;
    busy(true, "Reading the VIN...");
    try {
      var c = await AccScan.fileToCanvas(files[0]), vin = null;
      (await AccScan.barcodeTexts(c)).some(function (t) { vin = AccScan.findVin(String(t).replace(/^I(?=[A-HJ-NPR-Z0-9]{17}$)/, "")); return vin; });
      if (!vin) { var j = await aiRead("vin", c); vin = j.vins && j.vins[0]; }
      if (vin) done(vin); else toast("Couldn't find a VIN in that photo");
    } catch (e) { toast(e.message || "Couldn't read that"); }
    busy(false);
  }
  async function scanIns(ins, after) { // on the phone, like the 555; Gemini only if nothing was recognized
    var c = null, files = null, live = await AccScan.liveCapture("Insurance card");
    if (!live) return;
    if (live.canvas) c = live.canvas; else { files = await pickFiles(false, false); if (!files.length) return; }
    busy(true, "Reading the card... the first time takes a few seconds");
    try {
      if (!c) c = await AccScan.fileToCanvas(files[0], 2600);
      var r = parseInsCard(await AccScan.readText(c));
      if (!r.company && !r.policy) { try { var x = (await aiRead("insurance", c)).insurance; if (x) r = { company: x.company, policy: x.policy, phone: x.phone, exp: x.expires }; } catch (e) { /* reader not set up */ } }
      if (r.company || r.policy) { fill(ins, { co: r.company, policy: r.policy, phone: r.phone, exp: r.exp }); after(); toast("Insurance read. Check it against the card."); }
      else toast("Couldn't read the card. Retake with the card filling the box, or type it in.");
    } catch (e) { toast("Couldn't read the card: " + (e.message || e)); }
    busy(false);
  }
  function sameName(a, b) { var k = function (s) { return String(s || "").toUpperCase().replace(/[^A-Z ]/g, "").split(/\s+/).filter(Boolean).sort().join(" "); }; return k(a) && k(a) === k(b); }
  async function photoRead(p, kind, after) {
    var files = await pickFiles(false, false); if (!files.length) return;
    busy(true, kind === "registration" ? "Reading the registration..." : "Reading the plate...");
    try {
      var c = await AccScan.fileToCanvas(files[0]), j = await aiRead(kind, c);
      if (kind === "plate" && j.plate) { fill(p.veh, { plate: j.plate, plateState: j.state }); toast("Plate read"); }
      else if (kind === "registration" && j.registration) {
        var x = j.registration;
        fill(p.veh, { plate: x.plate, plateState: x.state, regExp: x.expires });
        ["year", "make", "model"].forEach(function (k) { if (x[k] && !p.veh[k]) p.veh[k] = x[k]; });
        if (x.vin && AccScan.vinValid(x.vin) && !p.veh.vin) p.veh.vin = x.vin;
        if (x.owner) {
          if (p.name && sameName(x.owner, p.name)) p.own = "self";
          else if (p.name) { p.own = "other"; fill(p.owner, { name: x.owner, street: x.street, csz: x.csz }); }
          else fill(p.owner, { name: x.owner, street: x.street, csz: x.csz });
        }
        toast("Registration read");
      } else toast("Couldn't read that photo. Type it in.");
      after();
    } catch (e) { toast(e.message || "Couldn't read that"); }
    busy(false);
  }

  // ---------- purge countdown: shown to everyone on every exchange page ----------
  function purgeDate(exp) { return new Date(exp).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" }); }
  function left(exp) {
    var ms = Math.max(0, exp - Date.now()), d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), sec = Math.floor(ms % 6e4 / 1e3);
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return d + (d === 1 ? " day " : " days ") + pad(h) + ":" + pad(m) + ":" + pad(sec);
  }
  function countdown(exp) {
    var b = el("div", "apurge"), t = el("div", "apt"), w = el("div", "apw");
    b.appendChild(el("div", "apl", "Permanently deleted in"));
    b.appendChild(t);
    w.textContent = "On " + purgeDate(exp) + ", everything in this exchange (everyone's info, photos and addendums) is permanently deleted from the server and can't be recovered. Download the PDF to keep a copy.";
    b.appendChild(w);
    var tick = function () { t.textContent = exp > Date.now() ? left(exp) : "Deleted"; };
    tick(); timers.push(setInterval(tick, 1000));
    return b;
  }

  // ---------- map: OpenStreetMap tiles (through our worker) with a pin at the GPS spot ----------
  var MW = 640, MH = 320, MZ = 17;
  function drawMap(lat, lon) {
    return new Promise(function (res) {
      var c = document.createElement("canvas"); c.width = MW; c.height = MH;
      var g = c.getContext("2d"), n = 256 * Math.pow(2, MZ), r = lat * Math.PI / 180;
      var px = (lon + 180) / 360 * n, py = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
      var x0 = px - MW / 2, y0 = py - MH / 2, jobs = [];
      g.fillStyle = "#e5e3df"; g.fillRect(0, 0, MW, MH);
      for (var tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + MW) / 256); tx++) for (var ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + MH) / 256); ty++) (function (tx, ty) {
        jobs.push(new Promise(function (ok) { var im = new Image(); im.onload = function () { g.drawImage(im, Math.round(tx * 256 - x0), Math.round(ty * 256 - y0)); ok(); }; im.onerror = ok; im.src = "/api/acc/tile/" + MZ + "/" + tx + "/" + ty + ".png"; }));
      })(tx, ty);
      Promise.all(jobs).then(function () {
        var cx = MW / 2, cy = MH / 2; // pin: tip at the spot
        g.fillStyle = "rgba(0,0,0,.25)"; g.beginPath(); g.ellipse(cx, cy, 9, 3.5, 0, 0, 2 * Math.PI); g.fill();
        g.fillStyle = "#dc2626"; g.strokeStyle = "#fff"; g.lineWidth = 3;
        g.beginPath(); g.moveTo(cx, cy); g.bezierCurveTo(cx - 6, cy - 14, cx - 17, cy - 22, cx - 17, cy - 34); g.arc(cx, cy - 34, 17, Math.PI, 0); g.bezierCurveTo(cx + 17, cy - 22, cx + 6, cy - 14, cx, cy); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = "#fff"; g.beginPath(); g.arc(cx, cy - 34, 6, 0, 2 * Math.PI); g.fill();
        var t = "© OpenStreetMap contributors"; g.font = "13px system-ui, sans-serif"; var w = g.measureText(t).width + 10;
        g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(MW - w, MH - 20, w, 20); g.fillStyle = "#333"; g.fillText(t, MW - w + 5, MH - 6);
        res(c);
      });
    });
  }
  function mapsLink(lat, lon) { return /iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "https://maps.apple.com/?ll=" + lat + "," + lon + "&q=Accident%20location" : "https://www.google.com/maps/search/?api=1&query=" + lat + "," + lon; }
  function mapBlock(lat, lon) {
    var a = el("a", "amap"); a.href = mapsLink(lat, lon); a.target = "_blank"; a.rel = "noopener";
    var slot = el("div", "amapc"); a.appendChild(slot);
    a.appendChild(el("span", null, "Tap for directions · " + (+lat).toFixed(5) + ", " + (+lon).toFixed(5)));
    drawMap(+lat, +lon).then(function (c) { slot.appendChild(c); });
    return a;
  }

  // ---------- form pieces ----------
  var ROLES = { driver: "Driver", passenger: "Passenger", witness: "Witness" };
  function field(obj, path, label, opts, onInput) {
    opts = opts || {};
    var w = el("label", "af" + (opts.wide ? " wide" : "") + (opts.miss ? " miss" : "")), s = el("span", null, label + (opts.req ? " *" : ""));
    var inp = el("input"); inp.type = opts.type || "text";
    if (opts.mode) inp.inputMode = opts.mode;
    if (opts.cap) inp.autocapitalize = "characters";
    inp.value = get(obj, path) || "";
    inp.addEventListener("input", function () { set(obj, path, opts.cap ? inp.value.toUpperCase() : inp.value); onInput(); });
    if (opts.change) inp.addEventListener("change", opts.change);
    w.appendChild(s); w.appendChild(inp);
    return w;
  }
  function group(title, kids) { var g = el("div", "ag"); if (title) g.appendChild(el("h3", null, title)); var f = el("div", "agf"); kids.forEach(function (k) { if (k) f.appendChild(k); }); g.appendChild(f); return g; }

  // ---------- views ----------
  function clear() { stopTimers(); root.textContent = ""; }
  function msg(h, t) { clear(); var b = el("div", "ablock"); b.appendChild(el("h2", null, h)); if (t) b.appendChild(el("p", "ahint", t)); root.appendChild(b); return b; }

  // 1) In the toolbox (no link open): start one, or go back to one.
  function startView() {
    clear();
    var b = el("div", "ablock");
    b.appendChild(el("h2", null, "Been in an accident?"));
    b.appendChild(el("p", "ahint", "Start an exchange and show the QR code. Each person scans it and fills in their own license, vehicle and insurance info on their own phone. When everyone's done, you close it out and everyone gets the same packet, with photos, as a PDF."));
    b.appendChild(btn("Start an accident exchange", "abig", async function () {
      busy(true, "Starting...");
      try {
        var j = await api("/api/acc/start", { when: nowLocal() });
        ls("acc-c:" + j.id, { pid: j.pid, secret: j.secret, key: j.key }); remember(j.id);
        location.href = "/j/" + j.id;
      } catch (e) { busy(false); toast(e.message || "Couldn't start. Check your signal."); }
    }));
    root.appendChild(b);
    var list = (ls("acc-list") || []).filter(function (x) { return Date.now() - x.at < 90 * 864e5; });
    if (list.length) {
      var h = el("div", "ablock"); h.appendChild(el("h2", null, "Your exchanges"));
      list.forEach(function (x) { var a = el("a", "arow2", "Started " + fmtTs(x.at) + " · deleted " + new Date(x.at + 90 * 864e5).toLocaleDateString("en-US", { dateStyle: "medium" })); a.href = "/j/" + x.id; h.appendChild(a); });
      h.appendChild(el("p", "ahint", "Each one is permanently deleted 90 days after it was started."));
      root.appendChild(h);
    }
  }

  // 2) Open exchange: my own info (+ the roster and controls for whoever started it)
  var saveT = 0, saving = null, missOn = false;
  function saveSoon() { clearTimeout(saveT); ls("acc-d:" + CID, ME.party); saveT = setTimeout(function () { saveNow(false); }, 1000); }
  function saveNow(done) {
    clearTimeout(saveT);
    saving = api("/api/acc/save", { id: CID, pid: C.pid, secret: C.secret, party: ME.party, done: !!done })
      .then(function (j) { ME.done = !!j.done; $("acc-sync") && ($("acc-sync").textContent = "Saved"); return j; })
      .catch(function (e) { if (e.j && e.j.closed) return load(); if ($("acc-sync")) $("acc-sync").textContent = "Not saved yet: " + e.message; throw e; });
    return saving;
  }
  function formView() {
    clear();
    var p = ME.party, host = INFO.isHost;
    if (host) root.appendChild(hostPanel());
    else {
      var w = el("div", "ablock");
      w.appendChild(el("h2", null, INFO.hostName ? "Accident exchange with " + INFO.hostName : "Accident exchange"));
      w.appendChild(el("p", "ahint", "Fill in your own info below. It saves as you go. Tap Done when you're finished. When it's closed out, the full packet with everyone's info shows up on this page."));
      root.appendChild(w);
    }
    root.appendChild(countdown(INFO.exp));
    if (ME.done) {
      var d = el("div", "ablock adone");
      d.appendChild(el("h2", null, "You're done ✓"));
      d.appendChild(el("p", "ahint", host ? "Your info is in. Watch the list above, and close it out when everyone's done." : "Your info is in. Keep this page; when it's closed out, the packet shows up here."));
      d.appendChild(btn("Change my info", "sec", function () { saveNow(false).then(load); }));
      root.appendChild(d);
      root.appendChild(photoBlock());
      if (!host) timers.push(setInterval(function () { if (visible()) poll(); }, 6000));
      return;
    }
    root.appendChild(myCard(p));
    root.appendChild(photoBlock());
    var sync = el("p", "ahint", "Saved"); sync.id = "acc-sync";
    root.appendChild(btn("Done: send my info", "abig", async function () {
      var miss = missing(p);
      if (miss.length) { missOn = true; formView(); toast("Fill in the boxes marked in red"); var f = root.querySelector(".miss"); if (f) f.scrollIntoView({ block: "center" }); return; }
      busy(true, "Sending...");
      try { await saveNow(true); missOn = false; busy(false); formView(); window.scrollTo(0, 0); } catch (e) { busy(false); toast(e.message); }
    }));
    root.appendChild(sync);
    if (!host) timers.push(setInterval(function () { if (visible()) poll(); }, 8000));
  }
  function myCard(p) {
    var c = el("div", "acard"), redraw = function () { saveSoon(); formView(); }, typed = function () { saveSoon(); };
    var miss = missOn ? missing(p) : [], M = function (k) { return miss.indexOf(k) >= 0; };
    var drv = p.role === "driver";
    var head = el("div", "ahead"); head.appendChild(el("b", null, "Your info"));
    var sel = el("select"); sel.setAttribute("aria-label", "I am a");
    Object.keys(ROLES).forEach(function (k) { var o = el("option", null, ROLES[k]); o.value = k; o.selected = p.role === k; sel.appendChild(o); });
    sel.addEventListener("change", function () { p.role = sel.value; redraw(); });
    head.appendChild(sel); c.appendChild(head);
    var acts = el("div", "aacts");
    acts.appendChild(btn("Scan license", "abtn", function () { scanLicense(p, redraw); }));
    if (drv) {
      acts.appendChild(btn("Insurance card", "abtn", function () { scanIns(p.ins, redraw); }));
      acts.appendChild(btn("Registration card", "abtn", function () { photoRead(p, "registration", redraw); }));
      acts.appendChild(btn("Scan VIN", "abtn", function () { scanVin(p, redraw); }));
      acts.appendChild(btn("Plate photo", "abtn", function () { photoRead(p, "plate", redraw); }));
    }
    c.appendChild(acts);
    var F = function (path, label, o) { o = o || {}; o.miss = M(path); return field(p, path, label, o, typed); };
    c.appendChild(group(null, [F("name", "Name", { wide: true, cap: true, req: true }), F("phone", "Phone", { type: "tel", req: !drv }), F("email", "Email", { type: "email" }),
      F("street", "Address", { wide: true, cap: true, req: drv }), F("csz", "City, state, ZIP", { wide: true, cap: true, req: drv }),
      F("dl", "License #", { cap: true, req: drv }), F("dlState", "State", { cap: true }), F("dob", "Date of birth", { mode: "numeric" })]));
    if (!drv) { c.appendChild(el("p", "ahint", "Passengers and witnesses: name, plus a phone number or address.")); return c; }
    c.appendChild(group("Vehicle", [F("veh.plate", "Plate", { cap: true, req: true }), F("veh.plateState", "State", { cap: true }),
      F("veh.year", "Year", { mode: "numeric" }), F("veh.make", "Make", { cap: true }), F("veh.model", "Model", { cap: true }), F("veh.color", "Color", { cap: true }),
      F("veh.vin", "VIN", { wide: true, cap: true, change: function () { lookupVin(p, redraw); } }), F("veh.regExp", "Registration expires")]));
    c.appendChild(group("Insurance", [F("ins.co", "Company", { wide: true, cap: true, req: true }), F("ins.policy", "Policy #", { cap: true, req: true }), F("ins.exp", "Expires"),
      F("ins.phone", "Claims phone", { type: "tel" })]));
    var og = el("div", "ag" + (M("own") ? " miss" : "")); og.appendChild(el("h3", null, "Who owns this vehicle? *"));
    var seg = el("div", "aseg");
    [["self", "I own it"], ["other", "Someone else owns it"]].forEach(function (x) {
      var b = btn(x[1], p.own === x[0] ? "on" : "sec", function () { p.own = x[0]; redraw(); });
      b.setAttribute("aria-pressed", p.own === x[0]); seg.appendChild(b);
    });
    og.appendChild(seg); c.appendChild(og);
    if (p.own === "other") c.appendChild(group("Registered owner", [F("owner.name", "Owner's name", { wide: true, cap: true, req: true }), F("owner.phone", "Owner's phone", { type: "tel" }),
      F("owner.street", "Owner's address", { wide: true, cap: true, req: true }), F("owner.csz", "City, state, ZIP", { wide: true, cap: true, req: true })]));
    var me = el("div", "aacts");
    me.appendChild(btn("Save as my info on this phone", "alink", function () { ls("acc-me", p); toast("Saved on this phone for next time"); }));
    if (ls("acc-me")) me.appendChild(btn("Fill in my saved info", "alink", function () { ME.party = norm(JSON.parse(JSON.stringify(ls("acc-me")))); redraw(); }));
    c.appendChild(me);
    return c;
  }
  // Photo squares: tap an empty one to take or pick photos (uploaded right away); tap one to see it.
  function photoBlock() {
    var b = el("div", "ablock");
    var h = el("h2", null, "Your photos "); h.appendChild(el("span", "ahint", PHOTOS.length ? PHOTOS.length + " of 20" : "Damage, plates, the scene")); b.appendChild(h);
    var g = el("div", "agrid");
    PHOTOS.forEach(function (k) {
      var s = el("button", "asq"); s.type = "button"; var im = el("img"); im.src = imgUrl(k); im.alt = "Your photo"; s.appendChild(im);
      s.addEventListener("click", function () { viewPhoto(imgUrl(k), function () { api("/api/acc/unphoto", { id: CID, pid: C.pid, secret: C.secret, k: k }).then(function () { PHOTOS = PHOTOS.filter(function (x) { return x !== k; }); formView(); }).catch(function (e) { toast(e.message); }); }); });
      g.appendChild(s);
    });
    var len = PHOTOS.length, empties = len >= 20 ? 0 : len < 6 ? 6 - len : Math.min(20 - len, 3 - len % 3);
    for (var i = 0; i < empties; i++) g.appendChild(addSquare(function () { addPhotos(); }));
    b.appendChild(g);
    b.appendChild(el("p", "ahint", "Tap a square to take a picture or pick from your photos. They're added to the packet with your name."));
    return b;
  }
  function addSquare(fn) {
    var e = el("button", "asq empty"); e.type = "button"; e.setAttribute("aria-label", "Add photos");
    e.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Add</span>';
    e.addEventListener("click", fn); return e;
  }
  async function addPhotos() {
    var files = await pickFiles(true, false); if (!files.length) return;
    var n = 0;
    for (var f of files) {
      if (PHOTOS.length >= 20) { toast("That's the limit of 20 photos"); break; }
      busy(true, "Uploading photo " + (++n) + " of " + files.length + "...");
      try { var c = await AccScan.fileToCanvas(f, 1600), j = await api("/api/acc/photo", { id: CID, pid: C.pid, secret: C.secret, image: jpeg(c, 1600, 0.78).split(",")[1] }); PHOTOS.push(j.k); }
      catch (e) { toast(e.message || "Couldn't upload that photo"); if (e.j && e.j.closed) { busy(false); return load(); } }
    }
    busy(false); formView();
  }
  function imgUrl(k) { return "/api/acc/img?" + qs({ id: CID, k: k }); }
  function viewPhoto(src, onRemove) {
    var mo = $("acc-pv"); $("acc-pv-img").src = src; mo.classList.add("show");
    $("acc-pv-del").classList.toggle("hidden", !onRemove);
    $("acc-pv-del").onclick = function () { mo.classList.remove("show"); if (onRemove) onRemove(); };
  }
  $("acc-pv-close").addEventListener("click", function () { $("acc-pv").classList.remove("show"); });

  // The starter's panel: QR, a short roster, when/where, close out.
  function hostPanel() {
    var b = el("div", "ablock");
    b.appendChild(el("h2", null, "Your accident exchange"));
    b.appendChild(btn("Show the QR code", "abig", showQR));
    b.appendChild(el("p", "ahint", "Each person scans it and fills in their own info. You'll see them here as they finish."));
    var r = el("div", "aroster"); r.id = "acc-roster"; b.appendChild(r); paintRoster();
    var inc = el("div", "agf");
    var save = function () { clearTimeout(save.t); save.t = setTimeout(function () { api("/api/acc/incident", { id: CID, key: C.key, when: INFO.when, where: INFO.where, report: INFO.report, lat: INFO.lat, lon: INFO.lon }).catch(function (e) { toast(e.message); }); }, 800); };
    var mapSlot = el("div"); var paintMap = function () { mapSlot.textContent = ""; if (INFO.lat != null && INFO.lon != null) mapSlot.appendChild(mapBlock(INFO.lat, INFO.lon)); };
    var wf = field(INFO, "when", "Date and time", { type: "datetime-local" }, save);
    var rf = field(INFO, "report", "Police report # (if any)", { cap: true }, save);
    inc.appendChild(wf); inc.appendChild(rf);
    var whereRow = el("div", "arow"); var wh = field(INFO, "where", "Location", { cap: true }, save);
    whereRow.appendChild(wh);
    whereRow.appendChild(btn("Use GPS", "sec", function () {
      if (!navigator.geolocation) return toast("Location isn't available");
      busy(true, "Finding where you are...");
      navigator.geolocation.getCurrentPosition(function (pos) {
        var la = pos.coords.latitude.toFixed(6), lo = pos.coords.longitude.toFixed(6);
        INFO.lat = +la; INFO.lon = +lo; paintMap();
        api("/api/acc/where?lat=" + la + "&lon=" + lo).then(function (j) { INFO.where = ((j.address || "") + " (" + la + ", " + lo + ")").toUpperCase(); }).catch(function () { INFO.where = la + ", " + lo; })
          .then(function () { busy(false); wh.querySelector("input").value = INFO.where; save(); });
      }, function () { busy(false); toast("Couldn't get your location"); }, { enableHighAccuracy: true, timeout: 15000 });
    }));
    var g = el("div", "ag"); g.appendChild(el("h3", null, "Where and when")); g.appendChild(whereRow); g.appendChild(mapSlot); paintMap(); g.appendChild(inc); b.appendChild(g);
    b.appendChild(btn("Close it out and make the packet", "abig warn", closeOut));
    b.appendChild(el("p", "ahint", "Closing locks everyone's info. After that, people can only add updated insurance or more photos, stamped with their name and the time."));
    timers.push(setInterval(function () { if (visible()) refreshRoster(); }, 5000));
    return b;
  }
  function paintRoster() {
    var r = $("acc-roster") || null; if (!r) return;
    var list = (INFO.roster || []).filter(function (x) { return x.me || x.name || x.done; }), waiting = (INFO.roster || []).length - list.length;
    var done = list.filter(function (x) { return x.done; }).length;
    r.textContent = "";
    r.appendChild(el("div", "arsum", list.length + (list.length === 1 ? " person" : " people") + " · " + done + " done" + (waiting ? " · " + waiting + " just scanned in" : "")));
    list.forEach(function (x) {
      var row = el("div", "arow3");
      row.appendChild(el("span", null, (x.name || "(no name yet)") + (x.me ? " (you)" : "") + (x.role ? " · " + ROLES[x.role] : "")));
      row.appendChild(el("b", x.done ? "ok" : "wait", x.done ? "Done ✓" : "Filling in"));
      r.appendChild(row);
    });
  }
  function refreshRoster() { api("/api/acc/info?" + qs({ id: CID, pid: C.pid, secret: C.secret, key: C.key })).then(function (j) { if (j.status !== "open") return load(); INFO.roster = j.roster; paintRoster(); }).catch(function () {}); }
  async function closeOut() {
    var notDone = (INFO.roster || []).filter(function (x) { return (x.name || x.me) && !x.done; }).length;
    if (!confirm((notDone ? notDone + (notDone === 1 ? " person hasn't" : " people haven't") + " tapped Done. " : "") + "Close it out now? Everyone's info locks and the packet is made. This can't be undone.")) return;
    busy(true, "Making the packet...");
    try { if (!ME.done && ME.party.name) await saveNow(false).catch(function () {}); await api("/api/acc/close", { id: CID, key: C.key }); busy(false); load(); }
    catch (e) { busy(false); toast(e.message); }
  }
  function showQR() {
    var q = qrcode(0, "M"); q.addData(link()); q.make();
    var n = q.getModuleCount(), mg = 4, S = n + 2 * mg, d = "";
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (q.isDark(y, x)) d += "M" + (x + mg) + " " + (y + mg) + "h1v1h-1z";
    $("acc-qr").innerHTML = '<svg viewBox="0 0 ' + S + " " + S + '" shape-rendering="crispEdges"><rect width="' + S + '" height="' + S + '" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
    $("acc-qr-url").textContent = link().replace(/^https?:\/\//, "");
    $("acc-qr-h").textContent = INFO.status === "open" ? "Have each person point their phone camera at this code. It opens a page where they fill in their own info." : "Scan to get the full packet with everyone's info and photos.";
    $("acc-qrm").classList.add("show");
  }
  $("acc-qr-close").addEventListener("click", function () { $("acc-qrm").classList.remove("show"); });
  $("acc-qr-send").addEventListener("click", function () {
    if (navigator.share) navigator.share({ title: "Accident info exchange", url: link() }).catch(function () {});
    else if (window.tbCopy) window.tbCopy(link());
  });

  // 3) Closed: the packet (same link for everyone), PDF, and addendums.
  var PK = null;
  function rows(p) {
    var v = p.veh || {}, n = p.ins || {}, o = p.owner || {}, r = [];
    var add = function (k, x) { if (x) r.push([k, x]); };
    add("Name", p.name); add("Phone", p.phone); add("Email", p.email); add("Address", [p.street, p.csz].filter(Boolean).join(", "));
    add("Driver license", [p.dl, p.dlState].filter(Boolean).join(" ")); add("Date of birth", p.dob);
    if (p.role === "driver") {
      add("Vehicle", [v.year, v.make, v.model, v.color].filter(Boolean).join(" ")); add("Plate", [v.plate, v.plateState].filter(Boolean).join(" "));
      add("VIN", v.vin); add("Registration expires", v.regExp);
      add("Insurance", n.co); add("Policy #", n.policy); add("Claims phone", n.phone); add("Policy expires", n.exp);
      add("Vehicle owner", p.own === "self" ? "Owned by the driver" : p.own === "other" ? o.name : "");
      if (p.own === "other") { add("Owner address", [o.street, o.csz].filter(Boolean).join(", ")); add("Owner phone", o.phone); }
    }
    return r;
  }
  function insRows(n) { var r = []; if (n.co) r.push(["Insurance", n.co]); if (n.policy) r.push(["Policy #", n.policy]); if (n.phone) r.push(["Claims phone", n.phone]); if (n.exp) r.push(["Policy expires", n.exp]); return r; }
  function table(r) { var t = el("table", "atbl"); r.forEach(function (x) { var tr = el("tr"); tr.appendChild(el("th", null, x[0])); tr.appendChild(el("td", null, x[1])); t.appendChild(tr); }); return t; }
  function thumbs(keys) { var g = el("div", "agrid"); keys.forEach(function (k) { var s = el("button", "asq"); s.type = "button"; var im = el("img"); im.src = imgUrl(k); im.alt = "Photo"; im.loading = "lazy"; s.appendChild(im); s.addEventListener("click", function () { viewPhoto(imgUrl(k)); }); g.appendChild(s); }); return g; }
  function packetView() {
    clear();
    var pk = PK.packet;
    var top = el("div", "ablock");
    top.appendChild(el("h2", null, "Accident information exchange"));
    top.appendChild(table([["When", fmtWhen(pk.when)], ["Where", pk.where], ["Police report #", pk.report], ["Closed out", fmtTs(pk.closed)]].filter(function (x) { return x[1]; })));
    if (pk.lat != null && pk.lon != null) top.appendChild(mapBlock(pk.lat, pk.lon));
    top.appendChild(btn("Download PDF", "abig", makePdf));
    if (INFO && INFO.isHost) top.appendChild(btn("Show the QR code", "sec abtn2", showQR));
    top.appendChild(el("p", "ahint", "This is the record everyone got. It can't be changed; later additions show below as addendums."));
    root.appendChild(top);
    root.appendChild(countdown(pk.exp));
    pk.people.forEach(function (x, i) {
      var b = el("div", "ablock");
      b.appendChild(el("h2", null, (i + 1) + ". " + ROLES[x.party.role] + ": " + (x.party.name || "(no name)") + (x.done ? "" : "  (didn't tap Done)")));
      b.appendChild(table(rows(x.party)));
      if (x.photos.length) { b.appendChild(el("h3", "ah3", "Photos from " + (x.party.name || "this person") + " (" + x.photos.length + ")")); b.appendChild(thumbs(x.photos)); }
      root.appendChild(b);
    });
    if (PK.addenda.length) {
      var a = el("div", "ablock"); a.appendChild(el("h2", null, "Addendums (added after closing)"));
      PK.addenda.forEach(function (x) {
        var d = el("div", "aadd2"); d.appendChild(el("b", null, "Added " + fmtTs(x.at) + " by " + (x.name || "someone in the exchange")));
        if (x.ins) d.appendChild(table(insRows(x.ins)));
        if (x.photos.length) d.appendChild(thumbs(x.photos));
        a.appendChild(d);
      });
      root.appendChild(a);
    }
    if (C) root.appendChild(addendumForm());
  }
  function addendumForm() {
    var b = el("div", "ablock"), ins = { co: "", policy: "", phone: "", exp: "" }, pend = [];
    b.appendChild(el("h2", null, "Add an addendum"));
    b.appendChild(el("p", "ahint", "Updated insurance or more photos. It's stamped with your name and the time, and it can't be changed or removed afterward."));
    var body = el("div"); b.appendChild(body);
    var draw = function () {
      body.textContent = "";
      var acts = el("div", "aacts"); acts.appendChild(btn("Insurance card", "abtn", function () { scanIns(ins, draw); })); body.appendChild(acts);
      var nop = function () {};
      body.appendChild(group("Updated insurance", [field(ins, "co", "Company", { wide: true, cap: true }, nop), field(ins, "policy", "Policy #", { cap: true }, nop), field(ins, "exp", "Expires", {}, nop), field(ins, "phone", "Claims phone", { type: "tel" }, nop)]));
      var g = el("div", "agrid");
      pend.forEach(function (d, i) { var s = el("button", "asq"); s.type = "button"; var im = el("img"); im.src = d; im.alt = "New photo"; s.appendChild(im); s.addEventListener("click", function () { viewPhoto(d, function () { pend.splice(i, 1); draw(); }); }); g.appendChild(s); });
      if (pend.length < 10) g.appendChild(addSquare(async function () {
        var files = await pickFiles(true, false);
        for (var f of files) { if (pend.length >= 10) break; try { pend.push(jpeg(await AccScan.fileToCanvas(f, 1600), 1600, 0.78)); } catch (e) { /* skip */ } }
        draw();
      }));
      var h = el("h3", "ah3", "Photos (up to 10)"); body.appendChild(h); body.appendChild(g);
      body.appendChild(btn("Add to the record", "abig", async function () {
        if (!Object.values(ins).some(Boolean) && !pend.length) return toast("Add updated insurance or a photo first");
        if (!confirm("Add this to the record? Everyone will see it, and it can't be changed or removed.")) return;
        busy(true, "Adding...");
        try { await api("/api/acc/addendum", { id: CID, pid: C.pid, secret: C.secret, ins: ins, photos: pend.map(function (d) { return d.split(",")[1]; }) }); busy(false); toast("Added"); load(); }
        catch (e) { busy(false); toast(e.message); }
      }));
    };
    draw();
    return b;
  }

  // PDF: text pages, then photos two to a page with who added them.
  function loadScript(src) { return new Promise(function (res, rej) { if (window.PDFLib) return res(); var s = document.createElement("script"); var n = document.querySelector("script[nonce]"); if (n) s.nonce = n.nonce; s.src = src; s.onload = res; s.onerror = function () { rej(new Error("Couldn't load the PDF maker")); }; document.head.appendChild(s); }); }
  function asc(t) { return String(t == null ? "" : t).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/✓/g, "").normalize("NFKD").replace(/[^\x20-\x7E]/g, ""); }
  async function makePdf() {
    busy(true, "Making the PDF...");
    try {
      await loadScript("/lib/pdf-lib.min.js");
      var L = window.PDFLib, doc = await L.PDFDocument.create(), F = await doc.embedFont(L.StandardFonts.Helvetica), B = await doc.embedFont(L.StandardFonts.HelveticaBold);
      var W = 612, H = 792, M = 50, page, y, pk = PK.packet;
      doc.setTitle("Accident information exchange"); doc.setCreator("Dear Family Toolbox");
      var np = function () { page = doc.addPage([W, H]); y = H - M; };
      var need = function (h) { if (y - h < M) np(); };
      var wrap = function (t, font, size, width) { var words = asc(t).split(/\s+/), lines = [], cur = ""; words.forEach(function (w) { var tr = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(tr, size) > width && cur) { lines.push(cur); cur = w; } else cur = tr; }); if (cur) lines.push(cur); return lines.length ? lines : [""]; };
      var text = function (t, o) { o = o || {}; var f = o.bold ? B : F, s = o.size || 10.5, lines = wrap(t, f, s, W - 2 * M - (o.indent || 0)); lines.forEach(function (l) { need(s + 4); page.drawText(l, { x: M + (o.indent || 0), y: y - s, size: s, font: f, color: o.grey ? L.rgb(0.35, 0.38, 0.42) : L.rgb(0, 0, 0) }); y -= s + 4; }); };
      var kv = function (r) { r.forEach(function (x) { var vl = wrap(x[1], F, 10.5, W - 2 * M - 140); need(15 * vl.length); page.drawText(asc(x[0]), { x: M, y: y - 10.5, size: 9.5, font: B, color: L.rgb(0.35, 0.38, 0.42) }); vl.forEach(function (l, i) { page.drawText(l, { x: M + 140, y: y - 10.5 - i * 14, size: 10.5, font: F }); }); y -= 14 * vl.length + 3; }); };
      var rule = function () { need(14); page.drawLine({ start: { x: M, y: y - 6 }, end: { x: W - M, y: y - 6 }, thickness: 0.6, color: L.rgb(0.8, 0.82, 0.85) }); y -= 14; };
      np();
      text("Accident information exchange", { bold: true, size: 18 }); y -= 2;
      text("Made with the Dear Family Toolbox. Each person entered their own information.", { grey: true, size: 9.5 }); y -= 6;
      kv([["When", fmtWhen(pk.when)], ["Where", pk.where], ["Police report #", pk.report], ["Closed out", fmtTs(pk.closed)], ["Online copy deleted", purgeDate(pk.exp) + " (permanently)"]].filter(function (x) { return x[1]; }));
      if (pk.lat != null && pk.lon != null) {
        busy(true, "Adding the map...");
        var mc = await drawMap(+pk.lat, +pk.lon), mimg = await doc.embedJpg(Uint8Array.from(atob(mc.toDataURL("image/jpeg", 0.85).split(",")[1]), function (ch) { return ch.charCodeAt(0); }));
        var mw = W - 2 * M, mh = mw * MH / MW; need(mh + 26);
        page.drawImage(mimg, { x: M, y: y - mh - 4, width: mw, height: mh }); y -= mh + 8;
        text("GPS " + (+pk.lat).toFixed(5) + ", " + (+pk.lon).toFixed(5), { grey: true, size: 9.5 });
      }
      pk.people.forEach(function (x, i) { rule(); text((i + 1) + ". " + ROLES[x.party.role] + ": " + (x.party.name || "(no name)"), { bold: true, size: 13 }); y -= 2; kv(rows(x.party)); if (x.photos.length) text(x.photos.length + " photo" + (x.photos.length === 1 ? "" : "s") + " from this person follow.", { grey: true, size: 9.5 }); });
      if (PK.addenda.length) {
        rule(); text("Addendums (added after closing)", { bold: true, size: 13 });
        PK.addenda.forEach(function (a) { y -= 4; text("Added " + fmtTs(a.at) + " by " + (a.name || "someone in the exchange"), { bold: true }); if (a.ins) kv(insRows(a.ins)); if (a.photos.length) text(a.photos.length + " photo(s) follow.", { grey: true, size: 9.5 }); });
      }
      var shots = [];
      pk.people.forEach(function (x) { x.photos.forEach(function (k) { shots.push([k, "Photo from " + (x.party.name || "a person in the exchange")]); }); });
      PK.addenda.forEach(function (a) { a.photos.forEach(function (k) { shots.push([k, "Addendum photo from " + (a.name || "someone") + ", added " + fmtTs(a.at)]); }); });
      for (var i = 0; i < shots.length; i++) {
        busy(true, "Adding photo " + (i + 1) + " of " + shots.length + "...");
        var bytes = await fetch(imgUrl(shots[i][0])).then(function (r) { return r.arrayBuffer(); });
        var img = await doc.embedJpg(bytes);
        if (i % 2 === 0) np();
        var boxH = (H - 2 * M - 40) / 2, sc = Math.min((W - 2 * M) / img.width, (boxH - 20) / img.height), w = img.width * sc, h = img.height * sc;
        var top = i % 2 === 0 ? H - M : H - M - boxH - 40;
        page.drawImage(img, { x: (W - w) / 2, y: top - h, width: w, height: h });
        page.drawText(asc(shots[i][1]), { x: M, y: top - h - 14, size: 9.5, font: F, color: L.rgb(0.35, 0.38, 0.42) });
      }
      doc.getPages().forEach(function (pg, n, all) { pg.drawText("Page " + (n + 1) + " of " + all.length, { x: W - M - 60, y: 24, size: 8.5, font: F, color: L.rgb(0.5, 0.5, 0.5) }); });
      var blob = new Blob([await doc.save()], { type: "application/pdf" }), name = "Accident exchange " + (pk.when || "").slice(0, 10) + ".pdf";
      var file = typeof File === "function" ? new File([blob], name, { type: "application/pdf" }) : null;
      busy(false);
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { navigator.share({ files: [file], title: name }).catch(function () {}); return; }
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    } catch (e) { busy(false); toast(e.message || "Couldn't make the PDF"); }
  }

  // ---------- loading ----------
  async function poll() { // others wait for the close; then their page turns into the packet
    try { var j = await api("/api/acc/info?" + qs({ id: CID })); if (j.status === "closed") load(); } catch (e) { /* keep waiting */ }
  }
  async function load() {
    stopTimers();
    if (!CID) return startView();
    $("back").classList.toggle("hidden", !(C && C.key));
    try {
      INFO = await api("/api/acc/info?" + qs({ id: CID, pid: C && C.pid, secret: C && C.secret, key: C && C.key }));
    } catch (e) { return msg("This exchange isn't available", "It may have expired (they're kept 90 days) or the link is wrong."); }
    if (INFO.status === "closed") {
      try { PK = await api("/api/acc/packet?" + qs({ id: CID })); } catch (e) { return msg("Couldn't load the packet", "Check your signal and reload."); }
      return packetView();
    }
    if (!C || !INFO.me) { // first visit on this phone: join
      try { var j = await api("/api/acc/join", { id: CID }); if (j.closed) return load(); C = { pid: j.pid, secret: j.secret }; ls("acc-c:" + CID, C); remember(CID); return load(); }
      catch (e) { return msg("Couldn't join", e.message); }
    }
    ME = INFO.me; ME.party = norm(ME.party || ls("acc-d:" + CID) || (ls("acc-me") ? JSON.parse(JSON.stringify(ls("acc-me"))) : null));
    PHOTOS = ME.photos || [];
    if (!INFO.when) INFO.when = nowLocal();
    formView();
    if (!INFO.me.party && ME.party.name) saveSoon(); // prefilled from this phone: save it
  }
  window.addEventListener("hashchange", function () { if (!CID && visible()) load(); });
  load();
})();

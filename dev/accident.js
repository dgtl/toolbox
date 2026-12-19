// Accident Exchange: collect each driver's info, attach photos, then share it all with one QR code.
// The draft stays on this phone (IndexedDB) until you share it; a shared copy lives on the server
// for 30 days (or until you delete it) at /x/<id>.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var root = $("v-accident");
  if (!root) return;

  // ---------- storage ----------
  var DB = null;
  function idb() {
    if (DB) return DB;
    DB = new Promise(function (res, rej) {
      try {
        var r = indexedDB.open("tb-accident", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("kv"); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      } catch (e) { rej(e); }
    });
    return DB;
  }
  function dbGet(k) { return idb().then(function (db) { return new Promise(function (res) { var q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { res(null); }; }); }).catch(function () { return null; }); }
  function dbPut(k, v) { return idb().then(function (db) { return new Promise(function (res) { var t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = res; }); }).catch(function () {}); }
  function ls(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  // ---------- data ----------
  function nowLocal() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
  function blankParty(role) {
    return { role: role || "driver", name: "", dl: "", dlState: "", dob: "", street: "", csz: "", phone: "", email: "",
      ownerDiff: false, owner: { name: "", street: "", csz: "", phone: "" },
      veh: { vin: "", year: "", make: "", model: "", color: "", plate: "", plateState: "" },
      ins: { co: "", policy: "", phone: "", insured: "", exp: "" }, note: "" };
  }
  function blank() { return { when: nowLocal(), where: "", report: "", notes: "", parties: [blankParty(), blankParty()], photos: [], share: null, dirty: true }; }
  var D = null, saveT = 0;
  function save() { D.dirty = true; clearTimeout(saveT); saveT = setTimeout(function () { dbPut("draft", D); }, 400); paintShare(); }

  // ---------- helpers ----------
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function get(o, path) { return path.split(".").reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
  function set(o, path, v) { var p = path.split("."), last = p.pop(); p.reduce(function (a, k) { return a[k]; }, o)[last] = v; }
  function toast(t) { var x = $("toast"); x.textContent = t; x.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(function () { x.classList.remove("show"); x.textContent = "Copied"; }, 2600); }
  function busy(on, msg) { $("acc-busy").classList.toggle("show", !!on); $("acc-busy-t").textContent = msg || "Reading..."; }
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
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ("Error " + r.status)); return j; }); });
  }
  // Photo -> Gemini (via the Worker). kind: license | insurance | plate | vin
  function aiRead(kind, canvas) { return api("/api/acc/read", { kind: kind, image: jpeg(canvas, 1600, 0.85).split(",")[1] }); }

  // ---------- license (AAMVA PDF417 on the back of every US license) ----------
  function parseAAMVA(raw) {
    var t = String(raw || "");
    if (!/ANSI|AAMVA|\bDAQ|DCS|DAA/.test(t)) return null;
    var f = {}, m, re = /(?:^|[\n\r\x1e]|DL|ID)(DAQ|DCS|DAC|DAD|DCT|DAA|DAG|DAI|DAJ|DAK|DBB)([^\n\r\x1e]*)/g;
    while ((m = re.exec(t))) if (!(m[1] in f)) f[m[1]] = m[2].trim();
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
  function fill(p, o) { Object.keys(o).forEach(function (k) { if (o[k]) p[k] = o[k]; }); }

  async function scanLicense(i) {
    var p = D.parties[i];
    var r = await AccScan.liveCode({ top: "Scan the barcode on the back of the license<small>Lay the license flat and fill the band with the wide barcode. It reads by itself.</small>", accept: parseAAMVA, band: 40 });
    if (r && !r.fallback) { fill(p, r); save(); render(); toast("License read"); return; }
    if (!r) return;
    var files = await pickFiles(false, true); if (!files.length) return;
    busy(true, "Reading the license...");
    try {
      var c = await AccScan.fileToCanvas(files[0]);
      var hit = null;
      (await AccScan.barcodeTexts(c)).some(function (t) { hit = parseAAMVA(t); return hit; });
      if (!hit) { var a = await aiRead("license", c); hit = a.license || null; }
      if (hit) { fill(p, hit); save(); render(); toast("License read"); } else toast("Couldn't read that license. Type it in.");
    } catch (e) { toast(e.message || "Couldn't read that"); }
    busy(false);
  }
  function lookupVin(p) {
    if (!AccScan.vinValid(p.veh.vin)) return;
    api("/api/acc/vin?v=" + p.veh.vin).then(function (j) {
      ["year", "make", "model"].forEach(function (k) { if (j[k] && !p.veh[k]) p.veh[k] = j[k]; });
      save(); render();
    }).catch(function () {});
  }
  async function scanVin(i) {
    var p = D.parties[i];
    var r = await AccScan.liveBarcode({ ai: function (c) { return aiRead("vin", c).then(function (j) { return j.vins && j.vins[0] ? { vin: j.vins[0], box: j.box } : null; }); } });
    if (r && r.vin) { p.veh.vin = r.vin; save(); render(); lookupVin(p); toast("VIN read"); return; }
    if (!r) return;
    var files = await pickFiles(false, true); if (!files.length) return;
    busy(true, "Reading the VIN...");
    try {
      var c = await AccScan.fileToCanvas(files[0]), vin = null;
      (await AccScan.barcodeTexts(c)).some(function (t) { vin = AccScan.findVin(String(t).replace(/^I(?=[A-HJ-NPR-Z0-9]{17}$)/, "")); return vin; });
      if (!vin) { var j = await aiRead("vin", c); vin = j.vins && j.vins[0]; }
      if (vin) { p.veh.vin = vin; save(); render(); lookupVin(p); toast("VIN read"); } else toast("Couldn't find a VIN in that photo");
    } catch (e) { toast(e.message || "Couldn't read that"); }
    busy(false);
  }
  // ---------- insurance card: read on the phone (Tesseract), same as PoliceDoc's 555 ----------
  var INS_LIST = ["STATE FARM", "GEICO", "PROGRESSIVE", "ALLSTATE", "FARMERS", "MERCURY", "USAA", "AAA", "WAWANESA",
    "LIBERTY MUTUAL", "NATIONWIDE", "TRAVELERS", "INFINITY", "KEMPER", "BRISTOL WEST", "21ST CENTURY", "THE GENERAL",
    "DAIRYLAND", "SAFECO", "AMICA", "THE HARTFORD", "CALIFORNIA CASUALTY", "ROOT"];
  var DROP = /\b(THE|INSURANCE|INS|INSURANCE COMPANY|CO|COMPANY|COMPANIES|INC|INCORPORATED|CORP|CORPORATION|GROUP|LLC|EXCHANGE|AUTO|AUTOMOBILE|MUTUAL AUTOMOBILE|OF CALIFORNIA|CA)\b/g;
  function insKey(s) {
    var k = String(s || "").toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9 ]+/g, " ").replace(DROP, " ").replace(/\s+/g, "");
    return k || String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
  }
  function snapInsurer(raw) {
    var k = insKey(raw); if (!k) return "";
    var hit = INS_LIST.find(function (n) { return insKey(n) === k; }); if (hit) return hit;
    if (/AUTO(MOBILE)?\s*CLUB|\bCSAA\b/.test(String(raw).toUpperCase())) return "AAA";
    return INS_LIST.filter(function (n) { return insKey(n).length >= 4 && k.indexOf(insKey(n)) === 0; }).sort(function (a, b) { return insKey(b).length - insKey(a).length; })[0] || "";
  }
  var STOP = /^(EFF|EFFECTIVE|EXP|EXPIRES|EXPIRATION|DATE|DATES|PERIOD|TERM|FROM|THRU|THROUGH|TO|VIN|VEH|VEHICLE|YEAR|YR|MAKE|MODEL|NAIC|AGENT|AGENCY|INSURED|NAMED|ISSUED|COMPANY|CO|GROUP|PHONE|CLAIMS)\b/;
  function parseInsCard(text) {
    var lines = String(text || "").toUpperCase().split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean);
    var company = "";
    for (var n = 0; n < lines.length && !company; n++) company = snapInsurer(lines[n]);
    if (!company) {
      var flat = insKey(lines.join(" "));
      company = INS_LIST.slice().sort(function (a, b) { return insKey(b).length - insKey(a).length; }).find(function (x) { return insKey(x).length >= 3 && flat.indexOf(insKey(x)) >= 0; }) || "";
    }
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
  async function scanIns(i) {
    var p = D.parties[i], c = null;
    var live = await AccScan.liveCapture("Insurance card");
    if (!live) return;
    if (live.canvas) c = live.canvas;
    else { var files = await pickFiles(false, false); if (!files.length) return; }
    busy(true, "Reading the card... the first time takes a few seconds");
    try {
      if (!c) c = await AccScan.fileToCanvas(files[0], 2600);
      var r = parseInsCard(await AccScan.readText(c));
      if (!r.company && !r.policy) { // nothing recognized on the phone: try Gemini if it's set up
        try { var x = (await aiRead("insurance", c)).insurance; if (x) r = { company: x.company, policy: x.policy }; } catch (e) { /* not set up */ }
      }
      if (r.company || r.policy) { fill(p.ins, { co: r.company, policy: r.policy }); save(); render(); toast("Insurance read. Check it against the card."); }
      else toast("Couldn't read the card. Retake with the card filling the box, or type it in.");
    } catch (e) { toast("Couldn't read the card: " + (e.message || e)); }
    busy(false);
  }

  async function photoRead(i, kind) {
    var p = D.parties[i];
    var files = await pickFiles(false, false); if (!files.length) return;
    busy(true, kind === "insurance" ? "Reading the insurance card..." : "Reading the plate...");
    try {
      var c = await AccScan.fileToCanvas(files[0]), j = await aiRead(kind, c);
      if (kind === "insurance" && j.insurance) {
        var x = j.insurance;
        fill(p.ins, { co: x.company, policy: x.policy, phone: x.phone, insured: x.insured, exp: x.expires });
        if (x.vin && !p.veh.vin && AccScan.vinValid(x.vin)) { p.veh.vin = x.vin; lookupVin(p); }
        ["year", "make", "model"].forEach(function (k) { if (x[k] && !p.veh[k]) p.veh[k] = x[k]; });
        toast("Insurance read");
      } else if (kind === "plate" && j.plate) { fill(p.veh, { plate: j.plate, plateState: j.state }); toast("Plate read"); }
      else toast("Couldn't read that photo. Type it in.");
      save(); render();
    } catch (e) { toast(e.message || "Couldn't read that"); }
    busy(false);
  }

  // ---------- rendering ----------
  var ROLES = { driver: "Driver", witness: "Witness", passenger: "Passenger" };
  function field(path, label, opts) {
    opts = opts || {};
    var w = el("label", "af" + (opts.wide ? " wide" : "")), s = el("span", null, label);
    var inp = el(opts.area ? "textarea" : "input");
    if (!opts.area) inp.type = opts.type || "text";
    if (opts.mode) inp.inputMode = opts.mode;
    if (opts.cap) inp.autocapitalize = "characters";
    inp.value = get(D, path) || "";
    inp.addEventListener("input", function () { set(D, path, opts.cap ? inp.value.toUpperCase() : inp.value); save(); });
    if (opts.change) inp.addEventListener("change", opts.change);
    w.appendChild(s); w.appendChild(inp);
    return w;
  }
  function btn(txt, cls, fn) { var b = el("button", cls, txt); b.type = "button"; b.addEventListener("click", fn); return b; }
  function group(title, kids) { var g = el("div", "ag"); if (title) g.appendChild(el("h3", null, title)); var f = el("div", "agf"); kids.forEach(function (k) { f.appendChild(k); }); g.appendChild(f); return g; }

  function partyCard(p, i) {
    var P = "parties." + i + ".", c = el("div", "acard");
    var head = el("div", "ahead");
    head.appendChild(el("b", null, (i + 1) + ". " + (p.name || ROLES[p.role])));
    var sel = el("select"); sel.setAttribute("aria-label", "Role");
    Object.keys(ROLES).forEach(function (k) { var o = el("option", null, ROLES[k]); o.value = k; o.selected = p.role === k; sel.appendChild(o); });
    sel.addEventListener("change", function () { p.role = sel.value; save(); render(); });
    head.appendChild(sel);
    if (D.parties.length > 1) head.appendChild(btn("Remove", "alink", function () { if (confirm("Remove " + (p.name || "this person") + "?")) { D.parties.splice(i, 1); save(); render(); } }));
    c.appendChild(head);

    var drv = p.role === "driver";
    var acts = el("div", "aacts");
    acts.appendChild(btn("Scan license", "abtn", function () { scanLicense(i); }));
    if (drv) {
      acts.appendChild(btn("Scan VIN", "abtn", function () { scanVin(i); }));
      acts.appendChild(btn("Insurance card", "abtn", function () { scanIns(i); }));
      acts.appendChild(btn("Plate photo", "abtn", function () { photoRead(i, "plate"); }));
    }
    c.appendChild(acts);

    c.appendChild(group(null, [field(P + "name", "Name", { wide: true, cap: true }), field(P + "phone", "Phone", { type: "tel" }), field(P + "email", "Email", { type: "email" }),
      field(P + "street", "Address", { wide: true, cap: true }), field(P + "csz", "City, state, ZIP", { wide: true, cap: true }),
      field(P + "dl", "License #", { cap: true }), field(P + "dlState", "State", { cap: true }), field(P + "dob", "Date of birth", { mode: "numeric" })]));
    if (drv) {
      c.appendChild(group("Vehicle", [field(P + "veh.plate", "Plate", { cap: true }), field(P + "veh.plateState", "State", { cap: true }),
        field(P + "veh.year", "Year", { mode: "numeric" }), field(P + "veh.make", "Make", { cap: true }), field(P + "veh.model", "Model", { cap: true }), field(P + "veh.color", "Color", { cap: true }),
        field(P + "veh.vin", "VIN", { wide: true, cap: true, change: function () { lookupVin(p); } })]));
      c.appendChild(group("Insurance", [field(P + "ins.co", "Company", { wide: true, cap: true }), field(P + "ins.policy", "Policy #", { cap: true }), field(P + "ins.exp", "Expires"),
        field(P + "ins.phone", "Claims phone", { type: "tel" }), field(P + "ins.insured", "Named insured", { cap: true })]));
      var ow = el("label", "achk"), cb = el("input"); cb.type = "checkbox"; cb.checked = p.ownerDiff;
      cb.addEventListener("change", function () { p.ownerDiff = cb.checked; save(); render(); });
      ow.appendChild(cb); ow.appendChild(document.createTextNode(" Owner is someone else"));
      c.appendChild(ow);
      if (p.ownerDiff) c.appendChild(group("Registered owner", [field(P + "owner.name", "Name", { wide: true, cap: true }), field(P + "owner.phone", "Phone", { type: "tel" }),
        field(P + "owner.street", "Address", { wide: true, cap: true }), field(P + "owner.csz", "City, state, ZIP", { wide: true, cap: true })]));
    }
    c.appendChild(group(null, [field(P + "note", "Notes", { wide: true, area: true })]));
    if (i === 0) {
      var me = el("div", "aacts");
      me.appendChild(btn("Save as my info", "alink", function () { var x = JSON.parse(JSON.stringify(p)); ls("acc-me", x); toast("Saved on this phone"); }));
      if (ls("acc-me")) me.appendChild(btn("Fill in my info", "alink", function () { D.parties[0] = ls("acc-me"); save(); render(); }));
      c.appendChild(me);
    }
    return c;
  }

  // Photo squares: tap an empty one to take or pick photos, tap a photo to view or remove it.
  var MAXP = 20;
  function paintPhotos() {
    var g = $("acc-photos"); g.textContent = "";
    D.photos.forEach(function (ph, n) {
      var b = el("button", "asq"); b.type = "button"; b.setAttribute("aria-label", "Photo " + (n + 1));
      var im = el("img"); im.src = ph.data; im.alt = ""; b.appendChild(im);
      b.addEventListener("click", function () { viewPhoto(n); });
      g.appendChild(b);
    });
    var len = D.photos.length, empties = len >= MAXP ? 0 : len < 6 ? 6 - len : Math.min(MAXP - len, 3 - len % 3);
    for (var k = 0; k < empties; k++) {
      var e = el("button", "asq empty"); e.type = "button"; e.setAttribute("aria-label", "Add photos");
      e.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Add</span>';
      e.addEventListener("click", addPhotos);
      g.appendChild(e);
    }
    $("acc-pcount").textContent = D.photos.length ? D.photos.length + " of " + MAXP : "Damage, plates, the scene";
  }
  async function addPhotos() {
    var files = await pickFiles(true, false); if (!files.length) return;
    busy(true, "Adding photos...");
    for (var f of files) {
      if (D.photos.length >= MAXP) { toast("That's the limit of " + MAXP + " photos"); break; }
      try { var c = await AccScan.fileToCanvas(f, 1600); D.photos.push({ data: jpeg(c, 1600, 0.78), at: Date.now() }); } catch (e) { /* skip */ }
    }
    busy(false); save(); paintPhotos();
  }
  function viewPhoto(n) {
    var m = $("acc-pv"); $("acc-pv-img").src = D.photos[n].data; m.classList.add("show");
    $("acc-pv-del").onclick = function () { D.photos.splice(n, 1); save(); paintPhotos(); m.classList.remove("show"); };
  }
  $("acc-pv-close").addEventListener("click", function () { $("acc-pv").classList.remove("show"); });

  function render() {
    var list = $("acc-parties"); list.textContent = "";
    D.parties.forEach(function (p, i) { list.appendChild(partyCard(p, i)); });
    paintPhotos(); paintShare();
  }
  function paintTop() { $("acc-when").value = D.when || ""; $("acc-where").value = D.where || ""; $("acc-report").value = D.report || ""; $("acc-notes").value = D.notes || ""; }
  [["acc-when", "when"], ["acc-where", "where"], ["acc-report", "report"], ["acc-notes", "notes"]].forEach(function (x) {
    $(x[0]).addEventListener("input", function () { D[x[1]] = $(x[0]).value; save(); });
  });
  $("acc-gps").addEventListener("click", function () {
    if (!navigator.geolocation) return toast("Location isn't available");
    busy(true, "Finding where you are...");
    navigator.geolocation.getCurrentPosition(function (pos) {
      var la = pos.coords.latitude.toFixed(6), lo = pos.coords.longitude.toFixed(6);
      api("/api/acc/where?lat=" + la + "&lon=" + lo).then(function (j) { D.where = (j.address || "") + " (" + la + ", " + lo + ")"; })
        .catch(function () { D.where = la + ", " + lo; })
        .then(function () { busy(false); paintTop(); save(); });
    }, function () { busy(false); toast("Couldn't get your location"); }, { enableHighAccuracy: true, timeout: 15000 });
  });
  $("acc-add-drv").addEventListener("click", function () { D.parties.push(blankParty("driver")); save(); render(); });
  $("acc-add-wit").addEventListener("click", function () { D.parties.push(blankParty("witness")); save(); render(); });
  $("acc-new").addEventListener("click", function () {
    if (!confirm("Start a new exchange? This clears the form and photos on this phone. A copy you already shared stays up.")) return;
    D = blank(); dbPut("draft", D); paintTop(); render();
  });

  // ---------- share ----------
  function shareUrl() { return location.origin + "/x/" + D.share.id; }
  function paintShare() {
    var s = D && D.share;
    $("acc-share").textContent = s ? (D.dirty ? "Update shared copy and show QR" : "Show QR code") : "Share: make the QR code";
    $("acc-sh-del").classList.toggle("hidden", !s);
    $("acc-sh-note").textContent = s ? "Shared copy is up until " + new Date(s.exp).toLocaleDateString() + (D.dirty ? ". You've changed things since; tap above to update it." : ".") : "Everyone scans one QR code from your phone and gets a full copy, with the photos.";
  }
  $("acc-share").addEventListener("click", async function () {
    if (!D.parties.some(function (p) { return p.name || p.dl || p.veh.plate; })) return toast("Add someone's info first");
    if (D.share && !D.dirty) return showShare();
    busy(true, "Uploading...");
    try {
      var body = { when: D.when, where: D.where, report: D.report, notes: D.notes, parties: D.parties, photos: D.photos.map(function (p) { return p.data.split(",")[1]; }) };
      if (D.share) { body.id = D.share.id; body.del = D.share.del; }
      var j = await api("/api/acc/share", body);
      D.share = { id: j.id, del: j.del, exp: j.exp }; D.dirty = false; dbPut("draft", D); paintShare(); busy(false); showShare();
    } catch (e) { busy(false); toast(e.message || "Couldn't upload. Check your signal and try again."); }
  });
  function showShare() {
    var url = shareUrl(), q = qrcode(0, "M"); q.addData(url); q.make();
    var n = q.getModuleCount(), m = 4, S = n + 2 * m, d = "";
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (q.isDark(y, x)) d += "M" + (x + m) + " " + (y + m) + "h1v1h-1z";
    $("acc-qr").innerHTML = '<svg viewBox="0 0 ' + S + " " + S + '" shape-rendering="crispEdges"><rect width="' + S + '" height="' + S + '" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
    $("acc-qr-url").textContent = url.replace(/^https:\/\//, "");
    $("acc-qrm").classList.add("show");
  }
  $("acc-qr-close").addEventListener("click", function () { $("acc-qrm").classList.remove("show"); });
  $("acc-qr-send").addEventListener("click", function () {
    var url = shareUrl();
    if (navigator.share) navigator.share({ title: "Accident info exchange", text: "Accident info and photos from " + (D.parties[0].name || "the other driver") + ":", url: url }).catch(function () {});
    else if (window.tbCopy) window.tbCopy(url);
  });
  $("acc-sh-del").addEventListener("click", async function () {
    if (!D.share || !confirm("Delete the shared copy now? The QR link stops working for everyone.")) return;
    try { await api("/api/acc/delete", { id: D.share.id, del: D.share.del }); } catch (e) { /* already gone */ }
    D.share = null; D.dirty = true; dbPut("draft", D); paintShare(); toast("Shared copy deleted");
  });

  dbGet("draft").then(function (x) {
    D = x && x.parties ? x : blank();
    paintTop(); render();
  });
})();

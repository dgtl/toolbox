(function () {
  // News Feed: headlines come from /api/news (the Worker reads public RSS), crime trends from /api/crime (LAPD open data).
  var $ = function (id) { return document.getElementById(id); };
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var SVG = "http://www.w3.org/2000/svg";
  function sv(tag, attrs) { var e = document.createElementNS(SVG, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }

  var TABS = [["sports", "Sports"], ["politics", "Politics"], ["local", "Around Town"], ["crime", "Crime"]];
  var TEAMS = [["all", "All LA"], ["chargers", "Chargers"], ["rams", "Rams"], ["dodgers", "Dodgers"], ["lakers", "Lakers"], ["kings", "Kings"], ["clippers", "Clippers"]];
  var AREAS = ["Harbor", "Southwest", "77th Street", "Pacific", "Southeast", "Citywide", "Central", "Devonshire", "Foothill", "Hollenbeck", "Hollywood",
    "Mission", "N Hollywood", "Newton", "Northeast", "Olympic", "Rampart", "Topanga", "Van Nuys", "West LA", "West Valley", "Wilshire"];
  var tab = store("tb-news-tab") || "sports", team = store("tb-news-team") || "all", area = store("tb-news-area") || "Harbor";
  if (!TABS.some(function (t) { return t[0] === tab; })) tab = "sports";
  var mem = {}, started = false, seq = 0, cseq = 0;

  function ago(ts) {
    if (!ts) return "";
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    var h = Math.round(m / 60); if (h < 24) return h + " hr ago";
    var d = Math.round(h / 24); return d === 1 ? "yesterday" : d + " days ago";
  }
  var fresh = false;
  function getJSON(url) {
    if (mem[url] && Date.now() - mem[url].at < 5 * 60000) return Promise.resolve(mem[url].v);
    return fetch(url, fresh ? { cache: "no-cache" } : {}).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Couldn't load"); mem[url] = { at: Date.now(), v: j }; return j; }); });
  }

  function chips(box, list, cur, onPick) {
    box.textContent = "";
    list.forEach(function (c) {
      var b = el("button", c[0] === cur ? "on" : "", c[1]); b.type = "button";
      b.addEventListener("click", function () { onPick(c[0]); });
      box.appendChild(b);
    });
  }
  function drawTabs() {
    chips($("n-tabs"), TABS, tab, function (k) { tab = k; store("tb-news-tab", k); show(); });
  }

  function headlines(url, box, note) {
    var my = ++seq;
    box.textContent = ""; box.appendChild(el("div", "nload", "Loading headlines…"));
    getJSON(url).then(function (j) {
      if (my !== seq) return;
      box.textContent = "";
      if (!j.items || !j.items.length) { box.appendChild(el("div", "nload", "No headlines right now. Try again in a bit.")); return; }
      j.items.forEach(function (it) {
        var a = el("a", "nitem"); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.appendChild(el("div", "nt", it.t));
        var meta = [it.team, it.src, ago(it.ts)].filter(Boolean).join(" · ");
        a.appendChild(el("div", "nm", meta));
        box.appendChild(a);
      });
      if (note) note.textContent = j.sources ? "From " + j.sources.join(", ") + ", taking turns." : "";
    }).catch(function (e) {
      if (my !== seq) return;
      box.textContent = ""; box.appendChild(el("div", "nload bad", "Couldn't load headlines. Check your connection and try again."));
    });
  }

  // ---------- Crime trends ----------
  function pct(a, b) { if (!b) return null; return Math.round((a - b) / b * 100); }
  function chg(p, label) {
    var s = el("span", "chg");
    if (p == null) { s.textContent = "— " + label; return s; }
    s.textContent = (p > 0 ? "▲ " : p < 0 ? "▼ " : "") + Math.abs(p) + "% " + label;
    s.classList.add(p > 4 ? "up" : p < -4 ? "down" : "flat");
    return s;
  }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function mname(ym, yr) { var m = +ym.slice(5, 7) - 1; return MON[m] + (yr ? " " + ym.slice(0, 4) : ""); }

  function bigChart(months, total) { // last 13 months as bars, same month last year as a tick
    var n = Math.min(13, months.length), off = months.length - n, W = 320, H = 130, pb = 18, pt = 8;
    var vals = total.slice(off), max = Math.max.apply(null, total.slice(Math.max(0, off - 12)).concat(vals)) || 1;
    var svg = sv("svg", { viewBox: "0 0 " + W + " " + H, class: "nchart", role: "img", "aria-label": "Monthly total, last " + n + " months" });
    var bw = W / n;
    for (var g = 1; g <= 3; g++) svg.appendChild(sv("line", { x1: 0, x2: W, y1: pt + (H - pb - pt) * g / 4, y2: pt + (H - pb - pt) * g / 4, class: "ngrid" }));
    vals.forEach(function (v, i) {
      var h = (H - pb - pt) * v / max, x = i * bw + bw * 0.16, w = bw * 0.68;
      var r = sv("rect", { x: x, y: H - pb - h, width: w, height: Math.max(h, 1), rx: 2, class: i === n - 1 ? "nbar last" : "nbar" });
      var tt = sv("title", {}); tt.textContent = mname(months[off + i], true) + ": " + v; r.appendChild(tt); svg.appendChild(r);
      var ly = total[off + i - 12];
      if (ly != null && off + i - 12 >= 0) { var yy = H - pb - (H - pb - pt) * ly / max; svg.appendChild(sv("line", { x1: x - 1, x2: x + w + 1, y1: yy, y2: yy, class: "nly" })); }
      if (i % 2 === (n - 1) % 2) { var t = sv("text", { x: x + w / 2, y: H - 5, class: "nax" }); t.textContent = mname(months[off + i]).slice(0, 3); svg.appendChild(t); }
    });
    return svg;
  }
  function spark(vals) {
    var W = 96, H = 30, max = Math.max.apply(null, vals) || 1, min = Math.min.apply(null, vals);
    var rng = max - min || 1, pts = vals.map(function (v, i) { return (i * W / (vals.length - 1)).toFixed(1) + "," + (H - 3 - (H - 6) * (v - min) / rng).toFixed(1); });
    var svg = sv("svg", { viewBox: "0 0 " + W + " " + H, class: "nspark", "aria-hidden": "true" });
    svg.appendChild(sv("polyline", { points: pts.join(" "), class: "nsl" }));
    var last = pts[pts.length - 1].split(",");
    svg.appendChild(sv("circle", { cx: last[0], cy: last[1], r: 2.6, class: "nsd" }));
    return svg;
  }
  function crime() {
    var box = $("n-trend"), my = ++cseq;
    box.textContent = ""; box.appendChild(el("div", "nload", "Loading crime numbers…"));
    getJSON("/api/crime?area=" + encodeURIComponent(area)).then(function (j) {
      if (my !== cseq) return;
      box.textContent = "";
      var M = j.months, L = M.length - 1;
      if (L < 1) { box.appendChild(el("div", "nload", "No numbers for this area yet.")); return; }
      var total = M.map(function (_, i) { return j.series.reduce(function (s, x) { return s + x.n[i]; }, 0); });
      var head = el("div", "nbig");
      head.appendChild(el("div", "nbn", total[L].toLocaleString()));
      var hs = el("div", "nbs");
      hs.appendChild(el("div", "", "tracked crimes in " + mname(M[L], true)));
      var cr = el("div", "chgs"); cr.appendChild(chg(pct(total[L], total[L - 1]), "vs " + mname(M[L - 1]))); if (L >= 12) cr.appendChild(chg(pct(total[L], total[L - 12]), "vs last year"));
      hs.appendChild(cr); head.appendChild(hs); box.appendChild(head);
      box.appendChild(bigChart(M, total));
      box.appendChild(el("div", "nleg", "Bars: each month. Lines: same month a year earlier."));
      var rows = j.series.map(function (s) { return s; }).sort(function (a, b) { return b.n[L] - a.n[L]; });
      rows.forEach(function (s) {
        var r = el("div", "crow"), left = el("div", "cl");
        left.appendChild(el("div", "cn", s.name));
        var c = el("div", "chgs"); c.appendChild(chg(pct(s.n[L], s.n[L - 1]), "mo")); if (L >= 12) c.appendChild(chg(pct(s.n[L], s.n[L - 12]), "yr"));
        left.appendChild(c); r.appendChild(left);
        r.appendChild(spark(s.n.slice(-13)));
        r.appendChild(el("div", "cv", s.n[L].toLocaleString()));
        box.appendChild(r);
      });
      box.appendChild(el("div", "hint", "LAPD reports, " + (j.area === "Citywide" ? "all of Los Angeles" : j.area + " Division") + ". Data runs a few weeks behind, so the newest full month shown is " +
        mname(M[L], true) + ". LAPD covers the City of LA only. Lawndale, Lennox and other Sheriff areas aren't in an open data feed."));
    }).catch(function () {
      if (my !== cseq) return;
      box.textContent = ""; box.appendChild(el("div", "nload bad", "Couldn't load crime numbers. Try again in a bit."));
    });
  }

  function show() {
    drawTabs();
    var sub = $("n-sub"), list = $("n-list"), note = $("n-note"), cbox = $("n-crime");
    note.textContent = "";
    sub.classList.toggle("hidden", tab !== "sports");
    cbox.classList.toggle("hidden", tab !== "crime");
    $("n-hhead").classList.toggle("hidden", tab !== "crime");
    if (tab === "sports") chips(sub, TEAMS, team, function (k) { team = k; store("tb-news-team", k); show(); });
    var url = "/api/news?tab=" + tab + (tab === "sports" ? "&sub=" + team : "");
    headlines(url, list, note);
    if (tab === "crime") crime();
  }

  var sel = $("n-area");
  AREAS.forEach(function (a) { var o = el("option", "", a === "Citywide" ? "Citywide (all LAPD)" : a); o.value = a; sel.appendChild(o); });
  sel.value = area;
  sel.addEventListener("change", function () { area = sel.value; store("tb-news-area", area); crime(); });
  $("n-refresh").addEventListener("click", function () { mem = {}; fresh = true; show(); });

  function maybe() { if (/^#\/?news$/.test(location.hash) && !started) { started = true; show(); } }
  window.addEventListener("hashchange", maybe);
  maybe();
})();

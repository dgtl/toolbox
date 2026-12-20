(function () {
  var $ = function (id) { return document.getElementById(id); };
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  // ---------- Tilt (moves the brittle flecks on the Tape Measure) ----------
  var tiltOn = false, tgt = [0, 0], cur = [0, 0], tiltRaf = 0, askedPerm = false;
  function onOrient(e) { if (e.gamma == null) return; tgt = [Math.max(-1, Math.min(1, e.gamma / 25)), Math.max(-1, Math.min(1, (e.beta - 45) / 25))]; }
  function tiltLoop() {
    cur[0] += (tgt[0] - cur[0]) * 0.15; cur[1] += (tgt[1] - cur[1]) * 0.15;
    var c = document.getElementById("card");
    c.style.setProperty("--tx", cur[0].toFixed(3)); c.style.setProperty("--ty", cur[1].toFixed(3));
    tiltRaf = requestAnimationFrame(tiltLoop);
  }
  function tilt(on) {
    if (on === tiltOn) return;
    tiltOn = on;
    if (on) { window.addEventListener("deviceorientation", onOrient); tiltRaf = requestAnimationFrame(tiltLoop); }
    else { window.removeEventListener("deviceorientation", onOrient); cancelAnimationFrame(tiltRaf); }
  }
  document.addEventListener("pointerdown", function () { // iPhone asks once, on the first tap in the Tape Measure
    if (!tiltOn || askedPerm) return; askedPerm = true;
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function") DeviceOrientationEvent.requestPermission().catch(function () {});
  });

  // ---------- Router ----------
  var VIEWS = {
    home:      ["Dear Family Toolbox", "Handy tools, right on your phone."],
    passwords: ["Password Generator", "Generated in your browser. Nothing is sent or saved."],
    tape:      ["Tape Measure", "Feet, inches and fractions."],
    time:      ["Time Math", "Hours and minutes, the way a timecard works."],
    date:      ["Date Math", "Days between dates, deadlines and countdowns."],
    news:      ["News Feed", "Sports, politics, around town and crime."],
    accident:  ["Accident Exchange", "Swap driver, vehicle and insurance info with one QR code."]
  };
  var PG_HOST = location.hostname.indexOf("pg.") === 0;
  function route() {
    var v = location.hash.replace(/^#\/?/, "") || (PG_HOST ? "passwords" : "home");
    if (/^\/j\//.test(location.pathname)) v = "accident"; // someone opened an accident exchange link
    if (v === "pm") { location.href = "/pm"; return; } // Page Maker is its own page (behind the family sign-in)
    if (!VIEWS[v]) v = "home";
    Object.keys(VIEWS).forEach(function (k) { $("v-" + k).classList.toggle("hidden", k !== v); });
    $("title").textContent = VIEWS[v][0];
    $("subt").textContent = VIEWS[v][1];
    $("back").classList.toggle("hidden", v === "home");
    document.body.classList.toggle("fit", v === "tape");
    tilt(v === "tape");
    document.title = v === "home" ? "Dear Family Toolbox" : VIEWS[v][0] + " · Dear Family Toolbox";
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);
  $("back").addEventListener("click", function () { if (/^\/j\//.test(location.pathname)) location.href = "/#/accident"; else location.hash = "#/"; });
  $("tape-home").addEventListener("click", function () { location.hash = "#/"; });
  Array.prototype.forEach.call(document.querySelectorAll(".tile"), function (t) {
    t.addEventListener("click", function () { if (window.tbTilesBusy && window.tbTilesBusy()) return; location.hash = "#/" + t.getAttribute("data-go"); });
  });
  route();

  // ---------- Shared calculator (custom keypad, no phone keyboard) ----------
  var OPS = "+−×÷→";
  function makeCalc(o) {
    var expr = "", done = false, fpos = 0; // fpos: 0 no fraction, 1 typing top number, 2 typing bottom number
    var exprEl = $(o.id + "-expr"), resEl = $(o.id + "-res"), subEl = $(o.id + "-sub"), memEl = $(o.id + "-memi");
    var mem = null;
    try { mem = JSON.parse(store("tb-mem-" + o.id) || "null"); } catch (e) { mem = null; }
    function pretty(s) { return s.replace(/'/g, "′").replace(/"/g, "″").replace(/-/g, "−"); }
    function lastOp() { var i = -1; for (var c = 0; c < OPS.length; c++) i = Math.max(i, expr.lastIndexOf(" " + OPS[c] + " ")); return i; }
    function cutLastTerm() { var i = lastOp(); expr = i < 0 ? "" : expr.slice(0, i + 3); }
    function syncFrac() { // work out fraction state from the text after a backspace
      var i = lastOp(), term = i < 0 ? expr : expr.slice(i + 3);
      if (/\/$/.test(term)) { expr = expr.slice(0, -1); fpos = 1; return; }
      fpos = /\d\/\d+$/.test(term) ? 2 : /[\d.']\s\d+$/.test(term) ? 1 : 0;
    }
    function showMem() {
      if (!memEl) return;
      memEl.textContent = mem ? "M " + o.recallLabel(mem) : "";
      store("tb-mem-" + o.id, JSON.stringify(mem));
    }
    function show(final) {
      exprEl.textContent = expr ? pretty(expr) : "\u00a0";
      subEl.innerHTML = "";
      if (!expr.trim()) { if (o.onShow) o.onShow(expr); resEl.textContent = o.empty; resEl.className = "cres dim"; return; }
      var r;
      try { r = o.evaluate(expr); } catch (e) { r = { error: e.message || "Check the entry" }; }
      if (o.onShow) o.onShow(expr, r);
      if (r.error) {
        resEl.textContent = final ? r.error : (resEl.dataset.last || o.empty);
        resEl.className = "cres " + (final ? "bad" : "dim");
        return;
      }
      resEl.textContent = r.main; resEl.dataset.last = r.main;
      resEl.className = "cres" + (final ? "" : " dim");
      (r.lines || []).forEach(function (l) { var d = document.createElement("div"); d.textContent = l; subEl.appendChild(d); });
      return r;
    }
    function press(k) {
      if (k === "MC") { mem = null; showMem(); return; }
      if (k === "M+" || k === "M−") {
        var cur; try { cur = o.evaluate(expr).raw; } catch (e) { cur = null; }
        if (!cur || cur.d > 1) return;
        var sg = k === "M+" ? 1 : -1;
        if (!mem) mem = { v: sg * cur.v, d: cur.d };
        else mem = { v: mem.v + sg * cur.v, d: Math.max(mem.d, cur.d) };
        showMem(); return;
      }
      if (k === "MR") {
        if (!mem) return;
        if (done) { expr = ""; done = false; }
        cutLastTerm(); expr += o.recall(mem); show(); return;
      }
      if (k === "±") {
        if (done) done = false;
        var i = lastOp(), head = i < 0 ? "" : expr.slice(0, i + 3), term = i < 0 ? expr : expr.slice(i + 3);
        if (!term.trim()) return;
        term = term.charAt(0) === "-" ? term.slice(1) : "-" + term;
        expr = head + term; show(); return;
      }
      if (k.indexOf("N:") === 0) { // fraction top number
        if (done) { expr = ""; done = false; fpos = 0; }
        if (fpos === 2) return;
        if (fpos === 0) { if (/[\d.']$/.test(expr)) expr += " "; fpos = 1; }
        expr += k.slice(2); show(); return;
      }
      if (k.indexOf("D:") === 0) { // fraction bottom number
        if (done || fpos === 0) return;
        if (fpos === 1) { expr += "/"; fpos = 2; }
        expr += k.slice(2); show(); return;
      }
      if (k.indexOf("F:") === 0) {
        if (done) { expr = ""; done = false; }
        if (/[\d.']$/.test(expr)) expr += " ";
        expr += k.slice(2); show(); return;
      }
      if (k === "C") { expr = ""; done = false; fpos = 0; resEl.dataset.last = ""; show(); return; }
      if (k === "⌫") { expr = done ? "" : expr.replace(/\s*[+−×÷→]\s*$|.$/, ""); done = false; syncFrac(); show(); return; }
      if (k === "=") {
        var r = show(true);
        fpos = 0;
        if (r && r.carry !== undefined) { expr = r.carry; done = true; exprEl.textContent = pretty(expr) + " ="; }
        return;
      }
      if (OPS.indexOf(k) >= 0) {
        done = false; fpos = 0;
        if (!expr.trim() && k !== "−") return;
        expr = expr.replace(/\s*[+−×÷→]\s*$/, "").replace(/\s+$/, "");
        expr += " " + k + " ";
        show(); return;
      }
      if (done) { expr = ""; done = false; fpos = 0; }
      if (fpos && /^[\d.]$/.test(k)) return; // whole-number keys can't go after a fraction
      if (k === "'" || k === '"') fpos = 0;
      if (k === " ") { if (/\S$/.test(expr)) expr += " "; show(); return; }
      expr += k; show();
    }
    (o.pads || [[o.id + "-pad", o.keys]]).forEach(function (pd) {
      var pad = $(pd[0]);
      pd[1].forEach(function (row) { row.forEach(function (k) {
        var b = document.createElement("button"); b.type = "button";
        var key = k[0], label = k[1] || k[0], cls = k[2] || "";
        b.className = "key " + cls; b.setAttribute("data-k", key);
        if (cls === "mem") { // brittle candy key: two fleck layers + gloss that drift with tilt
          ["fl b", "fl a", "gl"].forEach(function (c) { var sp = document.createElement("span"); sp.className = c; b.appendChild(sp); });
          var lb = document.createElement("b"); lb.textContent = label; b.appendChild(lb);
        } else b.textContent = label;
        if (k[3]) b.style.gridColumn = "span " + k[3];
        b.addEventListener("click", function () { press(key); if (navigator.vibrate) navigator.vibrate(5); });
        pad.appendChild(b);
      }); });
    });
    showMem();
    show();
    return { press: press, refresh: function () { show(done); } };
  }

  // Split "a + b × c" into values and operators, honoring × ÷ before + −.
  function evalExpr(s, parseTerm, ops) {
    s = s.trim();
    var negFirst = s.charAt(0) === "−";
    if (negFirst) s = s.slice(1).trim();
    var parts = s.split(/\s*([+−×÷→])\s*/);
    if (negFirst) parts[0] = "−" + parts[0];
    if (parts.length % 2 === 0 || parts[parts.length - 1].trim() === "") throw new Error("Finish the entry");
    var vals = [], opl = [];
    for (var i = 0; i < parts.length; i++) {
      if (i % 2) opl.push(parts[i]);
      else {
        var t = parts[i].trim(), neg = false;
        if (t.charAt(0) === "−" || t.charAt(0) === "-") { neg = true; t = t.slice(1).trim(); }
        var v = parseTerm(t); if (neg) v.v = -v.v; vals.push(v);
      }
    }
    [["→"], ["×", "÷"], ["+", "−"]].forEach(function (level) {
      for (var j = 0; j < opl.length;) {
        if (level.indexOf(opl[j]) >= 0) { vals.splice(j, 2, ops[opl[j]](vals[j], vals[j + 1])); opl.splice(j, 1); }
        else j++;
      }
    });
    return vals[0];
  }
  function num(x) { var n = parseFloat(x); if (isNaN(n)) throw new Error("Check the entry"); return n; }
  function nice(n, d) { return (+n.toFixed(d)).toLocaleString("en-US", { maximumFractionDigits: d }); }
  function dimOps(addPlainAs) {
    return {
      "+": function (a, b) { return addSub(a, b, 1); },
      "−": function (a, b) { return addSub(a, b, -1); },
      "×": function (a, b) { if (a.d + b.d > 2) throw new Error("Too many units multiplied"); return { v: a.v * b.v, d: a.d + b.d }; },
      "÷": function (a, b) {
        if (b.v === 0) throw new Error("Can't divide by zero");
        if (a.d - b.d < 0) throw new Error("Can't divide by a length there");
        return { v: a.v / b.v, d: a.d - b.d };
      }
    };
    function addSub(a, b, sg) {
      var d = a.d;
      if (a.d !== b.d) { if (Math.min(a.d, b.d) === 0 && Math.max(a.d, b.d) === 1) d = 1; else throw new Error("Can't mix those units"); }
      return { v: a.v + sg * b.v, d: d };
    }
  }

  // ---------- Tape measure ----------
  var prec = parseInt(store("tb-prec"), 10) || 16;
  var TERM = /^(?:(\d+(?:\.\d+)?|\.\d+)\s*')?\s*(?:(\d+(?:\.\d+)?|\.\d+)(?:\s+(\d+)\/(\d+))?|(\d+)\/(\d+))?\s*(")?$/;
  function tapeTerm(t) {
    var m = TERM.exec(t);
    if (!m || t === "") throw new Error("Check the entry");
    var ft = m[1] !== undefined, inch = m[7] !== undefined;
    var v = (ft ? num(m[1]) * 12 : 0);
    if (m[2] !== undefined) v += num(m[2]);
    if (m[3] !== undefined) { if (+m[4] === 0) throw new Error("Can't divide by zero"); v += m[3] / m[4]; }
    if (m[5] !== undefined) { if (+m[6] === 0) throw new Error("Can't divide by zero"); v += m[5] / m[6]; }
    if (!ft && m[2] === undefined && m[5] === undefined) throw new Error("Check the entry");
    // fractions only make sense on a tape, so "3/8" or "7 3/8" count as inches
    return { v: v, d: ft || inch || m[3] !== undefined || m[5] !== undefined ? 1 : 0 };
  }
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  function fracIn(n, p) { var w = Math.floor(n / p), r = n % p; if (!r) return { w: w, f: "" }; var g = gcd(r, p); return { w: w, f: (r / g) + "/" + (p / g) }; }
  function fmtFtIn(inches, p) {
    var neg = inches < 0 && Math.round(Math.abs(inches) * p) > 0, n = Math.round(Math.abs(inches) * p), fi = fracIn(n, p);
    var ft = Math.floor(fi.w / 12), inch = fi.w % 12;
    var show = inch && fi.f ? inch + "-" + fi.f : inch ? String(inch) : fi.f || "0";
    var keep = inch && fi.f ? inch + " " + fi.f : inch ? String(inch) : fi.f || "0";
    return {
      s: (neg ? "−" : "") + (ft ? ft + "′ " : "") + show + "″",
      c: (neg ? "-" : "") + (ft ? ft + "' " : "") + keep + '"'
    };
  }
  function fmtIn(inches, p) {
    var n = Math.round(Math.abs(inches) * p), fi = fracIn(n, p);
    return (inches < 0 ? "−" : "") + (fi.w || !fi.f ? fi.w : "") + (fi.f ? (fi.w ? "-" : "") + fi.f : "") + "″";
  }
  // Live 1-inch tape along the bottom of the display; red locator drops from the top
  // to the exact fraction of the number being typed (in-between ticks for 1/32, 1/64...).
  var SV = "http://www.w3.org/2000/svg", rul = $("tape-ruler"), rMk, rLab, rL, rR;
  (function buildRuler() {
    var tp = document.createElement("div"); tp.className = "rtape";
    var svg = document.createElementNS(SV, "svg");
    svg.setAttribute("viewBox", "0 0 1000 46"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true");
    for (var i = 0; i <= 16; i++) {
      var x = 20 + i * 960 / 16, h = i % 16 === 0 ? 34 : i % 8 === 0 ? 26 : i % 4 === 0 ? 19 : i % 2 === 0 ? 13 : 8;
      var ln = document.createElementNS(SV, "line");
      ln.setAttribute("x1", x); ln.setAttribute("x2", x); ln.setAttribute("y1", 0); ln.setAttribute("y2", h);
      ln.setAttribute("stroke", "#111"); ln.setAttribute("vector-effect", "non-scaling-stroke");
      ln.setAttribute("stroke-width", i % 16 === 0 ? 2.4 : i % 4 === 0 ? 1.8 : 1.3);
      svg.appendChild(ln);
    }
    tp.appendChild(svg);
    rL = document.createElement("span"); rL.className = "rl"; tp.appendChild(rL);
    rR = document.createElement("span"); rR.className = "rr"; tp.appendChild(rR);
    rMk = document.createElement("div"); rMk.className = "rmk";
    rLab = document.createElement("b"); rLab.className = "rlab"; rMk.appendChild(rLab);
    var tri = document.createElement("i"); tri.className = "rtri"; rMk.appendChild(tri);
    var line = document.createElement("i"); line.className = "rline"; rMk.appendChild(line);
    rul.appendChild(tp); rul.appendChild(rMk);
  })();
  function exactFrac(f) { // nearest of 1/2 ... 1/64, reduced; "≈" if not exact
    for (var d = 2; d <= 64; d *= 2) { var n = f * d; if (Math.abs(n - Math.round(n)) < 1e-6) { n = Math.round(n); if (!n || n === d) return n ? "" : "0"; var g = gcd(n, d); return n / g + "/" + d / g; } }
    var m = Math.round(f * 64), g2 = gcd(m, 64); return "≈ " + m / g2 + "/" + 64 / g2;
  }
  var rulV = 0;
  function rulerAt(e, r) {
    // the locator always sits on the answer shown on the display (same rounding);
    // while an entry is half-typed it holds its last spot, and C sends it back to 0
    if (!String(e || "").trim()) rulV = 0;
    else if (r && r.raw && r.raw.d === 1) rulV = Math.round(Math.abs(r.raw.v) * prec) / prec;
    var v = Math.round(rulV * 1e6) / 1e6, whole = Math.floor(v), f = v - whole;
    var pct = 2 + f * 96;
    rMk.style.left = pct + "%";
    rLab.style.transform = "translateX(-" + (f * 100) + "%)";
    rLab.textContent = (exactFrac(f) || "0") + "″";
    rL.textContent = (whole % 12) + "″"; rR.textContent = (whole % 12 + 1) + "″";
  }
  var tapeView = store("tb-tapeview") === "1";
  function showView() {
    $("tape-vw").setAttribute("aria-checked", tapeView ? "true" : "false");
    $("tape-sub").classList.toggle("hidden", tapeView);
    rul.classList.toggle("hidden", !tapeView);
  }
  $("tape-vw").addEventListener("click", function () { tapeView = !tapeView; store("tb-tapeview", tapeView ? "1" : "0"); showView(); });
  showView();
  var tape = makeCalc({
    id: "tape", empty: "0″",
    pads: [
      ["tape-mem", [[["MC", "MC", "mem"], ["M+", "M+", "mem"], ["M−", "M−", "mem"], ["MR", "MR", "mem"]]]],
      ["tape-L", [
        [["C", "C", "fn"], ["±", "±", "fn"]],
        [["1"], ["2"]], [["3"], ["4"]], [["5"], ["6"]], [["7"], ["8"]], [["9"], ["0"]],
        [["."], ["⌫", "⌫", "fn"]],
        [["'", "ft ′", "unit"], ['"', "in ″", "unit"]]
      ]],
      ["tape-N", [
        [["N:1", "1", "fr"], ["N:2", "2", "fr"], ["N:3", "3", "fr"]],
        [["N:4", "4", "fr"], ["N:5", "5", "fr"], ["N:6", "6", "fr"]],
        [["N:7", "7", "fr"], ["N:8", "8", "fr"], ["N:9", "9", "fr"]],
        [["N:0", "0", "fr"], ["⌫", "⌫", "fn", 2]]
      ]],
      ["tape-D", [
        [["D:1", "1", "fr"], ["D:2", "2", "fr"], ["D:3", "3", "fr"]],
        [["D:4", "4", "fr"], ["D:5", "5", "fr"], ["D:6", "6", "fr"]],
        [["D:7", "7", "fr"], ["D:8", "8", "fr"], ["D:9", "9", "fr"]],
        [["D:0", "0", "fr"], ["⌫", "⌫", "fn", 2]]
      ]],
      ["tape-ops", [[["+", "+", "op"], ["−", "−", "op"], ["×", "×", "op"], ["÷", "÷", "op"], ["=", "=", "eq"]]]]
    ],
    onShow: function (e, r) { rulerAt(e, r); },
    recall: function (m) { return m.d === 1 ? fmtFtIn(m.v, prec).c : String(+m.v.toFixed(6)); },
    recallLabel: function (m) { return m.d === 1 ? fmtFtIn(m.v, prec).s : nice(m.v, 4); },
    evaluate: function (s) {
      var r = evalExpr(s, tapeTerm, dimOps());
      var exact = Math.abs(Math.round(r.v * prec) - r.v * prec) < 1e-6;
      if (r.d === 1) {
        var f = fmtFtIn(r.v, prec), lines = [];
        lines.push(fmtIn(r.v, prec) + " total inches");
        lines.push(nice(r.v, 4) + " in · " + nice(r.v / 12, 4) + " ft");
        lines.push(nice(r.v * 25.4, 1) + " mm · " + nice(r.v * 2.54, 2) + " cm");
        if (!exact) lines.push("Rounded to the nearest 1/" + prec + "″");
        return { main: (exact ? "" : "≈ ") + f.s, lines: lines, carry: f.c, raw: r };
      }
      if (r.d === 2) {
        return { main: nice(r.v / 144, 2) + " sq ft", lines: [nice(r.v, 2) + " sq in", nice(r.v * 0.00064516, 3) + " m²"], raw: r };
      }
      return { main: nice(r.v, 4), lines: [], carry: String(+r.v.toFixed(6)), raw: r };
    }
  });
  function markPrec() {
    Array.prototype.forEach.call(document.querySelectorAll("#tape-prec button[data-p]"), function (b) { b.classList.toggle("on", +b.getAttribute("data-p") === prec); });
  }
  Array.prototype.forEach.call(document.querySelectorAll("#tape-prec button[data-p]"), function (b) {
    b.addEventListener("click", function () { prec = +b.getAttribute("data-p"); store("tb-prec", prec); markPrec(); tape.refresh(); });
  });
  markPrec();

  // ---------- Time math ----------
  function timeTerm(t) {
    var m = /^(\d+):(\d{1,2})$/.exec(t);
    if (m) { if (+m[2] > 59) throw new Error("Minutes go up to 59"); return { v: (+m[1]) * 60 + (+m[2]), d: 1, clock: true }; }
    if (/^(\d+(\.\d+)?|\.\d+)$/.test(t)) return { v: num(t), d: 0 };
    throw new Error("Check the entry");
  }
  var tops = dimOps();
  var plainAdd = { "+": tops["+"], "−": tops["−"] };
  ["+", "−"].forEach(function (op) {
    tops[op] = function (a, b) { // plain number next to a time = hours
      if (a.d === 1 && b.d === 0) b = { v: b.v * 60, d: 1 };
      if (a.d === 0 && b.d === 1) a = { v: a.v * 60, d: 1 };
      return plainAdd[op](a, b);
    };
  });
  var tmul = tops["×"];
  tops["×"] = function (a, b) { if (a.d && b.d) throw new Error("Multiply a time by a plain number"); return tmul(a, b); };
  tops["→"] = function (a, b) {
    if (!a.clock || !b.clock) throw new Error("Use clock times on both sides of →");
    var d = ((b.v - a.v) % 1440 + 1440) % 1440;
    return { v: d, d: 1 };
  };
  function hm(min) {
    var neg = min < 0, m = Math.round(Math.abs(min)), h = Math.floor(m / 60), r = m % 60;
    return (neg ? "−" : "") + h + ":" + (r < 10 ? "0" : "") + r;
  }
  makeCalc({
    id: "time", empty: "0:00",
    keys: [
      [["C", "C", "fn"], ["⌫", "⌫", "fn"], ["÷", "÷", "op"], ["×", "×", "op"]],
      [["7"], ["8"], ["9"], ["−", "−", "op"]],
      [["4"], ["5"], ["6"], ["+", "+", "op"]],
      [["1"], ["2"], ["3"], [":", ":", "unit"]],
      [["0"], ["."], ["→", "→ to", "unit"], ["=", "=", "eq"]]
    ],
    evaluate: function (s) {
      var r = evalExpr(s, timeTerm, tops);
      if (r.d === 0) return { main: nice(r.v, 4), lines: [], carry: String(+r.v.toFixed(6)) };
      var lines = [nice(r.v / 60, 2) + " hours (decimal)", nice(Math.round(r.v), 0) + " minutes"];
      var a = Math.abs(r.v);
      if (a >= 1440) { var dd = Math.floor(Math.round(a) / 1440); lines.push(dd + (dd === 1 ? " day " : " days ") + hm(Math.round(a) % 1440)); }
      if (a > 2400) lines.push("40:00 regular + " + hm(a - 2400) + " over 40");
      else if (a > 480 && a <= 1440) lines.push("8:00 regular + " + hm(a - 480) + " over 8");
      return { main: hm(r.v), lines: lines, carry: hm(r.v).replace("−", "") === hm(r.v) ? hm(r.v) : undefined };
    }
  });

  // ---------- Date math ----------
  var DAY = 86400000, WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function parse(v) { var p = v.split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
  function utc(d) { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
  function long(d) { return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }); }
  function busDays(a, b) { // weekdays after a, through b
    var n = 0, s = a < b ? 1 : -1, d = new Date(a);
    while (utc(d) !== utc(b)) { d.setDate(d.getDate() + s); if (d.getDay() % 6) n += s; }
    return n;
  }
  var today = iso(new Date());
  ["d-a", "d-b", "d-s"].forEach(function (id) { $(id).value = today; });

  function between() {
    if (!$("d-a").value || !$("d-b").value) return;
    var a = parse($("d-a").value), b = parse($("d-b").value);
    var n = Math.round((utc(b) - utc(a)) / DAY), inc = $("d-inc").checked ? (n >= 0 ? 1 : -1) : 0;
    var total = n + inc, abs = Math.abs(total);
    $("d-days").textContent = (total < 0 ? "−" : "") + abs.toLocaleString("en-US") + (abs === 1 ? " day" : " days");
    var lines = [];
    lines.push(Math.floor(abs / 7) + " weeks " + (abs % 7) + " days");
    var bd = busDays(a, b) + (inc && a.getDay() % 6 ? inc : 0);
    lines.push(Math.abs(bd) + " weekdays (Mon–Fri)");
    var lo = a < b ? a : b, hi = a < b ? b : a, mo = (hi.getFullYear() - lo.getFullYear()) * 12 + hi.getMonth() - lo.getMonth();
    if (hi.getDate() < lo.getDate()) mo--;
    if (mo > 0) {
      var t = new Date(lo); t.setMonth(t.getMonth() + mo);
      var rd = Math.round((utc(hi) - utc(t)) / DAY);
      lines.push(Math.floor(mo / 12) ? Math.floor(mo / 12) + " yr " + (mo % 12) + " mo " + rd + " d" : mo + " mo " + rd + " d");
    }
    lines.push(WD[a.getDay()] + " → " + WD[b.getDay()]);
    $("d-bsub").textContent = lines.join(" · ");
  }
  var addN = parseInt(store("tb-addn"), 10); if (isNaN(addN)) addN = 30;
  function addDays() {
    if (!$("d-s").value) return;
    var s = parse($("d-s").value), d = new Date(s), bus = $("d-bus").checked;
    $("d-n").textContent = addN;
    if (bus) { var left = Math.abs(addN), st = addN < 0 ? -1 : 1; while (left) { d.setDate(d.getDate() + st); if (d.getDay() % 6) left--; } }
    else d.setDate(d.getDate() + addN);
    $("d-res").textContent = long(d);
    var cal = Math.round((utc(d) - utc(s)) / DAY);
    $("d-rsub").textContent = bus ? cal + " calendar days · weekends skipped, holidays not" : (d.getDay() % 6 ? "" : "Falls on a weekend");
    store("tb-addn", addN);
  }
  ["d-a", "d-b", "d-inc"].forEach(function (id) { $(id).addEventListener("input", between); $(id).addEventListener("change", between); });
  ["d-s", "d-bus"].forEach(function (id) { $(id).addEventListener("input", addDays); $(id).addEventListener("change", addDays); });
  [["d-minus", -1], ["d-plus", 1]].forEach(function (x) {
    var b = $(x[0]), t1 = 0, t2 = 0;
    function stop() { clearTimeout(t1); clearInterval(t2); }
    b.addEventListener("pointerdown", function (e) {
      e.preventDefault(); addN += x[1]; addDays();
      t1 = setTimeout(function () { t2 = setInterval(function () { addN += x[1]; addDays(); }, 70); }, 400);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { b.addEventListener(n, stop); });
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  });
  Array.prototype.forEach.call(document.querySelectorAll("#d-chips button"), function (b) {
    b.addEventListener("click", function () { addN = +b.getAttribute("data-n"); addDays(); });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-today]"), function (b) {
    b.addEventListener("click", function () { var el = $(b.getAttribute("data-today")); el.value = iso(new Date()); el.dispatchEvent(new Event("change")); });
  });
  between(); addDays();
})();

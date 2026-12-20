(function () {
  // Date Math > Countdown: makes a countdown picture for emails (redrawn each time it's opened) and a live one for web pages.
  var $ = function (id) { return document.getElementById(id); };
  if (!$("cd-make")) return;
  var ZONES = [["America/Los_Angeles", "Pacific"], ["America/Denver", "Mountain"], ["America/Phoenix", "Arizona"], ["America/Chicago", "Central"],
    ["America/New_York", "Eastern"], ["America/Anchorage", "Alaska"], ["Pacific/Honolulu", "Hawaii"], ["UTC", "UTC"]];
  var STYLES = [["midnight", "#1e293b", "#38bdf8"], ["daylight", "#ffffff", "#2563eb"], ["crimson", "#ffffff", "#d90f20"], ["forest", "#14302a", "#34d399"],
    ["sunset", "#3d1a2c", "#fb923c"], ["lavender", "#2a2445", "#a78bfa"], ["gold", "#111111", "#f5d061"]];
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  var style = store("tb-cd-style") || "midnight", made = null, timer = 0, mode = store("tb-cd-mode") === "web" ? "web" : "email";
  function setMode(m) {
    mode = m; store("tb-cd-mode", m);
    Array.prototype.forEach.call($("cd-mode").children, function (b) { b.classList.toggle("on", b.dataset.m === m); });
    $("cd-img").classList.toggle("hidden", m !== "email");
    $("cd-frame").classList.toggle("hidden", m !== "web");
    $("cd-hint-email").classList.toggle("hidden", m !== "email");
    $("cd-hint-web").classList.toggle("hidden", m !== "web");
    Array.prototype.forEach.call(document.querySelectorAll("#cd-out [data-for]"), function (b) { b.classList.toggle("hidden", b.dataset.for !== m); });
    if (made) { $("cd-code").value = m === "web" ? webHtml(made) : emailHtml(made); $("cd-frame").src = base + "/c/" + made.id + "?embed"; }
    else refresh();
  }

  var zsel = $("cd-z"), myZone = "";
  try { myZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}
  ZONES.forEach(function (z) { var o = document.createElement("option"); o.value = z[0]; o.textContent = z[1] + " time"; zsel.appendChild(o); });
  zsel.value = ZONES.some(function (z) { return z[0] === myZone; }) ? myZone : "America/Los_Angeles";

  var sbox = $("cd-s");
  STYLES.forEach(function (s) {
    var b = document.createElement("button"); b.type = "button"; b.className = "cdsw"; b.setAttribute("aria-label", s[0] + " style"); b.dataset.s = s[0];
    b.style.background = "linear-gradient(135deg," + s[1] + " 55%," + s[2] + " 55%)";
    b.addEventListener("click", function () { style = s[0]; store("tb-cd-style", style); paint(); changed(); });
    sbox.appendChild(b);
  });
  function paint() { Array.prototype.forEach.call(sbox.children, function (b) { b.classList.toggle("on", b.dataset.s === style); }); }
  paint();

  var d0 = new Date(Date.now() + 30 * 864e5);
  $("cd-d").value = d0.getFullYear() + "-" + ("0" + (d0.getMonth() + 1)).slice(-2) + "-" + ("0" + d0.getDate()).slice(-2);

  function offset(ms, zone) { // minutes the zone is ahead of UTC at that moment
    var p = {}; new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = +x.value; });
    return (Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - ms) / 60000;
  }
  function when() {
    var d = $("cd-d").value.split("-"), t = ($("cd-t").value || "00:00").split(":");
    if (d.length !== 3) return null;
    var guess = Date.UTC(+d[0], +d[1] - 1, +d[2], +t[0], +t[1]);
    var ms = guess - offset(guess, zsel.value) * 60000;
    return ms - (offset(ms, zsel.value) - offset(guess, zsel.value)) * 60000; // daylight-saving edge
  }
  function fields() { return { n: $("cd-n").value.trim(), t: when(), z: zsel.value, s: style }; }

  function refresh() {
    var f = fields(); if (!f.t) return;
    var q = new URLSearchParams({ n: f.n || "Event name", t: f.t, z: f.z, s: f.s }).toString();
    if (mode === "web") $("cd-frame").src = "/c/preview?embed&" + q;
    else { $("cd-img").src = "/c/preview.gif?" + q; $("cd-img").alt = "Preview of the countdown"; }
  }
  function changed() {
    made = null; $("cd-out").classList.add("hidden"); $("cd-err").textContent = "";
    clearTimeout(timer); timer = setTimeout(refresh, 350);
  }
  ["cd-n", "cd-d", "cd-t"].forEach(function (id) { $(id).addEventListener("input", changed); });
  zsel.addEventListener("change", changed);
  var base = location.origin;
  Array.prototype.forEach.call($("cd-mode").children, function (b) { b.addEventListener("click", function () { setMode(b.dataset.m); }); });
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function emailHtml(m) {
    var page = base + "/c/" + m.id, alt = esc(m.n + " countdown to " + m.when);
    return '<a href="' + page + '" target="_blank" style="display:block; text-align:center;"><img src="' + page + '.gif" width="300" alt="' + alt +
      '" style="max-width: 300px; width: 100%; height: auto; border: 0;"></a>\n<p style="margin:8px 0 0; text-align:center;">' + esc(m.n) + ": " + esc(m.when) +
      '. <a href="' + page + '" target="_blank">View the countdown</a></p>';
  }
  function webHtml(m) {
    return '<iframe src="' + base + "/c/" + m.id + '?embed" title="' + esc(m.n) + ' countdown" style="width:100%; max-width:440px; height:190px; border:0;" loading="lazy"></iframe>';
  }
  function toast(t) { var el = $("toast"); el.textContent = t; el.classList.add("show"); setTimeout(function () { el.classList.remove("show"); }, 1400); }
  function copyText(s, msg) {
    (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(function () { toast(msg); }, function () {
      var ta = $("cd-code"); ta.value = s; ta.select(); try { document.execCommand("copy"); toast(msg); } catch (e) {}
    });
  }
  function show(m) {
    made = m;
    $("cd-img").src = base + "/c/" + m.id + ".gif?v=" + Date.now();
    $("cd-out").classList.remove("hidden");
    setMode(mode);
  }

  $("cd-make").addEventListener("click", function () {
    var f = fields(), err = $("cd-err");
    if (!f.n) { err.textContent = "Give the event a name."; $("cd-n").focus(); return; }
    if (!f.t) { err.textContent = "Pick a date."; return; }
    if (f.t < Date.now()) { err.textContent = "That time has already passed."; return; }
    err.textContent = ""; $("cd-make").disabled = true;
    fetch("/api/cd", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "Couldn't make it"); return j; }); })
      .then(function (j) {
        var m = { id: j.id, n: f.n, when: j.when, t: f.t };
        var list = saved(); list.unshift(m); store("tb-cd-list", JSON.stringify(list.slice(0, 20)));
        show(m); drawList();
      })
      .catch(function (e) { err.textContent = e.message || "Couldn't make it. Check your connection."; })
      .then(function () { $("cd-make").disabled = false; });
  });

  $("cd-email").addEventListener("click", function () { // rich copy: pastes as the picture + link into Gmail, Outlook, Apple Mail
    if (!made) return;
    var html = emailHtml(made);
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([made.n + ": " + made.when + " " + base + "/c/" + made.id], { type: "text/plain" }) })])
        .then(function () { toast("Copied. Paste into your email"); }, function () { copyText(html, "Copied the HTML"); });
    } else copyText(html, "Copied the HTML");
  });
  $("cd-html").addEventListener("click", function () { if (made) { $("cd-code").value = emailHtml(made); copyText(emailHtml(made), "Email HTML copied"); } });
  $("cd-web").addEventListener("click", function () { if (made) { $("cd-code").value = webHtml(made); copyText(webHtml(made), "Web page code copied"); } });
  $("cd-link").addEventListener("click", function () { if (made) copyText(base + "/c/" + made.id, "Link copied"); });
  $("cd-open").addEventListener("click", function () { if (made) window.open(base + "/c/" + made.id, "_blank", "noopener"); });

  function saved() { try { return JSON.parse(store("tb-cd-list") || "[]"); } catch (e) { return []; } }
  function drawList() {
    var box = $("cd-list"), list = saved().filter(function (m) { return m.t > Date.now() - 7 * 864e5; });
    box.textContent = "";
    if (!list.length) return;
    var h = document.createElement("div"); h.className = "cdlh"; h.textContent = "Your countdowns on this phone"; box.appendChild(h);
    list.forEach(function (m) {
      var b = document.createElement("button"); b.type = "button"; b.className = "cdli";
      var t = document.createElement("b"); t.textContent = m.n; var s = document.createElement("span"); s.textContent = m.when;
      b.appendChild(t); b.appendChild(s);
      b.addEventListener("click", function () { show(m); $("cd-out").scrollIntoView({ behavior: "smooth", block: "center" }); });
      box.appendChild(b);
    });
  }
  drawList();
  setMode(mode);
})();

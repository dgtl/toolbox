(function () {
  // Touch and hold a tile: tiles wiggle, drag them into any order, tap Done. Order is saved on this device.
  var grid = document.querySelector(".tiles"), bar = document.getElementById("tile-bar"), KEY = "tb-order";
  if (!grid) return;
  function tiles() { return Array.prototype.slice.call(grid.querySelectorAll(".tile")); }
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "[]");
    saved.forEach(function (k) { var t = grid.querySelector('.tile[data-go="' + k + '"]'); if (t) grid.appendChild(t); });
    tiles().forEach(function (t) { if (saved.indexOf(t.getAttribute("data-go")) < 0) grid.appendChild(t); }); // new tools go last
  } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(tiles().map(function (t) { return t.getAttribute("data-go"); }))); } catch (e) {} }

  var editing = false, hold = 0, drag = null, sx = 0, sy = 0, justDone = 0;
  function setEdit(on) {
    editing = on;
    document.body.classList.toggle("jiggle", on);
    bar.classList.toggle("hidden", !on);
    tiles().forEach(function (t, i) { t.style.animationDelay = on ? (-(i * 0.13) % 0.5).toFixed(2) + "s" : ""; });
    if (!on) justDone = Date.now();
  }
  window.tbTilesBusy = function () { return editing || Date.now() - justDone < 400; };
  document.getElementById("tile-done").addEventListener("click", function () { setEdit(false); });
  document.addEventListener("pointerdown", function (e) { // tap outside the tiles to finish
    if (editing && !drag && !e.target.closest(".tile") && !e.target.closest("#tile-bar")) setEdit(false);
  });
  window.addEventListener("hashchange", function () { if (editing) setEdit(false); });

  function place(t, x, y) { // keep the tile under the finger
    t.style.translate = "0 0";
    var r = t.getBoundingClientRect();
    t.style.translate = (x - drag.ox - r.left) + "px " + (y - drag.oy - r.top) + "px";
  }
  function startDrag(t, x, y) {
    var r = t.getBoundingClientRect();
    drag = { t: t, ox: x - r.left, oy: y - r.top, slots: tiles().map(function (u) { return u.getBoundingClientRect(); }) };
    t.classList.add("drag");
  }
  function flip(fn) { // slide the other tiles into their new spots
    var others = tiles().filter(function (t) { return !drag || t !== drag.t; });
    var before = others.map(function (t) { return t.getBoundingClientRect(); });
    fn();
    others.forEach(function (t, i) {
      var a = t.getBoundingClientRect(), dx = before[i].left - a.left, dy = before[i].top - a.top;
      if (!dx && !dy) return;
      t.style.transition = "none"; t.style.translate = dx + "px " + dy + "px";
      t.getBoundingClientRect();
      t.style.transition = "translate .22s ease"; t.style.translate = "0 0";
    });
  }
  function moveTo(x, y) {
    place(drag.t, x, y);
    // which grid spot is the finger over? (spots measured when the drag began, so moving tiles don't confuse it)
    var to = -1, best = 1e9;
    drag.slots.forEach(function (r, i) {
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2, d = Math.abs(x - cx) / r.width + Math.abs(y - cy) / r.height;
      if (d < best) { best = d; to = i; }
    });
    var list = tiles(), from = list.indexOf(drag.t);
    if (to < 0 || to === from || best > 1.2) return;
    var tgt = list[to];
    flip(function () { grid.insertBefore(drag.t, to > from ? tgt.nextSibling : tgt); });
    place(drag.t, x, y);
  }
  function endDrag() {
    if (!drag) return;
    var t = drag.t; drag = null;
    t.classList.remove("drag");
    t.style.transition = "translate .18s ease"; t.style.translate = "0 0";
    setTimeout(function () { t.style.transition = ""; }, 200);
    save();
  }

  document.addEventListener("pointermove", function (e) { if (drag) moveTo(e.clientX, e.clientY); });
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);

  tiles().forEach(function (t) {
    t.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    t.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      sx = e.clientX; sy = e.clientY;
      if (editing) { startDrag(t, e.clientX, e.clientY); return; }
      clearTimeout(hold);
      hold = setTimeout(function () {
        hold = 0; setEdit(true);
        if (navigator.vibrate) try { navigator.vibrate(12); } catch (x) {}
        startDrag(t, sx, sy);
      }, 480);
    });
    t.addEventListener("pointermove", function (e) {
      if (hold && Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 10) { clearTimeout(hold); hold = 0; }
    });
    t.addEventListener("pointerup", function () { clearTimeout(hold); hold = 0; });
    t.addEventListener("pointercancel", function () { clearTimeout(hold); hold = 0; });
    t.addEventListener("touchmove", function (e) { if (drag || editing) e.preventDefault(); }, { passive: false }); // no scrolling mid-drag
  });
})();

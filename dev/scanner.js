// Camera barcode scanning, ported from PoliceDoc (scan.js + viewfinder.js). Runs on the phone.
var AccScan = (function () {
const loaded = {};
function loadScript(src) {
  if (!loaded[src]) {
    loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      const n = document.querySelector('script[nonce]'); if (n) s.nonce = n.nonce;
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
  }
  return loaded[src];
}

// Ask the phone for a photo (opens the rear camera on phones).
function takePhoto() {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
    inp.hidden = true;
    inp.onchange = () => { resolve(inp.files && inp.files[0] ? inp.files[0] : null); inp.remove(); };
    document.body.appendChild(inp);
    inp.click();
  });
}

async function fileToCanvas(file, max = 2200) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Could not open the photo')); i.src = url;
    });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

function rotate(c, deg) {
  const r = document.createElement('canvas');
  const swap = deg % 180 !== 0;
  r.width = swap ? c.height : c.width; r.height = swap ? c.width : c.height;
  const x = r.getContext('2d');
  x.translate(r.width / 2, r.height / 2); x.rotate(deg * Math.PI / 180);
  x.drawImage(c, -c.width / 2, -c.height / 2);
  return r;
}

// ---------- VIN rules ----------
const VAL = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const W = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
function vinValid(v) {
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (/\d/.test(v[i]) ? +v[i] : VAL[v[i]]) * W[i];
  const r = sum % 11;
  return (r === 10 ? 'X' : String(r)) === v[8];
}
// Find a valid VIN in messy text, fixing the usual misreads.
function findVin(text) {
  const cleaned = String(text || '').toUpperCase().replace(/[OQ]/g, '0').replace(/[I|]/g, '1');
  const looksReal = (v) => vinValid(v) && /\d{3}$/.test(v) && (v.match(/\d/g) || []).length >= 5;
  // 1) A single word that is the VIN.
  for (const tok of cleaned.split(/\s+/)) {
    const t = tok.replace(/[^A-Z0-9]/g, '');
    for (let i = 0; i + 17 <= t.length && t.length <= 19; i++) if (looksReal(t.slice(i, i + 17))) return t.slice(i, i + 17);
  }
  // 2) A VIN split by stray spaces within one line.
  for (const line of cleaned.split('\n')) {
    const t = line.replace(/[^A-Z0-9]/g, '');
    for (let i = 0; i + 17 <= t.length; i++) if (looksReal(t.slice(i, i + 17))) return t.slice(i, i + 17);
  }
  return null;
}


// ---------- Code 39 by hand ----------
// VIN stickers on door jambs are almost always Code 39. Phone pictures of them are hard for the
// usual readers: glare, small bars, and labels printed light-on-dark (BMW, Mercedes and others).
// This reads Code 39 line by line on its own: each character's 9 bars and spaces are judged
// against each other (the 3 widest are the wide ones), so uneven light and either polarity work.
// Lines that agree are counted; a result needs 2 agreeing lines or a valid VIN check digit.
const C39 = { '000110100': '0', '100100001': '1', '001100001': '2', '101100000': '3', '000110001': '4', '100110000': '5', '001110000': '6', '000100101': '7', '100100100': '8', '001100100': '9',
  '100001001': 'A', '001001001': 'B', '101001000': 'C', '000011001': 'D', '100011000': 'E', '001011000': 'F', '000001101': 'G', '100001100': 'H', '001001100': 'I', '000011100': 'J',
  '100000011': 'K', '001000011': 'L', '101000010': 'M', '000010011': 'N', '100010010': 'O', '001010010': 'P', '000000111': 'Q', '100000110': 'R', '001000110': 'S', '000010110': 'T',
  '110000001': 'U', '011000001': 'V', '111000000': 'W', '010010001': 'X', '110010000': 'Y', '011010000': 'Z', '010000101': '-', '110000100': '.', '011000100': ' ', '010010100': '*',
  '010101000': '$', '010100010': '/', '010001010': '+', '000101010': '%' };
function c39Char(w, j) {
  // indexes of the 3 widest of w[j..j+8]
  let a = -1, b = -1, c = -1;
  for (let i = 0; i < 9; i++) {
    const v = w[j + i];
    if (a < 0 || v > w[j + a]) { c = b; b = a; a = i; } else if (b < 0 || v > w[j + b]) { c = b; b = i; } else if (c < 0 || v > w[j + c]) c = i;
  }
  let key = '';
  for (let i = 0; i < 9; i++) key += i === a || i === b || i === c ? '1' : '0';
  return C39[key];
}
// One line of brightness values -> Code 39 text, or null.
function c39Line(row) {
  const n = row.length, k = Math.max(15, Math.round(n / 40)) | 1, h = k >> 1;
  // running local average (threshold), then sub-pixel crossings
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + row[i];
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) { const lo = Math.max(0, i - h), hi = Math.min(n, i + h + 1); d[i] = row[i] - (pre[hi] - pre[lo]) / (hi - lo); }
  const xs = [];
  for (let i = 0; i < n - 1; i++) if ((d[i] > 0) !== (d[i + 1] > 0)) xs.push(i + d[i] / (d[i] - d[i + 1]));
  if (xs.length < 30) return null;
  const firstLight = d[Math.min(n - 1, Math.floor(xs[0]) + 1)] > 0;
  const w = []; for (let i = 1; i < xs.length; i++) w.push(xs[i] - xs[i - 1]);
  for (const barsLight of [false, true]) {
    for (let s = 0; s + 9 <= w.length; s++) {
      const light = s % 2 === 0 ? firstLight : !firstLight;
      if (light !== barsLight || c39Char(w, s) !== '*') continue;
      let txt = '*';
      for (let j = s + 10; j + 9 <= w.length; j += 10) {
        const ch = c39Char(w, j);
        if (!ch) break;
        txt += ch;
        if (ch === '*') break;
      }
      if (txt.length > 4 && txt.endsWith('*')) return txt.slice(1, -1);
    }
  }
  return null;
}
// lum: brightness array (w x h). Reads rows (and columns when cols is set) a few pixels apart.
function c39Scan(lum, W, H, { cols = false, step = 0 } = {}) {
  const votes = new Map();
  const add = (t) => { if (t && t.length >= 5) votes.set(t, (votes.get(t) || 0) + 1); };
  const ys = Math.max(2, step || Math.round(H / 160));
  for (let y = 1; y < H - 1; y += ys) {
    const row = new Float64Array(W);
    for (let x = 0; x < W; x++) row[x] = (lum[(y - 1) * W + x] + lum[y * W + x] + lum[(y + 1) * W + x]) / 3;
    add(c39Line(row));
  }
  if (cols) {
    const xs = Math.max(2, step || Math.round(W / 160));
    for (let x = 1; x < W - 1; x += xs) {
      const col = new Float64Array(H);
      for (let y = 0; y < H; y++) col[y] = (lum[y * W + x - 1] + lum[y * W + x] + lum[y * W + x + 1]) / 3;
      add(c39Line(col));
    }
  }
  return [...votes].filter(([t, n]) => n >= 2 || vinValid(t.replace(/^I(?=.{17}$)/, ''))).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}
const lumOf = (c) => {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  const lum = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) lum[j] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  return lum;
};

// ---------- barcode ----------
// quick: one fast pass (for the live viewfinder, which retries several times a second).
let fmtP = null;
async function barcodeTexts(canvas, opts = {}) {
  const out = [];
  if ('BarcodeDetector' in window) {
    try {
      fmtP ||= window.BarcodeDetector.getSupportedFormats().then((ok) => ['code_39', 'code_128', 'data_matrix', 'qr_code', 'pdf417', 'aztec'].filter((f) => ok.includes(f))).catch(() => ['code_39', 'code_128', 'data_matrix', 'qr_code', 'pdf417']);
      const det = new window.BarcodeDetector({ formats: await fmtP });
      for (const r of await det.detect(canvas)) out.push(r.rawValue);
      if (out.length) return out;
    } catch { /* fall through to ZXing */ }
  }
  // Code 39 by hand (fast; reads glare, small bars and light-on-dark VIN labels).
  // A VIN read this way finishes; anything else it reads is kept and the other readers still run
  // (so a driver license or a QR code isn't cut short).
  try {
    const t = c39Scan(lumOf(canvas), canvas.width, canvas.height, { cols: !opts.quick });
    if (t.some((x) => vinValid(x.replace(/^I(?=.{17}$)/, '')))) return t;
    out.push(...t);
  } catch { /* keep going */ }
  await loadScript('/zxing.js');
  const Z = window.ZXing;
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.PDF_417, Z.BarcodeFormat.AZTEC].filter((f) => f !== undefined));
  if (!opts.quick) hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  let found = false;
  for (const deg of opts.quick ? [0] : [0, 90, 270, 180]) {
    const c = deg ? rotate(canvas, deg) : canvas;
    const lum = lumOf(c);
    // As printed, then (for light-on-dark labels) with light and dark swapped.
    for (const inv of opts.quick ? [false] : [false, true]) {
      if (inv) for (let i = 0; i < lum.length; i++) lum[i] = 255 - lum[i];
      try {
        const src = new Z.RGBLuminanceSource(lum, c.width, c.height);
        const res = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src)));
        if (res) { out.push(res.getText()); found = true; break; }
      } catch { /* not found */ }
    }
    if (found) break;
  }
  return [...new Set(out)];
}


function addCss() {}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch { return null; }
}

function shell(stream, top, overlay, bottom) {
  addCss();
  const el = document.createElement('div');
  el.className = 'vf';
  el.innerHTML = `<video playsinline muted autoplay></video>${overlay}<div class="vf-top">${top}</div><div class="vf-bot">${bottom}</div><div class="vf-flash"></div>`;
  document.body.appendChild(el);
  const video = el.querySelector('video');
  video.srcObject = stream;
  video.play().catch(() => {});
  const stop = () => { stream.getTracks().forEach((t) => t.stop()); el.remove(); };
  return { el, video, stop };
}

// The part of the video frame under a screen rectangle (video uses object-fit: cover).
function frameRect(video, r) {
  const vw = video.videoWidth, vh = video.videoHeight, sw = video.clientWidth, sh = video.clientHeight;
  const sc = Math.max(sw / vw, sh / vh), ox = (sw - vw * sc) / 2, oy = (sh - vh * sc) / 2;
  const vr = video.getBoundingClientRect();
  const x = (r.left - vr.left - ox) / sc, y = (r.top - vr.top - oy) / sc;
  return { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(vw - Math.max(0, x), r.width / sc), h: Math.min(vh - Math.max(0, y), r.height / sc) };
}
function grab(video, rect, maxW = 1600) {
  const s = Math.min(1, maxW / rect.w);
  const c = document.createElement('canvas');
  c.width = Math.round(rect.w * s); c.height = Math.round(rect.h * s);
  c.getContext('2d').drawImage(video, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
  return c;
}

// opts.ai: optional (canvas) => { vin, box } | null. With it, holding on a printed VIN (no barcode) for a
// moment freezes the picture, a white glow sweeps the band while it's read, then outlines the characters.
function liveBarcode(opts = {}) {
  return liveCode({
    top: opts.ai ? 'Line up the red line across the VIN<small>Barcode or printed VIN: it reads by itself. Printed VIN? Hold steady on it for a moment. Barcode running up and down? Tap Rotate.</small>'
      : 'Line up the red line across the VIN barcode<small>It reads by itself. Barcode running up and down? Tap Rotate. No barcode? Tap Take a photo and fill the photo with the printed VIN.</small>',
    accept: (t) => { const vin = findVin(String(t).replace(/^I(?=[A-HJ-NPR-Z0-9]{17}$)/, '')); return vin ? { vin } : null; },
    idle: opts.ai ? { after: 2500, run: opts.ai } : null,
  });
}

// A canvas turned a quarter turn, so a barcode running up and down reads like one running across.
function turn(c) {
  const r = document.createElement('canvas');
  r.width = c.height; r.height = c.width;
  const x = r.getContext('2d'); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
  return r;
}

// Any barcode: accept(text) returns a result to finish with, or null to keep reading.
// opts: { top (HTML), accept, band (height of the reading band, % of the screen), maxW }
// The red line can be turned 90 degrees with the Rotate button (for a barcode running up and
// down, like one on a B pillar). Each frame reads along the red line first, then the other way.
async function liveCode(opts) {
  const stream = await openCamera();
  if (!stream) return { fallback: true };
  return new Promise((resolve) => {
    const { el, video, stop } = shell(stream, opts.top,
      `<div class="vf-band"></div><div class="vf-line"></div>`,
      '<button data-act="rotate" class="rot" aria-label="Rotate the red line 90 degrees"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>Rotate</button><button data-act="photo">Take a photo instead</button><button data-act="cancel">Cancel</button>');
    let vert = false, t0 = performance.now(), tries = 0;
    el.querySelector('[data-act="rotate"]').addEventListener('click', () => { vert = !vert; el.classList.toggle('vert', vert); t0 = performance.now(); });
    // No barcode after a moment: hold the picture and read the printed characters (opts.idle.run).
    const topEl = el.querySelector('.vf-top'), topHtml = topEl.innerHTML;
    const readHeld = async () => {
      const vw = video.videoWidth, vh = video.videoHeight, full = grab(video, { x: 0, y: 0, w: vw, h: vh }, 1800);
      const still = document.createElement('canvas'); still.className = 'vf-still'; still.width = full.width; still.height = full.height;
      still.getContext('2d').drawImage(full, 0, 0); video.after(still);
      el.classList.add('reading'); topEl.innerHTML = 'Reading the printed VIN...<small>Hold on a second.</small>';
      let res = null; try { res = await opts.idle.run(full); } catch { res = null; }
      if (done) return;
      if (res && res.vin) {
        tries = 99; clearInterval(timer); el.querySelector('.vf-line').style.opacity = '0'; // done reading; closes in a moment
        if (Array.isArray(res.box)) { // outline the characters on the held picture
          const vr = video.getBoundingClientRect(), sc = Math.max(vr.width / vw, vr.height / vh), ox = (vr.width - vw * sc) / 2, oy = (vr.height - vh * sc) / 2;
          const [y0, x0, y1, x1] = res.box.map((n) => n / 1000), g = document.createElement('div'); g.className = 'vf-glow';
          Object.assign(g.style, { left: `${vr.left + ox + x0 * vw * sc - 6}px`, top: `${vr.top + oy + y0 * vh * sc - 6}px`, width: `${(x1 - x0) * vw * sc + 12}px`, height: `${(y1 - y0) * vh * sc + 12}px` });
          el.appendChild(g);
        }
        el.classList.remove('reading'); topEl.innerHTML = `VIN read<small>${res.vin}</small>`;
        try { navigator.vibrate?.(80); } catch { /* no vibration */ }
        setTimeout(() => finish({ vin: res.vin, how: 'ai' }), 1100);
        return;
      }
      still.remove(); el.classList.remove('reading'); tries += 1; t0 = performance.now();
      topEl.innerHTML = tries < 2 ? 'Couldn\'t read a VIN there<small>Get closer so the VIN fills the band, avoid glare, and hold steady. Or aim at the barcode.</small>'
        : 'Still no VIN<small>Aim at the barcode, or tap Take a photo.</small>';
      setTimeout(() => { if (!done && !el.classList.contains('reading')) topEl.innerHTML = topHtml; }, 3500);
    };
    let done = false, busy = false;
    const finish = (v) => { if (done) return; done = true; clearInterval(timer); stop(); resolve(v); };
    el.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(null));
    el.querySelector('[data-act="photo"]').addEventListener('click', () => finish({ fallback: true }));
    const band = el.querySelector('.vf-band'), line = el.querySelector('.vf-line');
    const timer = setInterval(async () => {
      if (busy || done || !video.videoWidth) return;
      busy = true;
      if (opts.idle && tries < 2 && performance.now() - t0 > opts.idle.after) { try { await readHeld(); } catch { /* keep scanning */ } busy = false; return; }
      try {
        // Along the red line first (the band's rows across the full frame, or its columns down the
        // full frame when rotated), then the other direction if that didn't read.
        const r = frameRect(video, band.getBoundingClientRect());
        const vr = video.getBoundingClientRect();
        const across = () => (vert ? frameRect(video, { left: vr.left + vr.width * 0.04, top: vr.top + vr.height * (0.5 - (opts.band || 34) / 200), width: vr.width * 0.92, height: vr.height * (opts.band || 34) / 100 }) : r);
        const down = () => (vert ? r : frameRect(video, { left: vr.left + vr.width * 0.29, top: vr.top + vr.height * 0.13, width: vr.width * 0.42, height: vr.height * 0.7 }));
        const rowsCanvas = () => { const a = across(); return grab(video, { x: 0, y: a.y, w: video.videoWidth, h: a.h }, opts.maxW || 1920); };
        const colsCanvas = () => { const b = down(); return turn(grab(video, { x: b.x, y: 0, w: b.w, h: video.videoHeight }, opts.maxW || 1920)); };
        let hit = null;
        for (const make of vert ? [colsCanvas, rowsCanvas] : [rowsCanvas, colsCanvas]) {
          for (const t of await barcodeTexts(make(), { quick: true })) { hit = opts.accept(t); if (hit) break; }
          if (hit || done) break;
        }
        if (hit && !done) {
          line.classList.add('hit');
          try { navigator.vibrate?.(80); } catch { /* no vibration */ }
          setTimeout(() => finish(hit), 450);
        }
      } catch { /* keep scanning */ }
      busy = false;
    }, 220);
  });
}

let workerP = null;
async function ocrWorker() {
  if (!workerP) {
    workerP = (async () => {
      await loadScript('/lib/tesseract/tesseract.min.js');
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: '/lib/tesseract/worker.min.js', corePath: '/lib/tesseract/', langPath: '/lib/tessdata',
        workerBlobURL: false, gzip: true, cacheMethod: 'none',
      });
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

function prep(canvas) {
  // Grayscale and stretch contrast: helps through glass and on faded cards.
  const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
  const x = c.getContext('2d'); x.drawImage(canvas, 0, 0);
  const img = x.getImageData(0, 0, c.width, c.height), p = img.data;
  let lo = 255, hi = 0;
  const g = new Uint8ClampedArray(p.length / 4);
  for (let i = 0, j = 0; i < p.length; i += 4, j++) { const v = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000; g[j] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(1, hi - lo);
  for (let i = 0, j = 0; i < p.length; i += 4, j++) { const v = ((g[j] - lo) * 255) / span; p[i] = p[i + 1] = p[i + 2] = v; }
  x.putImageData(img, 0, 0);
  return c;
}

async function readText(canvas, opts = {}) {
  const w = await ocrWorker();
  await w.setParameters({ tessedit_char_whitelist: opts.whitelist || '', tessedit_pageseg_mode: opts.psm || '6' }); // 6 = Tesseract's default
  const { data } = await w.recognize(prep(canvas));
  return data.text || '';
}


async function liveCapture(label = 'Owner name and address') {
  const stream = await openCamera();
  if (!stream) return { fallback: true };
  return new Promise((resolve) => {
    const { el, video, stop } = shell(stream,
      `Fit the ${label.toLowerCase()} inside the yellow box<small>Only what's inside the box is read. Hold steady and avoid glare.</small>`,
      `<div class="vf-box" data-label="${label}"></div>`,
      '<button data-act="cancel">Cancel</button><button class="go" data-act="snap" aria-label="Capture"></button><button data-act="photo">Photo</button>');
    const box = el.querySelector('.vf-box');
    el.querySelector('[data-act="cancel"]').addEventListener('click', () => { stop(); resolve(null); });
    el.querySelector('[data-act="photo"]').addEventListener('click', () => { stop(); resolve({ fallback: true }); });
    el.querySelector('[data-act="snap"]').addEventListener('click', () => {
      if (!video.videoWidth) return;
      const canvas = grab(video, frameRect(video, box.getBoundingClientRect()), 2600);
      const f = el.querySelector('.vf-flash'); f.style.opacity = '.8';
      try { navigator.vibrate?.(40); } catch { /* no vibration */ }
      setTimeout(() => { stop(); resolve({ canvas }); }, 180);
    });
  });
}


return { readText, liveCapture, takePhoto, fileToCanvas, barcodeTexts, findVin, vinValid, liveCode, liveBarcode };
})();
